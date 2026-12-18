# ds-saver-dsh

DeepSeek Harness（DSH）的上下文成本控制台。

`ds-saver-dsh` 面向长期代码操作：把超大工具结果在进入会话日志前压缩为“预览 + 本地文本产物”，提供本地 RAG、目录树快照、可快速检索的 L0/L1/L2 记忆索引，以及词元面板。它的核心目标不是“塞更多上下文”，而是**少读、少抄、少猜，同时尽量保持 DeepSeek 前缀缓存命中**。

> 本包与 OpenCode 端的 `ds-saver-opencode` 分仓维护，互不 import、不建立 npm 依赖。共享的纯逻辑副本在 `core.js`；实现细节与设计记录见 [docs/CONTEXT-CONSOLE.md](docs/CONTEXT-CONSOLE.md)、[docs/DETAIL.md](docs/DETAIL.md) 和 [CHANGELOG.md](CHANGELOG.md)。

## 版本与兼容性

| 项目 | 值 |
|---|---|
| 包名 | `ds-saver-dsh` |
| 版本 | `1.0.0` |
| DSH | `>=0.2.2-rc.5 <0.3.0-0` |
| Node.js | `>=20` |
| 运行时 npm 依赖 | 无 |
| 面板 | 需要 DSH Web / Desktop 的 Web 服务 |
| 使用方式 | DSH bundle 插件（Host 工具 + Web 客户端面板） |

## 为什么需要它

- **工具输出越长，后续每一轮越贵。** DSH 的会话历史会重复带入已提交内容；本插件在工具结果进入日志之前提供自动保存路径，大结果只保留预览和 artifact 引用。
- **长期会话需要记忆，但自动注入记忆会破坏前缀缓存。** 记忆索引、记忆树、RAG 和目录树都只在显式调用时使用，不自动修改系统提示或已提交历史。
- **新会话找不到旧上下文。** `ctx_console action="memory"` 按工作区发现历史会话、交接文档、文本产物、最新目录树和 RAG 索引。
- **成本不可见。** 词元面板展示上下文压力、缓存命中、节省估算、回读成本和记忆节点，避免只凭感觉使用上下文。
- **子 Agent 不一定自动被选中。** 面板的“调用”页直接列出当前用户可用的 DSH Agent 预设、外部 OAR 运行时和模型路由，允许手动选择并真实启动子 Agent。

## 功能总览

| 能力 | 说明 |
|---|---|
| 词元面板 | 侧边栏面板：概览、记忆树、上下文与节省、本地索引、子 Agent、调用 |
| 上下文成本控制台 | `ctx_console` 工具，统一查询状态、节省、artifact、交接建议和新会话记忆发现 |
| 自动工具结果保存 | 在工具结果进入会话日志前生成预览 + artifact，默认 `auto`，并遵守官方 spill 策略 |
| 记忆索引 | `.ds-saver/memory/index.json`，按 session / callId 存储调用路径和 L0/L1/L2 摘要 |
| 记忆树 | 以主 LLM 为根，展示当前事实、索引块、内容块、调用路径和子 Agent 子树 |
| 新会话历史发现 | `ctx_console action="memory"` 发现历史 session、handoff、artifact、tree、RAG 和最近调用 |
| 本地 RAG | BM25 索引 + 行匹配回退 + 可选便宜模型筛选 + `skeleton` / `usages` |
| 目录树 | `tree` 输出紧凑目录树，`save=true` 保存为最新快照 |
| 交接 | `handoff` 生成紧凑 Markdown 交接文档，`handoff_plan` 给出建议 |
| 子 Agent | 记录 `subagent/start`、`subagent/end`；调用页可手动启动 DSH 子 Agent 或外部 OAR 运行时 |
| 缓存观测 | 累计/最近缓存命中率、上下文压力、usage 历史（每会话最近 40 条） |

## 模型可见工具

| 工具 | 主要参数 | 作用 |
|---|---|---|
| `ctx_console` | `action`、`session_id`、`artifact_id`、`text`、`label`、`offset`、`limit` | 上下文成本控制台；详见下方动作表 |
| `tree` | `path`、`depth`、`maxEntries`、`save` | 只读输出目录树；`save=true` 时写入最新快照 |
| `rag` | `query`、`path`、`topK`、`include`、`engine`、`filter` | 本地检索；优先外部命令或新鲜 BM25 索引，必要时回退行匹配 |
| `rag_index` | `action`、`path`、`query`、`topK`、`include` | `rebuild` / `status` / `skeleton` / `usages` |
| `misc` | `task`、`mode`、`paths`、`material`、`max_lines`、`max_input_chars`、`rounds`、`timeout_sec`、`model` | 用便宜的兼容 OpenAI 模型筛选材料/日志/文档 |
| `handoff` | `next`、`decisions`、`files`、`open`、`notes`、`write` | 生成紧凑交接文档并落盘 |

### `ctx_console` 动作

| action | 说明 |
|---|---|
| `status` | 当前 live 会话状态、上下文压力、缓存命中、自动保存状态 |
| `savings` | 节省账本汇总；支持按当前会话或已知 `session_id` 统计 |
| `artifacts` | 文本产物元数据列表；支持限制条数 |
| `read_artifact` | 按 `artifact_id` 分页读取完整文本；`offset` / `limit` 限制字符量 |
| `offload` | 手动把大文本保存为 artifact 并返回预览/元数据 |
| `handoff_plan` | 根据上下文压力给出交接建议 |
| `purge` | 清理旧 artifact（默认 30 天前）；面板操作需要用户确认 |
| `memory` | **新会话历史发现入口**：按工作区列出历史会话、handoff、artifact、最新目录树、RAG 索引和最近调用 |

新会话推荐顺序：

```text
ctx_console(action="memory")
  → 读取 handoff 或按 artifact_id 读取文本产物
  → tree / rag 定位当前文件
  → 只有需要完整正文时才 read_artifact 或 read
```

`action="memory"` 返回的 `ragIndex.stale: null` 表示没有校验新鲜度（`freshnessChecked: false`）；需要准确状态时单独调用 `rag_index status`。

## 词元面板

插件在 DSH 侧边栏注册 **词元面板**。面板每 8 秒自动刷新，也可手动刷新；数据来自当前 DSH 进程实际观察到的事件，不读取提示词正文。

| Tab | 内容 |
|---|---|
| 概览 | 上下文压力环、累计/最近缓存命中、净节省估算、记忆节点数、交接建议、缓存趋势和词元构成图 |
| 记忆树 | L0 当前事实 / L1 索引 / L2 内容；调用路径和子 Agent 子树；支持折叠；敏感节点只展示元数据 |
| 上下文与节省 | 自动保存模式/阈值、官方 spill 状态、净节省、回读次数、按工具输出观测、节省图、最近保存记录、artifact 列表、usage 明细 |
| 本地索引 | RAG 索引文件数/词元数/大小/构建时间、已索引文件、最新目录树快照、记忆目录 |
| 子 Agent | `subagent/start`、`subagent/end` 观测：provider、父子会话、耗时、状态、结束原因 |
| 调用 | 手动启动真实 DSH 子 Agent 或外部 OAR 运行时；也保留本地便宜模型和手动 API |

面板顶部动作包括：刷新、保存目录树、重建索引、交接建议、清理旧文本产物（清理前需确认）。

### “调用”页

该页面用于解决“主模型没有自动选择子 Agent”或需要人工指定子 Agent 的场景。它从当前 DSH 运行时动态发现用户可选项，而不是硬编码：

- **DSH 子 Agent**：来自 `agentPresets` 服务，例如 `standard`、`cordis`，显示默认/不可用标记；可选“继承当前会话”，也可选择 `subagentModels` 中允许的模型路由。
- **外部子 Agent（OAR）**：来自 OAR provider 配置，例如 `codex` / `claude`，并验证 `subagents.getProvider` 是否注册。
- **子 Agent 入口**：展示当前 Agent 作用域可见的 `subagent` / `subagent_fork` / `subagent_oar` 等工具及其 runtime 枚举。
- **本地便宜模型**：选择已配置的 `hy4` / `mimo` / `qwen` / `auto`，由 Host 使用本地 config/env 中的密钥调用。
- **手动 API**：填写 OpenAI 兼容 baseURL、API Key、模型名和提示词，请求 `<baseURL>/chat/completions`。

DSH 子 Agent 和 OAR 调用通过 `ctx.subagents.startActivation` 真正启动子 Agent，并使用 `delivery: "caller"` 等待结果；不是把请求伪装成普通模型聊天。要求当前会话存在活跃的父 Agent，且所选预设/运行时/模型路由有效。

手动填写的 API Key 只用于当次请求，不写入 `panel-state`、artifact、记忆索引或日志，也不在响应中回显。

## 工作原理

### 1. 在结果进入日志前保存

```text
工具执行
  → tools/post-execute
  → 本插件或官方 spill-policy 压缩大结果
  → 会话日志只记录预览 + artifact 引用
  → 需要完整内容时显式 read_artifact
```

- 自动保存默认 `offload.mode = "auto"`，阈值 12000 字符，预览头 1200 / 尾 400 字符。
- 只处理成功结果；跳过错误、插件自身工具、`read`、已包含 offload/spill 引用的结果、敏感结果（默认）和文本/非文本交错的块。
- 不修改已经提交的会话历史；`tools/result` 仅用于观察，不作为改写点。
- 官方 `dsh-spill-policy` 启用时（检测到有效 `maxInlineTokens`），默认 `hostSpill: "prefer"` 让官方策略处理；只有 `spillStore` 后端但没有阈值时，本插件接管。需要两者并存时设为 `"coexist"`。
- 面板和 `ctx_console status` 会显示 `hostSpillAvailable`、`hostSpillPolicyActive`、`autoActive`，表示当前实际行为。

### 2. 记忆索引与记忆树

- 记忆索引按 `sessions[sessionId].calls[callId]` 存储，不依赖 SQLite、不引入运行时依赖。
- 大量工具调用保留最近 200 次/会话、最多 30 个会话；更早调用进入 `rollup` 统计。
- 面板每层只展示最近 30 次调用、最近 20 个文本产物；更早记录折叠为“归档”节点，`stats` 保留总量。
- 只保存短预览；敏感内容的预览为空。完整内容仍在 artifact 或会话日志中。
- L0 = 当前事实（Host/工作区/模型/任务/上下文压力），L1 = 索引/快速定位，L2 = 内容/详细调用。

### 3. 缓存友好原则

- 工具目录、系统提示和已提交历史保持稳定；插件不动态修改 system prompt。
- 记忆、handoff、RAG、目录树不会自动注入每一轮上下文；只在显式调用时返回。
- 压缩发生在结果进入日志之前，不篡改已提交前缀。
- 缓存命中率使用 DSH `TokenUsage` 的互斥口径：

```text
cacheReadTokens / (inputTokens + cacheReadTokens + cacheWriteTokens)
```

`inputTokens` 不包含缓存读取；`totalTokens` 不能直接当作 prompt 总量。

### 4. 节省估算

- `savedTokensEst`、`deltaTokensEst`、`netSavedTokensEst` 是确定性估算，不是 provider 真实 usage；没有可靠 tokenizer。
- `netSavedTokensEst` = 原始估算 - 发出估算 - 回读估算。
- 节省的乘数效应只在模型不回读原文时成立；需要完整内容时显式读取 artifact 会通过回读账本反映。

## 本地 RAG

索引路径：`<workspace>/.ds-saver/index/rag-index.json`（权限 600），同时写轻量摘要 `rag-index-summary.json`。

- 索引范围：工作区文本文件；跳过 `.git`、`node_modules`、构建目录、记忆目录、`.handoff`、`.rag-sanitized`、`07-历史截图` 等。
- 单文件上限 512KB，最多 5000 个文件。
- BM25 排序（英文标识符 + 中文单字/双字 token）。
- 索引不存在或过期时，`rag` 自动回退到纯 Node 行匹配，不因索引缺失报错。
- `rag_index(action="rebuild")` 或面板“重建索引”重建。
- `skeleton` 输出 Markdown 标题/代码定义结构；`usages` 查找符号引用。
- 当前是本地 BM25，不包含向量 embedding、图片描述或 quirks 存储。

## 配置

### 便宜模型（`misc` / `rag filter`）

配置读取顺序：

1. `DS_SAVER_CONFIG`
2. `~/.config/ds-saver-dsh/config.json`（遵循 `XDG_CONFIG_HOME`）
3. 若新文件不存在且旧 `~/.config/opencode/ds-saver.json` 存在，兼容回退旧文件

结构：

```json
{
  "order": ["hy4", "mimo", "qwen"],
  "timeoutSec": 60,
  "maxOutputTokens": 1024,
  "providers": {
    "hy4": {
      "baseURL": "<OpenAI-compatible endpoint>",
      "model": "<model id>",
      "apiKeyEnv": "TOKENHUB_API_KEY"
    }
  }
}
```

默认 provider 的 Key 环境变量包括 `TOKENHUB_API_KEY`、`MIMO_API_KEY`、`DASHSCOPE_API_KEY`；也可通过 `provider.apiKey`（不推荐写入明文）或 `DS_SAVER_<PROVIDER>_KEY` / 旧的 `CTX_MEMORY_<PROVIDER>_KEY` 提供。

不配置便宜模型时，`tree`、`rag`（本地索引/行匹配）、`rag_index`、`handoff`、`ctx_console` 仍然可用；`misc` 会报缺少 API Key，`rag(filter=true)` 会回退原始命中。

### 自动保存

来自 `DS_SAVER_CONFIG` 的 `offload` 段，例如：

```json
{
  "offload": {
    "mode": "auto",
    "thresholdChars": 12000,
    "previewHeadChars": 1200,
    "previewTailChars": 400,
    "allowSensitive": false,
    "hostSpill": "prefer",
    "skipTools": ["tree", "rag", "rag_index", "misc", "handoff", "ctx_console", "read"]
  }
}
```

`mode`: `auto`（默认）| `observe`（只观测）| `off`；`hostSpill`: `prefer`（默认）| `coexist`。

### 环境变量

```text
DS_SAVER_CONFIG
DS_SAVER_WORKSPACE
DS_SAVER_HANDOFF_DIR
DS_SAVER_DATA_DIR
DS_SAVER_INDEX_DIR
DS_SAVER_RAG_CMD
DS_SAVER_OFFLOAD=observe|auto|off
DS_SAVER_OFFLOAD_THRESHOLD=<chars>
DS_SAVER_OFFLOAD_HOST_SPILL=prefer|coexist
```

## 数据与保留策略

| 数据 | 位置 | 说明 |
|---|---|---|
| 面板状态 | `~/.local/share/ds-saver-dsh/panel-state.json`（可用 `DS_SAVER_DATA_DIR` 改目录） | 会话 token 统计、子 Agent 运行记录、工具输出观测 |
| 节省账本 | 同目录 `savings.jsonl` | 追加写入；估算值 |
| 回读账本 | 同目录 `artifact-reads.jsonl` | `read_artifact` 次数/字符/估算 token |
| 文本产物 | `<workspace>/.ds-saver/artifacts/<id>.txt` + `.json` | 大文本落盘；敏感项标记 `sensitive` |
| 记忆索引 | `<workspace>/.ds-saver/memory/index.json` | L0/L1/L2 调用索引和 rollup |
| 目录树快照 | `<workspace>/.ds-saver/trees/tree-latest-<workspace>.md` | 只保留最新一份 |
| RAG 索引 | `<workspace>/.ds-saver/index/rag-index.json` | BM25 索引；另有 summary |
| 交接文档 | `DS_SAVER_HANDOFF_DIR` 或 `<workspace>/.handoff/` | 紧凑 Markdown |

权限写入为 600（受平台支持情况影响）。`.handoff` 和 `.ds-saver` 默认不在 `tree` / `rag` 的可见范围内，这是有意设计；新会话用 `ctx_console action="memory"` 发现它们。

## 安装

### 本地目录

在 DSH Desktop 的 **Plugins > Add plugin** 中填入插件目录，或：

```sh
dsh plugin --profile <profile> add /abs/path/to/ds-saver-dsh
```

### 本地 tarball

```sh
npm pack
dsh plugin --profile <profile> add /abs/path/to/ds-saver-dsh-1.0.0.tgz
```

### npm（上传后）

```sh
dsh plugin --profile <profile> add ds-saver-dsh@1.0.0
```

安装或升级后刷新一次 DSH Web 页面；客户端模块在页面加载时注册，Host 工具按 DSH 的插件重载机制生效。

> 不要使用旧的 `ds-saver` 双端包。

### Loader 行名（面板能否出现的关键）

`cordis.patch.yml` 中的插件行必须写根包名：

```yaml
- insert:
  - id: ds-saver-dsh
    name: 'ds-saver-dsh'
```

不要写 `ds-saver-dsh/dsh`。DSH 的 `client-modules` 只把“精确包名”的 Loader 行识别为客户端来源；带 subpath 的行会被跳过，表现为 Host 工具能用、但侧边栏面板不注册。包根 `exports["."]` 已指向 `./dsh/index.js`，因此根包名同时加载 Host 入口。

## 安装后验证

```sh
npm run check
npm test
npm pack --dry-run
```

`npm test` 运行两套 Node 测试（无第三方依赖）：

- `test/smoke.mjs`：六个工具的注册、`tree` 保存、RAG 重建/检索、敏感路径排除、`skeleton` / `usages`、`ctx_console offload` / `read_artifact`、面板 GET/POST、子 Agent 预设与 OAR 调用、模型路由校验、Token 累计、交接文档。
- `test/console.mjs`：artifact 写入/读取/越界拒绝/敏感标记、savings 与回读净节省、usage/缓存公式、上下文压力、handoff 建议、自动保存策略、官方 spill `prefer`/`coexist`、记忆索引与 L0/L1/L2 投影。

手工验证建议：

1. 打开侧边栏 **词元面板**，确认六个 Tab 和刷新按钮正常。
2. 用 `ctx_console action="status"` 确认 live 会话、压力和自动保存模式。
3. 用 `ctx_console action="memory"` 确认能发现历史交接/文本产物/目录树。
4. 在“调用”页分别确认 DSH 预设、OAR 运行时和本地模型列表能加载；没有可用运行时时应显示空状态而不是报错。
5. 需要子 Agent 真机调用时，确认当前会话有活跃父 Agent，并且所选预设或外部运行时已经配置。

## 安全边界

- `tree` / `rag` / `rag_index` 拒绝 `03-密钥`、`.env*`、`auth.json`、插件配置、私钥等敏感路径；索引构建跳过这些路径。
- 面板 HTTP 路由受 DSH `connection.requestRejection` 的同源与登录校验保护。
- 索引、面板状态、记忆索引、artifact 和交接文档均只写入本地，不上传模型。
- 树文档、索引、artifact、节省账本和记忆索引使用 600 权限；不提交 `.tgz`。
- artifact 可能包含日志/源码等敏感内容：敏感项本地落盘但标记 `sensitive`，面板/账本不显示正文或 preview，默认不参与自动保存；只有显式 `read_artifact` 才读取，且受 workspace 边界和 id 校验约束。
- 自动保存不处理错误结果、自身工具和 `read`，不修改已提交历史。
- 手动 API 的密钥只在单次请求内使用，不保存、不回显、不写入日志或记忆索引。
- `misc` / `rag(filter=true)` 会把材料发给配置的便宜模型；不要将不应外发的数据交给这类调用。

## 已知限制

- 面板和工具的工作区以当前最近活动的 live session 的 `cwd` 为准；没有 live session 时回退 `DS_SAVER_WORKSPACE` / `workingDirectory.defaultDirectory` / 进程目录。切换工作区后刷新面板。
- Token 统计从插件激活时开始；启动时扫描当前 live 会话已有事件，未激活之前的冷会话不会自动补录。
- 子 Agent 观测来自 `subagent/start` 与 `subagent/end`，插件激活之前的调用不会补录。
- 面板是主面板，不是右侧会话 Tab；不展示子 Agent 输出正文；子 Agent 调用的结果显示在“调用”页结果区。
- 子 Agent 调用要求活跃父 Agent；外部 OAR 运行时还需要本机已安装并认证对应原生 CLI（例如 Codex / Claude Code）。
- `savedTokensEst`、`estimatedTokens` 是确定性估算，不是 provider usage；`netSavedTokensEst` 不包含未观测的后续模型使用，不是账单数据。
- 当前记忆是文件级/调用级索引，不是完整聊天日志检索；需要完整聊天记录时应使用 DSH 的会话查询能力。
- 自动保存依赖 DSH 的 `tools/post-execute` 阶段；官方 spill-policy 的启用状态通过 `configEditor` 检查并缓存 30 秒，配置重载后失效缓存。

## 开发

```sh
npm run check   # 语法 + LF 行尾检查
npm test        # smoke + console
```

发布前建议：

```sh
npm run check
npm test
npm pack --dry-run
npm publish
```

目录：

```text
core.js                 纯逻辑：配置、RAG、tree、handoff、模型调用
dsh/index.js            DSH Host 入口与六个工具注册
dsh/context-broker.js   上下文成本服务：offload、artifact、账本、记忆事件
dsh/panel.js            面板 HTTP 路由与快照
dsh/artifact-store.js   文本产物存取
dsh/memory-store.js     记忆索引
dsh/memory-tree.js      L0/L1/L2 记忆树投影
dsh/metrics.js          token / 缓存指标
client.js               Web 客户端面板
cordis.patch.yml        DSH bundle patch
locale/                 bundle 元数据文案
test/                   Node 测试
docs/                   实现与设计文档
```

## 许可

MIT，见 [LICENSE](LICENSE)。
