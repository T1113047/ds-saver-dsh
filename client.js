window.__ModuleLoader__.load({
  id: "ds-saver-dsh",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { useCallback, useEffect, useState } = React;

    const NS = "dsSaverDsh";
    const PANEL_ID = "ds-saver";
    const PANEL_ROUTE = "/ds-saver-dsh/panel";

    const en = {
      panel: "Token panel",
      title: "DS Saver token panel",
      subtitle: "Token usage, cache hits, savings, artifacts, and local index for the current workspace.",
      refresh: "Refresh",
      refreshing: "Refreshing…",
      saveTree: "Save tree",
      savingTree: "Saving tree…",
      rebuildIndex: "Rebuild index",
      rebuilding: "Rebuilding…",
      updated: "Updated",
      workspace: "Workspace",
      overview: "Overview",
      memoryDirectory: "Overall memory directory",
      memoryRoot: "Memory directory",
      memoryFiles: "files",
      noMemoryFiles: "No memory files yet.",
      treeDocs: "Saved tree documents",
      noTrees: "No tree documents saved yet. Use Save tree, or call tree with save=true.",
      localIndex: "Local index",
      indexFiles: "Indexed files",
      indexTokens: "Tokens",
      indexSize: "Index size",
      indexUpdated: "Last built",
      indexMissing: "Index not built yet. RAG falls back to line matching.",
      indexStale: "Index may be stale. Rebuild to refresh.",
      indexFresh: "Index is fresh.",
      indexStateMissing: "Not built",
      indexStateStale: "Needs rebuild",
      indexStateFresh: "Fresh",
      indexStateBuilt: "Built",
      indexFreshnessUnchecked: "Freshness is not checked in the background; rebuild after editing files.",
      noticeRefreshed: "Snapshot refreshed.",
      noticeTree: "Tree document saved.",
      noticeIndex: "Local index rebuilt.",
      indexedFiles: "Indexed files",
      lines: "lines",
      noIndexedFiles: "No indexed files.",
      tokenUsage: "Token usage",
      currentSession: "Current session",
      noSessions: "No session usage recorded yet.",
      noOtherSessions: "No other sessions recorded.",
      noTokenUsage: "No assistant usage yet.",
      input: "Input",
      output: "Output",
      cacheRead: "Cache read",
      cacheWrite: "Cache write",
      reasoning: "Reasoning",
      total: "Total tokens",
      steps: "Steps",
      contextPressure: "Context pressure",
      recentSessions: "Recent sessions",
      allRecorded: "All recorded sessions",
      live: "live",
      subagentCalls: "Subagents",
      noSubagents: "No subagent calls recorded yet.",
      parent: "Parent",
      child: "Child",
      duration: "Duration",
      stopReason: "Stop reason",
      statusRunning: "running",
      statusCompleted: "completed",
      statusInterrupted: "interrupted",
      statusFailed: "failed",
      stopMaxTokens: "max tokens",
      stopRefusal: "refusal",
      stopAborted: "aborted",
      stopError: "error",
      memoryDoc: "doc",
      memoryData: "data",
      loading: "Loading…",
      loadError: "Failed to load the token panel.",
      retry: "Retry",
      actionError: "Action failed",
      treeDocument: "Tree document",
      truncated: "truncated",
      unrecorded: "unknown",
      contextConsole: "Context & savings",
      memoryTree: "Memory tree",
      memoryTreeHint: "Main LLM → call paths → memory blocks. Expand nodes to inspect source, size, and state; sensitive contents show metadata only.",
      expand: "Expand",
      collapse: "Collapse",
      nodes: "nodes",
      offloadMode: "Offload mode",
      offloadThreshold: "Offload threshold (chars)",
      savingsNet: "Estimated net saved tokens",
      savingsCount: "Offload records",
      readbackCount: "Artifact reads",
      savingsHint: "Estimated from previews minus artifact reads, not provider usage. A saved result keeps helping only while the original is not reread.",
      recentOffloads: "Recent offloads",
      noSavings: "No offloads recorded yet.",
      artifacts: "Artifacts",
      noArtifacts: "No artifacts yet.",
      artifactSensitive: "sensitive",
      artifactNeedsRead: "Needs explicit read",
      handoff: "Handoff recommendation",
      handoffSuggest: "Handoff suggested",
      handoffOk: "No handoff needed",
      handoffAction: "Handoff plan",
      checkingHandoff: "Checking handoff…",
      purgeArtifacts: "Purge old artifacts",
      purgingArtifacts: "Purging…",
      noticeHandoff: "Handoff plan updated.",
      noticePurge: "Old artifacts purged.",
      toolOutputs: "Observed tool calls",
      toolOutputChars: "Observed output chars",
      cacheHit: "Cache hit rate",
      cacheHitLast: "Last cache hit",
      cacheHint: "cacheRead / (input + cacheRead + cacheWrite)",
      toolOutputByTool: "Output by tool",
      overThreshold: "over threshold",
      offloadedCount: "offloaded",
      noGain: "no gain",
      confirmPurge: "Purge artifacts older than 30 days in the current workspace?",
      cacheTrend: "Cache hit trend",
      tokenComposition: "Token composition",
      savingsByTool: "Savings by tool",
      memoryLayers: "Memory layers",
      noCacheHistory: "Not enough usage history yet.",
      usageDetail: "Token usage detail",
      sessionsDetail: "Sessions",
      offloadSettings: "Offload settings",
      chartLatest: "latest",
      contextTab: "Context & savings",
      indexTab: "Local index",
      subagentTab: "Subagents",
      memoryTab: "Memory tree",
      points: "pts",
      artifactsUnit: "artifacts",
      badgeError: "error",
      badgeSensitive: "sensitive",
      badgeOffloaded: "saved",
      badgeRunning: "running",
      layerCall: "call",
      chars: "chars",
      tokEst: "tok est",
      savedShort: "tok saved",
      calls: "calls",
      max: "max",
      modeAuto: "auto saved",
      modeManual: "manual saved",
      modeObserve: "observe",
      modeAutoRun: "auto",
      modeOff: "off",
      hostSpill: "host spill",
      hostSpillPrefer: "prefer official",
      hostSpillCoexist: "coexist",
      hostSpillAvailable: "available",
      hostSpillActive: "active",
      hostSpillInactive: "not configured",
      recordsUnit: "records",
      readsUnit: "reads",
      invokeTab: "Invoke",
      invokeTitle: "Invoke subagent",
      invokeHint: "Choose one of the user's available DSH subagent presets or external runtimes; local cheap models and a manual OpenAI-compatible API are also available. Manual API keys are used for this request only and are not saved or echoed.",
      invokeModeLocal: "Use local environment",
      invokeModeCustom: "Custom API",
      invokeProvider: "Provider",
      invokeAuto: "Auto",
      invokeBaseUrl: "API base URL",
      invokeApiKey: "API key",
      invokeModel: "Model",
      invokePrompt: "Prompt",
      invokeSubmit: "Invoke",
      invoking: "Invoking…",
      invokeResult: "Result",
      invokeConfigured: "configured",
      invokeMissing: "missing",
      invokeError: "Invocation failed",
      invokeKeyHint: "Used for this request only; not saved or echoed.",
      invokeCustomHint: "OpenAI-compatible endpoint; requests <baseURL>/chat/completions.",
      invokeNoProviders: "No local providers configured.",
      invokeKindPreset: "DSH subagent",
      invokeKindOar: "External subagent (OAR)",
      invokeKindLocal: "Local cheap model",
      invokeKindCustom: "Manual API",
      invokePreset: "Subagent preset",
      invokeInheritPreset: "Inherit current session",
      invokeCurrentPreset: "current session preset",
      invokeRuntime: "External runtime",
      invokeAvailableTools: "Available subagent tools",
      invokeNoAgentPresets: "No subagent presets discovered.",
      invokeNoOarRuntimes: "No external subagent runtimes discovered.",
      invokePresetBroken: "broken",
      invokeModelRoute: "Model route",
      invokeDefaultRoute: "Inherit/default route",
    };

    const zh = {
      panel: "词元面板",
      title: "DS Saver 词元面板",
      subtitle: "查看当前工作区的词元用量、缓存命中、节省账本、artifact 与本地索引。",
      refresh: "刷新",
      refreshing: "刷新中…",
      saveTree: "保存目录树",
      savingTree: "正在保存目录树…",
      rebuildIndex: "重建索引",
      rebuilding: "正在重建…",
      updated: "更新于",
      workspace: "工作区",
      overview: "概览",
      memoryDirectory: "记忆目录",
      memoryRoot: "记忆目录",
      memoryFiles: "个文件",
      noMemoryFiles: "还没有记忆文件。",
      treeDocs: "已保存的目录树",
      noTrees: "还没有保存的目录树。可点击“保存目录树”，或让 tree 工具传 save=true。",
      localIndex: "本地索引区",
      indexFiles: "索引文件",
      indexTokens: "词元",
      indexSize: "索引大小",
      indexUpdated: "最近构建",
      indexMissing: "索引尚未构建，RAG 会回退行匹配。",
      indexStale: "索引可能已过期，重建即可刷新。",
      indexFresh: "索引为最新。",
      indexStateMissing: "未构建",
      indexStateStale: "需重建",
      indexStateFresh: "最新",
      indexStateBuilt: "已构建",
      indexFreshnessUnchecked: "后台不校验新鲜度；改动文件后请重建索引。",
      noticeRefreshed: "已刷新快照。",
      noticeTree: "树状图文档已保存。",
      noticeIndex: "本地索引已重建。",
      indexedFiles: "已索引文件",
      lines: "行",
      noIndexedFiles: "没有索引文件。",
      tokenUsage: "当前词元用量",
      currentSession: "当前会话",
      noSessions: "还没有会话用量记录。",
      noOtherSessions: "没有其他会话记录。",
      noTokenUsage: "还没有助手用量。",
      input: "输入",
      output: "输出",
      cacheRead: "缓存读取",
      cacheWrite: "缓存写入",
      reasoning: "推理",
      total: "总词元",
      steps: "步数",
      contextPressure: "上下文占用",
      recentSessions: "最近会话",
      allRecorded: "全部已记录会话",
      live: "运行中",
      subagentCalls: "子 Agent 调用区",
      noSubagents: "还没有子 Agent 调用记录。",
      parent: "父会话",
      child: "子会话",
      duration: "耗时",
      stopReason: "结束原因",
      statusRunning: "运行中",
      statusCompleted: "已完成",
      statusInterrupted: "已中断",
      statusFailed: "失败",
      stopMaxTokens: "达到最大 Token",
      stopRefusal: "拒绝",
      stopAborted: "已中止",
      stopError: "错误",
      memoryDoc: "文档",
      memoryData: "数据",
      loading: "加载中…",
      loadError: "词元面板加载失败。",
      retry: "重试",
      actionError: "操作失败",
      treeDocument: "目录树文档",
      truncated: "已截断",
      unrecorded: "未知",
      contextConsole: "上下文与节省",
      memoryTree: "记忆树",
      memoryTreeHint: "主 LLM → 调用路径 → 记忆块。展开节点查看来源、大小与状态；敏感内容只显示元数据。",
      expand: "展开",
      collapse: "收起",
      nodes: "个节点",
      offloadMode: "自动保存模式",
      offloadThreshold: "自动保存阈值（字符）",
      savingsNet: "净节省（估算词元）",
      savingsCount: "保存记录",
      readbackCount: "回读次数",
      savingsHint: "按预览文本估算并扣除回读，不是真实账单用量；只有不回读原文时节省才持续生效。",
      recentOffloads: "最近保存记录",
      noSavings: "还没有保存记录。",
      artifacts: "文本产物",
      noArtifacts: "还没有文本产物。",
      artifactSensitive: "敏感",
      artifactNeedsRead: "需要显式读取",
      handoff: "交接建议",
      handoffSuggest: "建议交接",
      handoffOk: "暂不需要交接",
      handoffAction: "交接建议",
      checkingHandoff: "正在检查…",
      purgeArtifacts: "清理旧文本产物",
      purgingArtifacts: "清理中…",
      noticeHandoff: "已更新交接建议。",
      noticePurge: "已清理旧文本产物。",
      toolOutputs: "已观测工具调用",
      toolOutputChars: "已观测输出字符",
      cacheHit: "缓存命中率",
      cacheHitLast: "最近一次缓存命中",
      cacheHint: "缓存读取 / (输入 + 缓存读取 + 缓存写入)",
      toolOutputByTool: "按工具输出观测",
      overThreshold: "超阈值",
      offloadedCount: "已保存",
      noGain: "无收益",
      confirmPurge: "确认清理当前工作区中 30 天前的文本产物？",
      cacheTrend: "缓存命中趋势",
      tokenComposition: "词元构成",
      savingsByTool: "按工具节省",
      memoryLayers: "记忆层分布",
      noCacheHistory: "还没有足够的历史用量数据。",
      usageDetail: "词元用量明细",
      sessionsDetail: "会话列表",
      offloadSettings: "自动保存设置",
      chartLatest: "最近",
      contextTab: "上下文与节省",
      indexTab: "本地索引",
      subagentTab: "子 Agent",
      memoryTab: "记忆树",
      points: "点",
      artifactsUnit: "个文本产物",
      badgeError: "错误",
      badgeSensitive: "敏感",
      badgeOffloaded: "已保存",
      badgeRunning: "运行中",
      layerCall: "调用",
      chars: "字符",
      tokEst: "约词元",
      savedShort: "节省词元",
      calls: "次调用",
      max: "最大",
      modeAuto: "自动保存",
      modeManual: "手动保存",
      modeObserve: "仅观测",
      modeAutoRun: "自动",
      modeOff: "关闭",
      hostSpill: "官方 spill 策略",
      hostSpillPrefer: "优先官方",
      hostSpillCoexist: "共存",
      hostSpillAvailable: "已就绪",
      hostSpillActive: "已启用",
      hostSpillInactive: "未配置阈值",
      recordsUnit: "条记录",
      readsUnit: "次回读",
      invokeTab: "调用",
      invokeTitle: "调用子 Agent",
      invokeHint: "选择当前用户可用的 DSH 子 Agent 预设或外部运行时；也可使用本地便宜模型或手动填写 OpenAI 兼容 API。手动填写的密钥只用于本次请求，不保存、不回显。",
      invokeModeLocal: "使用本地环境",
      invokeModeCustom: "手动填写 API",
      invokeProvider: "模型提供方",
      invokeAuto: "自动选择",
      invokeBaseUrl: "API 地址",
      invokeApiKey: "API 密钥",
      invokeModel: "模型名",
      invokePrompt: "提示词",
      invokeSubmit: "调用",
      invoking: "调用中…",
      invokeResult: "调用结果",
      invokeConfigured: "已配置",
      invokeMissing: "未配置",
      invokeError: "调用失败",
      invokeKeyHint: "密钥只用于本次请求，不保存、不回显。",
      invokeCustomHint: "OpenAI 兼容端点，会请求 <baseURL>/chat/completions。",
      invokeNoProviders: "没有可用的本地模型提供方。",
      invokeKindPreset: "DSH 子 Agent",
      invokeKindOar: "外部子 Agent（OAR）",
      invokeKindLocal: "本地便宜模型",
      invokeKindCustom: "手动 API",
      invokePreset: "子 Agent 预设",
      invokeInheritPreset: "继承当前会话",
      invokeCurrentPreset: "当前会话预设",
      invokeRuntime: "外部运行时",
      invokeAvailableTools: "可用子 Agent 入口",
      invokeNoAgentPresets: "没有发现可用的子 Agent 预设。",
      invokeNoOarRuntimes: "没有发现可用的外部子 Agent 运行时。",
      invokePresetBroken: "不可用",
      invokeModelRoute: "模型路由",
      invokeDefaultRoute: "继承/默认路由",
    };

    const css = `
      .dss-page { height: 100%; overflow-y: auto; box-sizing: border-box; padding: calc(24px + var(--dsh-frame-top-clearance, 0px)) clamp(18px, 3vw, 42px) 48px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
      .dss-wrap { max-width: 1320px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
      .dss-hero { position: relative; overflow: hidden; display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 22px 24px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 18px; background: var(--dsw-alias-bg-layer-1); }
      .dss-hero::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(135deg, var(--dsw-alias-brand-primary), transparent 58%); opacity: 0.09; }
      .dss-heading { position: relative; min-width: 0; }
      .dss-kicker { margin-bottom: 6px; color: var(--dsw-alias-brand-primary); font-size: 10px; line-height: 1.2; font-weight: 700; letter-spacing: 0.16em; }
      .dss-title { margin: 0 0 6px; font-size: 24px; line-height: 1.25; font-weight: 700; letter-spacing: -0.01em; }
      .dss-subtitle { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.55; }
      .dss-workspace { margin-top: 10px; display: inline-flex; max-width: 100%; padding: 4px 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
      .dss-actions { position: relative; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .dss-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 7px 12px; font: inherit; font-size: 12px; line-height: 1.3; cursor: pointer; transition: border-color 0.2s ease, color 0.2s ease, background 0.2s ease; }
      .dss-btn:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .dss-btn:disabled { opacity: 0.55; cursor: default; }
      .dss-btn-accent { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .dss-btn:focus-visible, .dss-tab:focus-visible, .dss-tree-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .dss-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
      .dss-tab { appearance: none; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); padding: 6px 13px; font: inherit; font-size: 12px; line-height: 1.3; cursor: pointer; transition: all 0.2s ease; }
      .dss-tab:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }
      .dss-tab-active { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1); }
      .dss-tab-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
      .dss-card { min-width: 0; box-sizing: border-box; padding: 18px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
      .dss-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 10px; margin-bottom: 12px; }
      .dss-card-title { margin: 0; font-size: 14px; line-height: 1.35; font-weight: 650; }
      .dss-card-sub { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
      .dss-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; }
      .dss-kpi { min-width: 0; padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); display: flex; align-items: center; gap: 14px; }
      .dss-kpi-copy { min-width: 0; flex: 1; }
      .dss-kpi-label { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.35; }
      .dss-kpi-value { margin-top: 4px; font-size: 22px; line-height: 1.15; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
      .dss-kpi-session { font-size: 15px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .dss-kpi-sub { margin-top: 5px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
      .dss-gauge { display: flex; flex-direction: column; align-items: center; min-width: 0; }
      .dss-gauge-visual { position: relative; width: 78px; height: 78px; flex: none; }
      .dss-gauge-svg { width: 100%; height: 100%; display: block; }
      .dss-gauge-track { fill: none; stroke: var(--dsw-alias-border-l1); stroke-width: 8; }
      .dss-gauge-fill { fill: none; stroke: var(--dsw-alias-brand-primary); stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset 0.6s ease; transform: rotate(-90deg); transform-origin: 50% 50%; }
      .dss-gauge-fill.dss-tone-success { stroke: var(--dsw-alias-state-success-primary); }
      .dss-gauge-fill.dss-tone-warn { stroke: var(--dsw-alias-state-warn-primary); }
      .dss-gauge-fill.dss-tone-error { stroke: var(--dsw-alias-state-error-primary); }
      .dss-gauge-fill.dss-tone-idle { stroke: var(--dsw-alias-state-idle-primary); }
      .dss-gauge-center { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; }
      .dss-gauge-value { font-size: 17px; line-height: 1; font-weight: 700; }
      .dss-gauge-label { margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.35; text-align: center; }
      .dss-gauge-sub { margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.35; text-align: center; overflow-wrap: anywhere; }
      .dss-chart-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; align-items: start; }
      .dss-chart-card { min-width: 0; }
      .dss-line-chart { display: flex; flex-direction: column; gap: 6px; }
      .dss-line-svg { width: 100%; height: 96px; display: block; overflow: visible; }
      .dss-chart-axis, .dss-chart-grid { stroke: var(--dsw-alias-border-l1); stroke-width: 1; vector-effect: non-scaling-stroke; }
      .dss-line-path { fill: none; stroke: var(--dsw-alias-brand-primary); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
      .dss-line-area { fill: var(--dsw-alias-brand-primary); opacity: 0.12; }
      .dss-line-dot { fill: var(--dsw-alias-brand-primary); }
      .dss-chart-caption { align-self: flex-end; color: var(--dsw-alias-label-secondary); font-size: 11px; }
      .dss-bar-list { display: flex; flex-direction: column; gap: 10px; }
      .dss-bar-row { min-width: 0; }
      .dss-bar-row-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 4px; }
      .dss-bar-label { min-width: 0; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
      .dss-bar-value { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
      .dss-bar-track { height: 7px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); }
      .dss-bar-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary); transition: width 0.5s ease; }
      .dss-stack-chart { display: flex; flex-direction: column; gap: 12px; }
      .dss-stack-bar { display: flex; height: 14px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); }
      .dss-stack-seg { height: 100%; transition: width 0.5s ease; background: var(--dsw-alias-brand-primary); }
      .dss-legend { display: flex; flex-wrap: wrap; gap: 8px 14px; }
      .dss-legend-item { display: inline-flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; }
      .dss-legend-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--dsw-alias-brand-primary); }
      .dss-tone-brand { background: var(--dsw-alias-brand-primary); }
      .dss-tone-success { background: var(--dsw-alias-state-success-primary); }
      .dss-tone-warn { background: var(--dsw-alias-state-warn-primary); }
      .dss-tone-error { background: var(--dsw-alias-state-error-primary); }
      .dss-tone-idle { background: var(--dsw-alias-state-idle-primary); }
      .dss-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px 12px; }
      .dss-stat-label { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.35; }
      .dss-stat-value { margin-top: 2px; font-size: 14px; line-height: 1.35; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
      .dss-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
      .dss-small { font-size: 11px; line-height: 1.45; }
      .dss-tag { display: inline-flex; align-items: center; gap: 4px; flex: none; padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.45; white-space: nowrap; }
      .dss-tag-ok { color: var(--dsw-alias-state-success-primary); border-color: currentColor; }
      .dss-tag-warn { color: var(--dsw-alias-state-warn-primary); border-color: currentColor; }
      .dss-tag-error { color: var(--dsw-alias-state-error-primary); border-color: currentColor; }
      .dss-tag-idle { color: var(--dsw-alias-state-idle-primary); border-color: currentColor; }
      .dss-section-label { color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; margin: 12px 0 6px; letter-spacing: 0.02em; }
      .dss-stack { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
      .dss-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
      .dss-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
      .dss-row:first-child { border-top: 0; padding-top: 0; }
      .dss-row-main { min-width: 0; flex: 1; }
      .dss-row-title { font-size: 12px; line-height: 1.4; font-weight: 550; overflow-wrap: anywhere; }
      .dss-row-sub { margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }
      .dss-pre { margin: 8px 0 0; padding: 10px; max-height: 240px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; white-space: pre; }
      .dss-doc { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
      .dss-doc summary { cursor: pointer; padding: 9px 10px; list-style-position: inside; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
      .dss-doc[open] summary { border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .dss-doc .dss-pre { margin: 0; border: 0; border-radius: 0; background: transparent; max-height: 300px; }
      .dss-bar { height: 7px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }
      .dss-bar-fill-wide { height: 100%; background: var(--dsw-alias-brand-primary); transition: width 0.5s ease; }
      .dss-usage-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px 10px; }
      .dss-usage-item { padding: 9px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); min-width: 0; }
      .dss-usage-item .dss-stat-value { font-size: 13px; }
      .dss-memory-list { display: flex; flex-wrap: wrap; gap: 6px; }
      .dss-memory-chip { max-width: 100%; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-layer-2); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
      .dss-tree { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .dss-tree-node { min-width: 0; }
      .dss-tree-row { display: flex; align-items: flex-start; gap: 6px; padding: 4px 0; min-width: 0; }
      .dss-tree-toggle { flex: none; width: 20px; height: 20px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
      .dss-tree-toggle:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .dss-tree-toggle-leaf { visibility: hidden; }
      .dss-tree-main { min-width: 0; flex: 1; }
      .dss-tree-title-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .dss-tree-title { font-size: 12px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
      .dss-tree-children { margin-left: 19px; padding-left: 10px; border-left: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .dss-form { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; min-width: 0; }
      .dss-field { display: flex; flex-direction: column; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; min-width: 0; }
      .dss-input, .dss-select, .dss-textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 8px 10px; font: inherit; font-size: 12px; line-height: 1.4; }
      .dss-textarea { resize: vertical; min-height: 120px; }
      .dss-input:focus, .dss-select:focus, .dss-textarea:focus { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .dss-mode-row { display: flex; flex-wrap: wrap; gap: 8px; }
      .dss-mode-option { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.4; cursor: pointer; }
      .dss-mode-option input { accent-color: var(--dsw-alias-brand-primary); }
      .dss-result { margin-top: 14px; }
      .dss-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
      .dss-banner-warn { border-color: var(--dsw-alias-state-warn-primary); }
      .dss-banner-error { border-color: var(--dsw-alias-state-error-primary); }
      .dss-error { padding: 12px 14px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 12px; color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
      .dss-notice { padding: 10px 14px; border: 1px solid var(--dsw-alias-state-success-primary); border-radius: 12px; color: var(--dsw-alias-state-success-primary); background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
      .dss-empty { padding: 12px 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
      .dss-footer { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; text-align: right; }
      @media (max-width: 760px) { .dss-page { padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) 12px 32px; } .dss-hero { padding: 18px; } .dss-kpi-grid, .dss-chart-grid { grid-template-columns: 1fr; } }
    `;

    const formatNumber = (value) => Number(value || 0).toLocaleString();
    const formatBytes = (value) => {
      const number = Number(value) || 0;
      if (number < 1024) return `${number} B`;
      if (number < 1024 * 1024) return `${(number / 1024).toFixed(1)} KB`;
      return `${(number / (1024 * 1024)).toFixed(1)} MB`;
    };
    const formatDuration = (ms) => {
      const total = Math.max(0, Number(ms) || 0);
      if (total < 1000) return `${total} ms`;
      if (total < 60000) return `${(total / 1000).toFixed(1)} s`;
      return `${Math.floor(total / 60000)}m ${Math.round((total % 60000) / 1000)}s`;
    };
    const formatTime = (value) => {
      if (!value) return "—";
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
    };
    const shortId = (value) => {
      const text = String(value || "");
      if (!text) return "—";
      return text.length > 14 ? `${text.slice(0, 10)}…` : text;
    };
    const usageTotal = (usage) => {
      if (!usage) return 0;
      return (
        Number(usage.totalTokens) ||
        (Number(usage.inputTokens) || 0) +
          (Number(usage.outputTokens) || 0) +
          (Number(usage.cacheReadTokens) || 0) +
          (Number(usage.cacheWriteTokens) || 0)
      );
    };

    const savingsModeLabel = (mode, t) => {
      if (mode === "auto-offload") return t("modeAuto");
      if (mode === "offload") return t("modeManual");
      return mode || "—";
    };
    const offloadModeLabel = (mode, t) => {
      if (mode === "auto") return t("modeAutoRun");
      if (mode === "off") return t("modeOff");
      return t("modeObserve");
    };

    async function requestSnapshot() {
      const response = await fetch(PANEL_ROUTE, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
      return payload;
    }

    async function requestAction(action, payload = {}) {
      const response = await fetch(PANEL_ROUTE, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, payload }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok === false) {
        throw new Error(data?.error || `HTTP ${response.status}`);
      }
      return data;
    }

    function Stat({ label, value }) {
      return h(
        "div",
        { className: "dss-stat" },
        h("div", { className: "dss-stat-label" }, label),
        h("div", { className: "dss-stat-value" }, value),
      );
    }

    function RingGauge({ value, label, sub, tone }) {
      const pct = Math.max(0, Math.min(100, Number(value) || 0));
      const r = 40;
      const circumference = 2 * Math.PI * r;
      return h(
        "div",
        { className: "dss-gauge" },
        h(
          "div",
          { className: "dss-gauge-visual" },
          h(
            "svg",
            {
              viewBox: "0 0 100 100",
              className: "dss-gauge-svg",
              role: "img",
              "aria-label": `${label} ${Math.round(pct)}%`,
            },
            h("circle", { cx: 50, cy: 50, r, className: "dss-gauge-track" }),
            h("circle", {
              cx: 50,
              cy: 50,
              r,
              className: `dss-gauge-fill dss-tone-${tone || "brand"}`,
              strokeDasharray: circumference.toFixed(2),
              strokeDashoffset: (circumference * (1 - pct / 100)).toFixed(2),
            }),
          ),
          h("div", { className: "dss-gauge-center" }, h("span", { className: "dss-gauge-value" }, `${Math.round(pct)}%`)),
        ),
        h("div", { className: "dss-gauge-label" }, label),
        sub ? h("div", { className: "dss-gauge-sub" }, sub) : null,
      );
    }

    function MiniLineChart({ points, label }) {
      const source = (Array.isArray(points) ? points : []).map((value) => Math.max(0, Math.min(1, Number(value) || 0)));
      if (!source.length) return h("div", { className: "dss-empty" }, label || "—");
      const values = source.length === 1 ? [source[0], source[0]] : source;
      const w = 320;
      const height = 96;
      const pad = 8;
      const stepX = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
      const coords = values.map((value, index) => [
        pad + index * stepX,
        height - pad - value * (height - pad * 2),
      ]);
      const line = coords.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
      const first = coords[0];
      const last = coords[coords.length - 1];
      const area = `${line} L ${last[0].toFixed(1)} ${height - pad} L ${first[0].toFixed(1)} ${height - pad} Z`;
      return h(
        "div",
        { className: "dss-line-chart" },
        h(
          "svg",
          {
            viewBox: `0 0 ${w} ${height}`,
            preserveAspectRatio: "none",
            className: "dss-line-svg",
            role: "img",
            "aria-label": label || "trend",
          },
          h("line", { x1: pad, y1: height - pad, x2: w - pad, y2: height - pad, className: "dss-chart-axis" }),
          h("line", { x1: pad, y1: pad, x2: w - pad, y2: pad, className: "dss-chart-grid" }),
          h("path", { d: area, className: "dss-line-area" }),
          h("path", { d: line, className: "dss-line-path" }),
          h("circle", { cx: last[0], cy: last[1], r: 3, className: "dss-line-dot" }),
        ),
        h("div", { className: "dss-chart-caption" }, `${Math.round((source[source.length - 1] || 0) * 1000) / 10}%`),
      );
    }

    function BarList({ items, emptyLabel }) {
      const list = (Array.isArray(items) ? items : []).filter((item) => item && item.label);
      if (!list.length) return h("div", { className: "dss-empty" }, emptyLabel || "—");
      const max = Math.max(1, ...list.map((item) => Number(item.value) || 0));
      return h(
        "div",
        { className: "dss-bar-list" },
        list.map((item, index) =>
          h(
            "div",
            { className: "dss-bar-row", key: `${item.label}-${index}` },
            h(
              "div",
              { className: "dss-bar-row-head" },
              h("span", { className: "dss-bar-label" }, item.label),
              h("span", { className: "dss-bar-value" }, item.valueLabel ?? formatNumber(item.value)),
            ),
            h(
              "div",
              { className: "dss-bar-track" },
              h("div", {
                className: `dss-bar-fill dss-tone-${item.tone || "brand"}`,
                style: { width: `${Math.max(2, Math.round(((Number(item.value) || 0) / max) * 100))}%` },
              }),
            ),
          ),
        ),
      );
    }

    function StackedBar({ segments }) {
      const list = (Array.isArray(segments) ? segments : []).filter((item) => item && Number(item.value) > 0);
      const total = list.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
      if (total <= 0) return h("div", { className: "dss-empty" }, "—");
      return h(
        "div",
        { className: "dss-stack-chart" },
        h(
          "div",
          { className: "dss-stack-bar" },
          list.map((item) =>
            h("div", {
              key: item.label,
              className: `dss-stack-seg dss-tone-${item.tone || "brand"}`,
              style: { width: `${(Number(item.value) / total) * 100}%` },
              title: `${item.label}: ${formatNumber(item.value)}`,
            }),
          ),
        ),
        h(
          "div",
          { className: "dss-legend" },
          list.map((item) =>
            h(
              "span",
              { key: item.label, className: "dss-legend-item" },
              h("span", { className: `dss-legend-dot dss-tone-${item.tone || "brand"}` }),
              `${item.label} ${formatNumber(item.value)}`,
            ),
          ),
        ),
      );
    }

    const treeLayerClass = (layer) => {
      if (layer === "L0") return "dss-tag dss-tag-ok";
      if (layer === "L1") return "dss-tag dss-tag-idle";
      if (layer === "L2") return "dss-tag dss-tag-warn";
      if (layer === "call") return "dss-tag dss-tag-error";
      return "dss-tag";
    };
    const treeBadgeClass = (badge) => {
      if (badge === "error") return "dss-tag dss-tag-error";
      if (badge === "sensitive" || badge === "offloaded") return "dss-tag dss-tag-warn";
      if (badge === "running") return "dss-tag dss-tag-ok";
      return "dss-tag";
    };
    const treeLayerLabel = (layer, t) => {
      if (layer === "call") return t("layerCall");
      return String(layer || "").toUpperCase();
    };
    const treeBadgeLabel = (badge, t) => {
      if (badge === "error") return t("badgeError");
      if (badge === "sensitive") return t("badgeSensitive");
      if (badge === "offloaded") return t("badgeOffloaded");
      if (badge === "running") return t("badgeRunning");
      return badge;
    };

    function TreeNode({ node, t }) {
      const [open, setOpen] = useState(node.layer === "root" || node.layer === "L0");
      const children = Array.isArray(node.children) ? node.children : [];
      const badges = (node.badges || []).filter(
        (badge) => badge !== node.layer && badge !== "root",
      );
      return h(
        "div",
        { className: "dss-tree-node" },
        h(
          "div",
          { className: "dss-tree-row" },
          children.length
            ? h(
                "button",
                {
                  className: "dss-tree-toggle",
                  type: "button",
                  onClick: () => setOpen((value) => !value),
                  "aria-expanded": open,
                  "aria-label": open ? t("collapse") : t("expand"),
                },
                open ? "▾" : "▸",
              )
            : h("span", { className: "dss-tree-toggle dss-tree-toggle-leaf", "aria-hidden": true }, "•"),
          h(
            "div",
            { className: "dss-tree-main" },
            h(
              "div",
              { className: "dss-tree-title-line" },
              h("span", { className: "dss-tree-title" }, node.title || node.id || "—"),
              node.layer && node.layer !== "root"
                ? h("span", { className: treeLayerClass(node.layer) }, treeLayerLabel(node.layer, t))
                : null,
              badges.map((badge, index) =>
                h("span", { key: `${badge}-${index}`, className: treeBadgeClass(badge) }, treeBadgeLabel(badge, t)),
              ),
            ),
            node.subtitle ? h("div", { className: "dss-row-sub" }, node.subtitle) : null,
            node.summary ? h("div", { className: "dss-row-sub" }, node.summary) : null,
          ),
        ),
        children.length && open
          ? h(
              "div",
              { className: "dss-tree-children" },
              children.map((child) =>
                h(TreeNode, { key: child.id || child.title, node: child, t }),
              ),
            )
          : null,
      );
    }

    function InvokePanel({
      t,
      providers,
      agentPresets,
      currentAgentPreset,
      oarRuntimes,
      subagentTools,
      subagentModels,
      sessionId,
    }) {
      const providerList = Array.isArray(providers) ? providers : [];
      const presetList = Array.isArray(agentPresets) ? agentPresets : [];
      const oarList = Array.isArray(oarRuntimes) ? oarRuntimes : [];
      const toolList = Array.isArray(subagentTools) ? subagentTools : [];
      const modelRouteList = Array.isArray(subagentModels) ? subagentModels : [];
      const [kind, setKind] = useState(() => {
        if (presetList.length) return "preset";
        if (oarList.length) return "oar";
        return "local";
      });
      const [preset, setPreset] = useState(() => {
        const available = presetList.find(
          (item) => !item.broken && item.id !== currentAgentPreset,
        );
        return available?.id || "";
      });
      const [runtime, setRuntime] = useState(
        () => oarList.find((item) => item.available)?.runtime || oarList[0]?.runtime || "",
      );
      const [modelRoute, setModelRoute] = useState("");
      const [provider, setProvider] = useState(
        () => providerList.find((item) => item.configured)?.name || "auto",
      );
      const [baseURL, setBaseURL] = useState("");
      const [apiKey, setApiKey] = useState("");
      const [model, setModel] = useState("");
      const [prompt, setPrompt] = useState("");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState("");
      const [result, setResult] = useState(null);
      const selectedPreset = presetList.find((item) => item.id === preset);
      const kindLabel =
        kind === "preset"
          ? t("invokeKindPreset")
          : kind === "oar"
            ? t("invokeKindOar")
            : kind === "custom"
              ? t("invokeKindCustom")
              : t("invokeKindLocal");
      const resultTag = result
        ? result.kind === "preset"
          ? `${result.provider || "spawn"}${result.agentPreset ? ` · ${result.agentPreset}` : ""}${result.model ? ` · ${result.model}` : ""}`
          : result.kind === "oar"
            ? `${result.runtime || ""} · ${result.provider || ""}`
            : `${result.provider || "—"} · ${result.model || "—"}`
        : "";

      const submit = async (event) => {
        event.preventDefault();
        if (!prompt.trim()) return;
        setBusy(true);
        setError("");
        setResult(null);
        try {
          let payload;
          if (kind === "preset") {
            const [routeProvider, routeModel] = modelRoute
              ? modelRoute.split("/")
              : [];
            payload = {
              kind,
              agentPreset: preset,
              prompt,
              sessionId,
              ...(routeProvider && routeModel
                ? { provider: routeProvider, model: routeModel }
                : {}),
            };
          } else if (kind === "oar") {
            payload = { kind, runtime, prompt, sessionId };
          } else if (kind === "custom") {
            payload = { kind, baseURL, apiKey, model, prompt };
          } else {
            payload = { kind, provider, prompt };
          }
          const data = await requestAction("invoke-subagent", payload);
          setResult(data?.result || null);
        } catch (err) {
          setError(String(err?.message || err));
        } finally {
          setBusy(false);
        }
      };

      return h(
        "div",
        { className: "dss-tab-body" },
        h(
          "section",
          { className: "dss-card" },
          h(
            "div",
            { className: "dss-card-head" },
            h("h2", { className: "dss-card-title" }, t("invokeTitle")),
            h("span", { className: "dss-tag" }, kindLabel),
          ),
          h("div", { className: "dss-muted dss-small" }, t("invokeHint")),
          toolList.length
            ? h(
                "div",
                null,
                h("div", { className: "dss-section-label" }, t("invokeAvailableTools")),
                h(
                  "div",
                  { className: "dss-memory-list" },
                  toolList.map((tool) =>
                    h(
                      "span",
                      {
                        key: tool.name,
                        className: "dss-memory-chip",
                        title: tool.description || "",
                      },
                      `${tool.name}${tool.runtimeChoices && tool.runtimeChoices.length ? ` · ${tool.runtimeChoices.join("/")}` : ""}`,
                    ),
                  ),
                ),
              )
            : null,
          h(
            "form",
            { className: "dss-form", onSubmit: submit },
            h(
              "div",
              { className: "dss-mode-row" },
              h(
                "label",
                { className: "dss-mode-option" },
                h("input", {
                  type: "radio",
                  name: "dss-invoke-kind",
                  checked: kind === "preset",
                  onChange: () => setKind("preset"),
                }),
                t("invokeKindPreset"),
              ),
              h(
                "label",
                { className: "dss-mode-option" },
                h("input", {
                  type: "radio",
                  name: "dss-invoke-kind",
                  checked: kind === "oar",
                  onChange: () => setKind("oar"),
                }),
                t("invokeKindOar"),
              ),
              h(
                "label",
                { className: "dss-mode-option" },
                h("input", {
                  type: "radio",
                  name: "dss-invoke-kind",
                  checked: kind === "local",
                  onChange: () => setKind("local"),
                }),
                t("invokeKindLocal"),
              ),
              h(
                "label",
                { className: "dss-mode-option" },
                h("input", {
                  type: "radio",
                  name: "dss-invoke-kind",
                  checked: kind === "custom",
                  onChange: () => setKind("custom"),
                }),
                t("invokeKindCustom"),
              ),
            ),
            kind === "preset"
              ? h(
                  React.Fragment,
                  null,
                  h(
                    "label",
                    { className: "dss-field" },
                    t("invokePreset"),
                    h(
                      "select",
                      {
                        className: "dss-select",
                        value: preset,
                        onChange: (event) => setPreset(event.target.value),
                      },
                      h(
                        "option",
                        { value: "" },
                        `${t("invokeInheritPreset")}${currentAgentPreset ? ` (${currentAgentPreset})` : ""}`,
                      ),
                      presetList.map((item) =>
                        h(
                          "option",
                          {
                            key: item.id,
                            value: item.id,
                            disabled: Boolean(item.broken),
                          },
                          `${item.name || item.id} (${item.id})${item.isDefault ? " ★" : ""}${item.broken ? ` · ${t("invokePresetBroken")}` : ""}`,
                        ),
                      ),
                    ),
                    currentAgentPreset
                      ? h(
                          "span",
                          { className: "dss-muted dss-small" },
                          `${t("invokeCurrentPreset")}: ${currentAgentPreset}`,
                        )
                      : null,
                  ),
                  modelRouteList.length
                    ? h(
                        "label",
                        { className: "dss-field" },
                        t("invokeModelRoute"),
                        h(
                          "select",
                          {
                            className: "dss-select",
                            value: modelRoute,
                            onChange: (event) => setModelRoute(event.target.value),
                          },
                          h("option", { value: "" }, t("invokeDefaultRoute")),
                          modelRouteList.map((item) =>
                            h(
                              "option",
                              {
                                key: `${item.provider}/${item.model}`,
                                value: `${item.provider}/${item.model}`,
                              },
                              `${item.provider}/${item.model}`,
                            ),
                          ),
                        ),
                      )
                    : null,
                  selectedPreset?.description
                    ? h("div", { className: "dss-muted dss-small" }, selectedPreset.description)
                    : null,
                  presetList.length === 0
                    ? h("div", { className: "dss-muted dss-small" }, t("invokeNoAgentPresets"))
                    : null,
                )
              : kind === "oar"
                ? h(
                    React.Fragment,
                    null,
                    h(
                      "label",
                      { className: "dss-field" },
                      t("invokeRuntime"),
                      h(
                        "select",
                        {
                          className: "dss-select",
                          value: runtime,
                          onChange: (event) => setRuntime(event.target.value),
                        },
                        oarList.map((item) =>
                          h(
                            "option",
                            {
                              key: item.runtime,
                              value: item.runtime,
                              disabled: !item.available,
                            },
                            `${item.runtime} (${item.provider}) · ${item.available ? t("invokeConfigured") : t("invokeMissing")}`,
                          ),
                        ),
                      ),
                    ),
                    oarList.length === 0
                      ? h("div", { className: "dss-muted dss-small" }, t("invokeNoOarRuntimes"))
                      : null,
                  )
                : kind === "local"
                  ? h(
                      "label",
                      { className: "dss-field" },
                      t("invokeProvider"),
                      h(
                        "select",
                        {
                          className: "dss-select",
                          value: provider,
                          onChange: (event) => setProvider(event.target.value),
                        },
                        h("option", { value: "auto" }, t("invokeAuto")),
                        providerList.map((item) =>
                          h(
                            "option",
                            { key: item.name, value: item.name },
                            `${item.label || item.name} (${item.model || "—"}) · ${item.configured ? t("invokeConfigured") : t("invokeMissing")}`,
                          ),
                        ),
                      ),
                      providerList.length === 0
                        ? h("span", { className: "dss-muted dss-small" }, t("invokeNoProviders"))
                        : null,
                    )
                  : h(
                      React.Fragment,
                      null,
                      h(
                        "label",
                        { className: "dss-field" },
                        t("invokeBaseUrl"),
                        h("input", {
                          className: "dss-input",
                          type: "url",
                          value: baseURL,
                          placeholder: "https://api.example.com/v1",
                          onChange: (event) => setBaseURL(event.target.value),
                          required: true,
                        }),
                      ),
                      h(
                        "label",
                        { className: "dss-field" },
                        t("invokeApiKey"),
                        h("input", {
                          className: "dss-input",
                          type: "password",
                          value: apiKey,
                          autoComplete: "off",
                          placeholder: "sk-...",
                          onChange: (event) => setApiKey(event.target.value),
                          required: true,
                        }),
                      ),
                      h("div", { className: "dss-muted dss-small" }, t("invokeKeyHint")),
                      h(
                        "label",
                        { className: "dss-field" },
                        t("invokeModel"),
                        h("input", {
                          className: "dss-input",
                          value: model,
                          placeholder: "deepseek-chat",
                          onChange: (event) => setModel(event.target.value),
                          required: true,
                        }),
                      ),
                      h("div", { className: "dss-muted dss-small" }, t("invokeCustomHint")),
                    ),
            h(
              "label",
              { className: "dss-field" },
              t("invokePrompt"),
              h("textarea", {
                className: "dss-textarea",
                value: prompt,
                rows: 6,
                onChange: (event) => setPrompt(event.target.value),
                required: true,
              }),
            ),
            h(
              "div",
              { className: "dss-actions" },
              h(
                "button",
                {
                  className: "dss-btn dss-btn-accent",
                  type: "submit",
                  disabled: busy || !prompt.trim(),
                },
                busy ? t("invoking") : t("invokeSubmit"),
              ),
            ),
          ),
          error
            ? h("div", { className: "dss-error", role: "alert", style: { marginTop: "10px" } }, `${t("invokeError")}: ${error}`)
            : null,
          result
            ? h(
                "div",
                { className: "dss-result" },
                h(
                  "div",
                  { className: "dss-card-head" },
                  h("h2", { className: "dss-card-title" }, t("invokeResult")),
                  h("span", { className: "dss-tag" }, resultTag || "—"),
                ),
                result.stopReason || result.childId
                  ? h(
                      "div",
                      { className: "dss-muted dss-small" },
                      `${result.stopReason || ""}${result.childId ? ` · ${result.childId}` : ""}`,
                    )
                  : null,
                result.usage
                  ? h("div", { className: "dss-muted dss-small" }, JSON.stringify(result.usage))
                  : null,
                h("pre", { className: "dss-pre" }, result.text || ""),
              )
            : null,
        ),
      );
    }

    function Panel({ t }) {
      const [snapshot, setSnapshot] = useState(null);
      const [loadError, setLoadError] = useState("");
      const [actionError, setActionError] = useState("");
      const [notice, setNotice] = useState("");
      const [busy, setBusy] = useState("");
      const [loading, setLoading] = useState(true);
      const [tab, setTab] = useState("overview");

      useEffect(() => {
        let cancelled = false;
        const pull = async () => {
          try {
            const payload = await requestSnapshot();
            if (!cancelled) {
              setSnapshot(payload);
              setLoadError("");
              setLoading(false);
            }
          } catch (err) {
            if (!cancelled) {
              setLoadError(String(err?.message || err));
              setLoading(false);
            }
          }
        };
        pull();
        const timer = setInterval(pull, 8000);
        return () => {
          cancelled = true;
          clearInterval(timer);
        };
      }, []);

      const refresh = useCallback(async () => {
        setBusy("refresh");
        setActionError("");
        setNotice("");
        try {
          const data = await requestSnapshot();
          setSnapshot(data);
          setLoadError("");
          setNotice(t("noticeRefreshed"));
        } catch (err) {
          setLoadError(String(err?.message || err));
        } finally {
          setBusy("");
        }
      }, [t]);

      const act = useCallback(
        async (action, payload = {}) => {
          setBusy(action);
          setActionError("");
          setNotice("");
          try {
            const data = await requestAction(action, payload);
            if (data?.snapshot) setSnapshot(data.snapshot);
            if (action === "save-tree") {
              setNotice(`${t("noticeTree")}${data?.result?.path ? ` ${data.result.path}` : ""}`);
            } else if (action === "rebuild-index") {
              setNotice(t("noticeIndex"));
            } else if (action === "handoff-plan") {
              setNotice(`${t("noticeHandoff")} ${data?.result?.reason || ""}`.trim());
            } else if (action === "purge-artifacts") {
              setNotice(`${t("noticePurge")}${data?.result?.count ? ` (${data.result.count})` : ""}`);
            } else {
              setNotice(t("noticeRefreshed"));
            }
          } catch (err) {
            setActionError(String(err?.message || err));
          } finally {
            setBusy("");
          }
        },
        [t],
      );

      const canAct = !busy;
      const refreshLabel = busy === "refresh" ? t("refreshing") : t("refresh");
      const saveLabel = busy === "save-tree" ? t("savingTree") : t("saveTree");
      const rebuildLabel = busy === "rebuild-index" ? t("rebuilding") : t("rebuildIndex");
      const handoffLabel = busy === "handoff-plan" ? t("checkingHandoff") : t("handoffAction");
      const purgeLabel = busy === "purge-artifacts" ? t("purgingArtifacts") : t("purgeArtifacts");

      const header = h(
        "header",
        { className: "dss-hero" },
        h(
          "div",
          { className: "dss-heading" },
          h("div", { className: "dss-kicker" }, "DS SAVER · CONTEXT"),
          h("h1", { className: "dss-title" }, t("title")),
          h("p", { className: "dss-subtitle" }, t("subtitle")),
          snapshot?.workspace
            ? h("div", { className: "dss-workspace" }, `${t("workspace")}: ${snapshot.workspace}`)
            : null,
        ),
        h(
          "div",
          { className: "dss-actions" },
          h("button", { className: "dss-btn", type: "button", disabled: !canAct, onClick: refresh }, refreshLabel),
          h("button", { className: "dss-btn", type: "button", disabled: !canAct, onClick: () => act("save-tree") }, saveLabel),
          h("button", { className: "dss-btn dss-btn-accent", type: "button", disabled: !canAct, onClick: () => act("rebuild-index") }, rebuildLabel),
          h("button", { className: "dss-btn", type: "button", disabled: !canAct, onClick: () => act("handoff-plan") }, handoffLabel),
          h(
            "button",
            {
              className: "dss-btn",
              type: "button",
              disabled: !canAct,
              onClick: () => {
                if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(t("confirmPurge"))) {
                  return;
                }
                void act("purge-artifacts", { confirm: true });
              },
            },
            purgeLabel,
          ),
        ),
      );

      if (loading && !snapshot) {
        return h("div", { className: "dss-page" }, h("style", null, css), h("div", { className: "dss-wrap" }, header, h("div", { className: "dss-empty" }, t("loading"))));
      }

      if (loadError && !snapshot) {
        return h(
          "div",
          { className: "dss-page" },
          h("style", null, css),
          h(
            "div",
            { className: "dss-wrap" },
            header,
            h("div", { className: "dss-error", role: "alert" }, `${t("loadError")} ${loadError}`),
            h("div", null, h("button", { className: "dss-btn", type: "button", disabled: !canAct, onClick: refresh }, t("retry"))),
          ),
        );
      }

      if (!snapshot) return null;

      const tokens = snapshot.tokens || {};
      const current = tokens.current || null;
      const usage = current?.usage || {};
      const pressure = current?.pressure || null;
      const pressurePct =
        pressure && pressure.contextWindow > 0
          ? Math.max(0, Math.min(100, (pressure.pressureTokens / pressure.contextWindow) * 100))
          : 0;
      const index = snapshot.index || {};
      const trees = snapshot.trees || [];
      const memoryFiles = snapshot.memoryFiles || [];
      const sessions = tokens.sessions || [];
      const subagents = snapshot.subagents || [];
      const memoryTree = snapshot.memoryTree || null;
      const offload = snapshot.offload || {};
      const savings = snapshot.savings || {};
      const savingsSummary = savings.summary || {};
      const recentSavings = savings.recent || [];
      const artifacts = snapshot.artifacts || [];
      const handoff = snapshot.handoff || null;
      const toolOutputs = snapshot.toolOutputs || {};
      const currentCache = current?.cache || {};
      const cacheHitPct = Math.round((Number(currentCache.hitRatio) || 0) * 1000) / 10;
      const lastCacheHitPct = currentCache.last
        ? Math.round((Number(currentCache.last.hitRatio) || 0) * 1000) / 10
        : null;
      const pressureTone = pressurePct >= 80 ? "error" : pressurePct >= 60 ? "warn" : "success";
      const cacheTone = cacheHitPct >= 60 ? "success" : cacheHitPct >= 30 ? "warn" : "error";
      const indexState = !index.exists
        ? { label: t("indexStateMissing"), cls: "dss-tag dss-tag-warn", hint: t("indexMissing") }
        : index.stale === true
          ? { label: t("indexStateStale"), cls: "dss-tag dss-tag-warn", hint: t("indexStale") }
          : index.stale === false
            ? { label: t("indexStateFresh"), cls: "dss-tag dss-tag-ok", hint: t("indexFresh") }
            : { label: t("indexStateBuilt"), cls: "dss-tag", hint: t("indexFreshnessUnchecked") };
      const hasCurrentUsage = Boolean(current) && (usageTotal(usage) > 0 || (current.steps || 0) > 0);
      const treeTotal = snapshot.counts?.treesTotal ?? trees.length;
      const subagentTotal = snapshot.counts?.subagentsTotal ?? subagents.length;
      const toolRows = Object.entries(toolOutputs.byTool || {})
        .sort((a, b) => (Number(b[1]?.chars) || 0) - (Number(a[1]?.chars) || 0))
        .slice(0, 10);
      const savingsToolRows = Object.entries(savingsSummary.byTool || {})
        .map(([name, rec]) => ({
          label: name,
          value: Math.max(0, Number(rec?.savedTokensEst) || 0),
          valueLabel: `${formatNumber(rec?.savedTokensEst)} ${t("savedShort")}`,
          tone: "brand",
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 6);
      const memoryStats = memoryTree?.stats || {};
      const memoryLayerRows = [
        { label: "L0", value: memoryStats.L0 || 0, tone: "success" },
        { label: "L1", value: memoryStats.L1 || 0, tone: "idle" },
        { label: "L2", value: memoryStats.L2 || 0, tone: "warn" },
        { label: "call", value: memoryStats.call || 0, tone: "error" },
      ];
      const tokenSegments = [
        { label: t("input"), value: Number(usage.inputTokens) || 0, tone: "brand" },
        { label: t("output"), value: Number(usage.outputTokens) || 0, tone: "success" },
        { label: t("cacheRead"), value: Number(usage.cacheReadTokens) || 0, tone: "idle" },
        { label: t("cacheWrite"), value: Number(usage.cacheWriteTokens) || 0, tone: "warn" },
        { label: t("reasoning"), value: Number(usage.reasoningTokens) || 0, tone: "error" },
      ];
      const cacheHistory = Array.isArray(currentCache.history)
        ? currentCache.history.map((item) => Number(item.hitRatio) || 0)
        : [];

      const statusLabel = (status) => {
        if (status === "running") return t("statusRunning");
        if (status === "completed") return t("statusCompleted");
        if (status === "interrupted") return t("statusInterrupted");
        if (status === "error" || status === "aborted" || status === "max-tokens" || status === "refusal") return t("statusFailed");
        return status || t("unrecorded");
      };
      const statusClass = (status) => {
        if (status === "running") return "dss-tag dss-tag-ok";
        if (status === "completed") return "dss-tag";
        return "dss-tag dss-tag-error";
      };
      const stopReasonLabel = (reason) => {
        if (reason === "completed") return t("statusCompleted");
        if (reason === "aborted") return t("stopAborted");
        if (reason === "error") return t("stopError");
        if (reason === "max-tokens") return t("stopMaxTokens");
        if (reason === "refusal") return t("stopRefusal");
        return reason || "—";
      };

      const handoffBanner = handoff
        ? h(
            "div",
            {
              className: `dss-banner${
                handoff.suggest
                  ? handoff.level === "high"
                    ? " dss-banner-error"
                    : " dss-banner-warn"
                  : ""
              }`,
            },
            h(
              "div",
              { className: "dss-row-main" },
              h("div", { className: "dss-row-title" }, handoff.reason || t("handoff")),
              h(
                "div",
                { className: "dss-row-sub" },
                handoff.pressure
                  ? `${formatNumber(handoff.pressure.pressureTokens)} / ${formatNumber(handoff.pressure.contextWindow)}`
                  : (handoff.checklist && handoff.checklist[0]) || "",
              ),
            ),
            h(
              "span",
              {
                className: handoff.suggest
                  ? `dss-tag ${handoff.level === "high" ? "dss-tag-error" : "dss-tag-warn"}`
                  : "dss-tag dss-tag-ok",
              },
              handoff.suggest ? t("handoffSuggest") : t("handoffOk"),
            ),
          )
        : null;

      const overview = h(
        "div",
        { className: "dss-tab-body" },
        handoffBanner,
        h(
          "div",
          { className: "dss-kpi-grid" },
          h(
            "div",
            { className: "dss-kpi" },
            h(RingGauge, {
              value: pressurePct,
              tone: pressureTone,
              label: t("contextPressure"),
              sub: pressure
                ? `${formatNumber(pressure.pressureTokens)} / ${formatNumber(pressure.contextWindow)}`
                : "—",
            }),
            h(
              "div",
              { className: "dss-kpi-copy" },
              h("div", { className: "dss-kpi-label" }, t("currentSession")),
              h("div", { className: "dss-kpi-value dss-kpi-session" }, current?.title || shortId(current?.id)),
              h("div", { className: "dss-kpi-sub" }, `${t("total")} ${formatNumber(usageTotal(usage))} · ${t("steps")} ${formatNumber(current?.steps)}`),
            ),
          ),
          h(
            "div",
            { className: "dss-kpi" },
            h(RingGauge, {
              value: cacheHitPct,
              tone: cacheTone,
              label: t("cacheHit"),
            }),
            h(
              "div",
              { className: "dss-kpi-copy" },
              h("div", { className: "dss-kpi-label" }, t("cacheHitLast")),
              h("div", { className: "dss-kpi-value" }, lastCacheHitPct === null ? "—" : `${lastCacheHitPct}%`),
              h("div", { className: "dss-kpi-sub" }, `${t("cacheRead")} ${formatNumber(usage.cacheReadTokens)}`),
            ),
          ),
          h(
            "div",
            { className: "dss-kpi" },
            h(
              "div",
              { className: "dss-kpi-copy" },
              h("div", { className: "dss-kpi-label" }, t("savingsNet")),
              h("div", { className: "dss-kpi-value" }, formatNumber(savingsSummary.netSavedTokensEst)),
              h(
                "div",
                { className: "dss-kpi-sub" },
                `${formatNumber(savingsSummary.count)} ${t("recordsUnit")} · ${formatNumber(savingsSummary.readbackCount)} ${t("readsUnit")}`,
              ),
            ),
          ),
          h(
            "div",
            { className: "dss-kpi" },
            h(
              "div",
              { className: "dss-kpi-copy" },
              h("div", { className: "dss-kpi-label" }, t("memoryTree")),
              h("div", { className: "dss-kpi-value" }, formatNumber(memoryStats.total || 0)),
              h(
                "div",
                { className: "dss-kpi-sub" },
                `L0 ${formatNumber(memoryStats.L0)} · L1 ${formatNumber(memoryStats.L1)} · L2 ${formatNumber(memoryStats.L2)} · ${formatNumber(artifacts.length)} ${t("artifactsUnit")}`,
              ),
            ),
          ),
        ),
        h(
          "div",
          { className: "dss-chart-grid" },
          h(
            "section",
            { className: "dss-card dss-chart-card" },
            h(
              "div",
              { className: "dss-card-head" },
              h("h2", { className: "dss-card-title" }, t("cacheTrend")),
              h("span", { className: "dss-card-sub" }, `${formatNumber(cacheHistory.length)} ${t("points")}`),
            ),
            cacheHistory.length
              ? h(MiniLineChart, { points: cacheHistory, label: t("cacheTrend") })
              : h("div", { className: "dss-empty" }, t("noCacheHistory")),
          ),
          h(
            "section",
            { className: "dss-card dss-chart-card" },
            h("div", { className: "dss-card-head" }, h("h2", { className: "dss-card-title" }, t("tokenComposition"))),
            h(StackedBar, { segments: tokenSegments }),
          ),
        ),
      );

      const memoryTab = h(
        "div",
        { className: "dss-tab-body" },
        h(
          "section",
          { className: "dss-card dss-chart-card" },
          h("div", { className: "dss-card-head" }, h("h2", { className: "dss-card-title" }, t("memoryLayers"))),
          h(BarList, { items: memoryLayerRows }),
        ),
        memoryTree?.root
          ? h(
              "section",
              { className: "dss-card" },
              h(
                "div",
                { className: "dss-card-head" },
                h("h2", { className: "dss-card-title" }, t("memoryTree")),
                h("span", { className: "dss-tag" }, `${formatNumber(memoryTree.stats?.total || 0)} ${t("nodes")}`),
              ),
              h("div", { className: "dss-muted dss-small" }, t("memoryTreeHint")),
              h(
                "div",
                { className: "dss-tree", style: { marginTop: "10px" } },
                h(TreeNode, { node: memoryTree.root, t }),
              ),
            )
          : h("div", { className: "dss-empty" }, "—"),
      );

      const contextTab = h(
        "div",
        { className: "dss-tab-body" },
        h(
          "section",
          { className: "dss-card" },
          h(
            "div",
            { className: "dss-card-head" },
            h("h2", { className: "dss-card-title" }, t("offloadSettings")),
            h(
              "span",
              { className: "dss-tag" },
              `${offloadModeLabel(offload.mode, t)} · ${t("hostSpill")}: ${
                offload.hostSpill === "coexist" ? t("hostSpillCoexist") : t("hostSpillPrefer")
              } · ${offload.hostSpillPolicyActive ? t("hostSpillActive") : t("hostSpillInactive")}`,
            ),
          ),
          h(
            "div",
            { className: "dss-stats" },
            h(Stat, { label: t("savingsNet"), value: formatNumber(savingsSummary.netSavedTokensEst) }),
            h(Stat, { label: t("savingsCount"), value: formatNumber(savingsSummary.count) }),
            h(Stat, { label: t("readbackCount"), value: formatNumber(savingsSummary.readbackCount) }),
            h(Stat, { label: t("toolOutputs"), value: formatNumber(toolOutputs.calls) }),
            h(Stat, { label: t("toolOutputChars"), value: formatNumber(toolOutputs.totalChars) }),
            h(Stat, { label: t("offloadThreshold"), value: formatNumber(offload.thresholdChars) }),
          ),
          h("div", { className: "dss-muted dss-small", style: { marginTop: "8px" } }, t("savingsHint")),
          h("div", { className: "dss-section-label" }, t("toolOutputByTool")),
          toolRows.length
            ? h(
                "ul",
                { className: "dss-list" },
                toolRows.map(([name, rec]) =>
                  h(
                    "li",
                    { key: name, className: "dss-row" },
                    h(
                      "div",
                      { className: "dss-row-main" },
                      h("div", { className: "dss-row-title" }, name),
                      h("div", { className: "dss-row-sub" }, `${formatNumber(rec.calls)} ${t("calls")} · ${formatNumber(rec.chars)} ${t("chars")} · ${t("max")} ${formatNumber(rec.maxChars)}`),
                      h("div", { className: "dss-row-sub" }, `${t("overThreshold")} ${formatNumber(rec.overThreshold)} · ${t("offloadedCount")} ${formatNumber(rec.offloaded)}`),
                    ),
                  ),
                ),
              )
            : h("div", { className: "dss-empty" }, t("noSavings")),
          h("div", { className: "dss-section-label" }, t("artifacts")),
          artifacts.length
            ? h(
                "div",
                { className: "dss-stack" },
                artifacts.slice(0, 8).map((meta) =>
                  h(
                    "div",
                    { key: meta.id, className: "dss-doc", style: { padding: "9px 10px" } },
                    h(
                      "div",
                      { className: "dss-row-main" },
                      h("div", { className: "dss-row-title" }, `${meta.tool || "—"} · ${shortId(meta.id)}`),
                      h("div", { className: "dss-row-sub" }, `${formatNumber(meta.chars)} ${t("chars")} · ${formatNumber(meta.estimatedTokens)} ${t("tokEst")} · ${formatTime(meta.ts)}`),
                      meta.sensitive
                        ? h("div", { className: "dss-row-sub" }, t("artifactNeedsRead"))
                        : meta.head
                          ? h("pre", { className: "dss-pre", style: { maxHeight: "80px" } }, meta.head)
                          : null,
                    ),
                    meta.sensitive ? h("span", { className: "dss-tag dss-tag-warn" }, t("artifactSensitive")) : null,
                  ),
                ),
              )
            : h("div", { className: "dss-empty" }, t("noArtifacts")),
        ),
        h(
          "div",
          { className: "dss-chart-grid" },
          h(
            "section",
            { className: "dss-card dss-chart-card" },
            h("div", { className: "dss-card-head" }, h("h2", { className: "dss-card-title" }, t("savingsByTool"))),
            h(BarList, { items: savingsToolRows, emptyLabel: t("noSavings") }),
          ),
          h(
            "section",
            { className: "dss-card" },
            h(
              "div",
              { className: "dss-card-head" },
              h("h2", { className: "dss-card-title" }, t("recentOffloads")),
              h("span", { className: "dss-card-sub" }, `${formatNumber(savingsSummary.count)} ${t("recordsUnit")}`),
            ),
            recentSavings.length
              ? h(
                  "ul",
                  { className: "dss-list" },
                  recentSavings.slice(0, 5).map((rec) =>
                    h(
                      "li",
                      { key: `${rec.artifactId}-${rec.ts}`, className: "dss-row" },
                      h(
                        "div",
                        { className: "dss-row-main" },
                        h("div", { className: "dss-row-title" }, `${rec.tool || "—"} · ${savingsModeLabel(rec.mode, t)} · ${formatNumber(rec.savedTokensEst)} ${t("savedShort")}`),
                        h("div", { className: "dss-row-sub" }, `${shortId(rec.artifactId)} · ${formatNumber(rec.originalChars)} → ${formatNumber(rec.emittedChars)} ${t("chars")} · ${formatTime(rec.ts)}`),
                      ),
                      rec.sensitive ? h("span", { className: "dss-tag dss-tag-warn" }, t("artifactSensitive")) : null,
                      rec.beneficial === false ? h("span", { className: "dss-tag dss-tag-warn" }, t("noGain")) : null,
                    ),
                  ),
                )
              : h("div", { className: "dss-empty" }, t("noSavings")),
          ),
        ),
        h(
          "section",
          { className: "dss-card" },
          h("div", { className: "dss-card-head" }, h("h2", { className: "dss-card-title" }, t("usageDetail"))),
          current
            ? h(
                "div",
                { className: "dss-stack" },
                h(
                  "div",
                  { className: "dss-row" },
                  h(
                    "div",
                    { className: "dss-row-main" },
                    h("div", { className: "dss-row-title" }, current.title || t("currentSession")),
                    h("div", { className: "dss-row-sub" }, `${shortId(current.id)}${current.live ? ` · ${t("live")}` : ""}`),
                    current.cwd ? h("div", { className: "dss-row-sub" }, current.cwd) : null,
                  ),
                  h("span", { className: current.live ? "dss-tag dss-tag-ok" : "dss-tag" }, current.live ? t("live") : shortId(current.id)),
                ),
                hasCurrentUsage
                  ? h(
                      "div",
                      { className: "dss-usage-grid" },
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("input"), value: formatNumber(usage.inputTokens) })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("output"), value: formatNumber(usage.outputTokens) })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("total"), value: formatNumber(usageTotal(usage)) })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("cacheRead"), value: formatNumber(usage.cacheReadTokens) })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("cacheWrite"), value: formatNumber(usage.cacheWriteTokens) })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("reasoning"), value: formatNumber(usage.reasoningTokens) })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("cacheHit"), value: `${cacheHitPct}%` })),
                      h("div", { className: "dss-usage-item" }, h(Stat, { label: t("cacheHitLast"), value: lastCacheHitPct === null ? "—" : `${lastCacheHitPct}%` })),
                    )
                  : h("div", { className: "dss-empty" }, t("noTokenUsage")),
                pressure && pressure.contextWindow > 0
                  ? h(
                      "div",
                      { className: "dss-stack" },
                      h(
                        "div",
                        { className: "dss-row" },
                        h("div", { className: "dss-row-title" }, t("contextPressure")),
                        h("div", { className: "dss-row-sub" }, `${formatNumber(pressure.pressureTokens)} / ${formatNumber(pressure.contextWindow)} · ${Math.round(pressurePct)}%`),
                      ),
                      h(
                        "div",
                        { className: "dss-bar", role: "progressbar", "aria-label": t("contextPressure"), "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(pressurePct) },
                        h("div", { className: "dss-bar-fill-wide", style: { width: `${pressurePct}%` } }),
                      ),
                    )
                  : null,
                h("div", { className: "dss-muted" }, `${t("steps")}: ${formatNumber(current.steps)}`),
              )
            : h("div", { className: "dss-empty" }, t("noSessions")),
        ),
      );

      const indexTab = h(
        "div",
        { className: "dss-tab-body" },
        h(
          "section",
          { className: "dss-card" },
          h(
            "div",
            { className: "dss-card-head" },
            h("h2", { className: "dss-card-title" }, t("localIndex")),
            h("span", { className: indexState.cls }, indexState.label),
          ),
          h(
            "div",
            { className: "dss-stats" },
            h(Stat, { label: t("indexFiles"), value: formatNumber(index.fileCount) }),
            h(Stat, { label: t("indexTokens"), value: formatNumber(index.tokens) }),
            h(Stat, { label: t("indexSize"), value: formatBytes(index.sizeBytes) }),
            h(Stat, { label: t("indexUpdated"), value: formatTime(index.updatedAt) }),
          ),
          h("div", { className: "dss-muted dss-small", style: { marginTop: "8px" } }, indexState.hint),
          h(
            "div",
            { className: "dss-section-label" },
            `${t("treeDocs")}${treeTotal > trees.length ? ` (${trees.length}/${treeTotal})` : ""}`,
          ),
          trees.length
            ? h(
                "div",
                { className: "dss-stack" },
                trees.map((doc) =>
                  h(
                    "details",
                    { key: doc.path, className: "dss-doc" },
                    h("summary", null, `${doc.title || t("treeDocument")} · ${formatBytes(doc.bytes)} · ${formatTime(doc.updatedAt)}`),
                    h("pre", { className: "dss-pre" }, doc.content + (doc.truncated ? `\n\n… [${t("truncated")}]` : "")),
                  ),
                ),
              )
            : h("div", { className: "dss-empty" }, t("noTrees")),
        ),
        h(
          "section",
          { className: "dss-card" },
          h(
            "div",
            { className: "dss-card-head" },
            h("h2", { className: "dss-card-title" }, t("memoryDirectory")),
            h("span", { className: "dss-tag" }, `${formatNumber(memoryFiles.length)}${snapshot.memoryFilesTruncated ? "+" : ""} ${t("memoryFiles")}`),
          ),
          h(
            "div",
            { className: "dss-muted dss-small" },
            `${t("memoryRoot")}: ${(snapshot.memoryRoots || [snapshot.memoryRoot]).filter(Boolean).join(" · ") || "—"}`,
          ),
          memoryFiles.length
            ? h(
                "div",
                { className: "dss-memory-list", style: { marginTop: "10px" } },
                memoryFiles.slice(0, 48).map((file) =>
                  h("span", { key: file.path, className: "dss-memory-chip", title: `${file.path} · ${formatBytes(file.bytes)}` }, `${file.kind === "doc" ? t("memoryDoc") : t("memoryData")} · ${file.path}`),
                ),
              )
            : h("div", { className: "dss-empty" }, t("noMemoryFiles")),
        ),
      );

      const subagentTab = h(
        "div",
        { className: "dss-tab-body" },
        h(
          "section",
          { className: "dss-card" },
          h(
            "div",
            { className: "dss-card-head" },
            h("h2", { className: "dss-card-title" }, t("subagentCalls")),
            h("span", { className: "dss-tag" }, subagentTotal > subagents.length ? `${formatNumber(subagents.length)}/${formatNumber(subagentTotal)}` : `${formatNumber(subagents.length)}`),
          ),
          subagents.length
            ? h(
                "ul",
                { className: "dss-list" },
                subagents.map((run) =>
                  h(
                    "li",
                    { key: run.runId || run.childId || run.startedAt, className: "dss-row" },
                    h(
                      "div",
                      { className: "dss-row-main" },
                      h("div", { className: "dss-row-title" }, run.provider || t("unrecorded")),
                      h("div", { className: "dss-row-sub" }, `${t("parent")} ${shortId(run.parentSessionId)} → ${t("child")} ${shortId(run.childId)}`),
                      h("div", { className: "dss-row-sub" }, `${t("duration")} ${formatDuration(run.durationMs)} · ${t("stopReason")} ${stopReasonLabel(run.stopReason)}`),
                    ),
                    h("span", { className: statusClass(run.status) }, statusLabel(run.status)),
                  ),
                ),
              )
            : h("div", { className: "dss-empty" }, t("noSubagents")),
        ),
      );

      const tabs = [
        { id: "overview", label: t("overview") },
        { id: "memory", label: t("memoryTab") },
        { id: "context", label: t("contextTab") },
        { id: "index", label: t("indexTab") },
        { id: "subagents", label: t("subagentTab") },
        { id: "invoke", label: t("invokeTab") },
      ];

      const content =
        tab === "memory"
          ? memoryTab
          : tab === "context"
            ? contextTab
            : tab === "index"
              ? indexTab
              : tab === "subagents"
                ? subagentTab
                : tab === "invoke"
                  ? h(InvokePanel, {
                      t,
                      providers: snapshot.providers || [],
                      agentPresets: snapshot.agentPresets || [],
                      currentAgentPreset: snapshot.currentAgentPreset || "",
                      oarRuntimes: snapshot.oarRuntimes || [],
                      subagentTools: snapshot.subagentTools || [],
                      subagentModels: snapshot.subagentModels || [],
                      sessionId: current?.id || "",
                    })
                  : overview;

      return h(
        "div",
        { className: "dss-page" },
        h("style", null, css),
        h(
          "div",
          { className: "dss-wrap" },
          header,
          notice ? h("div", { className: "dss-notice", role: "status", "aria-live": "polite" }, notice) : null,
          loadError && snapshot
            ? h("div", { className: "dss-error", role: "alert", "aria-live": "assertive" }, `${t("loadError")} ${loadError}`)
            : null,
          actionError
            ? h("div", { className: "dss-error", role: "alert", "aria-live": "assertive" }, `${t("actionError")}: ${actionError}`)
            : null,
          h(
            "div",
            { className: "dss-tabs", role: "tablist" },
            tabs.map((item) =>
              h(
                "button",
                {
                  key: item.id,
                  className: `dss-tab${tab === item.id ? " dss-tab-active" : ""}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": tab === item.id,
                  onClick: () => setTab(item.id),
                },
                item.label,
              ),
            ),
          ),
          content,
          h("div", { className: "dss-footer" }, `${t("updated")} ${formatTime(snapshot.generatedAt)}`),
        ),
      );
    }

    function PanelIcon({ size }) {
      return h(
        "svg",
        {
          width: size || 18,
          height: size || 18,
          viewBox: "0 0 24 24",
          fill: "none",
          "aria-hidden": true,
          style: { display: "block" },
        },
        h("path", { d: "M12 4v16M12 8H6M12 8h6M12 15H7M12 15h5", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" }),
        h("circle", { cx: 12, cy: 4, r: 2.1, fill: "currentColor" }),
        h("circle", { cx: 6, cy: 8, r: 1.8, fill: "currentColor" }),
        h("circle", { cx: 18, cy: 8, r: 1.8, fill: "currentColor" }),
        h("circle", { cx: 7, cy: 15, r: 1.8, fill: "currentColor" }),
        h("circle", { cx: 17, cy: 15, r: 1.8, fill: "currentColor" }),
      );
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "ds-saver-dsh: panel locale");
      const t = ctx.locale.bind(NS);
      const BoundPanel = () => h(Panel, { t });
      ctx.slots.inject("main", () =>
        ctx.slots.register({ name: "main", key: PANEL_ID, locale: NS }, BoundPanel),
      );
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          { name: "sidebar.panellist", id: PANEL_ID, order: 5, label: () => t("panel"), locale: NS },
          PanelIcon,
        ),
      );
    }

    return { inject: ["slots", "locale", "layout"], apply };
  },
});
