# DS Saver DSH

DSH 端的上下文与本地检索插件，与 OpenCode 端 `ds-saver-opencode` 独立。提供 `tree`、`rag`、`rag_index`、`misc`、`handoff`、`ctx_console` 六个工具，以及一个侧边栏主面板“词元面板”。

## 词元面板

词元面板展示上下文成本与运行状态，按 Tab 分区：

- **概览**：上下文压力环、缓存命中环、净节省、记忆节点数、交接建议；动态图表（缓存命中趋势、Token 构成）。
- **记忆树**：主 LLM 为根，L0 当前事实 / L1 索引 / L2 内容三层，加上子 Agent 调用路径；节点可折叠展开，展示来源、大小与状态，敏感内容只显示元数据。调用索引持久化在 `.ds-saver/memory/index.json`；每层只展示最近 30 次调用/20 个文本产物，其余折叠为归档摘要。
- **上下文与节省**：自动保存模式/阈值、host spill 状态、净节省估算、回读次数、按工具输出观测、按工具节省、最近保存记录、artifact 列表与词元用量明细。
- **本地索引**：BM25 索引统计、索引文件列表、最新目录树快照、整体记忆目录、保存目录树、重建索引。
- **子 Agent**：provider、父子会话、运行状态、耗时、结束原因。
- **调用**：独立子 Agent 调用页；优先列出当前用户可用的 DSH 子 Agent 预设（agentPresets）、subagent 模型路由与外部 OAR 运行时，通过 `subagents.startActivation` 真实启动并等待结果；同时保留本地便宜模型与手动 OpenAI 兼容 API（密钥只用于当次请求，不保存、不回显）。
- **新会话记忆发现**：`ctx_console action="memory"` 返回工作区级历史会话、交接文档、文本产物、最新目录树、RAG 索引与最近调用摘要，随后可按路径读取；不依赖已知旧 session id。

树状图由 `tree` 工具 `save=true` 或面板“保存目录树”写入 `<工作区>/.ds-saver/trees/tree-latest-*.md`；每次保存覆盖旧快照，面板只展示最新一份并可直接展开查看。

## 本地 RAG

`rag` 在存在新鲜本地索引时用 BM25 检索，无索引时回退行匹配。`rag_index` 提供 `rebuild`、`status`、`skeleton`（Markdown 标题与代码定义结构）、`usages`（符号引用）四个动作。敏感路径与依赖目录会被跳过。

当前索引为纯 Node 实现，不依赖 Python、npm 依赖或外部 RAG 服务；不包含向量 embedding、图片描述和 quirks 存储。

## 限制

- Token 与子 agent 统计从插件激活时开始记录；启动时会扫描当前 live 会话已有事件。
- 面板工作区按当前最近活动的 live session `cwd` 解析。
- 面板通过 Host HTTP 路由读取数据，路由受 DSH connection 同源/登录校验保护。
