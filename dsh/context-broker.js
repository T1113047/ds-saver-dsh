/**
 * ds-saver-dsh ContextBroker：工具与面板共用的上下文成本控制层。
 *
 * 职责：
 * - 采集 session/event 的 usage 与 subagent 调用（兼容旧 panel-state.json）
 * - 保存/读取 artifact、append-only savings ledger
 * - 提供 status/savings/artifacts/readArtifact/offload/handoffPlan/purgeArtifacts
 * - 在 tools/post-execute 观测工具输出，并按配置自动 offload（默认只观测）
 *
 * 缓存安全：本模块不修改已写入 session log 的事件；自动 offload 只发生在
 * tools/post-execute 的 accept 决策阶段，即在结果进入日志之前。
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { createArtifactStore } from "./artifact-store.js";
import { buildMemoryTree } from "./memory-tree.js";
import { createMemoryStore } from "./memory-store.js";
import {
  addUsage,
  cacheHitRatio,
  cacheMetrics,
  emptyState,
  emptyUsage,
  estimateTokens,
  mergeLoadedState,
  normalizeUsage,
} from "./metrics.js";

const MAX_SESSIONS = 12;
const MAX_SUBAGENTS = 30;
const DEFAULT_OFFLOAD = {
  mode: "auto",
  thresholdChars: 12000,
  previewHeadChars: 1200,
  previewTailChars: 400,
  allowSensitive: false,
  skipTools: ["tree", "rag", "rag_index", "misc", "handoff", "ctx_console", "read"],
  hostSpill: "prefer",
};
const HANDOFF_WARN_RATIO = 0.6;
const HANDOFF_HIGH_RATIO = 0.8;
const OWN_OFFLOAD_MARKER = "[ds-saver offload]";
const SPILL_NOTICE_RE = /Full formatted result stored at:|\[ds-saver offload\]/;
const SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,160}$/;

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function contentText(content) {
  if (!Array.isArray(content)) return "";
  return content
    .filter((block) => block && block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
}

/** 只有文本块占据连续区间时才允许合并替换，避免改变文本与图片的相对顺序。 */
function textBlocksContiguous(content) {
  const indices = [];
  content.forEach((block, index) => {
    if (block && block.type === "text") indices.push(index);
  });
  if (indices.length <= 1) return true;
  return indices[indices.length - 1] - indices[0] + 1 === indices.length;
}

function replaceTextBlocks(content, text) {
  const out = [];
  let inserted = false;
  for (const block of content) {
    if (block && block.type === "text") {
      if (!inserted) {
        out.push({ type: "text", text });
        inserted = true;
      }
      continue;
    }
    out.push(block);
  }
  if (!inserted) out.unshift({ type: "text", text });
  return out;
}

function formatReference(artifact) {
  return (
    `[ds-saver artifact] id=${artifact.id} tool=${artifact.tool || "manual"} ` +
    `chars=${artifact.chars} tokensEst=${artifact.estimatedTokens}` +
    `${artifact.sensitive ? " sensitive=true" : ""}. ` +
    `Full content: .ds-saver/artifacts/${artifact.id}.txt. ` +
    `Use ctx_console action="read_artifact" artifact_id="${artifact.id}" (offset/limit).`
  );
}

function buildAutoPreview(artifact, fullText, config) {
  const chars = Array.from(fullText);
  const headChars = Math.min(config.previewHeadChars, Math.floor(config.thresholdChars / 3));
  const tailChars = Math.min(config.previewTailChars, Math.floor(config.thresholdChars / 6));
  const head = chars.slice(0, headChars).join("");
  const tail = tailChars > 0 ? chars.slice(-tailChars).join("") : "";
  return (
    `${OWN_OFFLOAD_MARKER} artifact=${artifact.id} tool=${artifact.tool || "tool"} ` +
    `originalChars=${artifact.chars} originalTokensEst=${artifact.estimatedTokens}` +
    `${artifact.sensitive ? " sensitive=true" : ""}\n` +
    `Full formatted result stored in .ds-saver/artifacts/${artifact.id}.txt. ` +
    `Use ctx_console action="read_artifact" artifact_id="${artifact.id}" offset=0 limit=8000 for the complete text.\n` +
    `--- head ---\n${head}\n--- tail ---\n${tail}`
  );
}

function summarizeSavings(records, reads = []) {
  const summary = {
    count: 0,
    originalChars: 0,
    originalTokensEst: 0,
    emittedChars: 0,
    emittedTokensEst: 0,
    savedTokensEst: 0,
    deltaTokensEst: 0,
    beneficialCount: 0,
    unbeneficialCount: 0,
    readbackCount: 0,
    readbackChars: 0,
    readbackTokensEst: 0,
    netSavedTokensEst: 0,
    byTool: {},
    bySession: {},
  };
  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    summary.count += 1;
    const originalChars = Number(rec.originalChars) || 0;
    const originalTokensEst = Number(rec.originalTokensEst) || 0;
    const emittedChars = Number(rec.emittedChars) || 0;
    const emittedTokensEst = Number(rec.emittedTokensEst) || 0;
    const deltaTokensEst =
      Number.isFinite(Number(rec.deltaTokensEst))
        ? Number(rec.deltaTokensEst)
        : originalTokensEst - emittedTokensEst;
    const savedTokensEst = Number(rec.savedTokensEst) || Math.max(0, deltaTokensEst);
    summary.originalChars += originalChars;
    summary.originalTokensEst += originalTokensEst;
    summary.emittedChars += emittedChars;
    summary.emittedTokensEst += emittedTokensEst;
    summary.savedTokensEst += savedTokensEst;
    summary.deltaTokensEst += deltaTokensEst;
    if (rec.beneficial === true || deltaTokensEst > 0) summary.beneficialCount += 1;
    else summary.unbeneficialCount += 1;
    const tool = String(rec.tool || "unknown");
    const session = String(rec.sessionId || "unknown");
    if (!summary.byTool[tool]) {
      summary.byTool[tool] = {
        count: 0,
        originalTokensEst: 0,
        savedTokensEst: 0,
        deltaTokensEst: 0,
      };
    }
    summary.byTool[tool].count += 1;
    summary.byTool[tool].originalTokensEst += originalTokensEst;
    summary.byTool[tool].savedTokensEst += savedTokensEst;
    summary.byTool[tool].deltaTokensEst += deltaTokensEst;
    if (!summary.bySession[session]) {
      summary.bySession[session] = {
        count: 0,
        savedTokensEst: 0,
        deltaTokensEst: 0,
      };
    }
    summary.bySession[session].count += 1;
    summary.bySession[session].savedTokensEst += savedTokensEst;
    summary.bySession[session].deltaTokensEst += deltaTokensEst;
  }
  for (const read of reads) {
    if (!read || typeof read !== "object") continue;
    summary.readbackCount += 1;
    summary.readbackChars += Number(read.chars) || 0;
    summary.readbackTokensEst += Number(read.tokensEst) || 0;
  }
  summary.netSavedTokensEst = summary.deltaTokensEst - summary.readbackTokensEst;
  return summary;
}

function normalizeOffloadConfig(input) {
  const out = {
    ...DEFAULT_OFFLOAD,
    skipTools: [...DEFAULT_OFFLOAD.skipTools],
  };
  if (!input || typeof input !== "object") return out;
  const mode = String(input.mode ?? "").toLowerCase();
  if (mode === "auto" || mode === "observe" || mode === "off") out.mode = mode;
  out.thresholdChars = clampInt(input.thresholdChars, 500, 200000, out.thresholdChars);
  out.previewHeadChars = clampInt(input.previewHeadChars, 0, 16000, out.previewHeadChars);
  out.previewTailChars = clampInt(input.previewTailChars, 0, 8000, out.previewTailChars);
  out.allowSensitive = input.allowSensitive === true;
  if (input.hostSpill === "prefer" || input.hostSpill === "coexist") {
    out.hostSpill = input.hostSpill;
  }
  if (Array.isArray(input.skipTools)) {
    const extra = input.skipTools.filter((name) => typeof name === "string" && name);
    out.skipTools = [...new Set([...DEFAULT_OFFLOAD.skipTools, ...extra])];
  }
  return out;
}

function envOffloadMode() {
  const raw = String(process.env.DS_SAVER_OFFLOAD || "").trim().toLowerCase();
  if (["1", "true", "auto", "on"].includes(raw)) return "auto";
  if (["observe"].includes(raw)) return "observe";
  if (["0", "false", "off", "disabled"].includes(raw)) return "off";
  return "";
}

function envHostSpill() {
  const raw = String(process.env.DS_SAVER_OFFLOAD_HOST_SPILL || "").trim().toLowerCase();
  if (raw === "prefer") return "prefer";
  if (raw === "coexist") return "coexist";
  return "";
}

/**
 * @param {object} ctx Host Cordis context
 * @param {{core: object, dataDir: string, initialWorkspace?: string, resolveWorkspace: () => string}} options
 */
export function createContextBroker(ctx, options) {
  const { core } = options;
  const dataDir = path.resolve(options.dataDir);
  const stateFile = path.join(dataDir, "panel-state.json");
  const ledgerFile = path.join(dataDir, "savings.jsonl");
  const readbackFile = path.join(dataDir, "artifact-reads.jsonl");
  const fallbackWorkspace = path.resolve(options.initialWorkspace || process.cwd());
  const workspaceGetter =
    typeof options.resolveWorkspace === "function"
      ? options.resolveWorkspace
      : () => fallbackWorkspace;
  const isSensitiveText =
    typeof core?.isSensitiveText === "function"
      ? (text) => core.isSensitiveText(text)
      : () => false;

  let state = emptyState();
  let offloadConfig = { ...DEFAULT_OFFLOAD, skipTools: [...DEFAULT_OFFLOAD.skipTools] };
  let started = false;
  let disposed = false;
  let saveTimer = null;
  let saving = Promise.resolve();
  let ledgerChain = Promise.resolve();
  let readbackChain = Promise.resolve();
  let ledgerCache = null;
  let readbackCache = null;
  let spillPolicyCache = null;
  let spillPolicyCacheAt = 0;
  const memoryStores = new Map();
  const memoryEventChains = new Set();

  function currentWorkspace() {
    try {
      return path.resolve(workspaceGetter());
    } catch {
      return fallbackWorkspace;
    }
  }

  function liveSessions() {
    try {
      const sessions = ctx.get?.("sessions") ?? ctx.sessions;
      return typeof sessions?.list === "function" ? sessions.list() : [];
    } catch {
      return [];
    }
  }

  function liveSessionById(id) {
    if (!id) return null;
    try {
      const sessions = ctx.get?.("sessions") ?? ctx.sessions;
      const found =
        typeof sessions?.get === "function" ? sessions.get(id) : undefined;
      if (found) return found;
      return liveSessions().find((session) => String(session?.id) === String(id)) || null;
    } catch {
      return null;
    }
  }

  function titleFor(session) {
    try {
      const titles = ctx.get?.("sessionTitle") ?? ctx.sessionTitle;
      const snapshot = titles?.get?.(session);
      if (typeof snapshot?.title === "string") return snapshot.title;
    } catch {
      // 标题服务可选
    }
    return "";
  }

  function pressureFor(session) {
    if (!session) return null;
    try {
      const tokenMeter = ctx.get?.("tokenMeter") ?? ctx.tokenMeter;
      const pressure = tokenMeter?.contextPressure?.(session);
      if (!pressure) return null;
      return {
        pressureTokens: Number(pressure.pressureTokens) || 0,
        contextWindow: Number(pressure.contextWindow) || 0,
      };
    } catch {
      return null;
    }
  }

  function hostSpillAvailable() {
    try {
      return Boolean(ctx.get?.("spillStore") ?? ctx.spillStore);
    } catch {
      return false;
    }
  }

  /** 官方 dsh-spill-policy 只有配置了 maxInlineTokens 才真正生效；仅有 spillStore 后端不代表策略启用。 */
  function hostSpillPolicyActive() {
    const now = Date.now();
    if (spillPolicyCache !== null && now - spillPolicyCacheAt < 30000) {
      return spillPolicyCache;
    }
    let active = true;
    if (!hostSpillAvailable()) {
      active = false;
    } else {
      try {
        const editor = ctx.get?.("configEditor") ?? ctx.configEditor;
        if (editor && typeof editor.configuration === "function") {
          const rows = editor.configuration();
          if (Array.isArray(rows)) {
            const row = rows.find((item) => {
              const options = item?.entry?.options || {};
              return (
                options.name === "@deepseek-ai/dsh-spill-policy" ||
                options.id === "spill-policy"
              );
            });
            if (!row) {
              active = false;
            } else {
              const config = { ...(row.inherited || {}), ...(row.override || {}) };
              const cap = config.maxInlineTokens;
              if (cap === undefined || cap === null) active = false;
              else if (typeof cap === "number") active = Number.isFinite(cap) && cap >= 0;
              // !!js 表达式无法在不求值的情况下判断，按可能启用处理，避免双写
            }
          }
        }
      } catch {
        // 读取配置失败时保守回退到 spillStore 可用
        active = true;
      }
    }
    spillPolicyCache = active;
    spillPolicyCacheAt = now;
    return active;
  }

  function offloadView() {
    const available = hostSpillAvailable();
    const policyActive = hostSpillPolicyActive();
    return {
      ...offloadConfig,
      hostSpillAvailable: available,
      hostSpillPolicyActive: policyActive,
      autoActive:
        offloadConfig.mode === "auto" &&
        !(offloadConfig.hostSpill === "prefer" && policyActive),
    };
  }

  function getMemoryStore(workspace) {
    const key = path.resolve(workspace);
    let store = memoryStores.get(key);
    if (!store) {
      store = createMemoryStore({ workspace: key, isSensitiveText });
      memoryStores.set(key, store);
    }
    return store;
  }

  async function recordMemoryEvent(session, event) {
    const sessionId = String(session?.id || "");
    if (!sessionId || !event) return;
    if (event.type !== "tool/call" && event.type !== "tool/result") return;
    const workspace = workspaceForSession(sessionId);
    const store = getMemoryStore(workspace);
    if (event.type === "tool/call") {
      await store.recordToolCall({
        sessionId,
        callId: String(event.data?.callId || ""),
        tool: String(event.data?.name || ""),
        input: event.data?.arguments,
        turn: event.data?.turn,
        step: event.data?.step,
        seq: event.seq,
        time: event.time,
      });
      return;
    }
    const message = event.data?.message;
    const callId = String(message?.toolCallId || message?.source?.callId || "");
    const content = Array.isArray(message?.content) ? message.content : [];
    const text = content
      .filter((block) => block && block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("");
    await store.recordToolResult({
      sessionId,
      callId,
      tool: "",
      text,
      isError: message?.isError === true || Boolean(event.data?.error),
      seq: event.seq,
      time: event.time,
    });
  }

  function enqueueMemoryEvent(session, event) {
    const promise = recordMemoryEvent(session, event)
      .catch(() => {})
      .finally(() => {
        memoryEventChains.delete(promise);
      });
    memoryEventChains.add(promise);
    return promise;
  }

  async function flushMemoryStores() {
    await Promise.all([...memoryEventChains]);
    await Promise.all(
      [...memoryStores.values()].map((store) => store.flush().catch(() => {})),
    );
  }

  function currentSessionId(exec) {
    const fromExec = exec?.agent?.id;
    if (fromExec) return String(fromExec);
    try {
      return String(ctx.get?.("agents")?.currentInitiator?.()?.id || "");
    } catch {
      return "";
    }
  }

  function validateSessionId(id) {
    if (typeof id !== "string" || !SESSION_ID_RE.test(id)) {
      throw new Error("无效 session_id");
    }
    return id;
  }

  function sessionInfo(id) {
    const live = liveSessionById(id);
    const rec = state.sessions[id] || null;
    if (!live && !rec) return null;
    return { id, live, rec };
  }

  function requireSession(id) {
    const info = sessionInfo(id);
    if (!info) throw new Error(`未知会话：${id}`);
    return info;
  }

  function latestSessionId() {
    const sorted = Object.values(state.sessions).sort((a, b) => b.lastAt - a.lastAt);
    if (sorted[0]) return sorted[0].id;
    const live = liveSessions();
    return live.length ? String(live[0].id) : "";
  }

  function workspaceForSession(sessionId, explicit) {
    if (typeof explicit === "string" && explicit) return path.resolve(explicit);
    if (sessionId && SESSION_ID_RE.test(sessionId)) {
      const live = liveSessionById(sessionId);
      const cwd = live?.header?.cwd || state.sessions[sessionId]?.cwd;
      if (typeof cwd === "string" && cwd) return path.resolve(cwd);
    }
    return currentWorkspace();
  }

  function storeFor(workspace) {
    return createArtifactStore({ workspace, isSensitiveText });
  }

  function ensureSession(sessionOrId, session) {
    const id = typeof sessionOrId === "string" ? sessionOrId : String(sessionOrId?.id || "");
    if (!id) return null;
    let rec = state.sessions[id];
    if (!rec) {
      rec = {
        id,
        title: "",
        cwd: "",
        usage: emptyUsage(),
        lastUsage: null,
        history: [],
        steps: 0,
        lastSeq: 0,
        lastAt: 0,
        createdAt: 0,
      };
      state.sessions[id] = rec;
    }
    if (session) {
      if (session.header?.cwd) rec.cwd = session.header.cwd;
      if (session.header?.createdAt) rec.createdAt = session.header.createdAt;
      const title = titleFor(session);
      if (title) rec.title = title;
    }
    return rec;
  }

  function schedulePersist() {
    if (disposed || !started) return;
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void persistNow();
    }, 700);
    saveTimer.unref?.();
  }

  async function persistNow() {
    const json = JSON.stringify(state);
    saving = saving
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(dataDir, { recursive: true });
        const tmp = `${stateFile}.${process.pid}.tmp`;
        await fs.writeFile(tmp, json, { encoding: "utf8", mode: 0o600 });
        await fs.rename(tmp, stateFile);
        await fs.chmod(stateFile, 0o600).catch(() => {});
      })
      .catch(() => {});
    return saving;
  }

  function applySessionEvent(session, event) {
    if (!session?.id || !event) return false;
    const rec = ensureSession(session, session);
    if (!rec) return false;
    const seq = Number(event.seq);
    if (!Number.isFinite(seq)) return false;
    if (seq <= rec.lastSeq) return false;
    rec.lastSeq = seq;
    if (event.type === "assistant/message") {
      rec.steps += 1;
      if (event.data?.usage) {
        addUsage(rec.usage, event.data.usage);
        const usage = normalizeUsage(event.data.usage);
        rec.lastUsage = usage;
        const promptTokens =
          usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
        if (!Array.isArray(rec.history)) rec.history = [];
        rec.history.push({
          time: Number.isFinite(event.time) ? event.time : Date.now(),
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cacheReadTokens: usage.cacheReadTokens,
          cacheWriteTokens: usage.cacheWriteTokens,
          promptTokens,
          hitRatio: cacheHitRatio(usage),
        });
        if (rec.history.length > 40) rec.history.splice(0, rec.history.length - 40);
      }
    }
    if (Number.isFinite(event.time)) rec.lastAt = Math.max(rec.lastAt, event.time);
    if (rec.lastAt === 0) rec.lastAt = Date.now();
    schedulePersist();
    return true;
  }

  function ingestSession(session) {
    if (!session?.id) return;
    let events = [];
    try {
      events = typeof session.ownEvents === "function" ? session.ownEvents() : [];
    } catch {
      events = [];
    }
    for (const event of events) {
      if (applySessionEvent(session, event)) {
        enqueueMemoryEvent(session, event);
      }
    }
    ensureSession(session, session);
  }

  function applySubagentStart(info) {
    if (!info) return;
    const runId = String(info.runId || "");
    const childId = String(info.id || "");
    if (!runId && !childId) return;
    let rec = state.subagents.find(
      (item) => (runId && item.runId === runId) || (!runId && item.childId === childId),
    );
    if (!rec) {
      rec = {
        runId,
        provider: "",
        parentSessionId: "",
        childId,
        local: false,
        startedAt: Date.now(),
        endedAt: 0,
        stopReason: "",
        status: "running",
      };
      state.subagents.unshift(rec);
    }
    rec.provider = String(info.provider || rec.provider || "");
    rec.parentSessionId = String(info.parentSessionId || rec.parentSessionId || "");
    rec.childId = childId || rec.childId;
    rec.local = Boolean(info.local);
    rec.status = "running";
    rec.startedAt = rec.startedAt || Date.now();
    if (state.subagents.length > 100) state.subagents.length = 100;
    schedulePersist();
  }

  function applySubagentEnd(info) {
    if (!info) return;
    const runId = String(info.runId || "");
    const childId = String(info.id || "");
    let rec = state.subagents.find(
      (item) => (runId && item.runId === runId) || (!runId && item.childId === childId),
    );
    if (!rec) {
      rec = {
        runId,
        provider: String(info.provider || ""),
        parentSessionId: String(info.parentSessionId || ""),
        childId,
        local: Boolean(info.local),
        startedAt: Date.now(),
        endedAt: 0,
        stopReason: "",
        status: "running",
      };
      state.subagents.unshift(rec);
    }
    rec.provider = String(info.provider || rec.provider || "");
    rec.parentSessionId = String(info.parentSessionId || rec.parentSessionId || "");
    rec.childId = childId || rec.childId;
    rec.endedAt = Date.now();
    rec.stopReason = String(info.stopReason || "");
    rec.status = rec.stopReason === "completed" ? "completed" : rec.stopReason || "ended";
    schedulePersist();
  }

  function tidy() {
    const sessions = Object.values(state.sessions).sort((a, b) => b.lastAt - a.lastAt);
    state.sessions = Object.fromEntries(
      sessions.slice(0, 80).map((rec) => [rec.id, rec]),
    );
    state.subagents = state.subagents
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 100);
    state.updatedAt = Date.now();
  }

  function sessionView(rec, liveById, includeHistory = false) {
    const session = liveById.get(rec.id);
    return {
      id: rec.id,
      title: rec.title || (session ? titleFor(session) : ""),
      cwd: rec.cwd,
      usage: { ...rec.usage },
      cache: {
        ...cacheMetrics(rec.usage),
        last: rec.lastUsage ? cacheMetrics(rec.lastUsage) : null,
        ...(includeHistory
          ? { history: Array.isArray(rec.history) ? rec.history.slice(-40) : [] }
          : {}),
      },
      steps: rec.steps,
      lastAt: rec.lastAt ? new Date(rec.lastAt).toISOString() : null,
      live: Boolean(session),
      pressure: session ? pressureFor(session) : null,
    };
  }

  async function readLedger() {
    if (ledgerCache) return ledgerCache;
    let raw;
    try {
      raw = await fs.readFile(ledgerFile, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") {
        ledgerCache = [];
        return ledgerCache;
      }
      throw error;
    }
    const records = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === "object") records.push(parsed);
      } catch {
        // 损坏行不阻塞其余账本
      }
    }
    ledgerCache = records;
    return records;
  }

  async function appendLedger(record) {
    const line = `${JSON.stringify(record)}\n`;
    ledgerChain = ledgerChain
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(dataDir, { recursive: true });
        await fs.appendFile(ledgerFile, line, { encoding: "utf8", mode: 0o600 });
        await fs.chmod(ledgerFile, 0o600).catch(() => {});
        if (ledgerCache) ledgerCache.push(record);
      });
    return ledgerChain;
  }

  async function readReadbacks() {
    if (readbackCache) return readbackCache;
    let raw;
    try {
      raw = await fs.readFile(readbackFile, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") {
        readbackCache = [];
        return readbackCache;
      }
      throw error;
    }
    const records = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === "object") records.push(parsed);
      } catch {
        // 损坏行不阻塞其余回读统计
      }
    }
    readbackCache = records;
    return records;
  }

  async function appendReadback(record) {
    const line = `${JSON.stringify(record)}\n`;
    readbackChain = readbackChain
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(dataDir, { recursive: true });
        await fs.appendFile(readbackFile, line, { encoding: "utf8", mode: 0o600 });
        await fs.chmod(readbackFile, 0o600).catch(() => {});
        if (readbackCache) readbackCache.push(record);
      });
    return readbackChain;
  }

  function savingsRecord({ artifact, sessionId, tool, emittedText, mode, note }) {
    const originalTokensEst = Number(artifact.estimatedTokens) || 0;
    const emittedTokensEst = estimateTokens(emittedText);
    const deltaTokensEst = originalTokensEst - emittedTokensEst;
    return {
      version: 1,
      ts: new Date().toISOString(),
      sessionId: sessionId || "",
      tool: tool || artifact.tool || "manual",
      artifactId: artifact.id,
      originalChars: Number(artifact.chars) || 0,
      originalTokensEst,
      emittedChars: String(emittedText).length,
      emittedTokensEst,
      savedTokensEst: Math.max(0, deltaTokensEst),
      deltaTokensEst,
      beneficial: deltaTokensEst > 0,
      mode,
      note,
      sensitive: Boolean(artifact.sensitive),
    };
  }

  async function recordSavings(args) {
    const record = savingsRecord(args);
    await appendLedger(record);
    return record;
  }

  async function offload(input = {}) {
    const text = typeof input.text === "string" ? input.text : "";
    if (!text) throw new Error("offload 需要非空 text");
    const sessionId =
      typeof input.sessionId === "string" && input.sessionId ? input.sessionId : "";
    const workspace = workspaceForSession(sessionId, input.workspace);
    const store = storeFor(workspace);
    const artifact = await store.save(text, {
      sessionId,
      tool: input.tool || "manual",
      callId: input.callId || "",
      label: input.label || "",
      source: input.source || "manual",
      sensitive: input.sensitive === true,
    });
    const reference = formatReference(artifact);
    const record = await recordSavings({
      artifact,
      sessionId,
      tool: input.tool || "manual",
      emittedText: reference,
      mode: "offload",
      note: "manual offload; original in artifact",
    });
    return { artifact, reference, record };
  }

  function observeToolOutput(exec, result) {
    const name = String(exec?.name || "unknown");
    const chars = contentText(result?.content).length;
    const outputs = state.toolOutputs;
    outputs.calls += 1;
    outputs.totalChars += chars;
    if (result?.isError) outputs.errorCalls += 1;
    let toolRec = outputs.byTool[name];
    if (!toolRec) {
      toolRec = {
        calls: 0,
        errorCalls: 0,
        chars: 0,
        maxChars: 0,
        overThreshold: 0,
        offloaded: 0,
      };
      outputs.byTool[name] = toolRec;
    }
    toolRec.calls += 1;
    toolRec.chars += chars;
    toolRec.maxChars = Math.max(toolRec.maxChars, chars);
    if (result?.isError) toolRec.errorCalls += 1;
    if (chars > offloadConfig.thresholdChars) toolRec.overThreshold += 1;
    schedulePersist();
  }

  async function recordToolOutput(exec, result, extras = {}) {
    observeToolOutput(exec, result);
    if (offloadConfig.mode !== "auto") return null;
    if (extras.skipRewrite === true) return null;
    if (!result || result.isError) return null;
    if (exec?.parent !== undefined) return null;
    const name = String(exec?.name || "");
    if (!name || offloadConfig.skipTools.includes(name)) return null;
    if (offloadConfig.hostSpill === "prefer" && hostSpillPolicyActive()) return null;
    const content = extras.content ?? result.content;
    if (!Array.isArray(content) || !content.some((block) => block?.type === "text")) {
      return null;
    }
    if (!textBlocksContiguous(content)) return null;
    const fullText = contentText(content);
    if (!fullText || fullText.length <= offloadConfig.thresholdChars) return null;
    if (SPILL_NOTICE_RE.test(fullText)) return null;

    const sessionId = currentSessionId(exec);
    const workspace = workspaceForSession(sessionId);
    const store = storeFor(workspace);
    const sensitive = isSensitiveText(fullText);
    if (sensitive && !offloadConfig.allowSensitive) return null;

    const artifact = await store.save(fullText, {
      sessionId,
      tool: name,
      callId: String(exec.callId || ""),
      label: `tool:${name}`,
      source: "auto-offload",
      sensitive,
    });
    let preview = buildAutoPreview(artifact, fullText, offloadConfig);
    if (preview.length >= fullText.length) {
      // 太小的阈值不产生收益：撤销刚写入的 artifact，保持原结果
      await fs.rm(store.fileFor(artifact.id, "txt"), { force: true }).catch(() => {});
      await fs.rm(store.fileFor(artifact.id, "json"), { force: true }).catch(() => {});
      return null;
    }
    const record = await recordSavings({
      artifact,
      sessionId,
      tool: name,
      emittedText: preview,
      mode: "auto-offload",
      note: "head+tail preview; original in artifact",
    });
    const toolRec = state.toolOutputs.byTool[name];
    if (toolRec) toolRec.offloaded += 1;
    schedulePersist();
    return {
      decision: { kind: "accept", content: replaceTextBlocks(content, preview) },
      artifact,
      record,
    };
  }

  async function status(sessionId) {
    if (sessionId) validateSessionId(sessionId);
    const id = sessionId || latestSessionId();
    if (!id) {
      return {
        found: false,
        sessionId: "",
        totalSessions: Object.keys(state.sessions).length,
        offload: offloadView(),
      };
    }
    const info = requireSession(id);
    const liveById = new Map(liveSessions().map((session) => [String(session.id), session]));
    const view = sessionView(info.rec || ensureSession(id, info.live), liveById, true);
    const [allRecords, allReads] = await Promise.all([readLedger(), readReadbacks()]);
    const records = allRecords.filter((rec) => rec.sessionId === id);
    const reads = allReads.filter((read) => read.sessionId === id);
    const pressure = view.pressure;
    const pressureRatio =
      pressure && pressure.contextWindow > 0
        ? pressure.pressureTokens / pressure.contextWindow
        : null;
    return {
      found: true,
      ...view,
      pressureRatio,
      remainingTokens:
        pressure && pressure.contextWindow > 0
          ? Math.max(0, pressure.contextWindow - pressure.pressureTokens)
          : null,
      savings: summarizeSavings(records, reads),
      offload: offloadView(),
    };
  }

  async function savings(options = {}) {
    const sessionId = options.sessionId ? validateSessionId(options.sessionId) : "";
    if (sessionId) requireSession(sessionId);
    const limit = clampInt(options.limit, 1, 200, 20);
    let [records, reads] = await Promise.all([readLedger(), readReadbacks()]);
    if (sessionId) {
      records = records.filter((rec) => rec.sessionId === sessionId);
      reads = reads.filter((read) => read.sessionId === sessionId);
    }
    const summary = summarizeSavings(records, reads);
    return {
      sessionId,
      summary,
      recent: records.slice(-limit).reverse(),
      recentReads: reads.slice(-limit).reverse(),
      formula:
        "netSavedTokensEst = Σ(originalTokensEst - emittedTokensEst) - readbackTokensEst（估算，不是 provider usage）",
    };
  }

  async function artifacts(options = {}) {
    const sessionId = options.sessionId ? validateSessionId(options.sessionId) : "";
    if (sessionId) requireSession(sessionId);
    const workspace = workspaceForSession(sessionId, options.workspace);
    const store = storeFor(workspace);
    const list = await store.list({
      sessionId: sessionId || "",
      limit: options.limit,
    });
    return { sessionId, workspace, ...list };
  }

  async function readArtifact(artifactId, options = {}) {
    const sessionId = options.sessionId ? validateSessionId(options.sessionId) : "";
    if (sessionId) requireSession(sessionId);
    const workspace = workspaceForSession(sessionId, options.workspace);
    const store = storeFor(workspace);
    const result = await store.read(artifactId, {
      offset: options.offset,
      limit: options.limit,
    });
    await appendReadback({
      version: 1,
      ts: new Date().toISOString(),
      sessionId,
      artifactId,
      offset: result.offset,
      chars: result.text.length,
      tokensEst: estimateTokens(result.text),
      truncated: result.truncated,
    });
    return {
      ...result,
      sessionId,
      workspace,
      crossSession:
        Boolean(sessionId) &&
        Boolean(result.metadata?.sessionId) &&
        result.metadata.sessionId !== sessionId,
    };
  }

  function handoffPlan(sessionId) {
    if (sessionId) validateSessionId(sessionId);
    const id = sessionId || latestSessionId();
    if (!id) {
      return {
        suggest: false,
        level: "ok",
        sessionId: "",
        reason: "没有活动或有记录的会话",
        checklist: [],
      };
    }
    const info = sessionInfo(id);
    if (!info) throw new Error(`未知会话：${id}`);
    const pressure = info.live ? pressureFor(info.live) : null;
    const ratio =
      pressure && pressure.contextWindow > 0
        ? pressure.pressureTokens / pressure.contextWindow
        : null;
    const remaining =
      pressure && pressure.contextWindow > 0
        ? Math.max(0, pressure.contextWindow - pressure.pressureTokens)
        : null;
    const suggest = ratio !== null && ratio >= HANDOFF_WARN_RATIO;
    const level =
      ratio === null ? "ok" : ratio >= HANDOFF_HIGH_RATIO ? "high" : suggest ? "warn" : "ok";
    let reason;
    if (ratio === null) {
      reason = "当前会话没有上下文压力数据；可在任务阶段切换前主动交接";
    } else if (level === "high") {
      reason = `上下文占用 ${(ratio * 100).toFixed(1)}%，建议立即交接`;
    } else if (level === "warn") {
      reason = `上下文占用 ${(ratio * 100).toFixed(1)}%，建议准备交接`;
    } else {
      reason = `上下文占用 ${(ratio * 100).toFixed(1)}%，暂不需要交接`;
    }
    return {
      suggest,
      level,
      sessionId: id,
      live: Boolean(info.live),
      pressure,
      pressureRatio: ratio,
      remainingTokens: remaining,
      reason,
      checklist: [
        "用 handoff 工具写入 next/decisions/files/open",
        "只保留继续工作所需的最小状态，不要复制大段日志或文件正文",
        "需要完整文本时再用 ctx_console read_artifact 按需读取",
      ],
      suggestedHandoff: {
        next: "继续当前任务；先读取最新交接文档与工作区状态",
        decisions: [],
        files: [],
        open: [],
      },
    };
  }

  async function purgeArtifacts(options = {}) {
    const workspace = options.workspace
      ? path.resolve(options.workspace)
      : currentWorkspace();
    const store = storeFor(workspace);
    const result = await store.purge({
      maxAgeDays: options.maxAgeDays,
      limit: options.limit,
    });
    return { workspace, ...result };
  }

  function sessionTreeInfo(sessionId) {
    const info = sessionInfo(sessionId);
    const live = info?.live || null;
    const rec = info?.rec || null;
    if (!live && !rec) return null;
    let model = "";
    try {
      const requestContext = live?.requestContext?.();
      if (requestContext && (requestContext.provider || requestContext.model)) {
        model = [requestContext.provider, requestContext.model].filter(Boolean).join("/");
      }
    } catch {
      // 可选的会话请求上下文
    }
    if (!model) {
      try {
        const config = live?.requestHeader?.()?.config;
        if (config && (config.provider || config.model)) {
          model = [config.provider, config.model].filter(Boolean).join("/");
        }
      } catch {
        // 可选请求头
      }
    }
    return {
      id: sessionId,
      title: rec?.title || (live ? titleFor(live) : ""),
      cwd: live?.header?.cwd || rec?.cwd || "",
      live: Boolean(live),
      usage: { ...(rec?.usage || emptyUsage()) },
      cache: cacheMetrics(rec?.usage || emptyUsage()),
      steps: rec?.steps || 0,
      pressure: live ? pressureFor(live) : null,
      model,
    };
  }

  function clipText(text, max = 240) {
    return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  }

  async function listHandoffDocs(workspace, limit) {
    const dir = path.join(workspace, ".handoff");
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
      const file = path.join(dir, entry.name);
      try {
        const stat = await fs.stat(file);
        files.push({ file, name: entry.name, stat });
      } catch {
        // 并发删除时忽略
      }
    }
    files.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    const docs = [];
    for (const item of files.slice(0, limit)) {
      let content = "";
      try {
        content = await fs.readFile(item.file, "utf8");
      } catch {
        continue;
      }
      const title =
        content.match(/^#\s+(.+)$/m)?.[1]?.trim() || item.name;
      const sensitive = isSensitiveText(content);
      docs.push({
        path: path.relative(workspace, item.file).replaceAll("\\", "/"),
        name: item.name,
        title,
        bytes: item.stat.size,
        updatedAt: new Date(item.stat.mtimeMs).toISOString(),
        head: sensitive ? "" : clipText(content),
        sensitive,
      });
    }
    return docs;
  }

  async function latestTreeDoc(workspace) {
    const dir = path.join(workspace, ".ds-saver", "trees");
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
      const file = path.join(dir, entry.name);
      try {
        const stat = await fs.stat(file);
        files.push({ file, name: entry.name, stat });
      } catch {
        // 忽略
      }
    }
    if (!files.length) return null;
    files.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    const latest = files.find((item) => /^tree-latest-/i.test(item.name)) || files[0];
    let title = latest.name;
    try {
      const content = await fs.readFile(latest.file, "utf8");
      title = content.match(/^#\s+(.+)$/m)?.[1]?.trim() || title;
    } catch {
      // 标题读取失败不影响路径
    }
    return {
      path: path.relative(workspace, latest.file).replaceAll("\\", "/"),
      name: latest.name,
      title,
      bytes: latest.stat.size,
      updatedAt: new Date(latest.stat.mtimeMs).toISOString(),
    };
  }

  /**
   * 新会话记忆发现入口：列出当前工作区历史会话、handoff、artifact、最新目录树、
   * RAG 索引与最近调用摘要，避免必须先知道隐藏路径或旧 session id。
   */
  async function memoryOverview(sessionId, options = {}) {
    const id = sessionId || latestSessionId() || "";
    if (id) validateSessionId(id);
    const workspace = workspaceForSession(id || undefined, options.workspace);
    const limit = clampInt(options.limit, 1, 100, 20);
    const store = getMemoryStore(workspace);
    await store.load();
    const artifactList = await storeFor(workspace)
      .list({ limit })
      .catch(() => ({ artifacts: [], total: 0 }));
    const sessions = Object.values(state.sessions)
      .filter((rec) => rec.cwd && path.resolve(rec.cwd) === workspace)
      .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
      .slice(0, limit)
      .map((rec) => {
        const usage = rec.usage || {};
        const total =
          Number(usage.totalTokens) ||
          (Number(usage.inputTokens) || 0) +
            (Number(usage.outputTokens) || 0) +
            (Number(usage.cacheReadTokens) || 0) +
            (Number(usage.cacheWriteTokens) || 0);
        return {
          id: rec.id,
          title: rec.title,
          cwd: rec.cwd,
          live: Boolean(liveSessionById(rec.id)),
          steps: rec.steps,
          totalTokens: total,
          lastAt: rec.lastAt ? new Date(rec.lastAt).toISOString() : null,
        };
      });
    let ragIndex = null;
    try {
      const status = await core.ragIndexStatus(workspace, { checkFresh: false });
      if (status) {
        ragIndex = {
          exists: status.exists,
          fileCount: status.fileCount,
          tokens: status.tokens,
          sizeBytes: status.sizeBytes,
          updatedAt: status.updatedAt,
          stale: status.stale,
          freshnessChecked: status.stale !== null,
          freshnessNote:
            status.stale === null
              ? "memory 动作不校验索引新鲜度；需要准确状态请调用 rag_index status"
              : undefined,
        };
      }
    } catch {
      ragIndex = null;
    }
    return {
      workspace,
      sessionId: id,
      sessions,
      handoffs: await listHandoffDocs(workspace, limit),
      tree: await latestTreeDoc(workspace),
      ragIndex,
      artifacts: artifactList.artifacts,
      artifactsTotal: artifactList.total,
      memoryIndex: { path: store.file, ...store.stats() },
      recentCalls: store.listCalls(limit).map((call) => ({
        sessionId: call.sessionId,
        tool: call.tool,
        layer: call.layer,
        status: call.status,
        startedAt: call.startedAt ? new Date(call.startedAt).toISOString() : null,
        outputChars: Number(call.output?.chars) || 0,
        preview: call.output?.preview || "",
      })),
    };
  }

  async function memoryTree(sessionId, extra = {}) {
    const id = sessionId || latestSessionId() || "";
    const workspace = extra.workspace
      ? path.resolve(extra.workspace)
      : workspaceForSession(id || undefined);
    const store = getMemoryStore(workspace);
    await store.load();
    const artifactList = await storeFor(workspace)
      .list({ limit: 200 })
      .catch(() => ({ artifacts: [] }));
    return buildMemoryTree({
      sessionId: id,
      workspace,
      getSession: sessionTreeInfo,
      getCalls: (sid) => store.getCalls(sid),
      getCallStats: (sid) => store.sessionSummary(sid),
      getSubagents: (sid) =>
        state.subagents.filter((item) => item.parentSessionId === sid),
      getArtifacts: () => artifactList.artifacts || [],
      getTreeDocs: () => extra.trees || [],
      getIndex: () => extra.index || null,
      getMemoryFiles: () => extra.memoryFiles || [],
    });
  }

  async function snapshot() {
    const live = liveSessions();
    for (const session of live) ingestSession(session);
    tidy();
    const liveById = new Map(live.map((session) => [String(session.id), session]));
    const sessions = Object.values(state.sessions)
      .sort((a, b) => b.lastAt - a.lastAt)
      .slice(0, MAX_SESSIONS)
      .map((rec, index) => sessionView(rec, liveById, index === 0));
    const current = sessions[0] || null;
    const totals = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
    };
    for (const rec of Object.values(state.sessions)) {
      addUsage(totals, rec.usage);
    }
    totals.cache = cacheMetrics(totals);
    const workspace = currentWorkspace();
    let artifactList = { artifacts: [], total: 0 };
    try {
      artifactList = await storeFor(workspace).list({ limit: 50 });
    } catch {
      // artifact 目录不可读时不阻塞面板
    }
    const ledger = await savings({ limit: 20 });
    const subagents = state.subagents.slice(0, MAX_SUBAGENTS).map((rec) => {
      const durationMs = rec.endedAt
        ? Math.max(0, rec.endedAt - rec.startedAt)
        : rec.startedAt
          ? Math.max(0, Date.now() - rec.startedAt)
          : 0;
      return { ...rec, durationMs };
    });
    return {
      generatedAt: new Date().toISOString(),
      workspace,
      tokens: {
        current,
        sessions,
        totals,
        cacheFormula: cacheMetrics(emptyUsage()).formula,
      },
      subagents,
      toolOutputs: state.toolOutputs,
      savings: ledger,
      artifacts: artifactList.artifacts,
      artifactsTotal: artifactList.total,
      handoff: handoffPlan(current?.id),
      offload: offloadView(),
      counts: {
        sessions: sessions.length,
        sessionsTotal: Object.keys(state.sessions).length,
        subagents: subagents.length,
        subagentsTotal: state.subagents.length,
        runningSubagents: subagents.filter((item) => item.status === "running").length,
        artifactsTotal: artifactList.total,
        savingsCount: ledger.summary.count,
      },
    };
  }

  async function loadOffloadConfig() {
    let fromFile = {};
    try {
      const config = await core.loadConfig?.();
      fromFile = config?.offload || config?.console?.offload || {};
    } catch {
      fromFile = {};
    }
    const merged = normalizeOffloadConfig(fromFile);
    const envMode = envOffloadMode();
    if (envMode) merged.mode = envMode;
    const envThreshold = Number(process.env.DS_SAVER_OFFLOAD_THRESHOLD);
    if (Number.isFinite(envThreshold) && envThreshold > 0) {
      merged.thresholdChars = clampInt(envThreshold, 500, 200000, merged.thresholdChars);
    }
    const envSpill = envHostSpill();
    if (envSpill) merged.hostSpill = envSpill;
    return merged;
  }

  async function start() {
    if (started) return runtime;
    try {
      const raw = await fs.readFile(stateFile, "utf8");
      state = mergeLoadedState(JSON.parse(raw));
    } catch {
      state = emptyState();
    }
    offloadConfig = await loadOffloadConfig();
    started = true;
    for (const session of liveSessions()) ingestSession(session);

    ctx.effect(
      () =>
        ctx.on("session/event", (session, event) => {
          if (applySessionEvent(session, event)) {
            enqueueMemoryEvent(session, event);
          }
        }),
      "ds-saver-dsh: token usage",
    );
    ctx.effect(
      () => ctx.on("subagent/start", (info) => applySubagentStart(info)),
      "ds-saver-dsh: subagent start",
    );
    ctx.effect(
      () => ctx.on("subagent/end", (info) => applySubagentEnd(info)),
      "ds-saver-dsh: subagent end",
    );
    ctx.effect(
      () =>
        ctx.on("app-boot/config-reload", () => {
          spillPolicyCache = null;
        }),
      "ds-saver-dsh: spill policy cache",
    );
    ctx.effect(
      () =>
        ctx.on("tools/post-execute", async (exec, result, next) => {
          const decision = await next();
          if (decision?.kind !== "accept" || Object.hasOwn(decision, "value")) {
            await recordToolOutput(exec, result, { skipRewrite: true }).catch(() => {});
            return decision;
          }
          const outcome = await recordToolOutput(exec, result, {
            content: decision.content ?? result.content,
          }).catch(() => null);
          if (!outcome?.decision) return decision;
          return { ...decision, content: outcome.decision.content };
        }),
      "ds-saver-dsh: tool output offload",
    );
    ctx.effect(
      () => () => {
        disposed = true;
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = null;
        return Promise.all([flushMemoryStores(), persistNow()]);
      },
      "ds-saver-dsh: context broker persist",
    );
    return runtime;
  }

  const runtime = {
    stateFile,
    ledgerFile,
    readbackFile,
    get workspace() {
      return currentWorkspace();
    },
    get offloadConfig() {
      return offloadConfig;
    },
    currentSessionId,
    activeSessionId: latestSessionId,
    hostSpillAvailable,
    hostSpillPolicyActive,
    memoryTree,
    memoryOverview,
    flushMemory: flushMemoryStores,
    status,
    savings,
    artifacts,
    readArtifact,
    offload,
    handoffPlan,
    purgeArtifacts,
    recordUsage: applySessionEvent,
    recordToolOutput,
    observeToolOutput,
    snapshot,
    start,
    flush: persistNow,
    dispose: async () => {
      disposed = true;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      await flushMemoryStores();
      await persistNow();
    },
  };

  return runtime;
}
