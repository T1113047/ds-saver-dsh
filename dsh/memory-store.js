/**
 * ds-saver-dsh 记忆树索引存储（SQL 风格的规范化索引，不引入运行时依赖）。
 *
 * 文件：<workspace>/.ds-saver/memory/index.json（权限 600）
 * 结构：
 *   sessions[sessionId].calls[callId] = {
 *     id, callId, tool, layer, inputPreview, inputChars,
 *     turn, step, seq, startedAt, completedAt, status,
 *     output: { chars, tokensEst, preview, sensitive, isError, seq, time } | null
 *   }
 *
 * 按 sessionId + callId 直接映射，避免每次查询扫描大文件；
 * 调用路径与 L1/L2 输出块都属于同一份记录，面板树由它投影出来。
 * 内容只保留短预览，敏感内容不保留预览；完整原文仍在 artifact/会话日志里。
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { estimateTokens } from "./metrics.js";

const MAX_CALLS_PER_SESSION = 200;
const MAX_SESSIONS = 30;
const PREVIEW_CHARS = 200;

function shortPreview(text, isSensitiveText) {
  const value = String(text ?? "");
  if (!value) return "";
  if (isSensitiveText(value)) return "";
  return value.replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS);
}

function parseAction(args) {
  try {
    const parsed = JSON.parse(String(args || ""));
    return parsed && typeof parsed === "object" ? String(parsed.action || "") : "";
  } catch {
    return "";
  }
}

/** 工具输出属于哪一层：L1 放导航/索引，L2 放具体内容。 */
export function toolLayer(toolName, args) {
  const name = String(toolName || "");
  if (name === "tree" || name === "rag_index" || name === "handoff") return "L1";
  if (name === "ctx_console") {
    const action = parseAction(args);
    if (["status", "savings", "artifacts", "handoff_plan"].includes(action)) return "L1";
    return "L2";
  }
  return "L2";
}

function emptyState() {
  return { version: 1, updatedAt: 0, sessions: {} };
}

function emptyRollup() {
  return { calls: 0, L1: 0, L2: 0, chars: 0, byTool: {} };
}

function normalizeRollup(value) {
  const rollup = emptyRollup();
  if (!value || typeof value !== "object") return rollup;
  rollup.calls = Number(value.calls) || 0;
  rollup.L1 = Number(value.L1) || 0;
  rollup.L2 = Number(value.L2) || 0;
  rollup.chars = Number(value.chars) || 0;
  if (value.byTool && typeof value.byTool === "object") {
    for (const [tool, count] of Object.entries(value.byTool)) {
      const n = Number(count) || 0;
      if (n > 0) rollup.byTool[String(tool)] = n;
    }
  }
  return rollup;
}

function normalizeLoaded(value) {
  const state = emptyState();
  if (!value || typeof value !== "object") return state;
  state.updatedAt = Number(value.updatedAt) || 0;
  if (value.sessions && typeof value.sessions === "object") {
    for (const [sessionId, session] of Object.entries(value.sessions)) {
      if (!session || typeof session !== "object") continue;
      const calls = {};
      if (session.calls && typeof session.calls === "object") {
        for (const [callId, rec] of Object.entries(session.calls)) {
          if (!rec || typeof rec !== "object" || !callId) continue;
          calls[callId] = {
            id: String(rec.id || `${sessionId}:${callId}`),
            callId: String(rec.callId || callId),
            sessionId,
            tool: String(rec.tool || ""),
            layer: rec.layer === "L1" ? "L1" : "L2",
            inputPreview: String(rec.inputPreview || ""),
            inputChars: Number(rec.inputChars) || 0,
            turn: Number(rec.turn) || 0,
            step: Number(rec.step) || 0,
            seq: Number(rec.seq) || 0,
            startedAt: Number(rec.startedAt) || 0,
            completedAt: Number(rec.completedAt) || 0,
            status: String(rec.status || "done"),
            output: rec.output && typeof rec.output === "object"
              ? {
                  chars: Number(rec.output.chars) || 0,
                  tokensEst: Number(rec.output.tokensEst) || 0,
                  preview: String(rec.output.preview || ""),
                  sensitive: Boolean(rec.output.sensitive),
                  isError: Boolean(rec.output.isError),
                  seq: Number(rec.output.seq) || 0,
                  time: Number(rec.output.time) || 0,
                }
              : null,
          };
        }
      }
      state.sessions[sessionId] = {
        id: sessionId,
        updatedAt: Number(session.updatedAt) || 0,
        rollup: normalizeRollup(session.rollup),
        calls,
      };
    }
  }
  return state;
}

export function createMemoryStore(options) {
  const workspace = path.resolve(options.workspace);
  const root = path.join(workspace, ".ds-saver", "memory");
  const file = path.join(root, "index.json");
  const isSensitiveText =
    typeof options.isSensitiveText === "function" ? options.isSensitiveText : () => false;
  let state = emptyState();
  let loaded = false;
  let loadPromise = null;
  let saveTimer = null;
  let saving = Promise.resolve();

  async function load() {
    if (loaded) return state;
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      try {
        const raw = await fs.readFile(file, "utf8");
        state = normalizeLoaded(JSON.parse(raw));
      } catch {
        state = emptyState();
      }
      loaded = true;
      tidy();
      return state;
    })();
    return loadPromise;
  }

  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void persistNow();
    }, 500);
    saveTimer.unref?.();
  }

  async function persistNow() {
    const json = JSON.stringify(state);
    saving = saving
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(root, { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tmp, json, { encoding: "utf8", mode: 0o600 });
        await fs.rename(tmp, file);
        await fs.chmod(file, 0o600).catch(() => {});
      })
      .catch(() => {});
    return saving;
  }

  function ensureSession(sessionId) {
    let session = state.sessions[sessionId];
    if (!session) {
      session = { id: sessionId, updatedAt: 0, rollup: emptyRollup(), calls: {} };
      state.sessions[sessionId] = session;
    }
    if (!session.rollup || typeof session.rollup !== "object") {
      session.rollup = emptyRollup();
    }
    return session;
  }

  function tidy() {
    const entries = Object.values(state.sessions).sort((a, b) => b.updatedAt - a.updatedAt);
    const keep = new Set(entries.slice(0, MAX_SESSIONS).map((session) => session.id));
    for (const id of Object.keys(state.sessions)) {
      if (!keep.has(id)) delete state.sessions[id];
    }
    for (const session of Object.values(state.sessions)) {
      if (!session.rollup || typeof session.rollup !== "object") {
        session.rollup = emptyRollup();
      }
      const calls = Object.values(session.calls).sort(
        (a, b) => (a.startedAt || 0) - (b.startedAt || 0),
      );
      if (calls.length > MAX_CALLS_PER_SESSION) {
        const overflow = calls.slice(0, calls.length - MAX_CALLS_PER_SESSION);
        for (const rec of overflow) {
          session.rollup.calls += 1;
          if (rec.layer === "L1") session.rollup.L1 += 1;
          else session.rollup.L2 += 1;
          session.rollup.chars += Number(rec.output?.chars) || 0;
          const tool = String(rec.tool || "(unknown)");
          session.rollup.byTool[tool] = (session.rollup.byTool[tool] || 0) + 1;
        }
        session.calls = Object.fromEntries(
          calls.slice(-MAX_CALLS_PER_SESSION).map((rec) => [rec.callId, rec]),
        );
      }
    }
    state.updatedAt = Date.now();
  }

  async function recordToolCall(info) {
    await load();
    const sessionId = String(info.sessionId || "");
    const callId = String(info.callId || "");
    if (!sessionId || !callId) return null;
    const session = ensureSession(sessionId);
    const existing = session.calls[callId];
    const tool = String(info.tool || existing?.tool || "");
    const args = String(info.input ?? "");
    const rec = {
      id: `${sessionId}:${callId}`,
      callId,
      sessionId,
      tool,
      layer: toolLayer(tool, args),
      inputPreview: existing?.inputPreview || shortPreview(args, isSensitiveText),
      inputChars: existing?.inputChars || args.length,
      turn: Number(info.turn) || existing?.turn || 0,
      step: Number(info.step) || existing?.step || 0,
      seq: Number(info.seq) || existing?.seq || 0,
      startedAt: existing?.startedAt || Number(info.time) || Date.now(),
      completedAt: existing?.completedAt || 0,
      status: existing?.status || "running",
      output: existing?.output || null,
    };
    session.calls[callId] = rec;
    session.updatedAt = Date.now();
    tidy();
    scheduleSave();
    return rec;
  }

  async function recordToolResult(info) {
    await load();
    const sessionId = String(info.sessionId || "");
    const callId = String(info.callId || "");
    if (!sessionId || !callId) return null;
    const session = ensureSession(sessionId);
    let rec = session.calls[callId];
    if (!rec) {
      rec = {
        id: `${sessionId}:${callId}`,
        callId,
        sessionId,
        tool: String(info.tool || ""),
        layer: "L2",
        inputPreview: "",
        inputChars: 0,
        turn: 0,
        step: 0,
        seq: 0,
        startedAt: Number(info.time) || Date.now(),
        completedAt: 0,
        status: "done",
        output: null,
      };
      session.calls[callId] = rec;
    }
    const text = String(info.text ?? "");
    const sensitive = isSensitiveText(text);
    rec.output = {
      chars: text.length,
      tokensEst: estimateTokens(text),
      preview: sensitive ? "" : shortPreview(text, isSensitiveText),
      sensitive,
      isError: info.isError === true,
      seq: Number(info.seq) || 0,
      time: Number(info.time) || Date.now(),
    };
    rec.completedAt = Number(info.time) || Date.now();
    rec.status = info.isError === true ? "error" : "done";
    session.updatedAt = Date.now();
    tidy();
    scheduleSave();
    return rec;
  }

  function getCalls(sessionId) {
    const session = state.sessions[String(sessionId || "")];
    if (!session) return [];
    return Object.values(session.calls).sort(
      (a, b) => (a.startedAt || 0) - (b.startedAt || 0) || (a.seq || 0) - (b.seq || 0),
    );
  }

  function sessionSummary(sessionId) {
    const session = state.sessions[String(sessionId || "")];
    if (!session) {
      return {
        retainedCalls: 0,
        rolledUpCalls: 0,
        rolledUpL1: 0,
        rolledUpL2: 0,
        rollupByTool: {},
      };
    }
    return {
      retainedCalls: Object.keys(session.calls || {}).length,
      rolledUpCalls: Number(session.rollup?.calls) || 0,
      rolledUpL1: Number(session.rollup?.L1) || 0,
      rolledUpL2: Number(session.rollup?.L2) || 0,
      rollupByTool: { ...(session.rollup?.byTool || {}) },
    };
  }

  function listCalls(limit = 20) {
    const all = [];
    for (const session of Object.values(state.sessions)) {
      for (const call of Object.values(session.calls)) all.push(call);
    }
    all.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    return all.slice(0, Math.max(1, Math.min(200, Number(limit) || 20)));
  }

  async function flush() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    tidy();
    return persistNow();
  }

  async function dispose() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    return persistNow();
  }

  return {
    workspace,
    file,
    load,
    recordToolCall,
    recordToolResult,
    getCalls,
    sessionSummary,
    listCalls,
    flush,
    dispose,
    stats: () => ({
      sessions: Object.keys(state.sessions).length,
      calls: Object.values(state.sessions).reduce(
        (total, session) => total + Object.keys(session.calls).length,
        0,
      ),
      rolledUpCalls: Object.values(state.sessions).reduce(
        (total, session) => total + (Number(session.rollup?.calls) || 0),
        0,
      ),
    }),
  };
}
