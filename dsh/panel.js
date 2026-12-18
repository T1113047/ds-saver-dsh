/**
 * ds-saver-dsh 词元面板的 Host 侧 HTTP 路由与工作区数据。
 *
 * 会话 Token/缓存、子 agent、节省账本、artifact 与 handoff 建议统一来自
 * ContextBroker；本文件只负责：
 * - 面板路由 /ds-saver-dsh/panel（受 connection.requestRejection 保护）
 * - 工作区的树文档、记忆文件、本地 RAG 索引
 * - 保存树/重建索引等面板动作，控制台动作直接委托 broker 的同一方法
 */

import { promises as fs } from "node:fs";
import path from "node:path";

export const PANEL_ROUTE = "/ds-saver-dsh/panel";
const MAX_BODY_BYTES = 64 * 1024;
const TREE_CONTENT_LIMIT = 12000;
const MAX_MEMORY_FILES = 200;

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function slug(text) {
  return (
    String(text || "workspace")
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "workspace"
  );
}

function relPath(root, file) {
  return path.relative(root, file).replaceAll("\\", "/");
}

async function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBoundedBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.byteLength;
    if (size > MAX_BODY_BYTES) {
      req.resume?.();
      return null;
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, size).toString("utf8");
}

/** 写一份目录树 markdown；panel 与 tree 工具的 save=true 共用。
 * 只保留最新的目录树快照（以最新为准）；旧快照在保存后清理。
 */
export async function saveTreeSnapshot(core, workspace, options = {}) {
  const root = path.resolve(workspace);
  const target = options.path ? core.resolveToolPath(root, options.path) : root;
  const depth = clampInt(options.depth, 1, 8, 4);
  const maxEntries = clampInt(options.maxEntries, 1, 2000, 800);
  const built = await core.buildTree(target, { depth, maxEntries, ignore: [] });
  const treeDir = options.treeDir || path.join(root, ".ds-saver", "trees");
  await fs.mkdir(treeDir, { recursive: true });
  const now = new Date();
  const name = `tree-latest-${slug(path.basename(root))}.md`;
  const file = path.join(treeDir, name);
  const targetRel = relPath(root, target) || ".";
  const body = [
    `# 目录树 — ${targetRel === "." ? path.basename(root) : targetRel}`,
    "",
    `- 工作区：\`${root}\``,
    `- 目标：\`${targetRel}\``,
    `- 生成时间：${now.toISOString()}`,
    `- 条目数：${built.entries}`,
    `- 已截断：${built.truncated ? "是" : "否"}`,
    `- 参数：depth=${depth} maxEntries=${maxEntries}`,
    "",
    "```text",
    built.text,
    "```",
    "",
  ].join("\n");
  await fs.writeFile(file, body, { encoding: "utf8", mode: 0o600 });
  await fs.chmod(file, 0o600).catch(() => {});
  // 以最新为准：清理旧的树快照，避免面板里出现重复文档
  let entries = [];
  try {
    entries = await fs.readdir(treeDir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    if (!entry.isFile() || entry.name === name) continue;
    if (!/^tree-.*\.md$/i.test(entry.name)) continue;
    await fs.rm(path.join(treeDir, entry.name), { force: true }).catch(() => {});
  }
  return {
    file,
    relative: relPath(root, file),
    entries: built.entries,
    truncated: built.truncated,
    depth,
    maxEntries,
    target: targetRel,
  };
}

async function listTreeDocs(workspace) {
  const dir = path.join(workspace, ".ds-saver", "trees");
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return { docs: [], total: 0 };
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
    const file = path.join(dir, entry.name);
    try {
      const stat = await fs.stat(file);
      files.push({ file, stat, name: entry.name });
    } catch {
      // 忽略在读取过程中消失的文件
    }
  }
  files.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  const latest =
    files.find((item) => /^tree-latest-/i.test(item.name)) || files[0] || null;
  if (!latest) return { docs: [], total: 0 };
  let content = "";
  try {
    content = await fs.readFile(latest.file, "utf8");
  } catch {
    return { docs: [], total: 0 };
  }
  const heading =
    content.match(/^#\s+(.+)$/m)?.[1]?.trim() || latest.file.split(path.sep).pop();
  return {
    docs: [
      {
        name: latest.file.split(path.sep).pop(),
        path: relPath(workspace, latest.file),
        title: heading,
        updatedAt: new Date(latest.stat.mtimeMs).toISOString(),
        bytes: latest.stat.size,
        truncated: content.length > TREE_CONTENT_LIMIT,
        content: content.slice(0, TREE_CONTENT_LIMIT),
      },
    ],
    total: 1,
  };
}

async function walkMemoryFiles(dir, root, out) {
  if (out.length >= MAX_MEMORY_FILES) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= MAX_MEMORY_FILES) return;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkMemoryFiles(full, root, out);
    } else if (entry.isFile()) {
      let stat;
      try {
        stat = await fs.stat(full);
      } catch {
        continue;
      }
      out.push({
        path: relPath(root, full),
        bytes: stat.size,
        updatedAt: new Date(stat.mtimeMs).toISOString(),
        kind: /\.md$/i.test(entry.name) ? "doc" : "data",
      });
    }
  }
}

async function listMemoryFiles(workspace) {
  const out = [];
  for (const sub of [".ds-saver", ".handoff"]) {
    await walkMemoryFiles(path.join(workspace, sub), workspace, out);
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * 创建面板运行时；只注册 HTTP 路由。
 * @param {object} ctx Host Cordis 上下文
 * @param {{core: object, broker: object, workspace?: string, dataDir?: string, indexDir?: string, treeDir?: string, resolveWorkspace?: () => string}} options
 */
export function createPanelRuntime(ctx, options) {
  const { core, broker } = options;
  if (!broker) throw new Error("ds-saver-dsh: panel requires a ContextBroker");
  const fallbackWorkspace = path.resolve(options.workspace || process.cwd());
  const fixedIndexDir = options.indexDir ? path.resolve(options.indexDir) : null;
  const fixedTreeDir = options.treeDir ? path.resolve(options.treeDir) : null;
  const workspaceGetter =
    typeof options.resolveWorkspace === "function"
      ? options.resolveWorkspace
      : () => fallbackWorkspace;
  const currentWorkspace = () => {
    try {
      return path.resolve(workspaceGetter());
    } catch {
      return fallbackWorkspace;
    }
  };
  const currentDirs = (workspace) => ({
    indexDir: fixedIndexDir || path.join(workspace, ".ds-saver", "index"),
    treeDir: fixedTreeDir || path.join(workspace, ".ds-saver", "trees"),
  });

  function providerKeyConfigured(name, provider) {
    const usable = (value) =>
      typeof value === "string" && value.trim() !== "" && !/^<.*>$/.test(value.trim());
    if (usable(provider?.apiKey)) return true;
    if (provider?.apiKeyEnv && usable(process.env[provider.apiKeyEnv])) return true;
    return (
      usable(process.env[`DS_SAVER_${name.toUpperCase()}_KEY`]) ||
      usable(process.env[`CTX_MEMORY_${name.toUpperCase()}_KEY`])
    );
  }

  async function listProviders() {
    try {
      const config = await core.loadConfig();
      const names = [
        ...(Array.isArray(config.order) ? config.order : []),
        ...Object.keys(config.providers || {}),
      ];
      return [...new Set(names)]
        .filter((name) => config.providers?.[name])
        .map((name) => {
          const provider = config.providers[name];
          return {
            name,
            label: provider.label || name,
            model: provider.model || "",
            configured: providerKeyConfigured(name, provider),
          };
        });
    } catch {
      return [];
    }
  }

  function liveService(name) {
    try {
      return ctx.get?.(name) ?? ctx[name];
    } catch {
      return undefined;
    }
  }

  function liveSessionById(sessionId) {
    const sessions = liveService("sessions");
    if (!sessionId || !sessions) return null;
    try {
      if (typeof sessions.get === "function") {
        const session = sessions.get(sessionId);
        if (session) return session;
      }
      if (typeof sessions.list === "function") {
        return (
          sessions
            .list()
            .find((session) => String(session?.id) === String(sessionId)) || null
        );
      }
    } catch {
      return null;
    }
    return null;
  }

  async function listAgentPresets(sessionId) {
    const service = liveService("agentPresets");
    if (!service) return { current: "", presets: [] };
    let rows = [];
    try {
      if (typeof service.remoteExportList === "function") {
        const roster = await service.remoteExportList();
        if (Array.isArray(roster?.presets)) rows = roster.presets;
      }
      if (!rows.length && typeof service.list === "function") {
        rows = await service.list();
      }
    } catch {
      rows = [];
    }
    let current = "";
    try {
      const session = liveSessionById(sessionId);
      if (session && typeof service.presetForSession === "function") {
        current = service.presetForSession(session) || "";
      }
    } catch {
      current = "";
    }
    return {
      current,
      presets: rows
        .filter((row) => row && row.id)
        .map((row) => ({
          id: String(row.id),
          name: row.name || String(row.id),
          description: row.description || "",
          isDefault: Boolean(row.isDefault),
          broken: row.broken || "",
        })),
    };
  }

  function listOarRuntimes() {
    const subagents = liveService("subagents");
    const rows = [];
    const seen = new Set();
    const push = (runtime, provider) => {
      if (!runtime || !provider) return;
      const key = `${runtime}:${provider}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({
        runtime: String(runtime),
        provider: String(provider),
        available: Boolean(subagents?.getProvider?.(provider)),
      });
    };
    try {
      const editor = liveService("configEditor");
      const config = editor?.configuration?.();
      if (Array.isArray(config)) {
        for (const row of config) {
          if (row?.entry?.options?.name !== "@deepseek-ai/dsh-experimental-subagent-oar") {
            continue;
          }
          const merged = { ...(row.inherited || {}), ...(row.override || {}) };
          push(merged.runtime, merged.providerName);
        }
      }
    } catch {
      // fall through to tool-schema discovery
    }
    if (!rows.length) {
      try {
        const tools = liveService("tools");
        const schemas = tools?.schemas?.() || [];
        const schema = schemas.find((item) => item.name === "subagent_oar");
        const runtimes = schema?.parameters?.properties?.runtime?.enum || [];
        for (const runtime of runtimes) {
          const provider = `oar-${runtime}`;
          if (subagents?.getProvider?.(provider)) push(runtime, provider);
        }
      } catch {
        // no OAR runtimes
      }
    }
    return rows;
  }

  function listSubagentModels() {
    const rows = [];
    try {
      const editor = liveService("configEditor");
      const config = editor?.configuration?.();
      if (Array.isArray(config)) {
        for (const row of config) {
          if (row?.entry?.options?.name !== "@deepseek-ai/dsh-tool-subagent/model-selection-settings") {
            continue;
          }
          const merged = { ...(row.inherited || {}), ...(row.override || {}) };
          const allowed = Array.isArray(merged.allowedModels) ? merged.allowedModels : [];
          for (const item of allowed) {
            if (item && typeof item === "object") {
              const provider = String(item.provider || "");
              const model = String(item.model || "");
              if (provider && model) rows.push({ provider, model });
            } else if (typeof item === "string" && item.includes("/")) {
              const index = item.indexOf("/");
              rows.push({
                provider: item.slice(0, index),
                model: item.slice(index + 1),
              });
            }
          }
        }
      }
    } catch {
      // no model routes
    }
    return rows;
  }

  function listSubagentTools(sessionId) {
    const tools = liveService("tools");
    const agents = liveService("agents");
    let schemas = [];
    try {
      const agent = agents?.get?.(sessionId);
      schemas = tools?.schemas?.(agent) || tools?.schemas?.() || [];
    } catch {
      try {
        schemas = tools?.schemas?.() || [];
      } catch {
        schemas = [];
      }
    }
    return schemas
      .filter((schema) => /^subagent/.test(schema.name) || schema.name === "list_subagent_models")
      .map((schema) => {
        const properties = schema.parameters?.properties || {};
        return {
          name: schema.name,
          description: schema.description || "",
          fields: Object.keys(properties),
          runtimeChoices: Array.isArray(properties.runtime?.enum)
            ? properties.runtime.enum
            : [],
          presetChoices: Array.isArray(properties.agent_preset?.enum)
            ? properties.agent_preset.enum
            : [],
        };
      });
  }

  let disposed = false;

  async function snapshot() {
    const base = await broker.snapshot();
    const workspace = base.workspace;
    const { indexDir } = currentDirs(workspace);
    const [treeResult, memoryFiles, index] = await Promise.all([
      listTreeDocs(workspace),
      listMemoryFiles(workspace),
      core.ragIndexStatus(workspace, { indexDir }),
    ]);
    const trees = treeResult.docs;
    const activeId =
      base.tokens?.current?.id ||
      (typeof broker.activeSessionId === "function" ? broker.activeSessionId() : "") ||
      "";
    let memoryTree = null;
    try {
      memoryTree = await broker.memoryTree(activeId, {
        workspace,
        trees,
        index,
        memoryFiles,
      });
    } catch {
      memoryTree = null;
    }
    const [providerRows, agentPresetInfo] = await Promise.all([
      listProviders(),
      listAgentPresets(activeId),
    ]);
    return {
      ...base,
      memoryTree,
      providers: providerRows,
      agentPresets: agentPresetInfo.presets,
      currentAgentPreset: agentPresetInfo.current,
      oarRuntimes: listOarRuntimes(),
      subagentModels: listSubagentModels(),
      subagentTools: listSubagentTools(activeId),
      memoryRoot: path.join(workspace, ".ds-saver"),
      memoryRoots: [
        path.join(workspace, ".ds-saver"),
        path.join(workspace, ".handoff"),
      ],
      memoryFiles,
      memoryFilesTruncated: memoryFiles.length >= MAX_MEMORY_FILES,
      trees,
      index: { ...index, files: index.files?.slice(0, 60) || [] },
      counts: {
        ...base.counts,
        trees: trees.length,
        treesTotal: treeResult.total,
        memoryFiles: memoryFiles.length,
      },
    };
  }

  async function handleAction(action, payload = {}) {
    if (action === "refresh") {
      return { ok: true, snapshot: await snapshot() };
    }
    if (action === "rebuild-index") {
      const workspace = currentWorkspace();
      const { indexDir } = currentDirs(workspace);
      const built = await core.buildRagIndex(workspace, { indexDir });
      return {
        ok: true,
        message: `索引已重建：${built.fileCount} 个文件`,
        result: { fileCount: built.fileCount, bytes: built.bytes, path: built.path },
        snapshot: await snapshot(),
      };
    }
    if (action === "save-tree") {
      const workspace = currentWorkspace();
      const { treeDir } = currentDirs(workspace);
      const saved = await saveTreeSnapshot(core, workspace, {
        path: typeof payload.path === "string" ? payload.path : undefined,
        depth: payload.depth,
        maxEntries: payload.maxEntries,
        treeDir,
      });
      return {
        ok: true,
        message: `目录树已保存：${saved.relative}`,
        result: { path: saved.relative, entries: saved.entries },
        snapshot: await snapshot(),
      };
    }
    if (action === "handoff-plan") {
      const activeId =
        typeof broker.activeSessionId === "function" ? broker.activeSessionId() : undefined;
      const plan = broker.handoffPlan(activeId || undefined);
      return {
        ok: true,
        message: plan.reason,
        result: plan,
        snapshot: await snapshot(),
      };
    }
    if (action === "purge-artifacts") {
      if (payload.confirm !== true) {
        throw new Error("purge-artifacts 需要 confirm=true");
      }
      const result = await broker.purgeArtifacts({
        maxAgeDays: payload.maxAgeDays,
        limit: payload.limit,
      });
      return {
        ok: true,
        message: `已清理 ${result.count} 个旧 artifact`,
        result,
        snapshot: await snapshot(),
      };
    }
    if (action === "invoke-subagent") {
      const requestedKind =
        typeof payload.kind === "string" ? payload.kind : "";
      const kind = ["preset", "oar", "local", "custom"].includes(requestedKind)
        ? requestedKind
        : payload.mode === "custom"
          ? "custom"
          : "local";
      const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
      if (!prompt) throw new Error("调用需要提示词");

      if (kind === "preset" || kind === "oar") {
        const sessionId =
          typeof payload.sessionId === "string" && payload.sessionId
            ? payload.sessionId
            : typeof broker.activeSessionId === "function"
              ? broker.activeSessionId()
              : "";
        const agents = liveService("agents");
        const parent = sessionId ? agents?.get?.(sessionId) : undefined;
        if (!parent) {
          throw new Error("当前会话不是活动 Agent，无法启动子 Agent");
        }
        const subagents = liveService("subagents");
        if (!subagents?.startActivation) {
          throw new Error("Host 未提供 subagents 服务");
        }
        let provider = "spawn";
        let agentPreset = "";
        let agentOptions = null;
        if (kind === "oar") {
          const runtime = typeof payload.runtime === "string" ? payload.runtime : "";
          const runtimeRow = listOarRuntimes().find((item) => item.runtime === runtime);
          if (!runtimeRow) {
            throw new Error(`未找到外部子 Agent 运行时：${runtime || "（空）"}`);
          }
          if (!runtimeRow.available) {
            throw new Error(`外部子 Agent 运行时未注册：${runtimeRow.provider}`);
          }
          provider = runtimeRow.provider;
        } else {
          if (typeof payload.agentPreset === "string" && payload.agentPreset) {
            const presetInfo = await listAgentPresets(sessionId);
            const preset = presetInfo.presets.find(
              (item) => item.id === payload.agentPreset,
            );
            if (!preset) throw new Error(`未找到子 Agent 预设：${payload.agentPreset}`);
            if (preset.broken) {
              throw new Error(`子 Agent 预设不可用：${preset.broken}`);
            }
            agentPreset = preset.id;
          }
          if (payload.provider || payload.model) {
            const routeProvider = typeof payload.provider === "string" ? payload.provider : "";
            const routeModel = typeof payload.model === "string" ? payload.model : "";
            if (!routeProvider || !routeModel) {
              throw new Error("模型路由需要同时提供 provider 和 model");
            }
            const allowed = listSubagentModels();
            if (
              allowed.length > 0 &&
              !allowed.some(
                (item) =>
                  item.provider === routeProvider && item.model === routeModel,
              )
            ) {
              throw new Error("模型路由不在允许列表中");
            }
            agentOptions = { provider: routeProvider, model: routeModel };
          }
        }
        const timeoutMs = clampInt(payload.timeoutMs, 5000, 300000, 120000);
        const activation = await subagents.startActivation({
          provider,
          label:
            kind === "oar"
              ? `panel:${payload.runtime || "oar"}`
              : `panel:${agentPreset || "inherit"}`,
          ...(typeof payload.name === "string" && payload.name
            ? { name: payload.name }
            : {}),
          prompt: [{ type: "text", text: prompt }],
          parent,
          signal: AbortSignal.timeout(timeoutMs),
          delivery: "caller",
          ...(agentPreset ? { agentPreset } : {}),
          ...(agentOptions ? { agentOptions } : {}),
          ...(typeof payload.cwd === "string" && payload.cwd
            ? { cwd: payload.cwd }
            : {}),
        });
        let subResult;
        try {
          subResult = await activation.result;
        } finally {
          await Promise.resolve(activation.dispose?.()).catch(() => {});
        }
        const text = (subResult.output || [])
          .filter((block) => block?.type === "text" && typeof block.text === "string")
          .map((block) => block.text)
          .join("");
        return {
          ok: true,
          message: "子 Agent 完成",
          result: {
            kind,
            provider,
            agentPreset,
            model: agentOptions?.model || "",
            runtime: kind === "oar" ? String(payload.runtime || "") : "",
            childId: String(activation.childId || ""),
            name: String(activation.name || ""),
            stopReason: String(subResult.stopReason || ""),
            diagnostic: String(subResult.diagnostic || ""),
            text,
          },
          snapshot: await snapshot(),
        };
      }

      let config = await core.loadConfig();
      let target = "auto";
      if (kind === "custom") {
        const baseURL = typeof payload.baseURL === "string" ? payload.baseURL.trim() : "";
        const apiKey = typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
        const model = typeof payload.model === "string" ? payload.model.trim() : "";
        if (!/^https?:\/\//i.test(baseURL)) {
          throw new Error("API 地址必须是 http(s) URL");
        }
        if (!apiKey) throw new Error("手动调用需要 API 密钥");
        if (!model) throw new Error("手动调用需要模型名");
        config = {
          ...config,
          providers: {
            ...config.providers,
            "panel-custom": {
              label: "手动填写",
              baseURL,
              model,
              apiKey,
              body: {},
            },
          },
          order: ["panel-custom"],
        };
        target = "panel-custom";
      } else if (typeof payload.provider === "string" && payload.provider) {
        target = payload.provider;
      }
      const maxTokens = clampInt(payload.maxTokens, 128, 2048, 512);
      const called = await core.callWithFallback(config, target, prompt, {
        maxTokens,
        timeoutSec: 60,
      });
      return {
        ok: true,
        message: "调用完成",
        result: {
          kind,
          provider: called.provider,
          model: called.model,
          usage: called.usage || null,
          text: called.text,
        },
        snapshot: await snapshot(),
      };
    }
    throw new Error(`未知操作：${String(action || "")}`);
  }

  async function handleRequest(req, res) {
    try {
      const connection = ctx.get?.("connection") ?? ctx.connection;
      const rejection = connection?.requestRejection?.(req);
      if (rejection) {
        res.statusCode = rejection;
        res.end();
        return;
      }
      if (req.method === "GET") {
        await sendJson(res, 200, await snapshot());
        return;
      }
      if (req.method === "POST") {
        const essence = String(req.headers?.["content-type"] || "")
          .split(";", 1)[0]
          .trim()
          .toLowerCase();
        if (essence !== "application/json") {
          await sendJson(res, 415, { ok: false, error: "content-type must be application/json" });
          return;
        }
        const text = await readBoundedBody(req);
        if (text === null) {
          await sendJson(res, 413, { ok: false, error: "request body is too large" });
          return;
        }
        let body;
        try {
          body = JSON.parse(text || "{}");
        } catch {
          await sendJson(res, 400, { ok: false, error: "request body is not valid JSON" });
          return;
        }
        const action = typeof body?.action === "string" ? body.action : "";
        const payload =
          body?.payload && typeof body.payload === "object" ? body.payload : {};
        const result = await handleAction(action, payload);
        await sendJson(res, 200, result);
        return;
      }
      res.setHeader("allow", "GET, POST");
      res.statusCode = 405;
      res.end();
    } catch (error) {
      await sendJson(res, 500, {
        ok: false,
        error: String(error?.message || error).slice(0, 500),
      });
    }
  }

  async function start() {
    const webServer = ctx.get?.("webServer") ?? ctx.webServer;
    if (webServer?.register) {
      ctx.effect(
        () =>
          webServer.register({
            kind: "exact",
            path: PANEL_ROUTE,
            handler: handleRequest,
          }),
        "ds-saver-dsh: memory panel route",
      );
    }
    return runtime;
  }

  const runtime = {
    stateFile: broker.stateFile,
    get workspace() {
      return currentWorkspace();
    },
    snapshot,
    handleAction,
    handleRequest,
    start,
    flush: broker.flush,
    dispose: async () => {
      disposed = true;
    },
  };

  return runtime;
}
