/**
 * ds-saver-dsh — DSH 端共享纯逻辑。
 *
 * 从旧 ds-saver/index.js 拆分而来：tree / rag / misc / handoff 的纯逻辑放在
 * 这里，DSH 入口只负责注册工具与面板。不依赖 @deepseek-ai/*，也不 import
 * OpenCode 端的任何文件；后续与 ds-saver-opencode/core.js 保持同哈希。
 *
 * 平台差异由 createCore() 注入：配置路径、交接目录、索引目录、数据目录、
 * 交接页脚。运行时只使用 Node 内置模块与全局 fetch。
 */

import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);


/** createCore() 注入的覆盖项；同一进程只激活一个 DSH 插件实例。 */
let activeOptions = {};

/** 新前缀优先，旧 CTX_MEMORY_ 前缀继续兼容；空字符串视为未设置 */
function envFirst(name) {
  for (const prefix of ["DS_SAVER_", "CTX_MEMORY_"]) {
    const value = process.env[`${prefix}${name}`];
    if (value !== undefined && value !== "") return value;
  }
  return "";
}

function configHome() {
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
}

function dataHome() {
  return (
    process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share")
  );
}

/** DSH 配置：默认 ~/.config/ds-saver-dsh/config.json；新文件不存在时可回退旧 OpenCode 配置。 */
function resolveConfigPath(options = activeOptions) {
  if (options.configPath) return path.resolve(options.configPath);
  const explicit = envFirst("CONFIG");
  if (explicit) return path.resolve(explicit);
  const fresh = path.join(configHome(), "ds-saver-dsh", "config.json");
  const legacy = path.join(configHome(), "opencode", "ds-saver.json");
  return !existsSync(fresh) && existsSync(legacy) ? legacy : fresh;
}

function resolveWorkspace(options = activeOptions) {
  return (
    options.workspace ||
    envFirst("WORKSPACE") ||
    process.cwd()
  );
}

function resolveHandoffDir(options = activeOptions) {
  if (options.handoffDir) return path.resolve(options.handoffDir);
  const explicit = envFirst("HANDOFF_DIR");
  if (explicit) return path.resolve(explicit);
  return path.join(resolveWorkspace(options), ".handoff");
}

function resolveDataDir(options = activeOptions) {
  if (options.dataDir) return path.resolve(options.dataDir);
  const explicit = envFirst("DATA_DIR");
  if (explicit) return path.resolve(explicit);
  return path.join(dataHome(), "ds-saver-dsh");
}

const DEFAULT_HANDOFF_FOOTER =
  "读取本文件后继续；不要重复已完成的工作。先确认当前上下文与工作区状态。";

function handoffFooter(options = {}) {
  return (
    options.handoffFooter ||
    activeOptions.handoffFooter ||
    DEFAULT_HANDOFF_FOOTER
  );
}

/** 三家官方 provider 的默认值；配置文件可按 provider 覆盖 */
const OFFICIAL = {
  hy4: {
    label: "腾讯混元 Hy4 Flash",
    baseURL: "https://tokenhub.tencentmaas.com/v1",
    model: "hy4-flash",
    apiKeyEnv: "TOKENHUB_API_KEY",
    body: { reasoning_effort: "no_think" },
  },
  mimo: {
    label: "小米 MiMo V2.6 Flash",
    baseURL: "https://api.xiaomimimo.com/v1",
    model: "mimo-v2.6-flash",
    apiKeyEnv: "MIMO_API_KEY",
  },
  qwen: {
    label: "阿里 Qwen3.8 Flash",
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen3.8-flash",
    apiKeyEnv: "DASHSCOPE_API_KEY",
    body: { enable_thinking: false },
  },
};

const DEFAULT_ORDER = ["hy4", "mimo", "qwen"];

/** 口头名 → provider 名 */
const ALIASES = {
  auto: "auto",
  hy4: "hy4",
  hunyuan: "hy4",
  "hy4-flash": "hy4",
  混元: "hy4",
  mimo: "mimo",
  "mimo2.6": "mimo",
  "mimo2.6-flash": "mimo",
  小米: "mimo",
  qwen: "qwen",
  "qwen3.8": "qwen",
  "qwen3.8-flash": "qwen",
  千问: "qwen",
};

const TEXT_EXT = new Set([
  ".md", ".txt", ".log", ".json", ".jsonc", ".js", ".mjs", ".cjs", ".ts",
  ".tsx", ".jsx", ".py", ".sh", ".bash", ".zsh", ".yml", ".yaml", ".toml",
  ".ini", ".conf", ".css", ".scss", ".html", ".vue", ".svelte", ".go", ".rs",
  ".java", ".kt", ".c", ".h", ".cc", ".cpp", ".hpp", ".sql", ".csv", ".xml",
]);

const SECRET_PATH =
  /(^|\/)(03-密钥|\.env[^/]*|auth\.json|(?:ctx-memory|ds-saver(?:-(?:dsh|opencode))?)\.json|(?:ds-saver-dsh|ds-saver-opencode)(?:\/|$)|opencode\.jsonc?|credentials?|secrets?|id_rsa|id_ed25519)(\/|$)/i;
const SECRET_EXT = /\.(pem|key|p12|pfx|jks)$/i;
const SECRET_CONTENT = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\btp-[A-Za-z0-9_-]{20,}\b/,
  /\b(?:api[_-]?key|access[_-]?token|secret[_-]?key|password)\s*[:=]\s*["']?[A-Za-z0-9_\-./+]{16,}/i,
];

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;

function assertSafePath(file) {
  const normalized = file.replaceAll("\\", "/");
  if (SECRET_PATH.test(normalized) || SECRET_EXT.test(normalized)) {
    throw new Error(`拒绝读取敏感路径：${file}`);
  }
}

/** 检测文本是否疑似包含密钥/令牌；供 artifact 标记敏感内容等本地逻辑复用。 */
function isSensitiveText(text) {
  const value = String(text ?? "");
  for (const re of SECRET_CONTENT) {
    if (re.test(value)) return true;
  }
  return false;
}

function assertNoSecrets(text) {
  if (isSensitiveText(text)) {
    throw new Error("拒绝外发：材料中疑似包含密钥/令牌，已中止");
  }
}

async function readTextFile(file, maxChars) {
  const stat = await fs.stat(file);
  if (!stat.isFile()) return null;
  if (!TEXT_EXT.has(path.extname(file).toLowerCase())) return null;
  const raw = await fs.readFile(file, "utf8");
  if (raw.includes("\u0000")) return null;

  const lines = raw.split(/\r?\n/);
  const numbered = [];
  let used = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = `${i + 1}: ${lines[i]}`;
    if (used + line.length + 1 > maxChars) {
      numbered.push(`... [已截断：共 ${lines.length} 行] ...`);
      break;
    }
    numbered.push(line);
    used += line.length + 1;
  }
  return { path: file, text: numbered.join("\n"), lines: lines.length };
}

async function walkFiles(dir, out, budget) {
  if (out.length >= budget) return;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (out.length >= budget) return;
    const full = path.join(dir, entry.name);
    if (SECRET_PATH.test(full.replaceAll("\\", "/"))) continue;
    if (entry.isDirectory()) {
      if (
        [".git", "node_modules", ".next", "dist", "build", ".rag-sanitized",
          "07-历史截图", ".handoff"].includes(entry.name)
      ) continue;
      await walkFiles(full, out, budget);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

function expandGlob(dir, pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `^${escaped.replaceAll("*", ".*").replaceAll("?", ".")}$`,
  );
  return fs
    .readdir(dir, { withFileTypes: true })
    .then((entries) =>
      entries
        .filter((e) => e.isFile() && re.test(e.name))
        .map((e) => path.join(dir, e.name)),
    );
}

async function gatherMaterial(root, pathsInput, maxChars) {
  const inputs = Array.isArray(pathsInput) ? pathsInput : [];
  const files = [];
  const budget = 400;

  for (const raw of inputs) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const abs = path.isAbsolute(raw) ? raw : path.resolve(root, raw);
    assertSafePath(abs);

    let stat;
    try {
      stat = await fs.stat(abs);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      await walkFiles(abs, files, budget);
      continue;
    }

    if (stat.isFile()) {
      const base = path.basename(abs);
      if (/[*?]/.test(base)) {
        const found = await expandGlob(path.dirname(abs), base);
        files.push(...found);
      } else {
        files.push(abs);
      }
    }
  }

  const chunks = [];
  let used = 0;
  let omitted = 0;
  for (const file of files) {
    if (used >= maxChars) {
      omitted += 1;
      continue;
    }
    try {
      assertSafePath(file);
      const part = await readTextFile(file, Math.min(8000, maxChars - used));
      if (!part) continue;
      const header = `\n--- ${part.path} (${part.lines} 行) ---\n`;
      const body = part.text;
      if (used + header.length + body.length > maxChars) {
        const room = Math.max(0, maxChars - used - header.length);
        chunks.push(header + body.slice(0, room) + "\n... [材料已达上限] ...");
        used = maxChars;
      } else {
        chunks.push(header + body);
        used += header.length + body.length;
      }
    } catch {
      omitted += 1;
    }
  }

  let material = chunks.join("\n");
  if (omitted > 0) {
    material += `\n\n[另有 ${omitted} 个文件因敏感或超限未纳入]`;
  }
  if (material) assertNoSecrets(material);
  return { material, fileCount: files.length, chars: material.length };
}

function capLines(text, maxLines) {
  const cleaned = String(text || "")
    .replace(/^\s*```[a-zA-Z0-9_-]*\s*$/gm, "")
    .replace(/\r/g, "")
    .trim();
  const lines = cleaned.split("\n").filter((l) => l.trim().length > 0);
  return lines.slice(0, maxLines).join("\n");
}

function buildFilterPrompt(task, material, maxLines) {
  return [
    "你是主模型的筛选器，只做信息压缩，不做推理扩展。",
    `任务：${task}`,
    "",
    "规则：",
    "1. 只使用“材料”中的内容；材料没有的，写“材料未提及”，不要猜。",
    `2. 每条一行，最多 ${maxLines} 行。`,
    "3. 每条尽量以 `路径:行号` 或 `来源` 开头；无法定位就写 `来源:材料`。",
    "4. 只保留与任务直接相关的事实、数字、错误、路径；删掉客套、背景、建议。",
    "5. 不要输出 Markdown 表格、代码块或标题。",
    "",
    "材料：",
    material || "(无材料；请只列出主模型完成任务还缺哪些信息，最多 5 行)",
  ].join("\n");
}

function buildAgentPrompt(task, material, maxLines, finalRound) {
  return [
    "你是一个只读的杂活子 agent，只有一个工具：read（读文件）。",
    "不要修改文件，不要执行命令，不要建议主模型怎么做。",
    `任务：${task}`,
    "",
    "输出规则：",
    "- 需要更多文件时，只输出一行 JSON：{\"read\":[\"路径1\",\"路径2\"]}，最多 4 个路径。",
    `- 否则输出最终结论：最多 ${maxLines} 行，每条带来源；不要复述过程。`,
    finalRound ? "- 这是最后一轮，必须直接给结论，不能再请求读文件。" : "",
    "",
    material ? `已给材料：\n${material}` : "没有预置材料；需要时用 read 工具。",
  ].join("\n");
}

function parseReadRequest(text) {
  const raw = String(text || "").trim();
  const candidates = [
    raw,
    raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, ""),
  ];
  for (const candidate of candidates) {
    try {
      const obj = JSON.parse(candidate);
      if (
        Array.isArray(obj?.read) &&
        obj.read.length > 0 &&
        obj.read.every((x) => typeof x === "string")
      ) {
        return obj.read.slice(0, 4);
      }
    } catch {
      // 继续尝试其它形态
    }
  }
  const match = raw.match(/\{[\s\S]*?"read"[\s\S]*?\}/);
  if (match) {
    try {
      const obj = JSON.parse(match[0]);
      if (Array.isArray(obj?.read)) {
        return obj.read.filter((x) => typeof x === "string").slice(0, 4);
      }
    } catch {
      // 不是合法 JSON
    }
  }
  return null;
}

let configCache = null;

async function loadConfig() {
  if (configCache) return configCache;

  let user = {};
  try {
    const configPath = resolveConfigPath();
    const raw = await fs.readFile(configPath, "utf8");
    user = JSON.parse(raw);
  } catch (err) {
    if (err?.code !== "ENOENT") {
      throw new Error(`读取配置失败 ${configPath}: ${err.message}`);
    }
  }

  const providers = {};
  for (const [name, def] of Object.entries(OFFICIAL)) {
    providers[name] = { ...def };
  }
  for (const [name, override] of Object.entries(user.providers || {})) {
    providers[name] = { ...(providers[name] || {}), ...override };
  }

  const order =
    Array.isArray(user.order) && user.order.length
      ? user.order.filter((x) => typeof x === "string")
      : [...DEFAULT_ORDER];

  configCache = {
    ...user,
    providers,
    order,
    timeoutSec: clampInt(user.timeoutSec, 5, 300, 60),
    maxOutputTokens: clampInt(user.maxOutputTokens, 256, 8192, 2048),
  };
  return configCache;
}

function resolveTargets(config, requested) {
  const key = String(requested || "auto").trim();

  if (key === "auto" || ALIASES[key] === "auto") return [...config.order];

  if (config.providers[key]) return [key];

  const alias = ALIASES[key];
  if (alias && config.providers[alias]) return [alias];

  if (key.includes("/")) {
    const slash = key.indexOf("/");
    const provider = key.slice(0, slash);
    const model = key.slice(slash + 1);
    if (config.providers[provider] && model) {
      return [{ name: provider, model }];
    }
  }

  const names = Object.keys(config.providers).join(", ");
  throw new Error(`未知模型 "${key}"；可用：${names}，或 provider/model`);
}

function usableKey(value) {
  const key = String(value || "").trim();
  // 示例配置里的 <PLACEHOLDER> 不能当成真 key，否则会挡住环境变量
  return !key || /^<.*>$/.test(key) ? "" : key;
}

function apiKeyFor(provider, name) {
  return (
    usableKey(provider.apiKey) ||
    (provider.apiKeyEnv ? usableKey(process.env[provider.apiKeyEnv]) : "") ||
    usableKey(envFirst(`${name.toUpperCase()}_KEY`)) ||
    ""
  );
}

function normalizeTarget(config, target) {
  if (typeof target === "string") {
    return { name: target, model: config.providers[target]?.model };
  }
  return { name: target.name, model: target.model || config.providers[target.name]?.model };
}

async function callProvider(config, targetInput, prompt, opts = {}) {
  const target = normalizeTarget(config, targetInput);
  const provider = config.providers[target.name];
  if (!provider) throw new Error(`${target.name}: provider 未配置`);

  const apiKey = apiKeyFor(provider, target.name);
  if (!apiKey) {
    throw new Error(
      `${target.name}: 缺少 API Key（设置 ${provider.apiKeyEnv || `DS_SAVER_${target.name.toUpperCase()}_KEY`} 或旧版 CTX_MEMORY_${target.name.toUpperCase()}_KEY，或配置文件 apiKey）`,
    );
  }

  const timeoutSec = clampInt(
    opts.timeoutSec ?? provider.timeoutSec ?? config.timeoutSec,
    5,
    300,
    60,
  );
  const maxTokens = clampInt(
    opts.maxTokens ?? provider.maxOutputTokens ?? config.maxOutputTokens,
    128,
    8192,
    2048,
  );

  const url = `${String(provider.baseURL).replace(/\/+$/, "")}/chat/completions`;
  const body = {
    model: target.model || provider.model,
    messages: [{ role: "user", content: prompt }],
    temperature: 0,
    max_tokens: maxTokens,
    stream: false,
    ...(provider.body || {}),
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutSec * 1000),
  });

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 400);
    throw new Error(`${target.name}: HTTP ${res.status} ${detail}`.trim());
  }

  const json = await res.json().catch(() => null);
  const text = json?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error(`${target.name}: 返回空文本`);
  }

  return {
    text,
    provider: target.name,
    model: body.model,
    usage: json?.usage || null,
  };
}

async function callWithFallback(config, requested, prompt, opts = {}) {
  const targets = resolveTargets(config, requested);
  const errors = [];

  for (const target of targets) {
    try {
      return await callProvider(config, target, prompt, opts);
    } catch (err) {
      errors.push(String(err?.message || err));
    }
  }

  throw new Error(`杂活模型全部失败：\n- ${errors.join("\n- ")}`);
}

async function runReadAgent(config, root, opts) {
  const {
    task,
    material,
    maxLines,
    requestedModel,
    maxChars,
    timeoutSec,
    rounds,
  } = opts;

  let current = material || "";
  const maxRounds = clampInt(rounds, 1, 3, 3);

  for (let round = 0; round < maxRounds; round += 1) {
    const finalRound = round === maxRounds - 1;
    const prompt = buildAgentPrompt(task, current, maxLines, finalRound);
    const result = await callWithFallback(config, requestedModel, prompt, {
      timeoutSec,
    });

    if (!finalRound) {
      const readRequest = parseReadRequest(result.text);
      if (readRequest) {
        const extra = await gatherMaterial(
          root,
          readRequest,
          Math.max(2000, maxChars - current.length),
        );
        if (extra.material) {
          current += `\n${extra.material}`;
          continue;
        }
      }
    }

    if (finalRound && parseReadRequest(result.text)) {
      return {
        text: "（agent 最后一轮仍在请求读文件，未给结论；请缩小任务或直接用 paths 指定文件）",
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        rounds: round + 1,
      };
    }

    return {
      text: capLines(result.text, maxLines),
      provider: result.provider,
      model: result.model,
      usage: result.usage,
      rounds: round + 1,
    };
  }

  throw new Error("只读 agent 未在轮次内返回结论");
}

function slugify(text) {
  return (
    String(text || "handoff")
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "handoff"
  );
}

function buildHandoff(input, options = {}) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const list = (arr) =>
    Array.isArray(arr) && arr.length
      ? arr.map((x) => `- ${String(x)}`).join("\n")
      : "- （无）";

  const body = [
    `# Handoff — ${stamp}`,
    "",
    "## 目标",
    String(input?.next || "（未填写）"),
    "",
    "## 关键决定",
    list(input?.decisions),
    "",
    "## 涉及文件",
    list(input?.files),
    "",
    "## 未决问题",
    list(input?.open),
    "",
    "## 备注",
    String(input?.notes || "（无）"),
    "",
    "## 新会话开场",
    handoffFooter(options),
    "",
  ].join("\n");

  return { stamp, body };
}

function handoffTool(options = {}) {
  const handoffDir = resolveHandoffDir(options);
  const footer = handoffFooter(options);
  return {
    name: "handoff",
    description:
      "生成一份紧凑的交接文档并落盘，用于 55–60% 上下文时开新会话；" +
      "比原地焚化便宜一个数量级，且能重置质量。只写 markdown，不改生产文件。",
    input: {
      type: "object",
      properties: {
        next: { type: "string", description: "下一步要做什么" },
        decisions: { type: "array", items: { type: "string" } },
        files: { type: "array", items: { type: "string" } },
        open: { type: "array", items: { type: "string" } },
        notes: { type: "string" },
        write: { type: "boolean", description: "是否落盘（默认 true）" },
      },
      required: ["next"],
      additionalProperties: false,
    },
    options: { codemode: false },
    async execute(input, toolCtx) {
      const { stamp, body } = buildHandoff(input, { footer });
      if (input?.write === false) {
        return { content: body, metadata: { written: false } };
      }
      await fs.mkdir(handoffDir, { recursive: true });
      const file = path.join(
        handoffDir,
        `handoff-${stamp}-${slugify(input?.next)}.md`,
      );
      await fs.writeFile(file, body, { encoding: "utf8", mode: 0o600 });

      let metrics = false;
      if (toolCtx?.sessionID) {
        try {
          await appendMetrics(toolCtx.sessionID);
          metrics = true;
        } catch {
          // 指标采集失败不影响交接
        }
      }

      return {
        content: `已写入：${file}\n\n${body}`,
        metadata: { path: file, written: true, metrics },
      };
    },
  };
}

function miscTool(root) {
  return {
    name: "misc",
    description:
      "用便宜官方模型做杂活：筛选大段工具输出/日志/文档、分类、提取要点，只把短结论传回主模型。" +
      "mode=filter 单次生成（最省）；mode=agent 只读文件循环（最多 3 轮，不跑 shell、不改文件）。" +
      "模型默认 混元 Hy4 Flash → MiMo V2.6 Flash → Qwen3.8 Flash；" +
      "不适合精确编辑、写文件或需要逐字保留原文的任务。",
    input: {
      type: "object",
      properties: {
        task: { type: "string", description: "要筛选/回答的具体问题" },
        mode: {
          type: "string",
          enum: ["filter", "agent"],
          description: "filter=单次筛选；agent=只读文件循环",
        },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "要读取的文件/目录（相对会话目录或绝对路径）",
        },
        material: {
          type: "string",
          description: "直接提供的材料；与 paths 二选一或同时使用",
        },
        max_lines: { type: "integer", minimum: 1, maximum: 80 },
        max_input_chars: { type: "integer", minimum: 1000, maximum: 120000 },
        model: {
          type: "string",
          description:
            "auto（默认 hy4→mimo→qwen）| hy4 | mimo | qwen | provider/model（自定义）",
        },
        timeout_sec: { type: "integer", minimum: 5, maximum: 300 },
        rounds: {
          type: "integer",
          minimum: 1,
          maximum: 3,
          description: "agent 模式最多读几轮（默认 3）",
        },
      },
      required: ["task"],
      additionalProperties: false,
    },
    options: { codemode: false },
    async execute(input) {
      const task = String(input?.task || "").trim();
      if (!task) throw new Error("task 不能为空");

      const config = await loadConfig();
      const mode = input?.mode === "agent" ? "agent" : "filter";
      const maxLines = clampInt(input?.max_lines, 1, 80, 20);
      const maxChars = clampInt(input?.max_input_chars, 1000, 120000, 24000);
      const timeoutSec = clampInt(input?.timeout_sec, 5, 300, 60);

      const gathered = await gatherMaterial(root, input?.paths, maxChars);
      const provided =
        typeof input?.material === "string" ? input.material.trim() : "";
      let combined = [gathered.material, provided].filter(Boolean).join("\n\n");
      if (combined) assertNoSecrets(combined);

      const metadata = {
        mode,
        files: gathered.fileCount,
        chars: gathered.chars + provided.length,
      };

      if (mode === "agent") {
        const result = await runReadAgent(config, root, {
          task,
          material: combined,
          maxLines,
          requestedModel: input?.model,
          maxChars,
          timeoutSec,
          rounds: input?.rounds,
        });
        return {
          content: result.text || "(agent 返回空)",
          metadata: {
            ...metadata,
            mode: "agent",
            provider: result.provider,
            model: result.model,
            rounds: result.rounds,
            usage: result.usage,
          },
        };
      }

      const prompt = buildFilterPrompt(task, combined, maxLines);
      const result = await callWithFallback(config, input?.model, prompt, {
        timeoutSec,
      });
      return {
        content: capLines(result.text, maxLines),
        metadata: {
          ...metadata,
          mode: "filter",
          provider: result.provider,
          model: result.model,
          usage: result.usage,
        },
      };
    },
  };
}

const DEFAULT_IGNORE = [
  ".git", "node_modules", "__pycache__", ".next", "dist", "build", "backups", "*.pyc",
  ".ds-saver", ".handoff", ".rag-sanitized", "07-历史截图",
];
const TREE_CHAR_LIMIT = 30000;
const RAG_MAX_FILES = 5000;
const RAG_MAX_FILE_BYTES = 512 * 1024;
const RAG_MAX_HITS = 2000;

function globToRegExp(pattern) {
  const src = String(pattern || "").replaceAll("\\", "/");
  let out = "";
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "*" && src[i + 1] === "*" && src[i + 2] === "/") {
      out += "(?:.*/)?";
      i += 2;
    } else if (ch === "*" && src[i + 1] === "*") {
      out += ".*";
      i += 1;
    } else if (ch === "*") {
      out += "[^/]*";
    } else if (ch === "?") {
      out += "[^/]";
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${out}$`, "i");
}

function shouldIgnore(name, rel, patterns) {
  return patterns.some((pattern) => {
    const p = String(pattern || "").replaceAll("\\", "/").trim();
    if (!p) return false;
    if (!/[/*?]/.test(p)) return name === p;
    return globToRegExp(p).test(p.includes("/") ? rel : name);
  });
}

function resolveToolPath(root, rawPath) {
  const raw = typeof rawPath === "string" ? rawPath.trim() : "";
  const target = raw || ".";
  if (target.includes("\u0000")) throw new Error("路径非法");
  const abs = path.isAbsolute(target)
    ? path.resolve(target)
    : path.resolve(root, target);
  assertSafePath(abs);
  if (!path.isAbsolute(target)) {
    const rel = path.relative(path.resolve(root), abs);
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`拒绝越界路径：${rawPath}`);
    }
  }
  return abs;
}

async function buildTree(absRoot, opts) {
  const stat = await fs.stat(absRoot);
  if (!stat.isDirectory()) throw new Error(`不是目录：${absRoot}`);

  const ignore = [...DEFAULT_IGNORE, ...opts.ignore];
  const lines = [`${absRoot}/`];
  let chars = lines[0].length + 1;
  let entries = 0;
  let truncated = false;

  async function visit(dir, level, prefix) {
    if (truncated) return;
    let dirents;
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      lines.push(`${prefix}... [无法读取]`);
      return;
    }
    dirents.sort((a, b) =>
      a.isDirectory() === b.isDirectory()
        ? a.name.localeCompare(b.name)
        : a.isDirectory()
          ? -1
          : 1,
    );

    for (let i = 0; i < dirents.length; i += 1) {
      if (truncated) return;
      const entry = dirents[i];
      const full = path.join(dir, entry.name);
      const rel = path.relative(absRoot, full).replaceAll("\\", "/");
      if (SECRET_PATH.test(full.replaceAll("\\", "/"))) continue;
      if (entry.isSymbolicLink()) continue;
      if (shouldIgnore(entry.name, rel, ignore)) continue;

      if (entries >= opts.maxEntries) {
        truncated = true;
        return;
      }
      entries += 1;

      const branch = i === dirents.length - 1 ? "└─ " : "├─ ";
      const line = `${prefix}${branch}${entry.name}${entry.isDirectory() ? "/" : ""}`;
      if (chars + line.length + 1 > TREE_CHAR_LIMIT) {
        truncated = true;
        return;
      }
      lines.push(line);
      chars += line.length + 1;

      if (entry.isDirectory() && level < opts.depth) {
        const nextPrefix = `${prefix}${i === dirents.length - 1 ? "   " : "│  "}`;
        await visit(full, level + 1, nextPrefix);
      }
    }
  }

  await visit(absRoot, 1, "");
  if (truncated) {
    lines.push(
      `... [已截断：maxEntries=${opts.maxEntries} / ${TREE_CHAR_LIMIT} 字符上限]`,
    );
  }
  return { text: lines.join("\n"), entries, truncated };
}

function treeTool(root) {
  return {
    name: "tree",
    description:
      "只读输出目录树（紧凑缩进）。默认忽略 .git/node_modules/__pycache__/.next/dist/build/backups/*.pyc；" +
      "拒绝 03-密钥、.env*、auth.json、私钥等敏感路径；结果超过上限会标注截断。",
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "目录，默认 cwd；相对路径不得越出 cwd" },
        depth: { type: "integer", minimum: 1, maximum: 8, description: "默认 3，上限 8" },
        maxEntries: {
          type: "integer",
          minimum: 1,
          maximum: 2000,
          description: "默认 400，上限 2000",
        },
        ignore: { type: "array", items: { type: "string" } },
      },
      additionalProperties: false,
    },
    options: { codemode: false },
    async execute(input) {
      const target = resolveToolPath(root, input?.path);
      const depth = clampInt(input?.depth, 1, 8, 3);
      const maxEntries = clampInt(input?.maxEntries, 1, 2000, 400);
      const ignore = Array.isArray(input?.ignore)
        ? input.ignore
            .filter((x) => typeof x === "string" && x.trim())
            .map((x) => x.trim())
        : [];
      const { text, entries, truncated } = await buildTree(target, {
        depth,
        maxEntries,
        ignore,
      });
      return {
        content: text,
        metadata: { root: target, depth, maxEntries, entries, truncated },
      };
    },
  };
}

async function collectRagFiles(dir, root, files, includeRe, budget) {
  if (files.length >= budget) return;
  let dirents;
  try {
    dirents = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  dirents.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of dirents) {
    if (files.length >= budget) return;
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).replaceAll("\\", "/");
    if (SECRET_PATH.test(full.replaceAll("\\", "/"))) continue;
    if (entry.isSymbolicLink()) continue;

    if (entry.isDirectory()) {
      if (shouldIgnore(entry.name, rel, DEFAULT_IGNORE)) continue;
      await collectRagFiles(full, root, files, includeRe, budget);
    } else if (entry.isFile()) {
      if (
        includeRe &&
        !includeRe.test(rel) &&
        !includeRe.test(entry.name)
      ) continue;
      if (!TEXT_EXT.has(path.extname(entry.name).toLowerCase())) continue;
      files.push(full);
    }
  }
}

function tokenizeQuery(query) {
  const q = String(query || "").trim().toLowerCase();
  const tokens = q.split(/[\s,;|/]+/).filter(Boolean);
  return [...new Set(tokens.length ? tokens : [q])].slice(0, 8);
}

async function ragSearch(root, query, topK, include) {
  const tokens = tokenizeQuery(query);
  if (!tokens.length) throw new Error("query 不能为空");
  const includeRe = include ? globToRegExp(include) : null;

  const stat = await fs.stat(root);
  const files = [];
  if (stat.isDirectory()) {
    await collectRagFiles(root, root, files, includeRe, RAG_MAX_FILES);
  } else if (stat.isFile()) {
    const rel = path.basename(root);
    if (!includeRe || includeRe.test(rel)) files.push(root);
  } else {
    throw new Error(`不是文件或目录：${root}`);
  }

  const hits = [];
  let total = 0;
  let scanned = 0;

  for (const file of files) {
    let fileStat;
    try {
      fileStat = await fs.stat(file);
    } catch {
      continue;
    }
    if (!fileStat.isFile() || fileStat.size > RAG_MAX_FILE_BYTES) continue;

    let raw;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch {
      continue;
    }
    if (raw.includes("\u0000")) continue;
    scanned += 1;

    const rel =
      path.relative(root, file).replaceAll("\\", "/") || path.basename(file);
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lower = lines[i].toLowerCase();
      let score = 0;
      for (const token of tokens) {
        if (lower.includes(token)) score += 1;
      }
      if (!score) continue;
      if (score === tokens.length) score += 1;
      total += 1;
      if (hits.length >= RAG_MAX_HITS) continue;
      const excerpt = lines[i].trim().replace(/\s+/g, " ").slice(0, 200);
      hits.push({ file: rel, line: i + 1, score, excerpt, abs: file });
    }
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
  const picked = hits.slice(0, topK);
  return {
    text: picked.length
      ? picked.map((h) => `${h.file}:${h.line}: ${h.excerpt}`).join("\n")
      : "(无命中)",
    picked,
    total,
    scanned,
    files: files.length,
    truncated: total > picked.length,
  };
}

const RAG_FILTER_MAX_CANDIDATES = 12;
const RAG_FILTER_CONTEXT_CHARS = 800;

const oneLine = (value) =>
  String(value ?? "").replace(/\s+/g, " ").trim();

async function readRagCandidate(absFile, line, maxChars) {
  const raw = await fs.readFile(absFile, "utf8");
  const lines = raw.split(/\r?\n/);
  const start = Math.max(0, line - 3);
  const end = Math.min(lines.length, line + 2);
  const parts = [];
  let used = 0;
  for (let i = start; i < end; i += 1) {
    const piece = `${i + 1}: ${lines[i]}`;
    if (used + piece.length + 1 > maxChars) {
      parts.push(`${i + 1}: ... [上下文已截断]`);
      break;
    }
    parts.push(piece);
    used += piece.length + 1;
  }
  return parts.join("\n");
}

async function gatherRagCandidates(root, hits, maxCandidates) {
  const out = [];
  for (const hit of hits.slice(0, maxCandidates)) {
    const abs = hit.abs || path.resolve(root, hit.file);
    assertSafePath(abs);
    let context = `${hit.line}: ${hit.excerpt}`;
    try {
      context =
        (await readRagCandidate(abs, hit.line, RAG_FILTER_CONTEXT_CHARS)) ||
        context;
    } catch {
      // 读取失败时退回单行摘要，继续筛选
    }
    out.push({ path: hit.file, line: hit.line, context });
  }
  return out;
}

function buildRagFilterPrompt(query, candidates, maxPicks) {
  const blocks = candidates.map(
    (c) => `--- ${c.path}:${c.line} ---\n${c.context}`,
  );
  return [
    "你是检索结果的筛选器：只判断哪些候选真正支持回答 query，不做推理扩展。",
    `query：${query}`,
    "",
    "规则：",
    `1. 最多选 ${maxPicks} 条，宁少勿多；不确定时保留路径而不是正文。`,
    "2. 只能从给出的候选中选，不得编造路径或行号。",
    "3. 每条必须能回答：它支持哪个结论；说不出就删掉。",
    "4. 只输出 JSON 数组，不要解释、不要 Markdown 代码块。",
    '5. 元素格式：{"path":"相对路径","line":行号,"summary":"一句话摘要","reason":"为什么选它，支持哪个结论"}',
    "",
    "候选：",
    blocks.join("\n\n") || "(无候选)",
  ].join("\n");
}

function parseRagFilterSelection(text) {
  const raw = String(text || "");
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start === -1 || end <= start) throw new Error("模型未返回 JSON 数组");
  const arr = JSON.parse(raw.slice(start, end + 1));
  if (!Array.isArray(arr)) throw new Error("模型返回不是 JSON 数组");
  return arr;
}

function normalizeCandidatePath(rawPath, root) {
  let s = String(rawPath || "").trim().replaceAll("\\", "/");
  if (s.startsWith("./")) s = s.slice(2);
  if (path.isAbsolute(s)) {
    assertSafePath(s);
    const rel = path.relative(root, s).replaceAll("\\", "/");
    if (rel && rel !== ".." && !rel.startsWith("../")) s = rel;
  } else {
    // 容错：模型可能带上检索根目录名
    const base = path.basename(String(root || "").replaceAll("\\", "/"));
    if (base && s.startsWith(`${base}/`)) s = s.slice(base.length + 1);
  }
  return s;
}

async function filterRagResult(config, root, query, hits, opts = {}) {
  const maxPicks = clampInt(opts.filterTopK, 1, 8, 5);
  const candidates = await gatherRagCandidates(
    root,
    Array.isArray(hits) ? hits : [],
    RAG_FILTER_MAX_CANDIDATES,
  );
  if (!candidates.length) throw new Error("没有候选可筛选");

  const known = new Set(
    candidates.map((c) => `${normalizeCandidatePath(c.path, root)}:${c.line}`),
  );
  const prompt = buildRagFilterPrompt(query, candidates, maxPicks);
  assertNoSecrets(prompt);

  const result = await callWithFallback(config, opts.model, prompt, {
    timeoutSec: config.timeoutSec,
  });
  const arr = parseRagFilterSelection(result.text);

  const picked = [];
  const seen = new Set();
  for (const item of arr) {
    if (picked.length >= maxPicks) break;
    const rel = normalizeCandidatePath(item?.path, root);
    const line = clampInt(item?.line, 1, Number.MAX_SAFE_INTEGER, 0);
    const key = `${rel}:${line}`;
    if (!line || !known.has(key) || seen.has(key)) continue;
    seen.add(key);
    picked.push({
      path: rel,
      line,
      summary: oneLine(item?.summary).slice(0, 120) || "(无摘要)",
      reason: oneLine(item?.reason).slice(0, 160) || "(未说明理由)",
    });
  }
  if (!picked.length) throw new Error("模型筛选结果为空或不在候选内");

  const lines = picked.map(
    (p) => `${p.path}:${p.line} — ${p.summary}（${p.reason}）`,
  );
  lines.push("", `picked ${picked.length} / candidates ${candidates.length}`);

  return {
    text: lines.join("\n"),
    picked: picked.length,
    candidates: candidates.length,
    provider: result.provider,
    model: result.model,
  };
}

function splitCommand(cmd) {
  const parts = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(cmd))) parts.push(match[1] ?? match[2] ?? match[3]);
  return parts;
}

async function runRagCommand(cmd, query) {
  const parts = splitCommand(cmd);
  if (!parts.length) throw new Error("DS_SAVER_RAG_CMD 为空");
  const { stdout } = await execFileAsync(parts[0], [...parts.slice(1), query], {
    timeout: 20000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return String(stdout || "").trim();
}


// ---------------------------------------------------------------------------
// 本地 RAG 索引（BM25，纯 Node、无外部服务）
// ---------------------------------------------------------------------------

const RAG_INDEX_VERSION = 1;
const RAG_INDEX_MAX_TERMS_PER_DOC = 3000;

function resolveRagIndexDir(root, options = {}) {
  const explicit = options.indexDir || activeOptions.indexDir || envFirst("INDEX_DIR");
  return explicit
    ? path.resolve(explicit)
    : path.join(path.resolve(root), ".ds-saver", "index");
}

function ragIndexFile(root, options = {}) {
  return path.join(resolveRagIndexDir(root, options), "rag-index.json");
}

/** 把文本切成适合 BM25 的 token：英文标识符 + 中文单字/双字。 */
function tokenizeIndexText(text) {
  const lower = String(text || "").toLowerCase();
  const tokens = [];
  const re = /[a-z0-9_]+|[\u3400-\u9fff]+/g;
  let match;
  while ((match = re.exec(lower))) {
    const part = match[0];
    if (/^[a-z0-9_]+$/.test(part)) {
      if (part.length >= 2) tokens.push(part);
    } else {
      for (let i = 0; i < part.length; i += 1) tokens.push(part[i]);
      for (let i = 0; i < part.length - 1; i += 1) tokens.push(part.slice(i, i + 2));
    }
  }
  return tokens;
}

function ragIndexQueryTokens(query) {
  const tokens = [...tokenizeIndexText(query), ...tokenizeQuery(query)];
  return [...new Set(tokens.filter(Boolean))].slice(0, 64);
}

async function readRagIndex(root, options = {}) {
  const file = ragIndexFile(root, options);
  try {
    const json = JSON.parse(await fs.readFile(file, "utf8"));
    if (!json || json.version !== RAG_INDEX_VERSION || !Array.isArray(json.docs)) {
      return null;
    }
    return { ...json, path: file };
  } catch {
    return null;
  }
}

async function writeRagIndex(root, index, options = {}) {
  const file = ragIndexFile(root, options);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(index), { encoding: "utf8", mode: 0o600 });
  await fs.rename(tmp, file);
  await fs.chmod(file, 0o600).catch(() => {});
  return file;
}

async function collectIndexFiles(root) {
  const files = [];
  await collectRagFiles(root, root, files, null, RAG_MAX_FILES);
  return files;
}

async function buildRagIndex(root, options = {}) {
  const absRoot = path.resolve(root);
  const stat = await fs.stat(absRoot);
  if (!stat.isDirectory()) throw new Error(`不是目录：${absRoot}`);

  const files = await collectIndexFiles(absRoot);
  const docs = [];
  let indexedBytes = 0;
  let skipped = 0;
  let totalTokens = 0;

  for (const file of files) {
    let fileStat;
    try {
      fileStat = await fs.stat(file);
    } catch {
      skipped += 1;
      continue;
    }
    if (!fileStat.isFile() || fileStat.size > RAG_MAX_FILE_BYTES) {
      skipped += 1;
      continue;
    }
    let raw;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch {
      skipped += 1;
      continue;
    }
    if (raw.includes("\u0000")) {
      skipped += 1;
      continue;
    }

    const tokens = tokenizeIndexText(raw);
    const freq = new Map();
    for (const token of tokens) freq.set(token, (freq.get(token) || 0) + 1);
    const terms = [...freq.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, RAG_INDEX_MAX_TERMS_PER_DOC);
    docs.push({
      path: path.relative(absRoot, file).replaceAll("\\", "/"),
      size: fileStat.size,
      mtimeMs: Math.round(fileStat.mtimeMs),
      lines: raw.split(/\r?\n/).length,
      length: tokens.length,
      terms: Object.fromEntries(terms),
    });
    indexedBytes += fileStat.size;
    totalTokens += tokens.length;
  }

  const now = new Date().toISOString();
  const index = {
    version: RAG_INDEX_VERSION,
    root: absRoot,
    createdAt: now,
    updatedAt: now,
    fileCount: docs.length,
    bytes: indexedBytes,
    tokens: totalTokens,
    skipped,
    docs,
  };
  const file = await writeRagIndex(absRoot, index, options);
  const summary = {
    version: RAG_INDEX_VERSION,
    root: absRoot,
    updatedAt: now,
    fileCount: docs.length,
    bytes: indexedBytes,
    tokens: totalTokens,
    skipped,
    sizeBytes: (await fs.stat(file)).size,
    files: docs.slice(0, 200).map((doc) => ({
      path: doc.path,
      size: doc.size,
      lines: doc.lines,
    })),
  };
  const summaryFile = path.join(path.dirname(file), "rag-index-summary.json");
  await fs.writeFile(summaryFile, JSON.stringify(summary), {
    encoding: "utf8",
    mode: 0o600,
  });
  await fs.chmod(summaryFile, 0o600).catch(() => {});
  return { ...index, path: file, summaryPath: summaryFile };
}

async function checkRagIndexFresh(root, index) {
  const absRoot = path.resolve(root);
  if (!index || index.root !== absRoot) return false;
  const files = await collectIndexFiles(absRoot);
  const known = new Map(index.docs.map((doc) => [doc.path, doc]));
  let eligible = 0;
  const seen = new Set();
  for (const file of files) {
    const rel = path.relative(absRoot, file).replaceAll("\\", "/");
    let stat;
    try {
      stat = await fs.stat(file);
    } catch {
      continue;
    }
    // 与 buildRagIndex 保持一致：超过大小上限的文件不会进入索引
    if (!stat.isFile() || stat.size > RAG_MAX_FILE_BYTES) continue;
    const doc = known.get(rel);
    if (!doc) {
      // 新出现的候选文件：若为二进制（含 NUL）则 build 也会跳过
      try {
        const raw = await fs.readFile(file, "utf8");
        if (raw.includes("\u0000")) continue;
      } catch {
        continue;
      }
      return false;
    }
    if (Math.round(stat.mtimeMs) !== doc.mtimeMs || stat.size !== doc.size) {
      return false;
    }
    eligible += 1;
    seen.add(rel);
  }
  // 指数中的文件必须仍然存在且仍符合索引条件（排除删除、变大后跨过上限等情况）
  if (eligible !== index.docs.length) return false;
  for (const doc of index.docs) {
    if (!seen.has(doc.path)) return false;
  }
  return true;
}

function includeMatches(includeRe, rel, name) {
  return !includeRe || includeRe.test(rel) || includeRe.test(name);
}

async function searchRagIndex(root, query, topK, include, options = {}) {
  const absRoot = path.resolve(root);
  const index = options.index || (await readRagIndex(absRoot, options));
  if (!index || index.root !== absRoot) return null;
  if (!options.skipFreshCheck && !(await checkRagIndexFresh(absRoot, index))) {
    return null;
  }

  const tokens = ragIndexQueryTokens(query);
  if (!tokens.length) throw new Error("query 不能为空");
  const includeRe = include ? globToRegExp(include) : null;
  const docs = index.docs.filter((doc) =>
    includeMatches(includeRe, doc.path, path.basename(doc.path)),
  );
  if (!docs.length) {
    return {
      text: "(无命中)",
      picked: [],
      total: 0,
      scanned: index.fileCount,
      files: index.fileCount,
      truncated: false,
      indexUpdatedAt: index.updatedAt,
    };
  }

  const N = docs.length;
  const avgLen =
    docs.reduce((sum, doc) => sum + Math.max(1, doc.length || 1), 0) / N;
  const df = new Map();
  for (const doc of docs) {
    for (const token of tokens) {
      if (Object.hasOwn(doc.terms, token)) df.set(token, (df.get(token) || 0) + 1);
    }
  }
  const idf = (token) => {
    const n = df.get(token) || 0;
    return Math.log(1 + (N - n + 0.5) / (n + 0.5));
  };
  const k1 = 1.5;
  const b = 0.75;

  const ranked = [];
  for (const doc of docs) {
    let score = 0;
    let matched = 0;
    const len = Math.max(1, doc.length || 1);
    for (const token of tokens) {
      const tf = doc.terms[token] || 0;
      if (!tf) continue;
      matched += 1;
      score += idf(token) * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / avgLen)));
    }
    if (score > 0) ranked.push({ doc, score, matched });
  }
  ranked.sort((a, b2) => b2.score - a.score || a.doc.path.localeCompare(b2.doc.path));

  const hits = [];
  let total = 0;
  const lowerTokens = tokens.map((t) => t.toLowerCase());
  for (let rank = 0; rank < ranked.length; rank += 1) {
    if (rank >= Math.max(topK * 3, 24)) break;
    const item = ranked[rank];
    const abs = path.resolve(absRoot, item.doc.path);
    let raw;
    try {
      assertSafePath(abs);
      raw = await fs.readFile(abs, "utf8");
    } catch {
      continue;
    }
    const lines = raw.split(/\r?\n/);
    const lineHits = [];
    for (let i = 0; i < lines.length; i += 1) {
      const lower = lines[i].toLowerCase();
      let lineScore = 0;
      for (const token of lowerTokens) {
        if (lower.includes(token)) lineScore += 1;
      }
      if (!lineScore) continue;
      total += 1;
      lineHits.push({
        file: item.doc.path,
        line: i + 1,
        score: lineScore,
        excerpt: lines[i].trim().replace(/\s+/g, " ").slice(0, 200),
        abs,
        fileRank: rank,
      });
    }
    lineHits.sort((a, b2) => b2.score - a.score || a.line - b2.line);
    hits.push(...lineHits.slice(0, 3));
  }

  hits.sort(
    (a, b2) =>
      a.fileRank - b.fileRank || b2.score - a.score || a.line - b2.line,
  );
  const picked = hits.slice(0, topK).map(({ fileRank, ...hit }) => hit);
  return {
    text: picked.length
      ? picked.map((h) => `${h.file}:${h.line}: ${h.excerpt}`).join("\n")
      : "(无命中)",
    picked,
    total,
    scanned: index.fileCount,
    files: index.fileCount,
    truncated: total > picked.length,
    indexUpdatedAt: index.updatedAt,
  };
}

async function ragIndexStatus(root, options = {}) {
  const absRoot = path.resolve(root);
  const file = ragIndexFile(absRoot, options);
  if (!options.checkFresh) {
    try {
      const summaryFile = path.join(path.dirname(file), "rag-index-summary.json");
      const summary = JSON.parse(await fs.readFile(summaryFile, "utf8"));
      const exists = await fs.stat(file).then((stat) => stat.isFile()).catch(() => false);
      if (
        exists &&
        summary &&
        summary.version === RAG_INDEX_VERSION &&
        summary.root === absRoot &&
        Array.isArray(summary.files)
      ) {
        return {
          ...summary,
          exists: true,
          path: file,
          summaryPath: summaryFile,
          stale: null,
        };
      }
    } catch {
      // 没有摘要时回退读取完整索引
    }
  }
  const index = await readRagIndex(absRoot, options);
  if (!index) {
    return {
      exists: false,
      root: absRoot,
      path: file,
      stale: false,
      fileCount: 0,
      bytes: 0,
      tokens: 0,
      skipped: 0,
      sizeBytes: 0,
      updatedAt: null,
      files: [],
    };
  }
  let sizeBytes = 0;
  try {
    sizeBytes = (await fs.stat(file)).size;
  } catch {
    sizeBytes = 0;
  }
  const stale = options.checkFresh
    ? !(await checkRagIndexFresh(absRoot, index))
    : null;
  return {
    exists: true,
    root: index.root,
    path: file,
    stale,
    version: index.version,
    fileCount: index.fileCount,
    bytes: index.bytes,
    tokens: index.tokens,
    skipped: index.skipped,
    sizeBytes,
    updatedAt: index.updatedAt,
    files: index.docs.slice(0, 200).map((doc) => ({
      path: doc.path,
      size: doc.size,
      lines: doc.lines,
    })),
  };
}

async function ensureRagIndex(root, options = {}) {
  const absRoot = path.resolve(root);
  const existing = await readRagIndex(absRoot, options);
  if (existing && (await checkRagIndexFresh(absRoot, existing))) {
    return { index: existing, rebuilt: false };
  }
  return { index: await buildRagIndex(absRoot, options), rebuilt: true };
}

/** 文件结构：Markdown 标题 + 常见语言定义行。 */
async function buildFileSkeleton(root, rawPath) {
  const file = resolveToolPath(root, rawPath);
  assertSafePath(file);
  const stat = await fs.stat(file);
  if (!stat.isFile()) throw new Error(`不是文件：${file}`);
  const raw = await fs.readFile(file, "utf8");
  const lines = raw.split(/\r?\n/);
  const entries = [];
  const markdownHeading = /^\s{0,3}#{1,6}\s+(.+)$/;
  const definition =
    /^\s*(?:export\s+)?(?:default\s+)?(?:pub\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|struct|trait|impl|def|func|fn)\s+([A-Za-z_$][\w$]*)/;
  const constArrow =
    /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function\b)/;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const heading = line.match(markdownHeading);
    const def = line.match(definition) || line.match(constArrow);
    if (!heading && !def) continue;
    const label = heading
      ? `# ${heading[1].trim()}`
      : `${def[1]}`;
    entries.push(`${i + 1}: ${label}    | ${line.trim().slice(0, 160)}`);
    if (entries.length >= 400) break;
  }
  return {
    text: entries.length
      ? entries.join("\n")
      : "(未找到标题或定义；请直接读取文件)",
    lineCount: lines.length,
    entries: entries.length,
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 精确符号引用（带单词边界；中文等非 ASCII 符号退化为 includes）。 */
async function findSymbolUsages(root, symbol, topK = 20, include = "") {
  const token = String(symbol || "").trim();
  if (!token) throw new Error("symbol 不能为空");
  const absRoot = path.resolve(root);
  const includeRe = include ? globToRegExp(include) : null;
  const isWord = /^[A-Za-z_$][\w$]*$/.test(token);
  const re = isWord
    ? new RegExp(`\\b${escapeRegExp(token)}\\b`)
    : null;

  const stat = await fs.stat(absRoot);
  const files = [];
  if (stat.isDirectory()) {
    await collectRagFiles(absRoot, absRoot, files, includeRe, RAG_MAX_FILES);
  } else {
    files.push(absRoot);
  }

  const hits = [];
  let total = 0;
  let scanned = 0;
  for (const file of files) {
    let fileStat;
    try {
      fileStat = await fs.stat(file);
    } catch {
      continue;
    }
    if (!fileStat.isFile() || fileStat.size > RAG_MAX_FILE_BYTES) continue;
    let raw;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch {
      continue;
    }
    if (raw.includes("\u0000")) continue;
    scanned += 1;
    const rel = path.relative(absRoot, file).replaceAll("\\", "/") || path.basename(file);
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (re ? !re.test(line) : !line.includes(token)) continue;
      total += 1;
      if (hits.length >= Math.max(200, topK * 5)) continue;
      const isDefinition = /^\s*(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const|let|var|def)\b/.test(line);
      hits.push({
        file: rel,
        line: i + 1,
        kind: isDefinition ? "def" : "ref",
        excerpt: line.trim().replace(/\s+/g, " ").slice(0, 200),
      });
    }
  }
  hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const picked = hits.slice(0, Math.max(1, Math.min(100, topK)));
  return {
    text: picked.length
      ? picked
          .map(
            (h) =>
              `${h.file}:${h.line} [${h.kind}]: ${h.excerpt}`,
          )
          .join("\n")
      : "(无引用)",
    hits: picked,
    total,
    scanned,
    truncated: total > picked.length,
  };
}


function ragTool(root, options = {}) {
  return {
    name: "rag",
    description:
      "本地检索：优先执行 DS_SAVER_RAG_CMD（query 作为最后一个参数）；否则使用本地 BM25 索引（存在且未过期时），" +
      "没有索引或显式 engine=scan 时回退纯 Node 行匹配。只读文本文件（单文件 512KB、最多 5000 个），拒绝敏感路径，" +
      "返回「文件:行号: 摘要」。filter=true 时先用便宜模型把候选筛到 3–5 条再注入；失败自动回退原始命中。" +
      "engine=index 会强制重建并保证使用索引。",
    input: {
      type: "object",
      properties: {
        query: { type: "string", description: "检索词；空格分词，大小写不敏感" },
        path: { type: "string", description: "目录或文件，默认 cwd；相对路径不得越出 cwd" },
        topK: { type: "integer", minimum: 1, maximum: 30, description: "默认 8，上限 30" },
        include: { type: "string", description: "可选 glob，如 *.js 或 src/**/*.ts" },
        engine: {
          type: "string",
          enum: ["auto", "scan", "index"],
          description: "auto（默认，有新鲜索引就用索引）| scan（强制行匹配）| index（强制重建并使用索引）",
        },
        filter: {
          type: "boolean",
          description: "true 时先让便宜模型筛候选再注入（默认 false）",
        },
        filter_topK: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          description: "筛选后最终注入条数，默认 5",
        },
        model: {
          type: "string",
          description:
            "筛选用的模型：auto | hy4 | mimo | qwen | provider/model（可选）",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    async execute(input) {
      const query = String(input?.query || "").trim();
      if (!query) throw new Error("query 不能为空");
      const target = resolveToolPath(root, input?.path);
      const topK = clampInt(input?.topK, 1, 30, 8);
      const include =
        typeof input?.include === "string" && input.include.trim()
          ? input.include.trim()
          : "";
      const engineInput =
        input?.engine === "index" || input?.engine === "scan"
          ? input.engine
          : "auto";
      const filter = input?.filter === true;
      const filterTopK = clampInt(input?.filter_topK, 1, 8, 5);
      // filter 需要结构化的路径/行号候选，因此强制走内置检索
      const ragCmd = filter ? "" : envFirst("RAG_CMD");

      if (ragCmd) {
        try {
          const text = await runRagCommand(ragCmd, query);
          return {
            content: text || "(rag 命令无输出)",
            metadata: {
              engine: "command",
              query,
              root: target,
              topK,
              include: include || null,
            },
          };
        } catch {
          // 命令失败时回退内置检索
        }
      }

      let targetIsDir = false;
      try {
        targetIsDir = (await fs.stat(target)).isDirectory();
      } catch {
        targetIsDir = false;
      }

      let result = null;
      let engineUsed = "builtin";
      if (targetIsDir && engineInput !== "scan") {
        try {
          if (engineInput === "index") {
            const ensured = await ensureRagIndex(target, options);
            result = await searchRagIndex(target, query, topK, include, {
              ...options,
              index: ensured.index,
              skipFreshCheck: true,
            });
            engineUsed = "index";
          } else {
            const index = await readRagIndex(target, options);
            if (index && (await checkRagIndexFresh(target, index))) {
              result = await searchRagIndex(target, query, topK, include, {
                ...options,
                index,
                skipFreshCheck: true,
              });
              engineUsed = "index";
            }
          }
        } catch {
          if (engineInput === "index") throw new Error("RAG 索引构建或检索失败");
          result = null;
        }
      }

      if (!result) {
        result = await ragSearch(target, query, topK, include);
        engineUsed = "builtin";
      }

      const metadata = {
        engine: engineUsed,
        query,
        root: target,
        topK,
        include: include || null,
        hits: result.total,
        scanned: result.scanned,
        files: result.files,
        truncated: result.truncated,
        ...(result.indexUpdatedAt ? { index_updated_at: result.indexUpdatedAt } : {}),
      };

      if (!filter) return { content: result.text, metadata };

      try {
        const config = await loadConfig();
        const filtered = await filterRagResult(config, target, query, result.picked, {
          filterTopK,
          model: input?.model,
        });
        return {
          content: filtered.text,
          metadata: {
            ...metadata,
            engine: "rag+filter",
            retrieval: engineUsed,
            picked: filtered.picked,
            candidates: filtered.candidates,
            provider: filtered.provider,
            model: filtered.model,
          },
        };
      } catch (err) {
        return {
          content: result.text,
          metadata: {
            ...metadata,
            filter_fallback: true,
            filter_error: oneLine(err?.message || err).slice(0, 200),
          },
        };
      }
    },
  };
}


export const core = {
  loadConfig,
  gatherMaterial,
  callWithFallback,
  buildTree,
  ragSearch,
  searchRagIndex,
  readRagIndex,
  buildRagIndex,
  checkRagIndexFresh,
  ensureRagIndex,
  ragIndexStatus,
  resolveRagIndexDir,
  ragIndexFile,
  buildFileSkeleton,
  findSymbolUsages,
  resolveToolPath,
  isSensitiveText,
  miscTool,
  treeTool,
  ragTool,
  handoffTool,
  buildHandoff,
  resolveConfigPath,
  resolveHandoffDir,
  resolveDataDir,
};

/**
 * 安装 DSH 端覆盖项并返回绑定好的纯逻辑入口。
 * 平台路径由调用方注入；后续不通过 npm 依赖互相拉包。
 */
export function createCore(options = {}) {
  activeOptions = { ...activeOptions, ...options };
  configCache = null;

  const boundOptions = (extra = {}) => ({ ...activeOptions, ...extra });
  return {
    ...core,
    options: () => ({ ...activeOptions }),
    configPath: () => resolveConfigPath(),
    dataDir: () => resolveDataDir(),
    handoffDir: (extra = {}) => resolveHandoffDir(boundOptions(extra)),
    ragTool: (root, extra = {}) => ragTool(root, boundOptions(extra)),
    handoffTool: (extra = {}) => handoffTool(boundOptions(extra)),
    ragIndexStatus: (root, extra = {}) =>
      ragIndexStatus(root, boundOptions(extra)),
    buildRagIndex: (root, extra = {}) =>
      buildRagIndex(root, boundOptions(extra)),
    readRagIndex: (root, extra = {}) =>
      readRagIndex(root, boundOptions(extra)),
    searchRagIndex: (root, query, topK, include, extra = {}) =>
      searchRagIndex(root, query, topK, include, boundOptions(extra)),
    ensureRagIndex: (root, extra = {}) =>
      ensureRagIndex(root, boundOptions(extra)),
    resetConfig: () => {
      configCache = null;
    },
  };
}

export const __test = {
  OFFICIAL,
  DEFAULT_ORDER,
  ALIASES,
  loadConfig,
  resetConfig: () => {
    configCache = null;
  },
  resolveTargets,
  callProvider,
  callWithFallback,
  parseReadRequest,
  gatherMaterial,
  buildFilterPrompt,
  buildAgentPrompt,
  capLines,
  slugify,
  buildHandoff,
  globToRegExp,
  resolveToolPath,
  buildTree,
  ragSearch,
  ragIndexStatus,
  buildRagIndex,
  searchRagIndex,
  checkRagIndexFresh,
  buildFileSkeleton,
  findSymbolUsages,
  tokenizeIndexText,
  ragIndexQueryTokens,
  envFirst,
  get CONFIG_PATH() {
    return resolveConfigPath();
  },
  get WORKSPACE() {
    return resolveWorkspace();
  },
};
