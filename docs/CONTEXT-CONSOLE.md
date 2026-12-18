# ds-saver DSH 控制台与上下文成本治理实施指南

> 更新：2026-12-18  
> 适用代码：`<workspace>\ds-saver-dsh`  
> 当前版本：`1.0.0`  
> 读者：在新窗口执行本任务的 AI 开发者  
> 目标：把 `ds-saver-dsh` 从“可选工具集合”升级为 DeepSeek 会话的**上下文成本控制台**；第一版以结构、数据和可调用性为主，不追求用户端视觉打磨。

## 0. 新窗口启动提示词

可以直接把下面这段交给新窗口：

```text
你负责 <workspace>\ds-saver-dsh 的下一阶段开发。请先完整阅读
<workspace>\ds-saver-dsh\docs\CONTEXT-CONSOLE.md，再加载 dsh-doc skill，
按文档中的 Phase 0 → Phase 4 实施。工作区是 <workspace>，
DSH 当前安装版本是 <DSH install dir>。

这是控制台/结构性开发，不是用户端视觉优化。请优先完成：
1) 共享的 Host ContextBroker 服务；
2) AI 可调用的 ctx_console 工具；
3) 可持久化的节省账本、artifact 存储、缓存/上下文指标；
4) 面板接入同一套服务；
5) 自动工具结果 offload 的观测与开关（先观测，后自动改写）。

所有 DSH API（尤其是 tools/post-execute、TokenUsage、ToolExecution、
ToolExecutionResult、systemPrompt.section、tool-result-pruner）必须先通过
cordis_inspect_query 或已安装源码确认，不要凭空猜类型。
实现后跑 npm run check、npm test，并按文档第 9 节做验收。
```

## 1. 项目现状（执行前必须先用当前代码复核）

### 1.1 已存在的文件

```text
ds-saver-dsh/
├── package.json          # name: ds-saver-dsh，version 0.5.0，dsh.client 已声明
├── cordis.patch.yml      # Loader 行必须是根包名: name: 'ds-saver-dsh'
├── index.js              # 根导出，转出 dsh/index.js
├── core.js               # 共享纯逻辑：tree/rag/rag_index/misc/handoff/config/安全
├── dsh/
│   ├── index.js          # DSH 工具注册、apply、面板运行时挂载
│   └── panel.js          # 面板 Host 数据、Token/Subagent 事件、HTTP 路由
├── client.js             # 词元面板 Web UI（main + sidebar.panellist）
├── locale/{en,zh}.json
├── icon.svg
├── docs/
│   ├── DETAIL.md
│   └── CONTEXT-CONSOLE.md  # 本文件
├── test/{smoke.mjs,lf.mjs}
├── README.md
├── HANDOFF.md
├── CHANGELOG.md
└── LICENSE
```

### 1.2 目前已经能用的能力

- DSH 工具：`tree`、`rag`、`rag_index`、`misc`、`handoff`。
  - `tree` 支持 `save=true`，写 `<workspace>/.ds-saver/trees/`。
  - `rag` 支持 `engine=auto|scan|index`，存在新鲜索引时走本地 BM25，否则回退行匹配；保留 `filter=true`。
  - `rag_index` 支持 `status/rebuild/skeleton/usages`。
  - `misc` 支持 `paths` 与 `mode=agent`。
- 词元面板（原“记忆面板”）：
  - 侧边栏入口 `sidebar.panellist` id `ds-saver`；主面板 `main` key `ds-saver`。
  - Host 路由：`/ds-saver-dsh/panel`，GET 返回快照，POST 执行动作。
  - 数据：当前工作区 `cwd`、`.ds-saver/` 与 `.handoff/` 文件、`.ds-saver/index/rag-index.json`、Token 统计、`subagent/start/end` 调用。
- 索引数据：
  - `.ds-saver/index/rag-index.json`（完整 BM25 索引）
  - `.ds-saver/index/rag-index-summary.json`（面板轮询用的小摘要）
- 面板状态：
  - 默认 `~/.local/share/ds-saver-dsh/panel-state.json`（可用 `DS_SAVER_DATA_DIR` 改根目录）。

### 1.3 已经踩过、不能再踩的坑

**Loader 行必须写根包名。**

```yaml
- insert:
    - id: ds-saver-dsh
      name: 'ds-saver-dsh'
```

不能写 `name: 'ds-saver-dsh/dsh'`。DSH `0.2.2-rc.5` 的 `client-modules` 只把“精确包名”的 Loader 行识别为客户端来源；带 subpath 的行会被跳过。结果就是：Host 工具能加载，但侧边栏面板永远不会注册，浏览器控制台也看不到明显报错。

相关事实：

- 包根 `exports["."]` 仍应指向 `./dsh/index.js`，根包名同时加载 Host 入口。
- 当前 profile 是 `desktop`，源目录通过 link 安装到
  `<profile dir>\node_modules\ds-saver-dsh`。
- 修改 Host 代码后，如果插件已安装且没有自动 HMR，可以重新启用 bundle（`plugin_manager` `set_bundle` false → true）让 Host 重载；客户端模块变化可能需要刷新 DSH Web 页面。
- 当前 DSH 版本可从 `package.json` 或 Inspect 读取，不要假定端口号；GUI URL 可能会变。

### 1.4 当前实现的缺口

- 面板目前主要是观测：树文档、目录、Token、子 Agent 调用。
- 没有统一的“上下文成本控制层”：
  - 没有统一的下发入口给 AI 调用（AI 只能分别调用 `tree/rag/misc/handoff`）。
  - 没有自动的大工具输出识别、落盘、压缩、回读。
  - 没有节省账本和按会话/工具归因。
  - 没有缓存命中率、缓存写入、估算成本等指标展示。
  - 没有 `ctx_console` 这类覆盖“状态/artifact/节省/handoff 建议”的控制工具。
  - 没有让面板按钮和工具调用共享同一 Host 方法（目前面板动作是独立实现）。
- Token 统计从插件激活时开始，启动时只扫当前 live 会话；冷会话不会自动补录。
- 当前面板运行时只在 `webServer && connection` 同时存在时启动；自动 ContextBroker 不应依赖 Web UI 是否打开。
- `textTool` 当前不把 `exec` 传给 `run`。如果工具需要当前会话身份，必须检查 `ToolExecution` 并可把 `exec` 透传。

## 2. 目标与非目标

### 2.1 目标

1. **内化为结构**：Host 端有一个统一 `ContextBroker`（名称可调整），工具和面板都调用它。
2. **AI 可自由调用**：新增一个面向 AI 的控制工具（建议 `ctx_console`），可查询上下文、缓存、节省、artifact、handoff 建议，并可执行必要动作。
3. **工具调用替换**：
   - 策略层：AI 优先使用 `tree/rag/misc` 等低成本工具，而不是整文件 `read` 或大段 `bash` 输出。
   - 机制层：可选拦截超大工具结果，在进入会话日志前落盘，返回短引用。
4. **可测量**：节省账本、缓存命中、上下文压力、按会话/工具归因。
5. **控制台面板**：面板成为这套机制的观测和操作入口，而不只是展示树文档。
6. **缓存友好**：不能为了显示指标而把动态内容塞进系统提示，不能改写已提交的历史消息。

### 2.2 本阶段非目标

- 不做面向普通用户的视觉/交互精修，控制台可用即可。
- 不替代 DSH 内置 compaction、tool-result-pruner；优先做增量增强，并明确两者边界。
- 不实现云同步、账号、多用户权限模型。
- 不做向量 embedding 或图片描述；沿用现有 BM25 RAG。
- 不向 npm 发布、不引入运行时 npm 依赖。

## 3. 设计原则

1. **先减量，再压缩**：能不让大内容进入会话就不进入；必须在会话里出现的，才考虑落盘和摘要。
2. **只在进入日志前改写**：会话日志是唯一事实源。工具结果进入日志后再回改会破坏前缀缓存和历史一致性；自动 offload 应发生在工具结果交给会话之前（`tools/post-execute` 阶段，待确认）。
3. **前缀稳定**：不要根据当前 token 数、节省数、实时状态动态修改 system prompt；不要把动态内容放在请求最前面的系统段。面板和工具结果属于会话尾部，才是缓存友好的位置。
4. **静态策略、动态观测**：给模型的规则文本要稳定；变化的数字只在工具返回和面板里。
5. **AI 与面板共用操作**：同一个 Host 方法被工具、HTTP 路由、面板按钮调用，避免三套逻辑。
6. **安全优先**：artifact 可能包含日志、路径、源代码甚至敏感信息；必须本地存储、权限 600、panel/工具返回最小必要信息、敏感 artifact 标记并要求显式读取。
7. **不重复宿主能力**：先观察 DSH 当前 `tool-result-pruner`、compaction、tokenMeter 的实际行为，再决定是否自动改写。
8. **控制台服务于决策**：面板要回答“现在健康吗、钱花在哪、下一步该做什么”，不是堆信息。

## 4. 目标架构

### 4.1 模块边界

建议新增/重构：

```text
dsh/
├── index.js          # 注册工具、ContextBroker、hooks、面板
├── context-broker.js # 新增：ContextBroker 服务/运行时（DSH 专属）
├── artifact-store.js # 新增：artifact 落盘/读取/索引
├── metrics.js        # 新增或拆分：Token 累计、缓存指标、节省账本
└── panel.js          # 复用 broker；HTTP 路由和快照调用 broker
```

- **DSH 专属**代码放 `dsh/`：会话事件、`tools/post-execute`、`toolMeter`、面板。
- `core.js` 只放与平台无关的纯逻辑（RAG、tree、misc、handoff、安全、配置）。控制台和会话指标不要塞进 `core.js`，否则后续与 `ds-saver-opencode` 同步 hash 会复杂。
- 当前 `dsh/panel.js` 里的 token/subagent 状态和 metrics 可以逐步迁移到 `metrics.js` 或 `context-broker.js`；迁移时保留旧 `panel-state.json` 读取兼容。

### 4.2 ContextBroker 方法（建议契约）

在 `apply()` 内创建一个 runtime 对象；如果后续需要跨插件访问，再检查 Cordis Service 规范并提供服务。第一版工具和面板直接持有同一个对象即可。

建议方法：

```js
status(sessionId?)        // 当前/指定会话：token、缓存、压力、节省汇总、策略
savings(sessionId?, limit?) // 节省账本
artifacts(sessionId?, limit?) // artifact 列表（不返回完整正文）
readArtifact(artifactId, { offset, limit }) // 受控读取
offload({ text, label, tool, sessionId, sensitive? }) // 手动/自动落盘
handoffPlan(sessionId?)   // 是否建议 handoff，以及最小交接摘要
recordUsage(session, event) // 已有 session/event 逻辑
recordToolOutput(exec, result) // 自动 offload 入口（Phase 2）
```

返回值必须是纯 JSON 可序列化对象，便于工具、HTTP、面板共用。

### 4.3 Artifact 存储

建议位置：

```text
<workspace>/.ds-saver/artifacts/<id>.txt
<workspace>/.ds-saver/artifacts/<id>.json
```

- `<id>`：时间戳 + 随机/哈希，不能直接由用户输入作为路径；`readArtifact` 只接受符合 ID 规则的字符串，防目录穿越。
- 内容文件权限 600；metadata 记录：`id`, `ts`, `sessionId`, `tool`, `label`, `bytes`, `chars`, `estimatedTokens`, `sensitive`, `source`, `head`.
- 不要让 ledger 存完整正文。
- 敏感内容（用 `SECRET_CONTENT` 或现有安全函数判断）：
  - 允许本地落盘也可以，但必须标记 `sensitive: true`；
  - 面板只显示大小/时间/“需要显式读取”，不显示预览；
  - 不送便宜模型做摘要；
  - `readArtifact` 必须显式调用并受 workspace 边界约束。
- `ds-saver` 自己的索引/日志/配置路径应继续被安全正则覆盖；不要错误地把 `.ds-saver/artifacts` 当作可索引正文。

### 4.4 节省账本

建议 append-only 文件：

```text
~/.local/share/ds-saver-dsh/savings.jsonl
```

每条记录：

```json
{
  "version": 1,
  "ts": "2026-12-18T...",
  "sessionId": "ses_...",
  "tool": "bash",
  "artifactId": "art_...",
  "originalChars": 72000,
  "originalTokensEst": 18000,
  "emittedChars": 1400,
  "emittedTokensEst": 350,
  "savedTokensEst": 17650,
  "mode": "offload",
  "note": "head+tail preview; original in artifact"
}
```

要求：

- 明确区分 `estimated` 与真实 usage；当前没有可靠 tokenizer 时标注 `Est`。
- 可先用确定性估算函数（例如 CJK 字符按 1 token、其他字符按 4 字符/token）。若 `ctx.tokenMeter` 有对文本/消息的测量能力，优先使用真实测量并验证。
- 面板显示：本次/累计节省、最近 N 条、按工具汇总。
- 说明乘数效应：一个大结果被压缩后，不只当前请求少带，后续每一轮也少带这部分前缀；但只有证明没有回读原文时才成立。

### 4.5 Token / 缓存指标

现有 `session/event` 中 `assistant/message.data.usage` 提供 `TokenUsage`：

- `inputTokens`
- `outputTokens`
- `totalTokens?`
- `cacheReadTokens?`
- `cacheWriteTokens?`
- `reasoningTokens?`

**先验证语义再算命中率**：确认 `inputTokens` 是否已经包含缓存读取 token。两种常见口径：

- 若 `inputTokens` 是总输入（含缓存）：`hitRatio = cacheReadTokens / inputTokens`
- 若 `inputTokens` 不含缓存：`hitRatio = cacheReadTokens / (inputTokens + cacheReadTokens)`

只选择一个公式，写在 `metrics.js` 顶部注释和测试里，面板标签要准确，不要混用。

同时记录：

- 每会话累计：input/output/cacheRead/cacheWrite/reasoning/total、步数、最后活动时间。
- 当前 live 会话的 `ctx.tokenMeter.contextPressure(session)` → `pressureTokens/contextWindow`。
- 可选：`cacheWriteTokens`、工具调用次数、按工具输出大小。

### 4.6 自动工具结果 offload（Phase 2，先观测后启用）

目标：超大工具输出在进入会话日志之前变成“短摘要/引用 + artifact”。

先用 Inspect 确认：

```text
Event.listEvents({ event: "tools/post-execute" })
Event.listEvents({ event: "tools/result" })
```

重点确认：

- `tools/post-execute` 的 waterfall 参数：`exec`, `result`, `next()`。
- `PostToolDecision` 的精确字段；如何返回“替换后的 result”而不丢掉其它字段。
- `ToolExecution` 中如何拿到当前 session / agent / tool name / cwd。
- `ToolExecutionResult` 中文本内容的结构（content blocks？metadata？error？）。
- 内置 `tool-result-pruner` 是否已经处理大输出，它在哪个阶段、什么阈值、是否保留 artifact。先读它的源码/README，再决定边界。

启用顺序：

1. **观测模式**：`tools/post-execute` 里只读取/记录，不改结果；统计每个工具的输出大小、比例。
2. **手动 offload 模式**：先通过 `ctx_console offload` 或面板动作验证产物与账本。
3. **自动模式**：配置开启后，才替换超大结果。

建议策略：

- 跳过本插件自己的工具（`tree`, `rag`, `rag_index`, `misc`, `handoff`, `ctx_console`），避免递归压缩。
- 默认不处理 error 结果；至少保留错误码、错误状态和退出码信息。
- 小输出不处理；阈值可配置（例如按字符数/估算 token）。
- 保留首尾预览或关键行，完整内容存 artifact。
- 保留内容块中的非文本块（图片、文件附件），不要粗暴重建整个 result。
- 避免同一结果重复 offload：在结果 metadata 或有标记的文本前缀中识别；或者只处理原始结果、不处理已带 `artifact:` 引用的结果。
- 任何改写都必须保留 tool result 的语义和可追溯性；如果无法确认 result 类型，宁可先不自动改写。
- `tools/result` 是观察事件，不是改写点；不要在这里改结果。

### 4.7 AI 可调用的控制工具

建议新增工具名：`ctx_console`（先查 Tool.listTools 确认没有冲突）。

建议参数：

```ts
{
  action: "status" | "savings" | "artifacts" | "read_artifact"
        | "offload" | "handoff_plan" | "purge";
  session_id?: string;       // 省略时用当前调用会话；跨会话必须校验权限
  artifact_id?: string;
  text?: string;
  label?: string;
  limit?: number;
  offset?: number;
}
```

工具返回建议为紧凑文本或 JSON 字符串，不要默认返回完整 artifact。

动作语义：

- `status`：当前会话 token/缓存/压力/节省摘要。
- `savings`：节省账本（最近 N 条 + 汇总）。
- `artifacts`：artifact 列表（id、tool、大小、时间、sensitive、是否有 head）。
- `read_artifact`：按 id 读内容，必须大小受限、支持 offset/limit。
- `offload`：把给定文本手动落盘，返回 id 和摘要。
- `handoff_plan`：返回“是否建议 handoff”、当前压力/剩余额度/最小交接要点；不直接创建新会话。
- `purge`：清理旧 artifact（可选，第二阶段再做；必须有确认/上限）。

同时保留现有工具。工具描述中可以直接提示模型：

- 先 `tree` 看结构，再 `rag` 定位，再按需读指定文件；
- 大段日志先用 `misc`；
- 需要完整 artifact 时才 `ctx_console read_artifact`。

### 4.8 面板控制台

保留现有面板框架和 `client.js`，但把数据源统一到 ContextBroker。控制台建议分区：

1. **会话状态**：当前 live 会话、上下文压力、token 明细、缓存命中率、节省汇总。
2. **节省账本 / Artifacts**：最近 offload 列表（tool、原大小、保存估算、artifact id、时间）；artifact 列表和 head 预览；未来可加“打开/复制引用”。
3. **本地索引**：保留现有索引统计、索引文件列表、树文档、重建索引、保存当前树。
4. **子 Agent 调用**：保留现有列表。
5. **动作区**：刷新、保存树、重建索引、生成 handoff 建议、清理 artifact（可选）。
6. **整体记忆目录**：保留 `.ds-saver` / `.handoff` 文件列表。

HTTP 路由继续使用 `/ds-saver-dsh/panel`，继续通过 `connection.requestRejection(req)` 保护。最好让路由动作调用 ContextBroker 的同一方法；工具和面板不复制逻辑。

“面向用户端后续再考虑优化”：控制台先保证功能正确、信息可读；无需重做整体布局，但要修复明显溢出/可访问性问题（沿用现有主题 token，不要引入字面色）。

## 5. 实施阶段（按顺序执行）

### Phase 0：侦察与确认（不要写业务代码前跳过）

1. 阅读当前：
   - `core.js`
   - `dsh/index.js`
   - `dsh/panel.js`
   - `client.js`
   - `package.json`, `cordis.patch.yml`
   - `README.md`, `HANDOFF.md`
2. 加载 `dsh-doc` skill。
3. 使用 `cordis_inspect_query` 确认：
   - Host Service：`tools`, `tokenMeter`, `sessions`, `sessionQuery`, `subagents`, `workingDirectory`。
   - Host Event：`session/event`, `tools/post-execute`, `tools/result`, `subagent/start`, `subagent/end`。
   - Client Slots：`main`, `sidebar.panellist`。
   - 当前工具列表，确认 `ctx_console` 不冲突。
4. 阅读已安装源码（ASAR 内）确认：
   - `PostToolDecision` / `ToolExecution` / `ToolExecutionResult` 精确结构。
   - `tokenMeter.estimateMessage`、`measure`、`contextPressure` 的能力。
   - `tool-result-pruner` 的行为与阈值。
   - `systemPrompt.section` 如果要加静态策略文本。
   - 当前 `apply`/插件服务的生命周期规范。
5. 在文档中记录“待确认事项”的结论；确认不了就标注，不要猜。

**Phase 0 退出条件**：已确认 post-execute 改写方式、当前会话身份获取方式、usage 字段口径、内置 pruner 行为，形成一份短实现清单。

### Phase 1：ContextBroker + ArtifactStore + Metrics + ctx_console

- 新增 DSH 专属 `dsh/context-broker.js`、`dsh/artifact-store.js`，必要时拆 `metrics.js`。
- 把现有 token/subagent 采集从 `panel.js` 抽出，或让 panel 依赖新 broker。
- 实现 artifact 落盘/读取/列表、savings.jsonl、缓存指标。
- 注册 `ctx_console` 工具；检查当前会话身份（把 exec 透传给 run，或用 `ctx.agents.currentInitiator()`，以 Inspect 确认后的方式为准）。
- 为 ContextBroker 写直接单元测试（可不经过工具层）。

**退出标准**：离线可以创建 artifact、写账本、读回、统计节省；`ctx_console` 可返回 JSON/紧凑结果；原有 5 个工具和 panel 不回归。

### Phase 2：自动 offload 观测与启用

- 先加 `tools/post-execute` 观测 listener（只统计不修改）。
- 确认内置 pruner 不重复后，加可配置的自动 offload。
- 默认配置建议：自动 offload 先关闭或只在显式配置阈值开启；阈值、skipTools、预览长度、是否允许敏感 artifact 可配置。
- 写入账本；验证不破坏错误结果、非文本块、图片和元数据。
- 考虑 `DS_SAVER_OFFLOAD` 环境变量或 config 配置；不要修改 profile 文件以外的用户文件。

**退出标准**：自动模式开启后一个大结果只剩简短结果 + artifact 引用；关闭时行为与现在一致；账本可查；无重复 offload；错误结果完整。

### Phase 3：控制台面板

- 面板快照增加 broker 数据：会话缓存指标、节省账本、artifact 列表、handoff 建议。
- 面板动作与工具共用 broker 方法。
- 保持现有三区（本地索引、当前 Token 用量、子 Agent 调用）的可用性，并把新数据放进合理位置，不要破坏已有路由和 slot ID。
- 控制面板视觉保持功能优先；不引入新的客户端依赖、不使用字面色、不 `require` Harness Client 包。
- 需要时只做一次用户交互/UI 评审（按 dsh-doc 的 verification 要求），并说明视觉验证限制。

**退出标准**：刷新页面后 sidebar/main slot 仍能注册；面板能看到节省和缓存数据；按钮动作有结果反馈。

### Phase 4：AI 使用策略与 handoff 联动

- 在工具 description 或静态 prompt section 中写明：
  - 先结构后内容：`tree` → `rag` → 按需 `read`。
  - 大日志/大输出先 `misc` 或 `ctx_console offload`。
  - 接近上下文压力阈值时调用 `handoff_plan` / `handoff`。
  - 需要完整内容才 `ctx_console read_artifact`。
- 静态文本必须稳定；绝不放动态 token 数字。
- `handoff` 与现有 `handoff` 工具对接；不要自动创建新会话，除非后续单独设计并确认 DSH 能力。
- 可选：将 `misc`/subagent 路由说明写入控制台帮助，不改变现有模型行为。

**退出标准**：模型可通过工具发现/使用新控制面；没有动态系统提示破坏前缀缓存；handoff 建议有数据支撑。

## 6. 数据与 API 契约建议

### 6.1 当前会话识别

- 优先使用工具执行上下文（`ToolExecution` / agent）提供的会话身份；如果确认不了，再使用 `ctx.agents.currentInitiator()`。
- 面板使用“最近活动的 live session `cwd`”选择当前工作区；这已在现有 `resolveWorkspace()` 中采用，保留一致性。
- 跨会话读取必须做权限/存在性校验，不信任客户端传入的任意 session id。

### 6.2 配置

尽量复用当前配置机制：

- `DS_SAVER_CONFIG` → `~/.config/ds-saver-dsh/config.json` → 旧 OpenCode 回退。
- 新增控制项可放 config 的 `console` 或 `offload` 段；同时允许环境变量 `DS_SAVER_*` 覆盖。
- 用户配置不写入仓库；默认值保守。
- 不要通过 npm 引入配置库。

### 6.3 缓存安全

- 不修改已经写入 session log 的事件。
- 不在 `systemPrompt.section()` 中使用每轮变化的值。
- 不改变已有工具体系的排序/定义去制造无谓 prefix 变化。
- 需要“给模型看”的动态指标时，用工具结果或面板；不要插到请求开头。
- 对 offload 后的引用使用稳定格式，避免每次随机不同导致无意义差异。

## 7. 安全与边界

- workspace 内 artifact 路径必须经过 `resolveToolPath` 或等价校验，限制在 `<workspace>/.ds-saver/artifacts`。
- 敏感路径/内容沿用 `core.js` 的 `SECRET_PATH` / `SECRET_CONTENT`；不要让 `rag` / `tree` / `misc` / 新工具绕过。
- artifact 权限 600；savings ledger 权限 600；不要写进 Git。
- 面板/HTTP：
  - 继续用 `connection.requestRejection(req)`。
  - 不返回不必要的完整 artifact 正文。
  - 不把绝对用户路径、密钥、prompt 正文写进日志/账本。
- 自动 offload 不处理或单独标记敏感结果；不要将敏感 artifact 自动送给便宜模型摘要。
- 不要修改 profile 配置文件；插件安装/启停用 `plugin_manager` 或用户明确要求的命令。

## 8. 必须避免的坑（清单）

- [ ] `cordis.patch.yml` 用了 subpath 行名（会导致客户端面板不注册）。
- [ ] 把 DSH 会话事件逻辑塞进 `core.js`，影响与 OpenCode 同步。
- [ ] 在 system prompt 中注入当前 token 数/节省数。
- [ ] 在 `tools/result` 中改写结果（它应只是观察）。
- [ ] 没确认 `PostToolDecision` 字段就重构 result，丢掉 metadata/error/图片。
- [ ] 让 `ctx_console` 递归处理自己的输出。
- [ ] 把 artifact 内容直接塞回面板快照或 ledger。
- [ ] 用错误公式计算 cache hit ratio。
- [ ] 只统计 immediate saved tokens，却宣称已经节省了累计上下文。
- [ ] 忽略 DSH 内置 `tool-result-pruner` / compaction，重复截断造成数据丢失。
- [ ] 修改已提交历史来“修正”旧结果。

## 9. 验收清单

### 9.1 离线测试

在 `ds-saver-dsh` 目录执行：

```powershell
npm run check
npm test
```

并新增至少以下测试（可放在 `test/smoke.mjs` 或新测试文件）：

1. `ctx_console` 工具注册且 action 校验正确。
2. Artifact 写入/读取/路径越界拒绝/敏感标记。
3. Savings ledger 生成一条记录，字段包含 original/emitted/saved 估算。
4. 使用假 `assistant/message` usage 验证 token 累计与 cache 命中公式。
5. 自动 offload 未启用时结果不变；启用后大结果变成引用 + artifact 存在；小结果/错误结果不变。
6. 面板 GET 快照包含新增指标，POST 动作调用同一 broker 方法。
7. 现有 tree/rag/rag_index/misc/handoff 与面板旧功能不回归。
8. patch 行名回归断言：`name: 'ds-saver-dsh'`，不是 `ds-saver-dsh/dsh`。

### 9.2 真机验证

1. 使用 `plugin_manager` 安装/更新本地 bundle，确认状态为 enabled/applied。
2. 检查 Host 日志无应用错误；检查 `client` slot：
   - `sidebar.panellist` 有 `id: ds-saver`
   - `main` 有 `key: ds-saver`
3. 刷新 DSH Web 页面；进入“词元面板”，确认：
   - 当前会话 Token/缓存/节省数据出现；
   - 保存树、重建索引、刷新动作有反馈；
   - 新增 artifact/节省区域可显示；
   - 刷新不导致 slot crash。
4. 在当前会话实际产生一次大工具输出，验证：
   - 自动模式开启时，会话里只看到简短引用；
   - artifact 可读，账本有记录；
   - 注意不要为了测试把敏感信息写进 artifact 或日志。
5. 若没有浏览器控制，明确报告“视觉渲染未验证”，但给出 slot 和路由检查证据。

## 10. 常用环境与命令

```powershell
# 工作区
cd <workspace>
cd .\ds-saver-dsh

# 语法/行尾检查
npm run check

# 离线 smoke
npm test

# 查看插件 bundle / 状态（通过插件管理工具）
# plugin_manager list_bundles / set_bundle
```

当前 DSH 安装：

- DSH 安装目录：`<DSH install dir>`
- 版本：`0.2.2-rc.5`
- Profile：`desktop`
- Profile 目录：`<profile dir>`
- 源码安装：`link:<workspace>\ds-saver-dsh`
- 客户端模块注册依赖根包名 `ds-saver-dsh`。

如果已安装 bundle 且需要重载 Host：

```text
plugin_manager set_bundle(ds-saver-dsh, enabled=false)
plugin_manager set_bundle(ds-saver-dsh, enabled=true)
```

客户端更新后，很可能需要刷新 DSH Web 页面；不要假设 `pnpm run dev:web` 正在运行。

## 11. 交付物

完成后至少交付：

- [ ] `dsh/context-broker.js`（或等价模块）与明确的方法契约。
- [ ] artifact store、savings ledger、缓存/Token 指标。
- [ ] `ctx_console` 工具，工具动作与面板共用 Host 方法。
- [ ] 自动 offload 观测/开关（至少做到观测 + 可配置启用；确认可安全改写后启用）。
- [ ] 面板新增指标和操作，保持原有工具/面板可用。
- [ ] 新增测试，`npm run check` 与 `npm test` 通过。
- [ ] 更新 `README.md`、`HANDOFF.md`、本指南（若实现细节与这里不同，必须回写真实状态）。
- [ ] 真机验证记录：slot 检查、工具调用、route 检查、无法验证的部分明确标注。

---

### 给后续执行者的最后提醒

这个插件的核心不是“做很多工具”，而是让主模型**少看见不该看见的内容**，同时让 DeepSeek 的**前缀缓存保持稳定**。所有控制台指标和 artifact 功能都应服务于这两个目标；如果一个新功能会增加主会话的固定前缀、改写历史，或让模型在无必要时回读大文本，就应重新评估。

---

## 12. 实施记录（2026-12-18，版本 0.6.0）

### 12.1 Phase 0 待确认事项结论（已通过 Inspect 与安装源码确认）

- **TokenUsage 口径**：`@deepseek-ai/dsh-llm` 的 `src/types.ts` 明确说明计数互斥：`inputTokens` 是未缓存输入，缓存输入单独上报为 `cacheReadTokens` / `cacheWriteTokens`。本实现固定使用
  `hitRatio = cacheReadTokens / (inputTokens + cacheReadTokens + cacheWriteTokens)`，公式写在 `dsh/metrics.js` 顶部注释与测试中。
- **PostToolDecision / post-execute**：`tools/post-execute` 是 waterfall，签名为 `(exec, result, next)`；`accept` 可选 `content: ContentBlock[]` 或 `value: JsonValue`，二者不能同时出现。返回 `content` 只替换模型可见内容，保留原 `value`/`meta`；失败结果不能替换 `value`。本插件始终 `await next()` 后再决定是否替换 `content`，自身工具、错误结果、PTC 子调用和已带 spill/offload 引用的结果不改写。
- **当前会话身份**：`ToolExecution.agent?.id` 即 SessionId；工具 `execute` 已透传 `exec`。缺失时回退 `ctx.agents.currentInitiator()?.id`。
- **工具结果结构**：`ToolExecutionResult` 为 success/failure；`content` 是 `ContentBlock[]`，文本块为 `{ type: "text", text }`。本实现只替换文本块，保留图片等非文本块顺序。
- **内置能力边界**：
  - `dsh-compaction-tool-result-pruner` 只在 compaction 触发时裁剪会话日志（以 `tool/result` replace 事件回写），不是进入日志前改写。
  - 当前 profile 已启用 `dsh-spill-policy`（prepend 的 post-execute listener）：按 token 预算保留首尾并写 recovery 文件。本插件检测到其 notice（`Full formatted result stored at:`）或自身 `[ds-saver offload]` 标记后跳过，避免重复。
  - `systemPrompt.section` 可用，但本实现选择工具 description 承载静态策略，避免任何系统提示前缀变化。
- **名称冲突**：`Tool.listTools` 确认不存在 `ctx_console`。
- **Client Slots**：`main`（keyed）与 `sidebar.panellist`（list）在插件重新启用后均观察到 active 的 `ds-saver` 注册。

### 12.2 实际实现与约定

- 模块：`dsh/context-broker.js`（ContextBroker）、`dsh/artifact-store.js`（artifact 落盘/读取/列表/清理）、`dsh/metrics.js`（估算/usage/缓存公式与旧状态兼容）。
- ContextBroker 方法：`status`、`savings`、`artifacts`、`readArtifact`、`offload`、`handoffPlan`、`purgeArtifacts`、`recordUsage`、`recordToolOutput`、`snapshot`、`start`、`flush`、`dispose`。
- Artifact：`<workspace>/.ds-saver/artifacts/<id>.txt|.json`，id 形如 `art_YYYYMMDD-HHMMSS-xxxxxxxx`；敏感内容标记 `sensitive` 且不写 `head`；`readArtifact` 接受字符 `offset/limit`（默认 8000，上限 32000）。
- 节省账本：`<dataDir>/savings.jsonl`，append-only，权限 600；`savedTokensEst = originalTokensEst - emittedTokensEst`，明确标注估算。
- 自动 offload 配置：配置文件中 `offload` 或 `console.offload` 段；环境变量 `DS_SAVER_OFFLOAD=observe|auto|off` 与 `DS_SAVER_OFFLOAD_THRESHOLD`。默认 `observe`；`auto` 默认阈值 12000 字符、head 1200 / tail 400 字符、`allowSensitive: false`、跳过自身工具。
- 面板：GET 快照合并 broker 数据（`tokens.cache`、`savings`、`artifacts`、`handoff`、`offload`、`toolOutputs`）；POST 支持 `refresh`、`save-tree`、`rebuild-index`、`handoff-plan`、`purge-artifacts`，其中控制台动作直接调用 broker。旧 `panel-state.json` 自动兼容并补充 `toolOutputs`。
- 安全：`core.js` 新增并导出 `isSensitiveText(text)`，`assertNoSecrets` 复用同一实现；artifact/账本权限 600。

### 12.3 与指南不同的细节

- 缓存命中率分母把 `cacheWriteTokens` 也纳入 prompt 输入（比指南举例的 `input+cacheRead` 更完整，符合 DSH 字段互斥语义），全项目只使用这一公式。
- 自动 offload 默认跳过 `exec.parent !== undefined` 的 PTC 子调用；指南要求保留非文本块与不重复 offload，本实现通过只替换文本块和检测 spill/offload 标记满足。
- `purge` 使用固定 30 天上限 + 单次最多 500 条（工具 `limit` 可调），不提供无上限删除。
- 未新增动态系统提示段；AI 使用策略写在工具 description 中。
- 视觉渲染未在浏览器中验证；验证了 slot 注册、工具可发现性与离线路由测试。

### 12.4 验收状态

- `npm run check` 通过。
- `npm test` 通过（smoke + console 新测试）。
- 真机：bundle 重新启用 applied；`ctx_console` 出现在 `Tool.listTools`；`sidebar.panellist` 与 `main` 的 `ds-saver` slot active；实际调用 `ctx_console` 的 `status` / `handoff_plan` / `offload` / `read_artifact` / `artifacts` / `savings` 均成功；从无凭证 shell 请求面板路由返回 403（连接保护生效，认证后 GET/POST 与页面渲染未用浏览器验证）。

### 12.5 0.6.1 追加优化

- 自动 offload 默认跳过 `read`；文本块与非文本块交错时跳过替换，避免改变图片/文本相对顺序。
- 与 Host spill 的关系改为“默认二选一、保留共存”：`offload.hostSpill` 默认 `"prefer"`，检测到 `ctx.spillStore` 时让 `dsh-spill-policy` 处理，本插件不重复写 artifact；`"coexist"` 允许两者并存。环境变量 `DS_SAVER_OFFLOAD_HOST_SPILL`。
- 会话 `lastUsage` 与 `cache.last` 提供最近一次缓存命中率；账本增加 `deltaTokensEst`/`beneficial`，`artifact-reads.jsonl` 记录回读，汇总 `netSavedTokensEst`。
- 面板显示按工具输出观测、无收益标记、回读次数/净节省与 host spill 状态；`purge-artifacts` 需要 `confirm: true` 且客户端先确认；`handoff-plan` 使用与快照一致的 active session。

### 12.6 0.7.0 记忆树

- 新增工作区记忆索引 `.ds-saver/memory/index.json`：`sessions[sessionId].calls[callId]` 规范化存储调用路径（tool/layer/inputPreview/seq/status）与输出摘要（chars/tokensEst/preview/sensitive/isError），按主键查找，借鉴 SQL 索引而不引入 SQLite 或运行时依赖。
- ContextBroker 监听 `session/event` 的 `tool/call` 与 `tool/result`，增量写入记忆索引；敏感输出不保留预览。
- 新增 `buildMemoryTree` 投影：根节点主 LLM；L0 当前事实（本机/工作区/模型/任务/压力）、L1 索引（L1 工具调用、树文档、RAG 索引、记忆文件）、L2 内容（L2 工具调用、artifact）、子 Agent 调用路径。
- 词元面板新增记忆树卡片，节点可折叠/展开；快照新增 `memoryTree`；不新增客户端依赖。
- 测试覆盖 tool/call/tool/result 索引、L0/L1/L2 节点与子 Agent 路径。

### 12.7 0.7.1 面板美化

- 面板改为 Tab 分区（概览 / 记忆树 / 上下文与节省 / 本地索引 / 子 Agent），顶部概览用 KPI 卡片和动态图表承载主要信息，降低纵向堆叠。
- 图表全部用 React + SVG/CSS 自绘，不引入客户端依赖：上下文压力环、缓存命中环、缓存命中趋势折线、Token 构成堆叠条、按工具节省条形、记忆层分布条形、按工具输出观测。
- 会话状态新增 `cache.history`（最近 40 条 assistant usage 的命中率），用于趋势图；`metrics.js` 的旧状态合并逻辑补齐该字段。

### 12.8 0.7.2 简化与术语统一

- 概览首屏只保留 4 张 KPI 卡 + 缓存趋势/词元构成两张图；按工具节省与最近保存记录移到“上下文与节省”Tab，记忆层分布移到“记忆树”Tab。
- 中文界面统一翻译：交接、文本产物、词元、自动保存；记忆树节点标题/状态与 badge/layer 标签本地化。
- 会话标题限制两行，KPI 卡去除重复标签与冗余 tag。

### 12.9 0.7.3 真机测试与 RAG 新鲜度修复

- 真机逐一调用 `tree`（save=true）、`rag_index`（status/skeleton/usages/rebuild）、`rag`、`handoff`（write=false/true）、`ctx_console`（status/savings/artifacts/offload/read_artifact/handoff_plan/purge 及错误会话/无效 artifact 校验）；`misc` 因缺少 TOKENHUB/MIMO/DASHSCOPE Key 失败（预期）。
- 发现 `rag_index status` 在 rebuild 后仍 stale。原因：`buildRagIndex` 跳过超过 512KB 或含 NUL 的文件，而 `checkRagIndexFresh` 用未过滤的文件数比较 `index.docs.length`；`skipped:35` 使索引永远被判定不新鲜，`rag` 回退行匹配。
- 已修复 `checkRagIndexFresh`：按 build 同样的规则跳过不入索引文件、逐个核对 mtime/size，并检查索引内文件仍存在；新增回归测试。真机重启后即可验证 `stale:false`。

### 12.10 0.7.4 目录树快照“最新为准”

- 旧实现每次 `tree save=true` 新建时间戳 `.md` 文件，面板列出最多 12 份，造成多份重复目录树。
- 改为固定 `tree-latest-<workspace>.md`：保存后清理旧的 `tree-*.md`，面板只读取最新一份（旧的 timestamp 快照也会在读取时只取最新）。
- 修复 `saveTreeSnapshot` 未使用 `path` 参数的问题：`tree path=子目录 save=true` 现在保存的是该子目录的树，而不是工作区根；快照头部记录目标路径与 depth/maxEntries。

### 12.11 0.7.5 新会话记忆发现

- 真机独立 subagent 测试发现：新会话的 `ctx_console artifacts/savings` 默认只统计当前会话；`tree`/`rag` 从根目录不会发现 `.handoff`/`.ds-saver`；已知旧 session id 或隐藏路径时读取可用，但缺少统一发现层。
- 新增 `ctx_console action="memory"`：工作区级返回 `sessions`、`handoffs`、`artifacts`、`tree`、`ragIndex`、`memoryIndex`、`recentCalls`；新会话可据此用 `read` / `read_artifact` 读取历史记忆。
- 保留 `artifacts`/`savings` 默认按当前会话统计；跨会话查询仍可显式传 `session_id`。

### 12.12 0.7.6 长期运行优化

- 真机记忆索引 228 次调用（L1 31 / L2 197，edit 112 次）触发展示与存储优化。
- 存储：每会话保留 200 条、最多 30 个会话；超出部分进入 `rollup`（calls/L1/L2/chars/byTool），防止 `.ds-saver/memory/index.json` 无限增长。
- 展示：每层最近 30 条调用、20 个文本产物，其余生成归档摘要节点；`stats` 新增 `callsTotal` / `callsVisible` / `archivedCalls` / `artifactsTotal`。
- 性能：节省账本与回读记录内存缓存；面板快照只给当前会话附 `cache.history`。

### 12.13 0.7.7 核心降本机制与官方 spill 精确让位

- 真机确认当前安装的 `dsh-base` 中 `spill-policy` 配置了 `maxInlineTokens: 12500`，官方策略实际启用；本插件 `mode=auto`、`hostSpill=prefer` 时 `hostSpillPolicyActive=true` / `autoActive=false`，正确让位（工具结果出现官方 spill notice）。旧检测只看 `spillStore`，在未配置阈值的 profile 下会误让位；改为通过 `configEditor.configuration()` 检查官方策略是否真正启用。
- 默认 `offload.mode = "auto"`；`hostSpill = "prefer"` 仅在官方策略启用时让位，否则本插件接管；保留 `observe`/`off` 与 `coexist`。
- 快照新增 `hostSpillPolicyActive`，面板同步显示“已启用/未配置阈值”。
- 缓存不变量不变：静态工具描述、不写 system prompt、不改已提交历史、不自动注入记忆；压缩只发生在工具结果进入日志前。
- 0.7.8：官方 spill 策略启用状态缓存 30 秒，`app-boot/config-reload` 时失效，避免每个工具结果都读取 profile 配置。
- 0.7.10：面板 Host 路由改用 `ctx.inject(["webServer","connection"])` 注册，修复重启后服务激活顺序导致的 `/ds-saver-dsh/panel` 404。
- 0.7.11：新增子 Agent 调用页与 `invoke-subagent` 动作；本地配置模式走 `core.loadConfig()`/`core.callWithFallback()`，手动模式接受 OpenAI 兼容 baseURL/key/model，密钥不持久化、不回显。
- 0.7.12：调用页改为优先发现真实子 Agent——`agentPresets`（实际预设）、`oarRuntimes`（OAR 运行时）、`subagentTools`（当前 scope 的工具与 runtime enum）、`subagentModels`（allowedModels 模型路由）；`kind=preset/oar` 通过 `ctx.subagents.startActivation` 启动并等待结果，`local/custom` 保留为补充。
