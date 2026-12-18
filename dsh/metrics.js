/**
 * ds-saver-dsh 会话指标：Token 累计、缓存命中口径、确定性 token 估算。
 *
 * 缓存命中公式（只使用这一种口径）：
 *   DSH 的 TokenUsage 字段是互斥的：inputTokens 是不含缓存的输入，
 *   cacheReadTokens / cacheWriteTokens 是分别上报的缓存读取/写入输入。
 *   因此：
 *     hitRatio = cacheReadTokens / (inputTokens + cacheReadTokens + cacheWriteTokens)
 *   分母是本次请求的完整 prompt 输入；禁止改用 cacheReadTokens / inputTokens。
 *
 * 估算值一律带 Est 语义：没有可靠 tokenizer 时，CJK 字符按 1 token、
 * 其他字符按 4 字符 1 token 向上取整。真实 usage 永远优先于估算。
 */

const CJK_RE = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

export const CACHE_HIT_FORMULA =
  "cacheReadTokens / (inputTokens + cacheReadTokens + cacheWriteTokens)";
export const CACHE_HIT_FORMULA_NOTE =
  "DSH TokenUsage counts are disjoint: inputTokens excludes cached input.";

/** 确定性文本估算；返回值语义为 estimated tokens。 */
export function estimateTokens(text) {
  const value = String(text ?? "");
  let cjk = 0;
  let other = 0;
  for (const ch of value) {
    if (CJK_RE.test(ch)) cjk += 1;
    else other += 1;
  }
  return cjk + Math.ceil(other / 4);
}

export function emptyUsage() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
  };
}

export function normalizeUsage(usage) {
  const out = emptyUsage();
  if (!usage || typeof usage !== "object") return out;
  for (const key of Object.keys(out)) {
    const value = Number(usage[key]);
    if (Number.isFinite(value) && value > 0) out[key] = value;
  }
  return out;
}

/** 把一条 usage 累加到会话/汇总记录；保持字段互斥语义，不做换算。 */
export function addUsage(target, usage) {
  if (!target || !usage || typeof usage !== "object") return target;
  for (const key of [
    "inputTokens",
    "outputTokens",
    "cacheReadTokens",
    "cacheWriteTokens",
    "reasoningTokens",
  ]) {
    const value = Number(usage[key]);
    if (Number.isFinite(value) && value > 0) target[key] = (target[key] || 0) + value;
  }
  target.totalTokens = (target.totalTokens || 0) + (Number(usage.totalTokens) || 0);
  return target;
}

export function usageTotal(usage) {
  if (!usage) return 0;
  return (
    Number(usage.totalTokens) ||
    (Number(usage.inputTokens) || 0) +
      (Number(usage.outputTokens) || 0) +
      (Number(usage.cacheReadTokens) || 0) +
      (Number(usage.cacheWriteTokens) || 0)
  );
}

/** 单一缓存命中口径；见文件顶部注释。 */
export function cacheHitRatio(usage) {
  const input = Number(usage?.inputTokens) || 0;
  const cacheRead = Number(usage?.cacheReadTokens) || 0;
  const cacheWrite = Number(usage?.cacheWriteTokens) || 0;
  const promptTokens = input + cacheRead + cacheWrite;
  return promptTokens > 0 ? cacheRead / promptTokens : 0;
}

export function cacheMetrics(usage) {
  const normalized = normalizeUsage(usage);
  const promptTokens =
    normalized.inputTokens + normalized.cacheReadTokens + normalized.cacheWriteTokens;
  return {
    formula: CACHE_HIT_FORMULA,
    note: CACHE_HIT_FORMULA_NOTE,
    promptTokens,
    cacheReadTokens: normalized.cacheReadTokens,
    cacheWriteTokens: normalized.cacheWriteTokens,
    hitRatio: cacheHitRatio(normalized),
  };
}

export function emptyToolOutputs() {
  return { calls: 0, errorCalls: 0, totalChars: 0, byTool: {} };
}

function normalizeToolOutputs(value) {
  const out = emptyToolOutputs();
  if (!value || typeof value !== "object") return out;
  out.calls = Number(value.calls) || 0;
  out.errorCalls = Number(value.errorCalls) || 0;
  out.totalChars = Number(value.totalChars) || 0;
  if (value.byTool && typeof value.byTool === "object") {
    for (const [name, rec] of Object.entries(value.byTool)) {
      if (!rec || typeof rec !== "object" || !name) continue;
      out.byTool[String(name)] = {
        calls: Number(rec.calls) || 0,
        errorCalls: Number(rec.errorCalls) || 0,
        chars: Number(rec.chars) || 0,
        maxChars: Number(rec.maxChars) || 0,
        overThreshold: Number(rec.overThreshold) || 0,
        offloaded: Number(rec.offloaded) || 0,
      };
    }
  }
  return out;
}

export function emptyState() {
  return {
    version: 1,
    updatedAt: 0,
    sessions: {},
    subagents: [],
    toolOutputs: emptyToolOutputs(),
  };
}

/** 兼容旧 panel-state.json：只补缺失字段，不要求旧文件已有 toolOutputs。 */
export function mergeLoadedState(value) {
  const state = emptyState();
  if (!value || typeof value !== "object") return state;
  state.updatedAt = Number(value.updatedAt) || 0;
  if (value.sessions && typeof value.sessions === "object") {
    for (const [id, rec] of Object.entries(value.sessions)) {
      if (!rec || typeof rec !== "object") continue;
      state.sessions[id] = {
        id,
        title: typeof rec.title === "string" ? rec.title : "",
        cwd: typeof rec.cwd === "string" ? rec.cwd : "",
        usage: normalizeUsage(rec.usage),
        lastUsage: rec.lastUsage ? normalizeUsage(rec.lastUsage) : null,
        history: Array.isArray(rec.history)
          ? rec.history
              .filter((item) => item && typeof item === "object")
              .slice(-40)
              .map((item) => ({
                time: Number(item.time) || 0,
                inputTokens: Number(item.inputTokens) || 0,
                outputTokens: Number(item.outputTokens) || 0,
                cacheReadTokens: Number(item.cacheReadTokens) || 0,
                cacheWriteTokens: Number(item.cacheWriteTokens) || 0,
                promptTokens: Number(item.promptTokens) || 0,
                hitRatio: Number(item.hitRatio) || 0,
              }))
          : [],
        steps: Number(rec.steps) || 0,
        lastSeq: Number(rec.lastSeq) || 0,
        lastAt: Number(rec.lastAt) || 0,
        createdAt: Number(rec.createdAt) || 0,
      };
    }
  }
  if (Array.isArray(value.subagents)) {
    state.subagents = value.subagents
      .filter((item) => item && typeof item === "object")
      .map((item) => ({
        runId: String(item.runId || ""),
        provider: String(item.provider || ""),
        parentSessionId: String(item.parentSessionId || ""),
        childId: String(item.id || item.childId || ""),
        local: Boolean(item.local),
        startedAt: Number(item.startedAt) || 0,
        endedAt: Number(item.endedAt) || 0,
        stopReason: typeof item.stopReason === "string" ? item.stopReason : "",
        status: item.status === "running" ? "interrupted" : String(item.status || ""),
      }))
      .filter((item) => item.runId || item.childId);
  }
  state.toolOutputs = normalizeToolOutputs(value.toolOutputs);
  return state;
}
