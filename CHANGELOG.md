# Changelog

## 1.0.0 — 2026-12-18

- 1.0.0 稳定版：上下文成本控制台、本地 RAG、记忆索引/记忆树、词元面板、自动工具结果保存、新会话历史发现和子 Agent 手动调用均已整合。
- README 重写为可发布版本：补充功能与实现对应关系、安装方式、配置、数据/保留策略、缓存友好原则、安全边界、验证覆盖和已知限制。
- 包内容增加 `CHANGELOG.md`；发布 tarball 继续包含 Host 入口、Web 客户端、locale、docs 和图标，排除本地测试数据、`.ds-saver`、`.handoff` 与开发笔记。
- 面板“调用”页以真实 DSH 子 Agent 为主：可用 Agent 预设、允许的模型路由、外部 OAR 运行时；本地便宜模型和手动 OpenAI 兼容 API 作为补充模式。
- 完成 `npm run check`、`npm test`、tarball 解包/敏感信息扫描和发布前一致性检查。

## 0.7.12 — 2026-12-18

- 修正“调用”页定位：优先展示用户当前真正可选的子 Agent 对象，而不是把便宜模型 provider 当成子 Agent。
- 面板快照新增 `agentPresets`、`currentAgentPreset`、`oarRuntimes`、`subagentTools`、`subagentModels`：
  - `agentPresets` 来自 `ctx.agentPresets`（实际预设如 standard/cordis，带 isDefault/broken）；
  - `oarRuntimes` 来自 OAR provider 配置与 `subagents.getProvider`（如 codex/claude）；
  - `subagentTools` 来自当前 Agent 作用域的 `tools.schemas()`（如 subagent/subagent_oar 及其 runtime enum）；
  - `subagentModels` 来自 `subagent-model-selection-settings` 的 `allowedModels`（模型路由）。
- 调用动作支持：
  - `kind=preset`：通过 `ctx.subagents.startActivation({provider:"spawn", agentPreset, agentOptions, delivery:"caller"})` 启动真实 DSH 子 Agent 并等待结果；可选模型路由需在 `allowedModels` 中；
  - `kind=oar`：通过对应外部 provider（如 oar-codex/oar-claude）启动并等待结果；
  - `kind=local/custom`：保留本地便宜模型和手动 OpenAI 兼容 API 作为补充能力。
- 调用页显示可用子 Agent 入口 chips，预设下拉带默认/不可用标记，并支持继承当前会话预设。
- 新增 smoke 测试覆盖预设、OAR、未知预设和缺失父 Agent 的调用路径。

## 0.7.11 — 2026-12-18

- 词元面板新增独立“调用”页面（子 Agent 调用）：可使用已配置的本地便宜模型（hy4 / mimo / qwen / auto），也可手动填写 OpenAI 兼容 API 地址、密钥和模型名。
- 手动填写的密钥只用于当次请求，不写入 panel-state、不发回客户端、不进入日志或记忆索引；结果只显示模型、用量文本与回复正文。
- 面板快照新增 `providers`（仅名称、标签、模型名、是否已配置；不暴露任何密钥或 baseURL）。
- 新增 `invoke-subagent` POST 动作；对 URL、提示词、密钥、模型名做校验；新增使用本地 mock 服务器的端到端测试，验证成功调用且密钥不回显。

## 0.7.10 — 2026-12-18

- 修复面板 HTTP 404：插件 apply 时 `webServer`/`connection` 可能尚未激活，旧的 `optionalService` 同步检查会跳过路由注册；改为 `ctx.inject(["webServer", "connection"], ...)`，在服务可用时注册 `/ds-saver-dsh/panel`。
- 保留无 `ctx.inject` 的测试/旧环境回退路径；smoke 测试覆盖 `ctx.inject` 注册路径。

## 0.7.9 — 2026-12-18

- `ctx_console action="memory"` 的 `ragIndex` 增加 `freshnessChecked` 与 `freshnessNote`，明确 `stale:null` 表示未校验，避免新会话把“未知”误读为“已新鲜”。
- 真机验证（重启后）：`ctx_console memory` 可在全新会话发现旧会话、handoff、artifact、最新目录树、RAG 索引与 recentCalls；`rag_index status` 重建后 `stale:false`；官方 spill-policy 的 `maxInlineTokens` 生效，本插件正确让位。

## 0.7.8 — 2026-12-18

- 缓存官方 spill-policy 启用状态 30 秒，避免每次工具结果都调用 `configEditor.configuration()` 读取 profile 配置；监听 `app-boot/config-reload` 失效缓存。
- 保持默认 `auto` 与 `hostSpill=prefer` 的精确让位逻辑不变。
- 真机（重启后）确认当前安装的 `dsh-base` 为 `spill-policy` 配置了 `maxInlineTokens: 12500`，官方策略生效，本插件正确让位；同时验证 `rag_index status` 重建后 `stale:false`、`ctx_console action=memory` 可用。

## 0.7.7 — 2026-12-18

- 自动保存默认改为 `auto`（仍支持 `observe`/`off`）：在官方 spill-policy 未真正启用时，本插件接管超大工具输出的压缩，避免核心降本机制默认不生效。
- 精确检测官方 `dsh-spill-policy` 是否启用：不仅看 `spillStore`，还通过 `configEditor.configuration()` 检查 `maxInlineTokens` 是否配置；未配置时 `hostSpill=prefer` 不再空等，由本插件自动保存。
- 新增快照字段 `offload.hostSpillPolicyActive`；面板显示“官方 spill 策略：已启用/未配置阈值”。
- 测试新增：默认 auto、官方策略已启用时 prefer 让位、仅有 spillStore 但未配置阈值时本插件接管。

## 0.7.6 — 2026-12-18

- 长期运行优化：记忆索引每会话只保留最近 200 次调用、最多 30 个会话；更早调用压缩进 `rollup` 统计（按 Layer/tool 计数与输出字符），避免索引文件无限增长。
- 记忆树展示上限：每层只渲染最近 30 次调用、最近 20 个文本产物，其余折叠为“更早的 N 次调用/文本产物（已归档）”节点；`stats` 增加 `callsTotal` / `callsVisible` / `archivedCalls` / `artifactsTotal`。
- 节省账本与回读记录增加内存缓存，面板轮询/状态查询不再每次重读完整 JSONL；追加时同步更新缓存。
- 面板快照只为当前会话附带 `cache.history`，非当前会话不再重复携带 40 条历史，减小长期运行后的轮询负载。
- 新增测试：205 次调用后保留 200 条并 rollup 5 条；50 条 L2 调用只渲染 30 条并生成归档节点。

## 0.7.5 — 2026-12-18

- 新增 `ctx_console action="memory"`：新会话无需知道旧 session id 或隐藏路径，即可发现当前工作区的历史会话、handoff 文件、文本产物、最新目录树、RAG 索引与最近调用摘要。
- 记忆发现结果包含各会话的 `session_id`、handoff 路径与标题、artifact id/元数据、最新树路径、RAG 索引统计和 memory-index 调用计数；随后可用 `read` / `ctx_console read_artifact` 读取。
- `memory` 动作是工作区级发现入口，不改变 `artifacts`/`savings` 默认按当前会话统计的语义。
- 新增真会话测试（新上下文 subagent）和单元测试覆盖新会话发现旧会话/旧 artifact/handoff/树的能力。

## 0.7.4 — 2026-12-18

- 目录树快照改为“最新为准”：保存到固定文件 `tree-latest-<workspace>.md`，写入后清理旧的 `tree-*.md` 快照，面板只展示最新一份。
- 修复 `tree save=true` 忽略 `path` 参数的问题：现在保存的是本次请求的目标目录树，而不是总是保存整个工作区。
- 快照头部记录目标路径、depth/maxEntries 等参数；面板树文档只返回最新快照。
- 测试新增：`tree path=src save=true` 快照目标校验、重复保存只保留一个文件。

## 0.7.3 — 2026-12-18

- 修复 RAG 新鲜度判断：`checkRagIndexFresh` 现在跳过与 `buildRagIndex` 一致的超限/二进制文件，不再因为 `skipped` 文件导致重建后仍显示 stale、`rag` 始终回退行匹配。
- 新增回归测试：索引包含超 512KB 文件与 NUL 二进制文件时，重建后 `ragIndexStatus({checkFresh:true})` 仍应为 fresh。

## 0.7.2 — 2026-12-18

- 简化概览：KPI 卡片去除重复标签与冗余 tag，会话标题限制两行；概览只保留压力环、缓存环、净节省、记忆节点数与缓存趋势/词元构成两张图。
- 按工具节省与最近保存记录移入“上下文与节省”Tab，记忆层分布移入“记忆树”Tab，减少首屏信息量。
- 中文界面术语统一：Handoff→交接、artifact→文本产物、Token→词元、offload→自动保存、prompt/live/call 等英文残词翻译；图表点数、字符/约词元单位、保存模式、host spill 状态等标签本地化。
- 记忆树节点标题与状态翻译为“工具:”“调用”“文本产物”“子 Agent”“运行中/已完成”等，节点 badge 与 layer 标签支持中英文切换。
- 面板图表和树节点仍使用 DSH 主题 token，无客户端依赖。

## 0.7.1 — 2026-12-18

- 词元面板改版：顶部概览 KPI + 分区 Tab（概览 / 记忆树 / 上下文与节省 / 本地索引 / 子 Agent），降低长页面信息密度。
- 新增动态图表：上下文压力环、缓存命中环、缓存命中趋势折线、Token 构成堆叠条、按工具节省条形、记忆层分布条形、按工具输出观测。
- 会话状态新增 `cache.history`（最近 40 条 usage 的缓存命中率），供趋势图使用并兼容旧状态文件。
- 统一使用 DSH 主题 token 配色与现有组件风格，不引入客户端依赖和字面色。
- 记忆树、artifact、handoff、索引、子 Agent 等功能保留并各自归入 Tab。

## 0.7.0 — 2026-12-18

- 新增记忆树：词元面板以主 LLM 为根，按 L0 当前事实 / L1 索引 / L2 内容展示记忆块，并展示子 Agent 调用路径；节点可折叠/展开。
- 新增 `dsh/memory-store.js`：按 `sessions[sessionId].calls[callId]` 规范化存储工具调用路径与输出摘要（`.ds-saver/memory/index.json`，权限 600），借鉴 SQL 主键查找，不引入运行时依赖。
- 新增 `dsh/memory-tree.js`：把会话、调用索引、artifact、树文档、RAG 索引、记忆文件投影为纯 JSON 树。
- ContextBroker 监听 `tool/call` / `tool/result` 写入记忆索引，并在快照/面板中提供 `memoryTree`。
- 词元面板新增记忆树卡片；敏感输出仅在节点上显示状态，不保留预览。
- 新增测试覆盖 tool call/result 索引、L0/L1/L2 投影与子 Agent 路径。

## 0.6.2 — 2026-12-18

- 面板名称由“记忆面板”改为“词元面板”（English: Token panel）；主标题、副标题、加载提示与 locale 描述同步更新。
- 面板副标题改为突出词元用量、缓存命中、节省账本、artifact 与本地索引。

## 0.6.1 — 2026-12-18

- 自动 offload 默认跳过 `read`；文本块与非文本块交错时不再改写，避免改变相对顺序。
- 新增 `offload.hostSpill = "prefer" | "coexist"`（默认 `prefer`）：检测到 Host `spillStore` 时优先让 `dsh-spill-policy` 处理，保留共存选项；快照暴露 `hostSpillAvailable` / `autoActive`。
- 会话指标记录 `lastUsage`，面板/`ctx_console status` 同时展示累计与最近一次缓存命中率。
- 节省账本新增 `deltaTokensEst` / `beneficial`，并新增 `artifact-reads.jsonl` 回读记录与 `netSavedTokensEst` 净节省估算。
- 面板新增按工具输出观测表、无收益 offload 标记、回读次数与净节省，显示 host spill 状态；清理 artifact 前需确认（POST 要求 `confirm: true`）。
- 面板 `handoff-plan` 与快照使用同一 active session 口径。
- 测试覆盖 `read`/交错块跳过、host spill `prefer`/`coexist`、最近缓存命中与回读净节省。

## 0.6.0 — 2026-12-18

- 新增 Host `ContextBroker`（`dsh/context-broker.js`），统一工具与面板的会话指标、artifact、节省账本与 handoff 建议。
- 新增 `dsh/artifact-store.js`：workspace artifact 落盘/读取/列表/清理，严格 id 校验与 sensitive 标记。
- 新增 `dsh/metrics.js`：确定性 token 估算、usage 累计与唯一缓存命中口径（DSH TokenUsage 字段互斥）。
- 新增 `ctx_console` 工具：`status` / `savings` / `artifacts` / `read_artifact` / `offload` / `handoff_plan` / `purge`。
- 新增 `tools/post-execute` 观测与可配置自动 offload（默认 `observe`；跳过自身工具、错误、敏感内容、已 offload/spill 结果，保留非文本块）。
- 面板新增上下文控制台区域、缓存命中率、节省/artifact 列表与 Handoff/清理动作；token/subagent 状态迁移到 broker 并兼容旧 `panel-state.json`。
- 更新工具描述中的上下文使用策略；新增 `test/console.mjs`，扩充 smoke 覆盖。

## 0.5.0 — 2026-12-17

- 拆出 DSH 独立包 `ds-saver-dsh`，不与 OpenCode 端共享 npm 依赖。
- 新增本地 BM25 RAG 索引：`<workspace>/.ds-saver/index/rag-index.json`，`rag` 自动优先使用新鲜索引并回退行匹配。
- 新增 `rag_index` 工具：`status` / `rebuild` / `skeleton` / `usages`。
- 新增独立记忆面板（侧边栏入口 + 主面板）：整体记忆目录、本地索引区、当前 Token 用量区、子 Agent 调用区。
- `tree` 支持 `save=true` 保存树状图文档；`misc` 恢复 `paths` 与 `agent` 模式。
- 新增面板 Host 路由与 token/subagent 事件采集；状态写入用户数据目录。
- 新增 locale、icon、离线 smoke 测试与文档。
