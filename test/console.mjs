import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCore } from "../core.js";
import { createArtifactStore, isValidArtifactId } from "../dsh/artifact-store.js";
import { createContextBroker } from "../dsh/context-broker.js";
import { createMemoryStore } from "../dsh/memory-store.js";
import { buildMemoryTree } from "../dsh/memory-tree.js";
import { cacheHitRatio, estimateTokens } from "../dsh/metrics.js";

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ds-saver-console-test-"));
const dataDir = path.join(tmp, "data");
const workspace = tmp;

function makeCtx(pressureTokens = 70000, contextWindow = 100000, extra = {}) {
  const handlers = new Map();
  const disposers = [];
  const services = {
    sessions: {
      list: () => [liveSession],
      get: (id) => (id === liveSession.id ? liveSession : undefined),
    },
    sessionTitle: { get: () => ({ title: "Console test" }) },
    tokenMeter: {
      contextPressure: () => ({ pressureTokens, contextWindow }),
    },
    ...extra,
  };
  const ctx = {
    get: (key) => services[key],
    effect: (callback) => {
      const dispose = callback();
      if (typeof dispose === "function") disposers.push(dispose);
      return dispose;
    },
    on: (event, listener) => {
      handlers.set(event, listener);
      return () => handlers.delete(event);
    },
  };
  return { ctx, handlers, disposers };
}

const sessionEvents = [];
const liveSession = {
  id: "ses_console",
  header: { createdAt: 1, cwd: workspace },
  ownEvents: () => sessionEvents,
  seq: 1,
};

try {
  const core = createCore({ workspace, dataDir });

  // 0) RAG freshness: skipped oversized/binary files must not make a rebuilt index stale.
  const freshRoot = path.join(tmp, "rag-fresh");
  await fs.mkdir(freshRoot, { recursive: true });
  await fs.writeFile(path.join(freshRoot, "small.md"), "needle context\n");
  await fs.writeFile(path.join(freshRoot, "big.log"), "x".repeat(600 * 1024));
  await fs.writeFile(path.join(freshRoot, "binary.txt"), "a\u0000b");
  const freshBuilt = await core.buildRagIndex(freshRoot);
  assert.equal(freshBuilt.fileCount, 1);
  const freshStatus = await core.ragIndexStatus(freshRoot, { checkFresh: true });
  assert.equal(freshStatus.stale, false, "rebuilt index with skipped files must still be fresh");

  // 0b) Long-running memory index: retain recent calls and roll up older ones.
  const rollupRoot = path.join(tmp, "memory-rollup");
  const memoryStore = createMemoryStore({ workspace: rollupRoot });
  for (let i = 0; i < 205; i += 1) {
    await memoryStore.recordToolCall({
      sessionId: "ses_rollup",
      callId: `call_${i}`,
      tool: "edit",
      input: "{}",
      seq: i,
      time: 1000 + i,
    });
  }
  const rollupSummary = memoryStore.sessionSummary("ses_rollup");
  assert.equal(rollupSummary.retainedCalls, 200);
  assert.equal(rollupSummary.rolledUpCalls, 5);
  assert.equal(rollupSummary.rolledUpL2, 5);
  assert.equal(memoryStore.getCalls("ses_rollup")[0].callId, "call_5");
  await memoryStore.dispose();

  // 0c) Memory tree display cap: 200 calls must not render 200 L2 nodes.
  const syntheticCalls = Array.from({ length: 50 }, (_, i) => ({
    sessionId: "ses_synthetic",
    callId: `c${i}`,
    tool: "edit",
    layer: "L2",
    startedAt: i,
    seq: i,
    status: "done",
    output: { chars: 10, preview: "x" },
  }));
  const syntheticTree = buildMemoryTree({
    sessionId: "ses_synthetic",
    workspace: tmp,
    getSession: () => ({
      id: "ses_synthetic",
      title: "synthetic",
      live: true,
      cwd: tmp,
      steps: 1,
      pressure: { pressureTokens: 1, contextWindow: 10 },
      cache: { hitRatio: 0 },
      model: "",
    }),
    getCalls: () => syntheticCalls,
    getCallStats: () => ({ rolledUpCalls: 0, rolledUpL1: 0, rolledUpL2: 0 }),
    getSubagents: () => [],
    getArtifacts: () => [],
    getTreeDocs: () => [],
    getIndex: () => null,
    getMemoryFiles: () => [],
  });
  const syntheticL2 = syntheticTree.root.children.find((node) => node.id === "group:l2");
  assert.equal(syntheticL2.children.filter((node) => node.type === "call").length, 30);
  assert.ok(syntheticL2.children.some((node) => node.type === "archive" && /20/.test(node.title)));
  assert.equal(syntheticTree.stats.callsTotal, 50);

  // 1) Artifact store: write/read, traversal rejection, sensitive flag.
  const store = createArtifactStore({
    workspace,
    isSensitiveText: core.isSensitiveText,
  });
  const saved = await store.save("hello world", {
    sessionId: "ses_console",
    tool: "bash",
    label: "unit",
  });
  assert.ok(isValidArtifactId(saved.id), "generated artifact id must match strict rule");
  assert.equal(saved.sensitive, false);
  const textFile = path.join(workspace, ".ds-saver", "artifacts", `${saved.id}.txt`);
  const metaFile = path.join(workspace, ".ds-saver", "artifacts", `${saved.id}.json`);
  assert.equal(await fs.readFile(textFile, "utf8"), "hello world");
  const meta = JSON.parse(await fs.readFile(metaFile, "utf8"));
  assert.equal(meta.id, saved.id);
  assert.equal(meta.chars, 11);
  assert.ok(meta.estimatedTokens > 0);
  const first = await store.read(saved.id, { offset: 0, limit: 5 });
  assert.equal(first.text, "hello");
  assert.equal(first.truncated, true);
  assert.equal(first.nextOffset, 5);
  const rest = await store.read(saved.id, { offset: 6, limit: 100 });
  assert.equal(rest.text, "world");
  assert.equal(rest.truncated, false);
  await assert.rejects(() => store.read("../outside"), /无效 artifact id/);
  await assert.rejects(() => store.read(`${saved.id}/../x`), /无效 artifact id/);
  await assert.rejects(() => store.read("art_00000000-000000-00000000"), /artifact 不存在/);

  const sensitive = await store.save("api_key = abcdefghijklmnop1234", {
    sessionId: "ses_console",
    tool: "bash",
  });
  assert.equal(sensitive.sensitive, true, "secret-shaped content must be flagged sensitive");
  assert.equal(sensitive.head, "", "sensitive artifacts must not store a head preview");
  const listed = await store.list({ sessionId: "ses_console", limit: 10 });
  assert.equal(listed.total, 2);
  assert.ok(listed.artifacts.every((item) => item.text === undefined), "list must not include body");
  assert.ok(listed.artifacts.some((item) => item.id === sensitive.id && item.sensitive === true));

  // 2) Broker: usage accumulation, cache formula, ledger, artifacts, handoff.
  process.env.DS_SAVER_OFFLOAD = "observe";
  const { ctx, handlers } = makeCtx(70000, 100000);
  const broker = createContextBroker(ctx, {
    core,
    dataDir,
    initialWorkspace: workspace,
    resolveWorkspace: () => workspace,
  });
  await broker.start();
  assert.equal(broker.offloadConfig.mode, "observe", "test broker explicitly uses observe mode");

  handlers.get("session/event")(liveSession, {
    type: "assistant/message",
    seq: 1,
    time: Date.now() - 1000,
    data: {
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 20,
        cacheWriteTokens: 10,
        totalTokens: 180,
      },
    },
  });
  // duplicate seq must not double count
  handlers.get("session/event")(liveSession, {
    type: "assistant/message",
    seq: 1,
    time: Date.now(),
    data: { usage: { inputTokens: 999, outputTokens: 999 } },
  });
  const status = await broker.status("ses_console");
  assert.equal(status.usage.inputTokens, 100);
  assert.equal(status.usage.outputTokens, 50);
  assert.equal(status.usage.cacheReadTokens, 20);
  assert.equal(status.usage.cacheWriteTokens, 10);
  assert.equal(status.steps, 1);
  assert.equal(status.cache.hitRatio, 20 / 130, "cache hit = cacheRead/(input+cacheRead+cacheWrite)");
  assert.equal(cacheHitRatio({ inputTokens: 100, cacheReadTokens: 20, cacheWriteTokens: 10 }), 20 / 130);
  assert.equal(status.pressure.contextWindow, 100000);
  assert.ok(status.pressureRatio >= 0.7);
  assert.equal(status.cache.last.hitRatio, 20 / 130);

  handlers.get("session/event")(liveSession, {
    type: "assistant/message",
    seq: 2,
    time: Date.now() - 500,
    data: {
      usage: {
        inputTokens: 40,
        outputTokens: 5,
        cacheReadTokens: 50,
        cacheWriteTokens: 0,
        totalTokens: 95,
      },
    },
  });
  const status2 = await broker.status("ses_console");
  assert.equal(status2.usage.inputTokens, 140);
  assert.equal(status2.steps, 2);
  assert.equal(status2.cache.hitRatio, 70 / 220);
  assert.equal(status2.cache.last.hitRatio, 50 / 90, "last cache hit tracks latest usage only");
  assert.equal(status2.cache.history.length, 2);
  assert.equal(status2.cache.history[1].hitRatio, 50 / 90);

  const big = "abcdefghij".repeat(2000);
  const offloaded = await broker.offload({
    text: big,
    label: "manual",
    tool: "bash",
    sessionId: "ses_console",
    source: "manual",
  });
  assert.ok(isValidArtifactId(offloaded.artifact.id));
  assert.match(offloaded.reference, /read_artifact/);
  const ledgerFile = path.join(dataDir, "savings.jsonl");
  const ledgerLines = (await fs.readFile(ledgerFile, "utf8")).trim().split(/\r?\n/);
  assert.equal(ledgerLines.length, 1);
  const record = JSON.parse(ledgerLines[0]);
  assert.equal(record.version, 1);
  assert.equal(record.artifactId, offloaded.artifact.id);
  assert.equal(record.tool, "bash");
  assert.equal(record.mode, "offload");
  assert.ok(record.originalChars > record.emittedChars);
  assert.ok(record.originalTokensEst > record.emittedTokensEst);
  assert.equal(record.savedTokensEst, record.originalTokensEst - record.emittedTokensEst);
  const savings = await broker.savings({ sessionId: "ses_console", limit: 5 });
  assert.equal(savings.summary.count, 1);
  assert.equal(savings.summary.byTool.bash.count, 1);
  assert.ok(savings.summary.savedTokensEst > 0);
  assert.equal(savings.recent[0].artifactId, offloaded.artifact.id);

  const readBack = await broker.readArtifact(offloaded.artifact.id, {
    sessionId: "ses_console",
    offset: 0,
    limit: 20,
  });
  assert.equal(readBack.text, big.slice(0, 20));
  assert.equal(readBack.truncated, true);
  await assert.rejects(
    () => broker.readArtifact("../../etc/passwd", { sessionId: "ses_console" }),
    /无效 artifact id/,
  );
  const savingsAfterRead = await broker.savings({ sessionId: "ses_console", limit: 5 });
  assert.equal(savingsAfterRead.summary.readbackCount, 1);
  assert.ok(savingsAfterRead.summary.readbackChars > 0);
  assert.equal(
    savingsAfterRead.summary.netSavedTokensEst,
    savingsAfterRead.summary.deltaTokensEst - savingsAfterRead.summary.readbackTokensEst,
  );
  assert.equal(savingsAfterRead.recentReads.length, 1);
  assert.equal(savingsAfterRead.recentReads[0].artifactId, offloaded.artifact.id);
  const ledgerRecord = savingsAfterRead.recent.find((item) => item.artifactId === offloaded.artifact.id);
  assert.equal(ledgerRecord.beneficial, true);
  assert.equal(ledgerRecord.deltaTokensEst, ledgerRecord.originalTokensEst - ledgerRecord.emittedTokensEst);

  const artifactList = await broker.artifacts({ sessionId: "ses_console", limit: 10 });
  assert.ok(artifactList.artifacts.some((item) => item.id === offloaded.artifact.id));
  const handoff = broker.handoffPlan("ses_console");
  assert.equal(handoff.suggest, true);
  assert.equal(handoff.level, "warn");
  assert.ok(handoff.remainingTokens === 30000);
  await assert.rejects(() => broker.status("ses_unknown"), /未知会话/);

  // default observe mode must not rewrite the tool result
  const observeExec = { name: "bash_dummy", callId: "call_1", agent: { id: "ses_console" } };
  const observeResult = { isError: false, content: [{ type: "text", text: big }] };
  const observeDecision = await handlers.get("tools/post-execute")(
    observeExec,
    observeResult,
    async () => ({ kind: "accept" }),
  );
  assert.equal(observeDecision.kind, "accept");
  assert.equal(observeDecision.content, undefined, "observe mode must not replace content");
  const observed = await broker.snapshot();
  assert.equal(observed.toolOutputs.byTool.bash_dummy.calls, 1);
  assert.equal(observed.toolOutputs.byTool.bash_dummy.chars, big.length);
  assert.equal(observed.toolOutputs.byTool.bash_dummy.offloaded, 0);
  assert.ok(observed.toolOutputs.byTool.bash_dummy.overThreshold >= 1);

  // Memory tree: session/event tool/call + tool/result are indexed and projected.
  handlers.get("session/event")(liveSession, {
    type: "tool/call",
    seq: 3,
    time: Date.now() - 400,
    data: { turn: 1, step: 1, callId: "call_mem_tree", name: "tree", arguments: '{"depth":2}' },
  });
  handlers.get("session/event")(liveSession, {
    type: "tool/result",
    seq: 4,
    time: Date.now() - 390,
    data: {
      turn: 1,
      step: 1,
      message: {
        role: "tool",
        toolCallId: "call_mem_tree",
        source: { kind: "tool", callId: "call_mem_tree" },
        isError: false,
        content: [{ type: "text", text: "src/\n  a.js\n  b.js\n" }],
      },
    },
  });
  handlers.get("session/event")(liveSession, {
    type: "tool/call",
    seq: 5,
    time: Date.now() - 300,
    data: { turn: 1, step: 2, callId: "call_mem_bash", name: "bash", arguments: '{"command":"echo hi"}' },
  });
  handlers.get("session/event")(liveSession, {
    type: "tool/result",
    seq: 6,
    time: Date.now() - 290,
    data: {
      turn: 1,
      step: 2,
      message: {
        role: "tool",
        toolCallId: "call_mem_bash",
        source: { kind: "tool", callId: "call_mem_bash" },
        isError: false,
        content: [{ type: "text", text: "hi\n" }],
      },
    },
  });
  handlers.get("subagent/start")({
    runId: "run_mem",
    provider: "general",
    parentSessionId: "ses_console",
    id: "ses_child_mem",
    local: true,
  });
  handlers.get("subagent/end")({
    runId: "run_mem",
    provider: "general",
    parentSessionId: "ses_console",
    id: "ses_child_mem",
    local: true,
    stopReason: "completed",
  });
  await broker.flushMemory();
  const memoryTree = await broker.memoryTree("ses_console", {
    trees: [{ name: "tree-1.md", path: ".ds-saver/trees/tree-1.md", title: "目录树", bytes: 120, updatedAt: "2026-12-18T00:00:00.000Z" }],
    index: { exists: true, fileCount: 2, tokens: 100, sizeBytes: 1000, stale: false },
    memoryFiles: [{ path: ".handoff/latest.md", bytes: 50, updatedAt: "2026-12-18T00:00:00.000Z", kind: "doc" }],
  });
  assert.equal(memoryTree.root.title, "主 LLM");
  assert.equal(memoryTree.root.children.length, 4);
  assert.ok(memoryTree.stats.L0 >= 4);
  assert.ok(memoryTree.stats.L1 >= 3);
  assert.ok(memoryTree.stats.L2 >= 2);
  assert.ok(memoryTree.stats.call >= 1);
  const l1Group = memoryTree.root.children.find((node) => node.id === "group:l1");
  const l2Group = memoryTree.root.children.find((node) => node.id === "group:l2");
  const pathGroup = memoryTree.root.children.find((node) => node.id === "group:path");
  assert.ok(l1Group.children.some((node) => node.title === "工具:tree" && node.layer === "L1"));
  assert.ok(l1Group.children.some((node) => node.id === "index:rag"));
  assert.ok(l1Group.children.some((node) => node.id === "index:file:.handoff/latest.md"));
  assert.ok(l2Group.children.some((node) => node.title === "工具:bash" && node.layer === "L2"));
  assert.ok(l2Group.children.some((node) => node.id === `artifact:${offloaded.artifact.id}`));
  assert.ok(pathGroup.children.some((node) => node.type === "subagent"));
  const memoryIndexPath = path.join(workspace, ".ds-saver", "memory", "index.json");
  const memoryIndex = JSON.parse(await fs.readFile(memoryIndexPath, "utf8"));
  assert.equal(memoryIndex.sessions.ses_console.calls.call_mem_tree.layer, "L1");
  assert.match(memoryIndex.sessions.ses_console.calls.call_mem_tree.output.preview, /src\//);
  assert.equal(memoryIndex.sessions.ses_console.calls.call_mem_bash.layer, "L2");

  // Memory discovery overview: a fresh session can find old sessions/handoffs/artifacts/tree.
  await fs.mkdir(path.join(workspace, ".handoff"), { recursive: true });
  await fs.writeFile(
    path.join(workspace, ".handoff", "handoff-memory-test.md"),
    "# Handoff — test\n\n## 目标\n恢复测试\n",
  );
  await fs.mkdir(path.join(workspace, ".ds-saver", "trees"), { recursive: true });
  await fs.writeFile(
    path.join(workspace, ".ds-saver", "trees", "tree-latest-test.md"),
    "# 目录树 — test\n\n```text\ntest\n```\n",
  );
  const overview = await broker.memoryOverview("ses_console", { limit: 10 });
  assert.ok(overview.sessions.some((session) => session.id === "ses_console"));
  assert.ok(overview.handoffs.some((item) => item.path === ".handoff/handoff-memory-test.md"));
  assert.equal(overview.tree.path, ".ds-saver/trees/tree-latest-test.md");
  assert.ok(overview.artifacts.some((item) => item.id === offloaded.artifact.id));
  assert.ok(overview.recentCalls.some((call) => call.tool === "tree"));
  assert.ok(overview.memoryIndex.calls >= 2);
  const freshOverview = await broker.memoryOverview("ses_fresh_view", { limit: 10 });
  assert.ok(
    freshOverview.artifacts.some((item) => item.id === offloaded.artifact.id),
    "a fresh session must discover workspace artifacts without knowing the old session id",
  );

  await broker.dispose();
  delete process.env.DS_SAVER_OFFLOAD;

  // 3) Auto offload (default): big result becomes reference + artifact.
  const defaultCtx = makeCtx();
  const defaultBroker = createContextBroker(defaultCtx.ctx, {
    core,
    dataDir: path.join(tmp, "data-default"),
    initialWorkspace: workspace,
    resolveWorkspace: () => workspace,
  });
  try {
    await defaultBroker.start();
    assert.equal(defaultBroker.offloadConfig.mode, "auto", "default offload mode is auto");
  } finally {
    await defaultBroker.dispose();
  }
  process.env.DS_SAVER_OFFLOAD = "auto";
  process.env.DS_SAVER_OFFLOAD_THRESHOLD = "500";
  const second = makeCtx();
  const autoBroker = createContextBroker(second.ctx, {
    core,
    dataDir,
    initialWorkspace: workspace,
    resolveWorkspace: () => workspace,
  });
  try {
    await autoBroker.start();
    assert.equal(autoBroker.offloadConfig.mode, "auto");
    const autoExec = { name: "bash_dummy", callId: "call_2", agent: { id: "ses_console" } };
    const image = { type: "image", attachment: { attachmentId: "att_1", mediaType: "image/png", bytes: 1, width: 1, height: 1 } };
    const autoResult = {
      isError: false,
      content: [{ type: "text", text: big }, image],
    };
    const autoDecision = await second.handlers.get("tools/post-execute")(
      autoExec,
      autoResult,
      async () => ({ kind: "accept" }),
    );
    assert.equal(autoDecision.kind, "accept");
    assert.ok(Array.isArray(autoDecision.content));
    assert.match(autoDecision.content[0].text, /\[ds-saver offload\]/);
    assert.ok(autoDecision.content[0].text.length < big.length);
    assert.ok(autoDecision.content.some((block) => block.type === "image"), "non-text blocks preserved");
    const autoArtifacts = await autoBroker.artifacts({ sessionId: "ses_console", limit: 20 });
    const autoMeta = autoArtifacts.artifacts.find((item) => item.tool === "bash_dummy");
    assert.ok(autoMeta, "auto offload must create an artifact");
    const autoContent = await autoBroker.readArtifact(autoMeta.id, { sessionId: "ses_console", limit: 50000 });
    assert.equal(autoContent.text, big);
    const autoSavings = await autoBroker.savings({ sessionId: "ses_console", limit: 20 });
    assert.ok(autoSavings.recent.some((item) => item.mode === "auto-offload"));
    const updated = await autoBroker.snapshot();
    assert.equal(updated.toolOutputs.byTool.bash_dummy.offloaded, 1);

    // small result unchanged
    const smallDecision = await second.handlers.get("tools/post-execute")(
      { name: "bash_dummy", callId: "call_3", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: "small" }] },
      async () => ({ kind: "accept" }),
    );
    assert.equal(smallDecision.content, undefined);

    // error result unchanged
    const errorDecision = await second.handlers.get("tools/post-execute")(
      { name: "bash_dummy", callId: "call_4", agent: { id: "ses_console" } },
      { isError: true, content: [{ type: "text", text: big }] },
      async () => ({ kind: "accept" }),
    );
    assert.equal(errorDecision.content, undefined);

    // own tool skipped
    const ownDecision = await second.handlers.get("tools/post-execute")(
      { name: "tree", callId: "call_5", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: big }] },
      async () => ({ kind: "accept" }),
    );
    assert.equal(ownDecision.content, undefined);

    // already-previewed content skipped
    const duplicateDecision = await second.handlers.get("tools/post-execute")(
      { name: "bash_dummy", callId: "call_6", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: `[ds-saver offload] ${big}` }] },
      async () => ({ kind: "accept" }),
    );
    assert.equal(duplicateDecision.content, undefined);

    // sensitive results are not auto-offloaded by default
    const sensitiveDecision = await second.handlers.get("tools/post-execute")(
      { name: "bash_dummy", callId: "call_7", agent: { id: "ses_console" } },
      {
        isError: false,
        content: [{ type: "text", text: `api_key = ${"abcdefghijklmnop1234"} ${big}` }],
      },
      async () => ({ kind: "accept" }),
    );
    assert.equal(sensitiveDecision.content, undefined);

    // built-in read tool is skipped by default to avoid read -> read_artifact loops
    const readDecision = await second.handlers.get("tools/post-execute")(
      { name: "read", callId: "call_8", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: big }] },
      async () => ({ kind: "accept" }),
    );
    assert.equal(readDecision.content, undefined);

    // interleaved text/non-text blocks are left alone (no reordering)
    const interleavedDecision = await second.handlers.get("tools/post-execute")(
      { name: "bash_dummy", callId: "call_9", agent: { id: "ses_console" } },
      {
        isError: false,
        content: [
          { type: "text", text: big },
          image,
          { type: "text", text: big },
        ],
      },
      async () => ({ kind: "accept" }),
    );
    assert.equal(interleavedDecision.content, undefined);
  } finally {
    await autoBroker.dispose();
    delete process.env.DS_SAVER_OFFLOAD;
    delete process.env.DS_SAVER_OFFLOAD_THRESHOLD;
  }

  // 4) Host spill policy coordination: prefer (default) defers, coexist still offloads.
  process.env.DS_SAVER_OFFLOAD = "auto";
  process.env.DS_SAVER_OFFLOAD_THRESHOLD = "500";
  const spillServices = {
    spillStore: {
      saveText: async () => ({ locator: "spill://test", bytes: 0, retrievalHint: "" }),
    },
    configEditor: {
      configuration: () => [
        {
          entry: {
            options: {
              id: "spill-policy",
              name: "@deepseek-ai/dsh-spill-policy",
            },
          },
          inherited: { maxInlineTokens: 12000 },
          override: {},
        },
      ],
    },
  };
  const preferCtx = makeCtx(70000, 100000, spillServices);
  const preferBroker = createContextBroker(preferCtx.ctx, {
    core,
    dataDir: path.join(tmp, "data-prefer"),
    initialWorkspace: workspace,
    resolveWorkspace: () => workspace,
  });
  try {
    await preferBroker.start();
    assert.equal(preferBroker.offloadConfig.hostSpill, "prefer");
    const preferDecision = await preferCtx.handlers.get("tools/post-execute")(
      { name: "hostspill_dummy", callId: "call_h1", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: big }] },
      async () => ({ kind: "accept" }),
    );
    assert.equal(preferDecision.content, undefined, "prefer mode defers to host spill");
    const preferArtifacts = await preferBroker.artifacts({
      sessionId: "ses_console",
      limit: 20,
    });
    assert.ok(!preferArtifacts.artifacts.some((item) => item.tool === "hostspill_dummy"));
    const preferSnapshot = await preferBroker.snapshot();
    assert.equal(preferSnapshot.offload.hostSpillAvailable, true);
    assert.equal(preferSnapshot.offload.hostSpillPolicyActive, true);
    assert.equal(preferSnapshot.offload.autoActive, false);
  } finally {
    await preferBroker.dispose();
  }

  process.env.DS_SAVER_OFFLOAD_HOST_SPILL = "coexist";
  const coexistCtx = makeCtx(70000, 100000, spillServices);
  const coexistBroker = createContextBroker(coexistCtx.ctx, {
    core,
    dataDir: path.join(tmp, "data-coexist"),
    initialWorkspace: workspace,
    resolveWorkspace: () => workspace,
  });
  try {
    await coexistBroker.start();
    assert.equal(coexistBroker.offloadConfig.hostSpill, "coexist");
    const coexistDecision = await coexistCtx.handlers.get("tools/post-execute")(
      { name: "hostspill_dummy", callId: "call_h2", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: big }] },
      async () => ({ kind: "accept" }),
    );
    assert.ok(Array.isArray(coexistDecision.content));
    assert.match(coexistDecision.content[0].text, /\[ds-saver offload\]/);
    const coexistArtifacts = await coexistBroker.artifacts({
      sessionId: "ses_console",
      limit: 20,
    });
    assert.ok(coexistArtifacts.artifacts.some((item) => item.tool === "hostspill_dummy"));
  } finally {
    await coexistBroker.dispose();
    delete process.env.DS_SAVER_OFFLOAD_HOST_SPILL;
  }

  // 5) Host spill backend exists but official policy has no maxInlineTokens: our auto offload takes over.
  const noPolicyServices = {
    spillStore: {
      saveText: async () => ({ locator: "spill://test", bytes: 0, retrievalHint: "" }),
    },
    configEditor: {
      configuration: () => [
        {
          entry: {
            options: {
              id: "spill-policy",
              name: "@deepseek-ai/dsh-spill-policy",
            },
          },
          inherited: {},
          override: {},
        },
      ],
    },
  };
  const noPolicyCtx = makeCtx(70000, 100000, noPolicyServices);
  const noPolicyBroker = createContextBroker(noPolicyCtx.ctx, {
    core,
    dataDir: path.join(tmp, "data-hostspill-off"),
    initialWorkspace: workspace,
    resolveWorkspace: () => workspace,
  });
  try {
    await noPolicyBroker.start();
    assert.equal(noPolicyBroker.offloadConfig.hostSpill, "prefer");
    const snapshot = await noPolicyBroker.snapshot();
    assert.equal(snapshot.offload.hostSpillAvailable, true);
    assert.equal(snapshot.offload.hostSpillPolicyActive, false);
    assert.equal(snapshot.offload.autoActive, true);
    const decision = await noPolicyCtx.handlers.get("tools/post-execute")(
      { name: "hostspill_dummy", callId: "call_h3", agent: { id: "ses_console" } },
      { isError: false, content: [{ type: "text", text: big }] },
      async () => ({ kind: "accept" }),
    );
    assert.ok(Array.isArray(decision.content));
    assert.match(decision.content[0].text, /\[ds-saver offload\]/);
  } finally {
    await noPolicyBroker.dispose();
  }

  assert.ok(estimateTokens("你好世界") === 4);
  assert.ok(estimateTokens("abcdefgh") === 2);
  console.log("console: artifact、savings、usage/cache、handoff、自动 offload 断言全部通过");
} finally {
  delete process.env.DS_SAVER_OFFLOAD;
  delete process.env.DS_SAVER_OFFLOAD_THRESHOLD;
  delete process.env.DS_SAVER_OFFLOAD_HOST_SPILL;
  await fs.rm(tmp, { recursive: true, force: true });
}
