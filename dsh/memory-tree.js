/**
 * ds-saver-dsh 记忆树投影。
 *
 * 把 ContextBroker 的会话/缓存/子 agent、memory-store 的调用索引、
 * artifact、树文档、RAG 索引与记忆文件投影成一棵可渲染的树：
 *   主 LLM → L0 当前事实 / L1 索引 / L2 内容 / 子 Agent 调用路径
 * 节点携带 layer、状态、大小、来源与 artifact 引用，供词元面板折叠浏览。
 * 只输出纯 JSON，不修改系统提示或会话历史。
 */

import os from "node:os";

function shortId(value) {
  const text = String(value || "");
  if (!text) return "—";
  return text.length > 16 ? `${text.slice(0, 12)}…` : text;
}

function group(id, layer, title, children) {
  return {
    id: `group:${id}`,
    type: "group",
    layer,
    title,
    subtitle: "",
    summary: `${children.length} 个节点`,
    badges: [layer],
    children,
  };
}

function buildFacts(view, workspace) {
  const facts = [];
  const profile = process.env.DSH_PROFILE ? ` · profile ${process.env.DSH_PROFILE}` : "";
  facts.push({
    id: "fact:host",
    type: "fact",
    layer: "L0",
    title: "本机属性",
    subtitle: `${os.platform()} ${os.arch()} · Node ${process.version}${profile}`,
    summary: "宿主与运行时属性（只读）",
    badges: ["L0"],
    children: [],
  });
  facts.push({
    id: "fact:workspace",
    type: "fact",
    layer: "L0",
    title: "工作区",
    subtitle: workspace || "—",
    summary: view?.cwd && view.cwd !== workspace ? `会话 cwd: ${view.cwd}` : "当前工作区",
    badges: ["L0"],
    children: [],
  });
  facts.push({
    id: "fact:model",
    type: "fact",
    layer: "L0",
    title: "模型与窗口",
    subtitle: view?.model || "未获取到模型信息",
    summary: view?.pressure
      ? `上下文窗口 ${Number(view.pressure.contextWindow) || 0}`
      : "上下文窗口未知",
    badges: ["L0"],
    children: [],
  });
  facts.push({
    id: "fact:task",
    type: "fact",
    layer: "L0",
    title: "当前任务",
    subtitle: view?.title || "(未命名会话)",
    summary: view ? `会话 ${shortId(view.id)}${view.live ? " · live" : ""}` : "无活动会话",
    badges: ["L0"],
    children: [],
  });
  const pressure = view?.pressure;
  const ratio =
    pressure && pressure.contextWindow > 0
      ? `${Math.round((pressure.pressureTokens / pressure.contextWindow) * 1000) / 10}%`
      : null;
  const cache = view?.cache;
  facts.push({
    id: "fact:meter",
    type: "fact",
    layer: "L0",
    title: "上下文压力",
    subtitle: pressure
      ? `${Number(pressure.pressureTokens) || 0} / ${Number(pressure.contextWindow) || 0}${ratio ? ` · ${ratio}` : ""}`
      : "无压力数据",
    summary: `步数 ${Number(view?.steps) || 0}${cache ? ` · 累计缓存命中 ${Math.round((Number(cache.hitRatio) || 0) * 1000) / 10}%` : ""}`,
    badges: ["L0"],
    children: [],
  });
  return facts;
}

function sortCallsDesc(calls) {
  return [...calls].sort(
    (a, b) => (b.startedAt || 0) - (a.startedAt || 0) || (b.seq || 0) - (a.seq || 0),
  );
}

function archiveNode(layer, hiddenCount, hiddenRecords, rollupByTool) {
  const byTool = { ...(rollupByTool || {}) };
  for (const rec of hiddenRecords) {
    const tool = String(rec.tool || "(unknown)");
    byTool[tool] = (byTool[tool] || 0) + 1;
  }
  const top = Object.entries(byTool)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([tool, count]) => `${tool} ${count}`)
    .join(" · ");
  return {
    id: `archive:${layer}`,
    type: "archive",
    layer,
    title: `更早的 ${hiddenCount} 次调用（已归档）`,
    subtitle: top || "明细压缩在 .ds-saver/memory/index.json",
    summary: "面板只展示最近记录，避免长期运行后树过大",
    badges: [layer],
    children: [],
  };
}

function artifactArchiveNode(hiddenCount) {
  return {
    id: "archive:artifacts",
    type: "archive",
    layer: "L2",
    title: `更早的 ${hiddenCount} 个文本产物（已折叠）`,
    subtitle: "可在“上下文与节省”Tab 查看与清理",
    summary: "面板只展示最近文本产物，避免长期运行后树过大",
    badges: ["L2"],
    children: [],
  };
}

function artifactMap(artifacts) {
  const map = new Map();
  for (const meta of artifacts) {
    if (!meta?.id) continue;
    if (meta.callId && meta.sessionId) {
      map.set(`${meta.sessionId}:${meta.callId}`, meta);
    }
  }
  return map;
}

function callNode(rec, artifactsByCall) {
  const artifact = artifactsByCall.get(`${rec.sessionId}:${rec.callId}`);
  const output = rec.output;
  const badges = [rec.layer];
  if (rec.status === "error" || output?.isError) badges.push("error");
  if (output?.sensitive || artifact?.sensitive) badges.push("sensitive");
  if (artifact) badges.push("offloaded");
  const outputSummary = rec.status === "running"
    ? "运行中…"
    : output
      ? output.sensitive
        ? "敏感输出（需显式读取）"
        : output.preview || `输出 ${output.chars} 字符`
      : "无输出记录";
  const subtitleParts = [`调用 ${shortId(rec.callId)}`];
  if (rec.inputPreview) subtitleParts.push(rec.inputPreview);
  return {
    id: `call:${rec.sessionId}:${rec.callId}`,
    type: "call",
    layer: rec.layer === "L1" ? "L1" : "L2",
    title: `工具:${rec.tool || "?"}`,
    subtitle: subtitleParts.join(" · "),
    summary: artifact ? `${outputSummary} · 文本产物 ${artifact.id}` : outputSummary,
    badges,
    sensitive: Boolean(output?.sensitive || artifact?.sensitive),
    artifactId: artifact?.id || "",
    tool: rec.tool || "",
    callId: rec.callId,
    sessionId: rec.sessionId,
    children: [],
  };
}

/**
 * @param {object} input
 * @param {string} input.sessionId
 * @param {string} input.workspace
 * @param {(id: string) => object | null} input.getSession
 * @param {(id: string) => Array<object>} input.getCalls
 * @param {(id: string) => Array<object>} input.getSubagents
 * @param {() => Array<object>} input.getArtifacts
 * @param {() => Array<object>} input.getTreeDocs
 * @param {() => object | null} input.getIndex
 * @param {() => Array<object>} input.getMemoryFiles
 */
export function buildMemoryTree(input) {
  const {
    sessionId,
    workspace,
    getSession,
    getCalls,
    getCallStats,
    getSubagents,
    getArtifacts,
    getTreeDocs,
    getIndex,
    getMemoryFiles,
    maxDepth = 3,
    maxVisibleCallsPerLayer = 30,
    maxVisibleArtifacts = 20,
  } = input;
  const view = sessionId ? getSession(sessionId) : null;
  const artifacts = typeof getArtifacts === "function" ? getArtifacts() || [] : [];
  const artifactsByCall = artifactMap(artifacts);
  const calls = sessionId && typeof getCalls === "function" ? getCalls(sessionId) || [] : [];
  const callStats =
    sessionId && typeof getCallStats === "function" ? getCallStats(sessionId) || {} : {};

  const root = {
    id: `llm:${sessionId || "none"}`,
    type: "llm",
    layer: "root",
    title: "主 LLM",
    subtitle: view
      ? `${view.title || "(未命名会话)"} · ${shortId(view.id)}${view.live ? " · 运行中" : ""}`
      : "无活动会话",
    summary: view
      ? [
          view.model,
          view.pressure
            ? `${Number(view.pressure.pressureTokens) || 0}/${Number(view.pressure.contextWindow) || 0}`
            : null,
          view.cache
            ? `缓存 ${Math.round((Number(view.cache.hitRatio) || 0) * 1000) / 10}%`
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : "等待会话活动",
    badges: ["root"],
    children: [],
  };

  // L0：当前事实，唯一权威。
  const l0 = group("l0", "L0", "L0 当前事实", buildFacts(view, workspace));

  // L1：导航/索引层（仅指针、摘要，不放正文）。
  const l1Children = [];
  const l1CallsAll = sortCallsDesc(calls.filter((rec) => rec.layer === "L1"));
  const l1Visible = l1CallsAll.slice(0, maxVisibleCallsPerLayer);
  const l1Hidden = l1CallsAll.slice(maxVisibleCallsPerLayer);
  for (const rec of l1Visible) {
    l1Children.push(callNode(rec, artifactsByCall));
  }
  const l1Rolled = Number(callStats.rolledUpL1) || 0;
  if (l1Hidden.length + l1Rolled > 0) {
    l1Children.push(archiveNode("L1", l1Hidden.length + l1Rolled, l1Hidden));
  }
  const trees = typeof getTreeDocs === "function" ? getTreeDocs() || [] : [];
  for (const doc of trees.slice(0, 20)) {
    l1Children.push({
      id: `index:tree:${doc.path || doc.name}`,
      type: "index",
      layer: "L1",
      title: doc.title || doc.name || "树文档",
      subtitle: doc.path || "",
      summary: `${Number(doc.bytes) || 0} B · ${doc.updatedAt || ""}`,
      badges: ["L1"],
      path: doc.path || "",
      children: [],
    });
  }
  const index = typeof getIndex === "function" ? getIndex() : null;
  if (index?.exists) {
    l1Children.push({
      id: "index:rag",
      type: "index",
      layer: "L1",
      title: "RAG 索引",
      subtitle: ".ds-saver/index/rag-index.json",
      summary: `${Number(index.fileCount) || 0} 文件 · ${Number(index.tokens) || 0} 词元 · ${Number(index.sizeBytes) || 0} B${index.stale === true ? " · 需重建" : index.stale === false ? " · 最新" : ""}`,
      badges: ["L1"],
      path: ".ds-saver/index/rag-index.json",
      children: [],
    });
  }
  const memoryFiles = typeof getMemoryFiles === "function" ? getMemoryFiles() || [] : [];
  const skipFile = (filePath) => {
    const value = String(filePath || "");
    return (
      value.startsWith(".ds-saver/artifacts/") ||
      value.startsWith(".ds-saver/index/") ||
      value.startsWith(".ds-saver/trees/") ||
      value.startsWith(".ds-saver/memory/")
    );
  };
  for (const file of memoryFiles.filter((item) => !skipFile(item.path)).slice(0, 30)) {
    l1Children.push({
      id: `index:file:${file.path}`,
      type: "index",
      layer: "L1",
      title: String(file.path || "").split("/").pop() || "记忆文件",
      subtitle: file.path || "",
      summary: `${Number(file.bytes) || 0} B · ${file.updatedAt || ""}`,
      badges: ["L1"],
      path: file.path || "",
      children: [],
    });
  }
  const l1 = group("l1", "L1", "L1 索引", l1Children);

  // L2：具体内容（工具输出、artifact、片段引用）。
  const l2Children = [];
  const l2CallsAll = sortCallsDesc(calls.filter((rec) => rec.layer !== "L1"));
  const l2Visible = l2CallsAll.slice(0, maxVisibleCallsPerLayer);
  const l2Hidden = l2CallsAll.slice(maxVisibleCallsPerLayer);
  for (const rec of l2Visible) {
    l2Children.push(callNode(rec, artifactsByCall));
  }
  const l2Rolled = Number(callStats.rolledUpL2) || 0;
  if (l2Hidden.length + l2Rolled > 0) {
    l2Children.push(archiveNode("L2", l2Hidden.length + l2Rolled, l2Hidden));
  }
  const visibleArtifacts = artifacts.slice(0, maxVisibleArtifacts);
  for (const meta of visibleArtifacts) {
    l2Children.push({
      id: `artifact:${meta.id}`,
      type: "artifact",
      layer: "L2",
      title: `文本产物 · ${meta.tool || "手动"}`,
      subtitle: `${meta.id} · ${Number(meta.chars) || 0} 字符 · 约 ${Number(meta.estimatedTokens) || 0} 词元`,
      summary: meta.sensitive
        ? "敏感内容，需显式读取"
        : meta.head || meta.label || meta.relativePath || "",
      badges: ["L2", ...(meta.sensitive ? ["sensitive"] : [])],
      sensitive: Boolean(meta.sensitive),
      artifactId: meta.id,
      tool: meta.tool || "",
      sessionId: meta.sessionId || "",
      children: [],
    });
  }
  if (artifacts.length > visibleArtifacts.length) {
    l2Children.push(artifactArchiveNode(artifacts.length - visibleArtifacts.length));
  }
  const l2 = group("l2", "L2", "L2 内容", l2Children);

  // 调用路径：子 Agent 与它们的子树（工具调用已在 L1/L2 中以路径节点呈现）。
  const pathChildren = [];
  const visited = new Set(sessionId ? [String(sessionId)] : []);
  const subagents = sessionId && typeof getSubagents === "function" ? getSubagents(sessionId) || [] : [];
  for (const sub of subagents) {
    pathChildren.push(subagentNode(sub, 1));
  }

  function childSessionNode(childId, depth) {
    const id = String(childId || "");
    if (!id || visited.has(id) || depth > maxDepth) {
      return {
        id: `session:${id || "?"}`,
        type: "session",
        layer: "call",
        title: "子会话",
        subtitle: id || "—",
        summary: "已省略（深度或循环限制）",
        badges: ["call"],
        children: [],
      };
    }
    visited.add(id);
    const childView = typeof getSession === "function" ? getSession(id) : null;
    const childCalls = sortCallsDesc(
      typeof getCalls === "function" ? getCalls(id) || [] : [],
    );
    const childVisible = childCalls.slice(0, maxVisibleCallsPerLayer);
    const childHidden = childCalls.slice(maxVisibleCallsPerLayer);
    const childStats =
      typeof getCallStats === "function" ? getCallStats(id) || {} : {};
    const childRolled =
      (Number(childStats.rolledUpL1) || 0) + (Number(childStats.rolledUpL2) || 0);
    const children = childVisible.map((rec) => callNode(rec, artifactsByCall));
    if (childHidden.length + childRolled > 0) {
      children.push({
        ...archiveNode("call", childHidden.length + childRolled, childHidden),
        id: `archive:${id}`,
      });
    }
    for (const sub of typeof getSubagents === "function" ? getSubagents(id) || [] : []) {
      children.push(subagentNode(sub, depth + 1));
    }
    return {
      id: `session:${id}`,
      type: "session",
      layer: "call",
      title: `子会话 · ${childView?.title || shortId(id)}`,
      subtitle: `${id}${childView?.model ? ` · ${childView.model}` : ""}`,
      summary: `${childCalls.length} 次调用${childView?.live ? " · 运行中" : ""}`,
      badges: ["call"],
      children,
    };
  }

  function subagentNode(sub, depth) {
    const childId = String(sub.childId || "");
    const statusText =
      sub.status === "completed"
        ? "已完成"
        : sub.status === "running"
          ? "运行中"
          : sub.status === "error" || sub.status === "failed"
            ? "失败"
            : sub.status || "";
    const reasonText =
      sub.stopReason === "completed"
        ? "完成"
        : sub.stopReason === "aborted"
          ? "中止"
          : sub.stopReason === "error"
            ? "错误"
            : sub.stopReason || "";
    const node = {
      id: `subagent:${sub.runId || childId}`,
      type: "subagent",
      layer: "call",
      title: `子 Agent · ${sub.provider || "?"}`,
      subtitle: `${shortId(sub.parentSessionId)} → ${shortId(childId)}`,
      summary: `${statusText}${reasonText ? ` · ${reasonText}` : ""}`,
      badges: ["call", ...(sub.status === "running" ? ["running"] : [])],
      children: [],
    };
    if (childId) node.children.push(childSessionNode(childId, depth + 1));
    return node;
  }

  const path = group("path", "call", "调用路径 / 子 Agent", pathChildren);

  root.children = [l0, l1, l2, path];

  const stats = { total: 0, L0: 0, L1: 0, L2: 0, call: 0, groups: 0 };
  const count = (node) => {
    stats.total += 1;
    if (node.type === "group") stats.groups += 1;
    else if (node.layer === "L0") stats.L0 += 1;
    else if (node.layer === "L1") stats.L1 += 1;
    else if (node.layer === "L2") stats.L2 += 1;
    else if (node.layer === "call") stats.call += 1;
    for (const child of node.children || []) count(child);
  };
  count(root);
  stats.callsTotal = calls.length + (Number(callStats.rolledUpCalls) || 0);
  stats.callsVisible = l1Visible.length + l2Visible.length;
  stats.archivedCalls = l1Hidden.length + l2Hidden.length + l1Rolled + l2Rolled;
  stats.artifactsTotal = artifacts.length;

  return {
    generatedAt: new Date().toISOString(),
    workspace,
    root,
    stats,
  };
}
