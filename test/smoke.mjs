import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { createCore } from "../core.js";
import { apply, name } from "../dsh/index.js";

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ds-saver-dsh-test-"));
const handoffDir = path.join(tmp, ".handoff");
const configPath = path.join(tmp, "ds-saver-dsh.json");
const dataDir = path.join(tmp, "panel-data");

await fs.mkdir(path.join(tmp, "src"), { recursive: true });
await fs.writeFile(
  path.join(tmp, "src", "a.js"),
  "export function needleAlpha() {\n  return needleAlphaValue();\n}\n",
);
await fs.writeFile(
  path.join(tmp, "notes.md"),
  "# Notes\nneedle context alpha\nsecond line\n",
);
await fs.writeFile(path.join(tmp, ".env"), "needle secret should never be indexed\n");

const handlers = new Map();
const routes = new Map();
const tools = [];
const disposers = [];
const subagentSpecs = [];
let mockModelServer = null;
const sessionEvents = [
  {
    type: "assistant/message",
    seq: 1,
    time: Date.now() - 1000,
    data: {
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 20,
        totalTokens: 150,
      },
    },
  },
];
const liveSession = {
  id: "ses_test",
  header: { createdAt: 1, cwd: tmp },
  ownEvents: () => sessionEvents,
  seq: 1,
};
const services = {
  sessions: { list: () => [liveSession] },
  sessionTitle: { get: () => ({ title: "Test session" }) },
  tokenMeter: {
    contextPressure: () => ({ pressureTokens: 1200, contextWindow: 100000 }),
  },
  agentPresets: {
    remoteExportList: async () => ({
      presets: [
        { id: "standard", name: "Standard", isDefault: true },
        { id: "cordis", name: "Cordis", description: "DSH customization" },
      ],
    }),
    list: async () => [
      { id: "standard", name: "Standard" },
      { id: "cordis", name: "Cordis" },
    ],
    presetForSession: () => "standard",
  },
  agents: {
    get: (id) => (id === "ses_test" ? { id: "ses_test" } : undefined),
  },
  subagents: {
    getProvider: (name) =>
      ["spawn", "oar-codex", "oar-claude"].includes(name) ? { name } : undefined,
    startActivation: async (spec) => {
      subagentSpecs.push(spec);
      return {
        childId: "child_1",
        name: "agent-1",
        result: Promise.resolve({
          output: [
            {
              type: "text",
              text: `subagent result:${spec.provider}:${spec.agentPreset || "inherit"}`,
            },
          ],
          stopReason: "completed",
        }),
        dispose: async () => {},
      };
    },
  },
  configEditor: {
    configuration: () => [
      {
        entry: {
          options: { name: "@deepseek-ai/dsh-experimental-subagent-oar" },
        },
        inherited: { runtime: "codex", providerName: "oar-codex" },
        override: {},
      },
      {
        entry: {
          options: { name: "@deepseek-ai/dsh-experimental-subagent-oar" },
        },
        inherited: { runtime: "claude", providerName: "oar-claude" },
        override: {},
      },
      {
        entry: {
          options: {
            name: "@deepseek-ai/dsh-tool-subagent/model-selection-settings",
          },
        },
        inherited: {
          allowedModels: [
            { provider: "qwen-token-plan", model: "qwen3.8-flash" },
          ],
        },
        override: {},
      },
    ],
  },
  webServer: {
    register: (route) => {
      routes.set(route.path, route);
      return () => routes.delete(route.path);
    },
  },
  connection: { requestRejection: () => undefined },
  workingDirectory: { defaultDirectory: tmp },
};

const ctx = {
  get: (key) => services[key],
  tools: {
    register: (definition) => {
      tools.push(definition);
      return () => {};
    },
    schemas: () => [
      {
        name: "subagent",
        description: "Delegate work to a child agent",
        parameters: {
          type: "object",
          properties: {
            provider: { type: "string" },
            model: { type: "string" },
            reasoning_effort: { type: "string" },
          },
        },
      },
      {
        name: "subagent_oar",
        description: "Delegate work to an external runtime",
        parameters: {
          type: "object",
          properties: { runtime: { type: "string", enum: ["codex", "claude"] } },
        },
      },
    ],
  },
  effect: (callback) => {
    const dispose = callback();
    if (typeof dispose === "function") disposers.push(dispose);
    return dispose;
  },
  on: (event, listener) => {
    handlers.set(event, listener);
    return () => handlers.delete(event);
  },
  inject: (deps, callback) => {
    callback(ctx);
    return () => {};
  },
};

function fakeResponse() {
  const response = {
    statusCode: 200,
    headers: {},
    body: "",
    ended: false,
    setHeader(key, value) {
      response.headers[key.toLowerCase()] = value;
    },
    end(chunk = "") {
      response.body += chunk ? String(chunk) : "";
      response.ended = true;
    },
  };
  return response;
}

async function callRoute(method, body) {
  const route = routes.get("/ds-saver-dsh/panel");
  assert.ok(route, "panel route should be registered");
  const req = {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    ...(body ? { [Symbol.asyncIterator]: () => Readable.from([Buffer.from(JSON.stringify(body))])[Symbol.asyncIterator]() } : {}),
  };
  const res = fakeResponse();
  await route.handler(req, res);
  return { status: res.statusCode, json: JSON.parse(res.body) };
}

try {
  assert.equal(name, "ds-saver-dsh");
  const patch = await fs.readFile(new URL("../cordis.patch.yml", import.meta.url), "utf8");
  assert.match(
    patch,
    /name:\s*['"]?ds-saver-dsh['"]?\s*$/m,
    "Loader row must use the exact package name so client-modules discovers ./client",
  );
  assert.doesNotMatch(patch, /ds-saver-dsh\/dsh/, "subpath Loader rows are skipped as client rows");
  await apply(ctx, { dataDir });

  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    ["ctx_console", "handoff", "misc", "rag", "rag_index", "tree"],
    "DSH 工具名齐全",
  );

  const tree = tools.find((tool) => tool.name === "tree");
  const rag = tools.find((tool) => tool.name === "rag");
  const ragIndex = tools.find((tool) => tool.name === "rag_index");
  const ctxConsole = tools.find((tool) => tool.name === "ctx_console");
  await assert.rejects(
    () => ctxConsole.execute({ action: "bogus" }, { agent: { id: "ses_test" } }),
    /invalid arguments/,
    "ctx_console must validate action",
  );

  const treeText = await tree.execute(
    { path: "src", depth: 3, maxEntries: 50, save: true },
    {},
  );
  assert.match(treeText, /a\.js/);
  assert.match(treeText, /已保存树文档/);
  const treeDirFiles = await fs.readdir(path.join(tmp, ".ds-saver", "trees"));
  assert.equal(treeDirFiles.length, 1, "tree save should create one latest snapshot");
  const savedTreeText = await fs.readFile(
    path.join(tmp, ".ds-saver", "trees", treeDirFiles[0]),
    "utf8",
  );
  assert.match(savedTreeText, /目标：`src`/, "tree save=true must snapshot the requested path");

  const rebuildText = await ragIndex.execute({ action: "rebuild" }, {});
  assert.match(rebuildText, /RAG 索引已重建/);
  const indexFile = path.join(tmp, ".ds-saver", "index", "rag-index.json");
  const index = JSON.parse(await fs.readFile(indexFile, "utf8"));
  assert.equal(index.fileCount, 2, "index should include text files only");
  assert.ok(index.docs.every((doc) => !doc.path.includes(".env")));
  assert.ok(index.docs.every((doc) => !doc.path.startsWith(".ds-saver")));

  const ragText = await rag.execute(
    { query: "needle context", path: ".", engine: "auto", topK: 5 },
    {},
  );
  assert.match(ragText, /notes\.md:2:/);
  assert.doesNotMatch(ragText, /\.env/);

  const skeleton = await ragIndex.execute(
    { action: "skeleton", path: "src/a.js" },
    {},
  );
  assert.match(skeleton, /needleAlpha/);

  const usages = await ragIndex.execute(
    { action: "usages", query: "needleAlpha", topK: 10 },
    {},
  );
  assert.match(usages, /src\/a\.js:1 \[def\]/);

  const offloadPayload = "smoke artifact body ".repeat(200);
  const offloadJson = JSON.parse(
    await ctxConsole.execute(
      { action: "offload", text: offloadPayload, label: "smoke" },
      { agent: { id: "ses_test" } },
    ),
  );
  assert.match(offloadJson.artifact.id, /^art_\d{8}-\d{6}-[a-f0-9]{8}$/);
  assert.ok(offloadJson.record.originalTokensEst > offloadJson.record.emittedTokensEst);
  const readJson = JSON.parse(
    await ctxConsole.execute(
      { action: "read_artifact", artifact_id: offloadJson.artifact.id, offset: 0, limit: 12 },
      { agent: { id: "ses_test" } },
    ),
  );
  assert.equal(readJson.text, offloadPayload.slice(0, 12));
  assert.equal(readJson.truncated, true);
  const memoryJson = JSON.parse(
    await ctxConsole.execute(
      { action: "memory", limit: 10 },
      { agent: { id: "ses_test" } },
    ),
  );
  assert.ok(memoryJson.artifacts.some((item) => item.id === offloadJson.artifact.id));
  assert.ok(memoryJson.sessions.some((session) => session.id === "ses_test"));
  assert.ok(Array.isArray(memoryJson.handoffs));
  assert.ok(Array.isArray(memoryJson.recentCalls));

  handlers.get("session/event")(liveSession, {
    type: "assistant/message",
    seq: 2,
    time: Date.now(),
    data: {
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    },
  });
  handlers.get("subagent/start")({
    runId: "run_1",
    provider: "general",
    parentSessionId: "ses_test",
    id: "ses_child",
    local: true,
  });
  handlers.get("subagent/end")({
    runId: "run_1",
    provider: "general",
    parentSessionId: "ses_test",
    id: "ses_child",
    local: true,
    stopReason: "completed",
  });

  const snapshot = await callRoute("GET");
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.json.workspace, tmp);
  assert.equal(snapshot.json.trees.length, 1);
  assert.match(snapshot.json.trees[0].content, /src\//);
  assert.equal(snapshot.json.index.exists, true);
  assert.equal(snapshot.json.index.fileCount, 2);
  assert.equal(snapshot.json.tokens.current.usage.inputTokens, 110);
  assert.equal(snapshot.json.tokens.current.usage.outputTokens, 55);
  assert.equal(snapshot.json.tokens.current.steps, 2);
  assert.equal(snapshot.json.tokens.current.pressure.contextWindow, 100000);
  assert.equal(snapshot.json.subagents.length, 1);
  assert.equal(snapshot.json.subagents[0].status, "completed");
  assert.ok(snapshot.json.memoryFiles.some((file) => file.path.includes(".ds-saver/trees/")));
  assert.ok(
    snapshot.json.memoryFiles.some(
      (file) => file.path.endsWith(".md") && file.kind === "doc",
    ),
    "markdown memory files must be classified as docs",
  );
  assert.equal(snapshot.json.memoryRoots.length, 2);
  assert.equal(snapshot.json.counts.treesTotal, 1);
  assert.equal(snapshot.json.offload.mode, "auto");
  assert.equal(snapshot.json.offload.hostSpillPolicyActive, false);
  assert.ok(Array.isArray(snapshot.json.artifacts));
  assert.equal(snapshot.json.artifacts.length, 1);
  assert.equal(snapshot.json.artifacts[0].id, offloadJson.artifact.id);
  assert.ok(snapshot.json.savings.summary.count >= 1);
  assert.ok(snapshot.json.handoff && typeof snapshot.json.handoff.suggest === "boolean");
  assert.ok(snapshot.json.toolOutputs && snapshot.json.toolOutputs.byTool);
  assert.ok(snapshot.json.tokens.current.cache.hitRatio >= 0);
  assert.ok(snapshot.json.tokens.current.cache.last.hitRatio >= 0);
  assert.ok(Object.hasOwn(snapshot.json.savings.summary, "netSavedTokensEst"));
  assert.ok(Object.hasOwn(snapshot.json.offload, "hostSpill"));
  assert.equal(snapshot.json.memoryTree.root.title, "主 LLM");
  assert.ok(snapshot.json.memoryTree.stats.total > 0);
  assert.ok(Array.isArray(snapshot.json.memoryTree.root.children));
  assert.ok(snapshot.json.memoryTree.stats.L2 >= 1, "artifact should appear in L2 memory blocks");
  assert.ok(Array.isArray(snapshot.json.providers));
  assert.ok(snapshot.json.providers.some((provider) => provider.name === "hy4"));
  assert.ok(snapshot.json.agentPresets.some((preset) => preset.id === "cordis"));
  assert.equal(snapshot.json.currentAgentPreset, "standard");
  assert.ok(
    snapshot.json.oarRuntimes.some((item) => item.runtime === "codex" && item.available),
  );
  assert.ok(
    snapshot.json.subagentModels.some(
      (item) => item.provider === "qwen-token-plan" && item.model === "qwen3.8-flash",
    ),
  );
  assert.ok(
    snapshot.json.subagentTools.some(
      (tool) => tool.name === "subagent_oar" && tool.runtimeChoices.includes("codex"),
    ),
  );

  const saved = await callRoute("POST", { action: "save-tree", payload: { depth: 2 } });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.ok, true);
  assert.equal(saved.json.snapshot.trees.length, 1, "only the latest tree snapshot is kept");
  assert.equal(
    (await fs.readdir(path.join(tmp, ".ds-saver", "trees"))).length,
    1,
    "older tree snapshots should be replaced",
  );

  const plan = await callRoute("POST", { action: "handoff-plan" });
  assert.equal(plan.status, 200);
  assert.equal(plan.json.ok, true);
  assert.equal(plan.json.result.suggest, false, "pressure 1200/100000 is below warn threshold");
  assert.ok(plan.json.snapshot.handoff);

  const purgeUnconfirmed = await callRoute("POST", { action: "purge-artifacts" });
  assert.equal(purgeUnconfirmed.status, 500);
  assert.match(purgeUnconfirmed.json.error, /confirm=true/);
  const purgeConfirmed = await callRoute("POST", {
    action: "purge-artifacts",
    payload: { confirm: true },
  });
  assert.equal(purgeConfirmed.status, 200);
  assert.equal(purgeConfirmed.json.ok, true);

  const badUrl = await callRoute("POST", {
    action: "invoke-subagent",
    payload: { mode: "custom", baseURL: "ftp://invalid", apiKey: "x", model: "m", prompt: "hi" },
  });
  assert.equal(badUrl.status, 500);
  assert.match(badUrl.json.error, /http\(s\) URL/);
  const emptyPrompt = await callRoute("POST", {
    action: "invoke-subagent",
    payload: { mode: "local", provider: "hy4", prompt: "" },
  });
  assert.equal(emptyPrompt.status, 500);
  assert.match(emptyPrompt.json.error, /提示词/);
  const missingKey = await callRoute("POST", {
    action: "invoke-subagent",
    payload: { mode: "local", provider: "hy4", prompt: "hi" },
  });
  assert.equal(missingKey.status, 500);
  assert.match(missingKey.json.error, /API Key/);

  mockModelServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: "pong" } }],
          usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
        }),
      );
    });
  });
  await new Promise((resolve) => mockModelServer.listen(0, "127.0.0.1", resolve));
  const mockPort = mockModelServer.address().port;
  const customOk = await callRoute("POST", {
    action: "invoke-subagent",
    payload: {
      mode: "custom",
      baseURL: `http://127.0.0.1:${mockPort}/v1`,
      apiKey: "test-key-not-real",
      model: "mock-model",
      prompt: "ping",
    },
  });
  assert.equal(customOk.status, 200);
  assert.equal(customOk.json.ok, true);
  assert.equal(customOk.json.result.text, "pong");
  assert.equal(customOk.json.result.model, "mock-model");
  assert.ok(
    !JSON.stringify(customOk.json).includes("test-key-not-real"),
    "API key must not be echoed back",
  );

  const presetOk = await callRoute("POST", {
    action: "invoke-subagent",
    payload: {
      kind: "preset",
      agentPreset: "cordis",
      provider: "qwen-token-plan",
      model: "qwen3.8-flash",
      prompt: "hi",
      sessionId: "ses_test",
    },
  });
  assert.equal(presetOk.status, 200);
  assert.equal(presetOk.json.ok, true);
  assert.equal(presetOk.json.result.text, "subagent result:spawn:cordis");
  assert.equal(presetOk.json.result.childId, "child_1");
  assert.equal(subagentSpecs.at(-1).agentPreset, "cordis");
  assert.equal(subagentSpecs.at(-1).provider, "spawn");
  assert.equal(subagentSpecs.at(-1).delivery, "caller");
  assert.deepEqual(subagentSpecs.at(-1).agentOptions, {
    provider: "qwen-token-plan",
    model: "qwen3.8-flash",
  });

  const oarOk = await callRoute("POST", {
    action: "invoke-subagent",
    payload: { kind: "oar", runtime: "codex", prompt: "hi", sessionId: "ses_test" },
  });
  assert.equal(oarOk.status, 200);
  assert.equal(oarOk.json.ok, true);
  assert.equal(oarOk.json.result.text, "subagent result:oar-codex:inherit");
  assert.equal(subagentSpecs.at(-1).provider, "oar-codex");
  assert.equal(subagentSpecs.at(-1).agentPreset, undefined);

  const unknownPreset = await callRoute("POST", {
    action: "invoke-subagent",
    payload: { kind: "preset", agentPreset: "missing", prompt: "hi", sessionId: "ses_test" },
  });
  assert.equal(unknownPreset.status, 500);
  assert.match(unknownPreset.json.error, /未找到子 Agent 预设/);
  const missingParent = await callRoute("POST", {
    action: "invoke-subagent",
    payload: { kind: "preset", agentPreset: "cordis", prompt: "hi", sessionId: "ses_unknown" },
  });
  assert.equal(missingParent.status, 500);
  assert.match(missingParent.json.error, /活动 Agent/);
  const unknownModel = await callRoute("POST", {
    action: "invoke-subagent",
    payload: {
      kind: "preset",
      agentPreset: "cordis",
      provider: "not-allowed",
      model: "model-x",
      prompt: "hi",
      sessionId: "ses_test",
    },
  });
  assert.equal(unknownModel.status, 500);
  assert.match(unknownModel.json.error, /模型路由不在允许列表/);

  const rebuilt = await callRoute("POST", { action: "rebuild-index" });
  assert.equal(rebuilt.status, 200);
  assert.equal(rebuilt.json.ok, true);

  const directCore = createCore({
    workspace: tmp,
    configPath,
    handoffDir,
  });
  const handoff = directCore.handoffTool();
  const handoffResult = await handoff.execute({
    next: "继续验证面板",
    decisions: ["DSH 端独立包"],
  });
  assert.equal(handoffResult.metadata.written, true);
  const handoffBody = await fs.readFile(handoffResult.metadata.path, "utf8");
  assert.match(handoffBody, /继续验证面板/);
  assert.doesNotMatch(handoffBody, /ctx_status/);

  await new Promise((resolve) => setTimeout(resolve, 900));
  console.log("smoke: DSH 工具、RAG 索引、面板与子 agent 断言全部通过");
} finally {
  if (mockModelServer) {
    await new Promise((resolve) => mockModelServer.close(() => resolve()));
  }
  for (const dispose of disposers) {
    try {
      await dispose();
    } catch {
      // 清理失败不覆盖测试结果
    }
  }
  delete global.fetch;
  await fs.rm(tmp, { recursive: true, force: true });
}
