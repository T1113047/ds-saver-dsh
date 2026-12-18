/**
 * ds-saver-dsh artifact 存储。
 *
 * 位置：<workspace>/.ds-saver/artifacts/<id>.txt 与 <id>.json（权限 600）。
 * - id 由本模块生成，read/list/purge 只接受严格 id，失败直接拒绝（防目录穿越）。
 * - 正文只在 .txt 中；.json 只存元数据与（非敏感内容的）短 head。
 * - 敏感内容（core.isSensitiveText）仍允许本地落盘，但必须标记 sensitive，
 *   不写 head；面板/账本不得暴露正文。
 */

import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { estimateTokens } from "./metrics.js";

export const ARTIFACT_ID_RE = /^art_\d{8}-\d{6}-[a-f0-9]{8}$/;
const HEAD_CHARS = 240;
const READ_DEFAULT_LIMIT = 8000;
const READ_MAX_LIMIT = 32000;

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function stamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function isValidArtifactId(id) {
  return typeof id === "string" && ARTIFACT_ID_RE.test(id);
}

export function createArtifactStore(options) {
  const workspace = path.resolve(options.workspace);
  const root = path.join(workspace, ".ds-saver", "artifacts");
  const detectSensitive =
    typeof options.isSensitiveText === "function" ? options.isSensitiveText : () => false;

  function fileFor(id, ext) {
    if (!isValidArtifactId(id)) throw new Error("无效 artifact id");
    const file = path.join(root, `${id}.${ext}`);
    const resolvedRoot = path.resolve(root) + path.sep;
    if (!path.resolve(file).startsWith(resolvedRoot)) {
      throw new Error("artifact 路径越界");
    }
    return file;
  }

  async function save(text, meta = {}) {
    const content = String(text ?? "");
    const now = new Date();
    const id = `art_${stamp(now)}-${crypto.randomBytes(4).toString("hex")}`;
    const sensitive = Boolean(meta.sensitive) || detectSensitive(content);
    const metadata = {
      id,
      ts: now.toISOString(),
      sessionId: typeof meta.sessionId === "string" ? meta.sessionId : "",
      tool: typeof meta.tool === "string" ? meta.tool : "",
      callId: typeof meta.callId === "string" ? meta.callId : "",
      label: typeof meta.label === "string" ? meta.label : "",
      bytes: Buffer.byteLength(content, "utf8"),
      chars: content.length,
      estimatedTokens: estimateTokens(content),
      sensitive,
      source: typeof meta.source === "string" ? meta.source : "",
      head: sensitive ? "" : content.slice(0, HEAD_CHARS),
    };
    await fs.mkdir(root, { recursive: true });
    const textFile = fileFor(id, "txt");
    const metaFile = fileFor(id, "json");
    await fs.writeFile(textFile, content, { encoding: "utf8", mode: 0o600 });
    await fs.chmod(textFile, 0o600).catch(() => {});
    await fs.writeFile(metaFile, JSON.stringify(metadata), {
      encoding: "utf8",
      mode: 0o600,
    });
    await fs.chmod(metaFile, 0o600).catch(() => {});
    return { ...metadata, relativePath: `.ds-saver/artifacts/${id}.txt` };
  }

  async function read(id, options = {}) {
    const textFile = fileFor(id, "txt");
    const metaFile = fileFor(id, "json");
    let content;
    try {
      content = await fs.readFile(textFile, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") throw new Error("artifact 不存在");
      throw error;
    }
    let metadata = null;
    try {
      metadata = JSON.parse(await fs.readFile(metaFile, "utf8"));
    } catch {
      // 元数据丢失时仍可读取正文，但调用方需要知道缺少元数据
    }
    const offset = clampInt(options.offset, 0, Number.MAX_SAFE_INTEGER, 0);
    const limit = clampInt(options.limit, 1, READ_MAX_LIMIT, READ_DEFAULT_LIMIT);
    const text = content.slice(offset, offset + limit);
    const nextOffset = offset + text.length;
    return {
      id,
      offset,
      limit,
      totalChars: content.length,
      text,
      truncated: nextOffset < content.length,
      nextOffset: nextOffset < content.length ? nextOffset : null,
      metadata,
    };
  }

  async function list(options = {}) {
    const limit = clampInt(options.limit, 1, 200, 50);
    const sessionId =
      typeof options.sessionId === "string" && options.sessionId ? options.sessionId : "";
    let entries = [];
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch (error) {
      if (error?.code === "ENOENT") return { artifacts: [], total: 0 };
      throw error;
    }
    const metas = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const id = entry.name.slice(0, -5);
      if (!isValidArtifactId(id)) continue;
      try {
        const meta = JSON.parse(await fs.readFile(path.join(root, entry.name), "utf8"));
        if (!meta || meta.id !== id) continue;
        if (sessionId && meta.sessionId !== sessionId) continue;
        metas.push(meta);
      } catch {
        // 忽略损坏或并发删除的元数据
      }
    }
    metas.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")) || String(b.id).localeCompare(String(a.id)));
    return { artifacts: metas.slice(0, limit), total: metas.length };
  }

  async function purge(options = {}) {
    const maxAgeDays = clampInt(options.maxAgeDays, 0, 3650, 30);
    const limit = clampInt(options.limit, 1, 500, 100);
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    const { artifacts } = await list({ limit: 100000 });
    const removed = [];
    for (const meta of artifacts) {
      if (removed.length >= limit) break;
      const ts = Date.parse(meta.ts);
      if (!Number.isFinite(ts) || ts > cutoff) continue;
      // 再校验一次，只在 artifacts 根目录内删除已知 id 的两个文件
      const textFile = fileFor(meta.id, "txt");
      const metaFile = fileFor(meta.id, "json");
      await fs.rm(textFile, { force: true });
      await fs.rm(metaFile, { force: true });
      removed.push(meta.id);
    }
    return { removed, count: removed.length, maxAgeDays, limit };
  }

  return {
    workspace,
    root,
    save,
    read,
    list,
    purge,
    fileFor,
  };
}
