/**
 * ds-saver-dsh — DeepSeek Harness (DSH) 端入口。
 *
 * 共享纯逻辑在 ../core.js；本文件只负责 DSH 工具注册、面板运行时绑定。
 * 不 import @deepseek-ai/*，也不 import OpenCode 端文件。
 */

import path from "node:path";
import { createCore } from "../core.js";
import { createContextBroker } from "./context-broker.js";
import { createPanelRuntime, saveTreeSnapshot } from "./panel.js";

/** 把作者侧 value schema DSL 编译成 DSH 接受的原始 JSON Schema 子集。 */
function compileValueSchema(spec) {
  if (!spec || typeof spec !== "object") {
    throw new Error("ds-saver-dsh: value schema must be an object");
  }

  const out = {};
  for (const key of ["title", "description", "default", "examples"]) {
    if (spec[key] !== undefined) out[key] = spec[key];
  }

  switch (spec.type) {
    case "string":
    case "number":
    case "integer":
    case "boolean":
      out.type = spec.type;
      if (spec.enum !== undefined) out.enum = [...spec.enum];
      if (spec.const !== undefined) out.const = spec.const;
      return out;
    case "null":
      out.type = "null";
      return out;
    case "array":
      out.type = "array";
      out.items = spec.items ? compileValueSchema(spec.items) : {};
      return out;
    case "object": {
      out.type = "object";
      const properties = {};
      for (const [name, child] of Object.entries(spec.properties || {})) {
        properties[name] = compileValueSchema(child);
      }
      out.properties = properties;
      out.additionalProperties = spec.additionalProperties === true;
      return out;
    }
    case "json":
      // 作者侧仅标注任意 JSON；线上 schema 用空约束表示。
      return out;
    case "oneOf":
      if (!Array.isArray(spec.oneOf) || spec.oneOf.length < 2) {
        throw new Error("ds-saver-dsh: oneOf requires at least two branches");
      }
      out.oneOf = spec.oneOf.map(compileValueSchema);
      return out;
    default:
      throw new Error(`ds-saver-dsh: unsupported schema type ${JSON.stringify(spec.type)}`);
  }
}

/** 参数 DSL → 隐式 object 根 JSON Schema；`required: true` 收集为 required 数组。 */
function compileParameters(parameters) {
  const properties = {};
  const required = [];
  for (const [name, spec] of Object.entries(parameters || {})) {
    const { required: isRequired, ...valueSpec } = spec;
    properties[name] = compileValueSchema(valueSpec);
    if (isRequired === true) required.push(name);
  }
  const schema = { type: "object", properties };
  if (required.length > 0) schema.required = required;
  return schema;
}

/** 校验模型参数，返回违规列表；空数组表示通过。 */
function validateValue(schema, value, path) {
  if (schema.const !== undefined) {
    if (value !== schema.const) return [`${path} must equal const`];
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return [`${path} must be one of the declared values`];
  }

  const type = schema.type;
  if (type === undefined) return [];
  const ok =
    type === "string" ? typeof value === "string"
      : type === "number" ? typeof value === "number" && Number.isFinite(value)
        : type === "integer" ? Number.isInteger(value)
          : type === "boolean" ? typeof value === "boolean"
            : type === "null" ? value === null
              : type === "array" ? Array.isArray(value)
                : type === "object" ? value !== null && typeof value === "object" && !Array.isArray(value)
                  : true;
  if (!ok) return [`${path || "arguments"} must be ${type}`];

  if (type === "array" && schema.items) {
    const violations = [];
    value.forEach((item, index) => {
      violations.push(...validateValue(schema.items, item, `${path}[${index}]`));
    });
    return violations;
  }

  if (type === "object") {
    const violations = [];
    for (const key of schema.required || []) {
      if (!(key in value)) violations.push(`${path}.${key} is required`);
    }
    for (const [key, child] of Object.entries(schema.properties || {})) {
      if (key in value) violations.push(...validateValue(child, value[key], `${path}.${key}`));
    }
    return violations;
  }

  return [];
}

/**
 * 等价于 `@deepseek-ai/dsh-tools` 的 `defineTool`（本项目用到的子集）：
 * 编译参数/输出 schema、校验参数、返回注册就绪的 definition。
 */
function defineDshTool(options) {
  const parameters = compileParameters(options.parameters);
  const outputSchema = compileValueSchema(options.output.schema);
  const render = options.output.render;

  return {
    name: options.name,
    description: options.description,
    parameters,
    output: {
      schema: outputSchema,
      render(args, value) {
        return render(args, value);
      },
    },
    async execute(args, exec) {
      const violations = validateValue(parameters, args, "");
      if (violations.length > 0) {
        const error = new Error(`invalid arguments: ${violations.join("; ")}`);
        error.name = "ToolArgsError";
        throw error;
      }
      return options.execute(args || {}, exec);
    },
  };
}

function assertNotAborted(exec) {
  if (exec?.signal?.aborted) {
    const err = new Error("aborted");
    err.name = "AbortError";
    throw err;
  }
}

function textTool(name, description, parameters, run) {
  return defineDshTool({
    name,
    description,
    parameters,
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }],
    },
    async execute(args, exec) {
      assertNotAborted(exec);
      const result = await run(args || {}, exec);
      assertNotAborted(exec);
      return typeof result === "string" ? result : String(result?.content ?? "");
    },
  });
}

function workspaceRoot() {
  return process.env.DS_SAVER_WORKSPACE || process.cwd();
}

function optionalService(ctx, name) {
  try {
    return ctx.get?.(name) ?? ctx[name];
  } catch {
    return undefined;
  }
}

function resolveWorkspace(ctx) {
  const explicit = process.env.DS_SAVER_WORKSPACE;
  if (explicit) return path.resolve(explicit);
  try {
    const sessions = optionalService(ctx, "sessions");
    const list = typeof sessions?.list === "function" ? sessions.list() : [];
    const sorted = [...list].sort(
      (a, b) => (b.header?.createdAt || 0) - (a.header?.createdAt || 0),
    );
    for (const session of sorted) {
      if (session.header?.cwd) return path.resolve(session.header.cwd);
    }
  } catch {
    // 没有 live 会话时回退到部署默认目录
  }
  try {
    const wd = optionalService(ctx, "workingDirectory");
    if (wd?.defaultDirectory) return path.resolve(wd.defaultDirectory);
  } catch {
    // 继续回退
  }
  return process.cwd();
}

export const name = "ds-saver-dsh";
export const inject = ["tools"];

export async function apply(ctx, config = {}) {
  const initialRoot = resolveWorkspace(ctx);
  const core = createCore({
    workspace: initialRoot,
    ...(config?.configPath ? { configPath: config.configPath } : {}),
    ...(config?.dataDir ? { dataDir: config.dataDir } : {}),
    handoffFooter:
      "读取本文件后继续；不要重复已完成的工作。先确认当前上下文与工作区状态。",
  });

  const dataDir = core.dataDir();
  const broker = createContextBroker(ctx, {
    core,
    dataDir,
    initialWorkspace: initialRoot,
    resolveWorkspace: () => resolveWorkspace(ctx),
  });
  await broker.start();

  const treeParams = {
    path: { type: "string", description: "目录，默认当前工作区；相对路径不得越界" },
    depth: { type: "number", description: "默认 3，上限 8" },
    maxEntries: { type: "number", description: "默认 400，上限 2000" },
    save: {
      type: "boolean",
      description: "true 时把本次目录树保存为最新快照到 .ds-saver/trees（覆盖旧快照），默认 false",
    },
  };

  ctx.tools.register(
    textTool(
      "tree",
      "只读输出紧凑目录树；默认忽略 .git/node_modules/构建产物/记忆目录，敏感路径返回空。" +
        "优先用 tree 看结构，再用 rag 定位，最后按需读取指定文件，避免整文件 read 或大段 bash 输出。" +
        "save=true 时保存为最新的目录树快照（旧快照会被替换），面板只显示最新一份。",
      treeParams,
      async (args) => {
        const root = resolveWorkspace(ctx);
        const tree = core.treeTool(root);
        const result = await tree.execute(args);
        if (args.save !== true) return result.content;
        const saved = await saveTreeSnapshot(core, root, {
          path: args.path,
          depth: args.depth,
          maxEntries: args.maxEntries,
        });
        return `${result.content}\n\n[已保存树文档] ${saved.relative}`;
      },
    ),
  );

  ctx.tools.register(
    textTool(
      "rag",
      "本地检索：优先 DS_SAVER_RAG_CMD；否则在存在新鲜本地索引时使用 BM25 索引，" +
        "无索引或 engine=scan 时回退行匹配。返回「文件:行号: 摘要」。" +
        "先 tree 看结构，再 rag 定位，避免整文件读取；大段日志用 misc 或 ctx_console offload。" +
        "filter=true 时先用便宜模型筛候选；engine=index 强制重建并使用索引。",
      {
        query: { type: "string", required: true, description: "检索词，空格分词" },
        path: { type: "string", description: "目录或文件，默认当前工作区" },
        topK: { type: "number", description: "默认 8，上限 30" },
        include: { type: "string", description: "可选 glob，如 *.js 或 src/**/*.ts" },
        engine: {
          type: "string",
          enum: ["auto", "scan", "index"],
          description: "auto（默认）| scan（强制行匹配）| index（强制重建并使用索引）",
        },
        filter: {
          type: "boolean",
          description: "true 时先用便宜模型筛候选再注入，默认 false",
        },
        filter_topK: { type: "number", description: "筛选后注入条数，默认 5，上限 8" },
        model: {
          type: "string",
          description: "筛选模型：auto | hy4 | mimo | qwen | provider/model",
        },
      },
      async (args) => {
        const root = resolveWorkspace(ctx);
        const rag = core.ragTool(root);
        const result = await rag.execute(args);
        return result.content;
      },
    ),
  );

  ctx.tools.register(
    textTool(
      "rag_index",
      "管理本地 RAG 索引与结构检索：rebuild 重建 BM25 索引，status 查看索引状态，" +
        "skeleton 看文件标题/定义结构，usages 查符号引用。只读文本文件、拒绝敏感路径。",
      {
        action: {
          type: "string",
          enum: ["status", "rebuild", "skeleton", "usages"],
          description: "默认 status",
        },
        path: {
          type: "string",
          description: "skeleton 的文件路径（相对工作区）；其他动作可指定检索子目录",
        },
        query: { type: "string", description: "usages 要查找的符号名" },
        topK: { type: "number", description: "usages 返回条数，默认 20，上限 100" },
        include: { type: "string", description: "usages 可选 glob" },
      },
      async (args) => {
        const root = resolveWorkspace(ctx);
        const action = args.action || "status";
        if (action === "status") {
          const status = await core.ragIndexStatus(root, { checkFresh: true });
          return JSON.stringify(status, null, 2);
        }
        if (action === "rebuild") {
          const built = await core.buildRagIndex(root);
          return [
            `RAG 索引已重建：${built.fileCount} 个文件，${built.bytes} 字节，${built.tokens} tokens`,
            `索引文件：${built.path}`,
          ].join("\n");
        }
        if (action === "skeleton") {
          if (!args.path) throw new Error("skeleton 需要 path");
          const skeleton = await core.buildFileSkeleton(root, args.path);
          return `${args.path}（${skeleton.lineCount} 行）\n${skeleton.text}`;
        }
        if (action === "usages") {
          if (!args.query) throw new Error("usages 需要 query");
          const topK = Number.isFinite(Number(args.topK))
            ? Math.min(100, Math.max(1, Math.trunc(Number(args.topK))))
            : 20;
          const result = await core.findSymbolUsages(
            root,
            args.query,
            topK,
            args.include || "",
          );
          return [
            result.text,
            "",
            `[共 ${result.total} 处，显示 ${result.hits.length} 处；扫描 ${result.scanned} 个文件]`,
          ].join("\n");
        }
        throw new Error(`未知 action：${action}`);
      },
    ),
  );

  ctx.tools.register(
    textTool(
      "misc",
      "用便宜官方模型筛选材料/日志/文档，只回短结论；大段日志/输出先用它或 ctx_console offload，不要整段读入会话。" +
        "支持 material 与 paths；mode=agent 时只读文件循环最多 3 轮，不跑 shell、不改文件。",
      {
        task: { type: "string", required: true, description: "要筛选或回答的问题" },
        mode: {
          type: "string",
          enum: ["filter", "agent"],
          description: "filter（默认）或 agent（只读文件循环）",
        },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "要读取的文件/目录（相对工作区或绝对路径）",
        },
        material: { type: "string", description: "直接提供的材料" },
        max_lines: { type: "number", description: "默认 20，上限 80" },
        max_input_chars: { type: "number", description: "默认 24000" },
        model: {
          type: "string",
          description: "auto | hy4 | mimo | qwen | provider/model",
        },
        timeout_sec: { type: "number", description: "默认 60" },
        rounds: { type: "number", description: "agent 模式最多读几轮，默认 3" },
      },
      async (args) => {
        const root = resolveWorkspace(ctx);
        const misc = core.miscTool(root);
        const result = await misc.execute(args);
        return result.content;
      },
    ),
  );

  ctx.tools.register(
    textTool(
      "handoff",
      "生成紧凑交接文档并落盘（默认写入 DS_SAVER_HANDOFF_DIR 或 <工作区>/.handoff）。" +
        "接近上下文压力阈值时先用 ctx_console action=handoff_plan 查看建议，再写最小交接要点。",
      {
        next: { type: "string", required: true, description: "下一步要做什么" },
        decisions: { type: "string", description: "关键决定，换行分隔" },
        files: { type: "string", description: "涉及文件，换行分隔" },
        open: { type: "string", description: "未决问题，换行分隔" },
        notes: { type: "string", description: "备注" },
        write: { type: "boolean", description: "是否落盘，默认 true" },
      },
      async (args) => {
        const lines = (v) =>
          typeof v === "string" && v.trim()
            ? v.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
            : undefined;
        const root = resolveWorkspace(ctx);
        const handoff = core.handoffTool({
          handoffDir: path.join(root, ".handoff"),
        });
        const result = await handoff.execute({
          ...args,
          decisions: lines(args.decisions),
          files: lines(args.files),
          open: lines(args.open),
        });
        return result.content;
      },
    ),
  );

  ctx.tools.register(
    textTool(
      "ctx_console",
      "上下文成本控制台：查询会话 token/缓存/上下文压力与节省汇总，列/读 artifact，手动 offload 大文本，" +
        "生成 handoff 建议或清理旧 artifact。动作：status | savings | artifacts | read_artifact | offload | handoff_plan | purge | memory。" +
        "新会话先调用 action=memory 发现历史会话、handoff 文件、artifact、最新目录树与 RAG 索引，再按路径读取。" +
        "先 tree → rag → 按需读取；大日志用 misc 或 offload；只有需要完整正文时才 read_artifact（用 offset/limit 限量）。" +
        "savings 与 savedTokensEst 是估算值，不是 provider 真实 usage。",
      {
        action: {
          type: "string",
          required: true,
          enum: [
            "status",
            "savings",
            "artifacts",
            "read_artifact",
            "offload",
            "handoff_plan",
            "purge",
            "memory",
          ],
          description: "要执行的控制台动作",
        },
        session_id: {
          type: "string",
          description: "省略时用当前调用会话；跨会话只接受已知会话",
        },
        artifact_id: { type: "string", description: "read_artifact 必填" },
        text: { type: "string", description: "offload 必填：要落盘的完整文本" },
        label: { type: "string", description: "offload 标签" },
        limit: {
          type: "number",
          description: "列表条数（默认 20/50）或 read_artifact 字符上限（默认 8000，上限 32000）",
        },
        offset: { type: "number", description: "read_artifact 起始字符偏移，默认 0" },
      },
      async (args, exec) => {
        const action = args.action;
        const caller = broker.currentSessionId(exec);
        const requested =
          typeof args.session_id === "string" && args.session_id ? args.session_id : "";
        const sessionId = requested || caller;
        let result;
        if (action === "status") {
          result = await broker.status(sessionId || undefined);
        } else if (action === "savings") {
          result = await broker.savings({
            sessionId: sessionId || undefined,
            limit: args.limit,
          });
        } else if (action === "artifacts") {
          result = await broker.artifacts({
            sessionId: sessionId || undefined,
            limit: args.limit,
          });
        } else if (action === "read_artifact") {
          if (typeof args.artifact_id !== "string" || !args.artifact_id) {
            throw new Error("read_artifact 需要 artifact_id");
          }
          result = await broker.readArtifact(args.artifact_id, {
            sessionId: sessionId || undefined,
            offset: args.offset,
            limit: args.limit,
          });
        } else if (action === "offload") {
          if (typeof args.text !== "string" || !args.text) {
            throw new Error("offload 需要非空 text");
          }
          result = await broker.offload({
            text: args.text,
            label: args.label || "",
            tool: "ctx_console",
            sessionId,
            source: "manual",
          });
        } else if (action === "handoff_plan") {
          result = broker.handoffPlan(sessionId || undefined);
        } else if (action === "purge") {
          result = await broker.purgeArtifacts({
            maxAgeDays: 30,
            limit: args.limit,
          });
        } else if (action === "memory") {
          result = await broker.memoryOverview(sessionId || undefined, {
            limit: args.limit,
          });
        } else {
          throw new Error(`未知 action：${String(action)}`);
        }
        return JSON.stringify(result);
      },
    ),
  );

  const startPanel = (panelCtx) => {
    const panel = createPanelRuntime(panelCtx, {
      core,
      broker,
      workspace: initialRoot,
      dataDir,
      resolveWorkspace: () => resolveWorkspace(ctx),
    });
    void panel.start();
  };
  // webServer/connection may become available after this plugin applies;
  // Cordis inject registers the route at the right activation time.
  if (typeof ctx.inject === "function") {
    ctx.inject(["webServer", "connection"], (webCtx) => {
      startPanel(webCtx);
    });
  } else if (optionalService(ctx, "webServer") && optionalService(ctx, "connection")) {
    startPanel(ctx);
  }
}
