export type Language = "zh-CN" | "en-US";

export const defaultLanguage: Language =
  (import.meta.env?.DEV ?? true) ? "zh-CN" : "en-US";

const messages = {
  "zh-CN": {
    localVersion: "0.1 · 本地",
    localWorkspace: "本地工作区",
    switchLanguage: "Switch to English",
    authRequired: "Codex 登录已失效，请在 Codex 中重新登录后再试。",
    codexMissing: "找不到 Codex，请检查本机 CLI 安装后重启 Corax。",
    codexExited: "Codex 进程已退出，请重启 Corax 开始新会话。",
    codexTimeout: "Codex 响应超时，请检查本地进程。",
    codexStartup: "Codex 无法启动，请检查本地 CLI 后重启 Corax。",
    protocolMismatch:
      "协议不兼容，请将桌面端和 Runner 更新到同一版本并重新启动。",
    sendFailed: "发送失败",
    sendUnknown: "发送状态待确认，请勿重复发送。",
    skipToConversation: "跳转到对话",
    navigation: "Corax 导航",
    collapseSidebar: "收起侧栏",
    expandSidebar: "展开侧栏",
    closeNavigation: "关闭导航",
    openNavigation: "打开导航",
    newConversation: "新建对话",
    workspace: "工作区",
    today: "今天",
    currentCodexThread: "当前 Codex 线程",
    activeWorkspace: "当前工作区",
    newCodexThread: "新建 Codex 线程",
    readyToStart: "准备开始",
    devIsolated: "开发隔离",
    noGlobalWrites: "不写入全局配置",
    conversation: "对话",
    codexWorkspace: "Codex 工作区",
    reconnect: "重新连接",
    ready: "就绪",
    working: "运行中",
    connecting: "连接中",
    attention: "需要处理",
    offline: "离线",
    workspaceContext: "工作区",
    codexReadOnly: "Codex app-server · 只读",
    dismissError: "关闭错误",
    startWithWorkspace: "从工作区开始",
    emptyDescription:
      "让 Codex 检查、解释或改进项目。本次对话仅在当前窗口中保留。",
    summarizeWorkspace: "总结这个工作区",
    findImprovement: "找一个值得改进的地方",
    explainRunning: "解释当前运行内容",
    messageCodex: "给 Codex 发消息",
    messagePlaceholderReady: "询问 Codex 关于这个工作区的问题……",
    messagePlaceholderConnecting: "连接本地 Runner 后即可开始……",
    composerHint: "Enter 发送 · Shift + Enter 换行",
    stop: "停止",
    stopPending: "等待 Codex 停止",
    startingTurn: "正在启动",
    turnStateUnknown: "状态待确认",
    send: "发送",
    liveTrace: "实时轨迹",
    activity: "活动",
    activityEmpty: "开始运行后，Codex 活动会显示在这里。",
    process: "进程",
    runnerSupervised: "Runner 监督 · stdio",
    you: "你",
    codex: "Codex",
    corax: "Corax",
    streaming: "流式输出",
    threadOpened: "线程已打开",
    codexReadyForTurn: "Codex 已准备好执行回合",
    turnStarted: "回合已开始",
    workingInWorkspace: "正在所选工作区中运行",
    stopRequested: "已请求停止",
    waitingForCodex: "等待 Codex 确认",
    turnStopped: "回合已停止",
    interruptionConfirmed: "Codex 已确认中断",
    turnComplete: "回合完成",
    responseReceived: "已收到回复",
    executionError: "执行错误",
    seeMessageForDetails: "详情见下方消息",
    codexActivity: "Codex 活动",
    startingLocalBridge: "正在启动本地桥接",
    localBridgeConnected: "本地桥接已连接",
    localBridgeUnavailable: "本地桥接不可用",
    couldNotConnect: "无法连接 Corax Runner",
    couldNotReconnect: "无法重新连接",
    noSession: "当前没有可用的 Corax 会话",
    couldNotSend: "无法发送消息",
    codexRejectedTurn: "Codex 拒绝了这个回合",
    couldNotStop: "无法停止回合",
    codexDidNotAcceptStop: "Codex 未接受停止请求",
    commandFailed: "Corax 命令执行失败",
    invalidEvent: "收到无法识别的 Codex 事件",
  },
  "en-US": {
    localVersion: "0.1 · local",
    localWorkspace: "Local workspace",
    switchLanguage: "切换到中文",
    authRequired: "Sign in to Codex again, then retry.",
    codexMissing:
      "Codex was not found. Check the local CLI installation and restart Corax.",
    codexExited: "Codex exited. Restart Corax to begin a new conversation.",
    codexTimeout: "Codex timed out. Check the local process.",
    codexStartup:
      "Codex could not start. Check your local CLI and restart Corax.",
    protocolMismatch:
      "Update the desktop app and Runner to matching versions, then restart.",
    sendFailed: "Send failed",
    sendUnknown: "Delivery is unconfirmed. Do not resend.",
    skipToConversation: "Skip to conversation",
    navigation: "Corax navigation",
    collapseSidebar: "Collapse sidebar",
    expandSidebar: "Expand sidebar",
    closeNavigation: "Close navigation",
    openNavigation: "Open navigation",
    newConversation: "New conversation",
    workspace: "Workspace",
    today: "Today",
    currentCodexThread: "Current Codex thread",
    activeWorkspace: "Active workspace",
    newCodexThread: "New Codex thread",
    readyToStart: "Ready to start",
    devIsolated: "DEV ISOLATED",
    noGlobalWrites: "No global writes",
    conversation: "Conversation",
    codexWorkspace: "Codex workspace",
    reconnect: "Reconnect",
    ready: "Ready",
    working: "Working",
    connecting: "Connecting",
    attention: "Attention",
    offline: "Offline",
    workspaceContext: "WORKSPACE",
    codexReadOnly: "Codex app-server · read-only",
    dismissError: "Dismiss error",
    startWithWorkspace: "Start with the workspace.",
    emptyDescription:
      "Ask Codex to inspect, explain, or improve the project. Corax keeps the conversation visible and the execution state close at hand.",
    summarizeWorkspace: "Summarize this workspace",
    findImprovement: "Find one useful improvement",
    explainRunning: "Explain what is running",
    messageCodex: "Message Codex",
    messagePlaceholderReady: "Ask Codex about this workspace…",
    messagePlaceholderConnecting: "Connect the local Runner to start…",
    composerHint: "Enter to send · Shift + Enter for a new line",
    stop: "Stop",
    stopPending: "Waiting for Codex to stop",
    startingTurn: "Starting",
    turnStateUnknown: "Status needs confirmation",
    send: "Send",
    liveTrace: "Live trace",
    activity: "Activity",
    activityEmpty: "Codex activity will appear here once a turn begins.",
    process: "PROCESS",
    runnerSupervised: "Runner supervised · stdio",
    you: "You",
    codex: "Codex",
    corax: "Corax",
    streaming: "streaming",
    threadOpened: "Thread opened",
    codexReadyForTurn: "Codex is ready for a turn",
    turnStarted: "Turn started",
    workingInWorkspace: "Working in the selected workspace",
    stopRequested: "Stop requested",
    waitingForCodex: "Waiting for Codex to confirm",
    turnStopped: "Turn stopped",
    interruptionConfirmed: "Codex confirmed the interruption",
    turnComplete: "Turn complete",
    responseReceived: "Response received",
    executionError: "Execution error",
    seeMessageForDetails: "See the message below for details",
    codexActivity: "Codex activity",
    startingLocalBridge: "Starting local bridge",
    localBridgeConnected: "Local bridge connected",
    localBridgeUnavailable: "Local bridge unavailable",
    couldNotConnect: "Could not connect to Corax Runner",
    couldNotReconnect: "Could not reconnect",
    noSession: "No Corax session is available",
    couldNotSend: "Could not send the message",
    codexRejectedTurn: "Codex rejected the turn",
    couldNotStop: "Could not stop the turn",
    codexDidNotAcceptStop: "Codex did not accept the stop request",
    commandFailed: "Corax command failed",
    invalidEvent: "Codex reported an unrecognized event",
  },
} as const;

export type TranslationKey = keyof (typeof messages)["en-US"];

export function translate(language: Language, key: TranslationKey): string {
  return messages[language][key];
}

export const languageLabel = (language: Language): string =>
  language === "zh-CN" ? "中文" : "EN";

export function failureKey(code: unknown): TranslationKey {
  switch (code) {
    case "codex_auth_required":
      return "authRequired";
    case "codex_not_found":
      return "codexMissing";
    case "codex_process_exited":
      return "codexExited";
    case "codex_protocol_error":
      return "invalidEvent";
    case "codex_timeout":
      return "codexTimeout";
    case "runner_start_failed":
    case "codex_initialize_failed":
    case "codex_spawn_failed":
      return "codexStartup";
    case "unsupported_protocol_version":
      return "protocolMismatch";
    case "interrupt_failed":
      return "codexDidNotAcceptStop";
    case "turn_rejected":
      return "codexRejectedTurn";
    case "session_not_found":
      return "noSession";
    case "turn_start_uncertain":
    case "session_create_uncertain":
    case "turn_state_unknown":
      return "sendUnknown";
    default:
      return "commandFailed";
  }
}
