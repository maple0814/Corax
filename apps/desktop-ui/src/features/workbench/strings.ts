import { zhDiagram, enDiagram } from "./diagram-strings.js";
import { zhAttempt, enAttempt } from "./attempt-strings.js";
export const zhWorkbench = {
  ...zhDiagram,
  ...zhAttempt,
  modelNextTurn: "下次发送时使用",
  threadModel: "当前对话模型",
  followThreadModel: "使用当前对话模型",
  useProjectDefaultModel: "使用项目默认模型",
  chooseModel: "选择模型",
  modelSpeed: "本轮速度",
  modelSpeedInherited: "跟随 Codex",
  modelSpeedStandard: "标准",
  modelSpeedStandardHint: "本轮使用标准速度",
  messageUnassigned: "消息草稿，发送前请选择模型",
  modelChoiceUnavailable: "所选模型、推理强度或速度档位已不可用，请重新选择。",
  planComposerLocked:
    "请先审阅计划或等待执行结束。运行中可在 Agent 侧栏对支持的步骤点「追问」。",
  inspectNow: "核对当前文件",
  inspectHint: "仅核对当前内容，无法确认写入者或补记成功。",
  inspect_matches: "内容与写入意图一致",
  inspect_differs: "内容与写入意图不同",
  inspect_missing: "核对时文件不存在",
  inspect_unavailable: "无法安全核对该文件",
  inspectFailed: "无法核实工作区或运行记录，请重新打开工作流。",
  workflowBlocked: "依赖受阻",
  followupPreview: "用这次运行的记录追问主 Agent",
  followupFill: "填入对话草稿",
  followupHint: "仅填入当前对话，可编辑后再发送。",
  followupOccupied: "输入框已有草稿，请先处理原有内容。",
  followupUnavailable: "当前对话暂时无法接收草稿。",
  followupRequest:
    "请根据以下运行记录说明已完成的工作、未确认的结果和下一步建议。仅分析，不执行操作。",
  followupRun: "运行 {run} · 修订 {hash}",
  followupLegend:
    "步骤按获批清单编号，# 表示本次运行的记录号。记录不证明测试通过或文件仍未变化。",
  followupStep: "步骤 {number}",
  followupGraphStep: "终图步骤 {number}",
  followupNoOutcome: "未记录步骤终态",
  workflowApiOutcomeReview: "API 结果待核对 · 请求 {callId}",
  followupStop: "请求停止",
  followupRetry: "请求重试",
  workflowCause: "以下前置步骤未能确认成功：",
  workflowTargetExists:
    "要新建的目标已存在。请核对已有文件，并在新修订中调整目标。",
  workflowInputChanged: "执行期间输入文件已变化。请核对最新内容后重新编排。",
  executorUnconfirmed:
    "无法确认执行结果或执行者是否已停止。再次执行前，请先核对原生 Agent 的状态。",
  workflowAttempt: "第 {number} 次尝试",
  workflowUnbound: "未收到实例绑定回执。",
  workflowUnavailable: "无法核对这次尝试的实例，仍可查看事件。",
  workflowLocate: "查看实例",
  workflowRevise: "生成新修订并重新审阅",
  workflowAssignmentChanges: "分工和依赖变更",
  workflowBefore: "上一版",
  workflowAfter: "这一版",
  workflowParentMissing: "无法核对上一版，分工和依赖暂不可比较。",
  workflowComparisonUnavailable:
    "无法核实与上次运行的差异。仍可查看本次运行记录。",
  workflowCycle: "会形成循环依赖",
  workflowNative: "原生活动（仅展示已知关系）",
  codex_turn_connection: "Codex 未能连接到服务。请检查网络连接。",
  codex_turn_stream_open: "Codex 未能建立回复流。",
  codex_turn_stream_lost: "Codex 的回复流已断开，已收到的内容可能不完整。",
  codex_turn_limit: "Codex 用量已达上限。请检查账户额度。",
  codex_turn_overloaded: "Codex 服务繁忙，请稍后再试。",
  codex_turn_request: "Codex 拒绝了本轮请求。请检查输入和模型设置。",
  codex_turn_internal: "Codex 服务发生内部错误。",
  nativeFlowPlan: "原生 Plan",
  nativeProfileMissing: "暂时无法核实当前连接的原生能力。",
  nativeStream: "流式回复",
  nativeInterrupt: "停止生成",
  nativeUsage: "用量上报",
  nativeCompression: "压缩通知",
  nativeCompact: "主动压缩 /compact",
  compactUnavailable:
    "当前对话不支持压缩。请先用 Codex 完成一次普通对话，再单独发送 /compact，不要另选模型。",
  compactHint:
    "让 Codex 压缩当前线程的上下文。部分细节可能丢失，Corax 对话记录会保留。",
  compactRunning: "正在压缩上下文…",
  compactDone: "上下文已压缩，可继续对话。",
  compactUnknown: "未能确认压缩完成。",
  nativeChildren: "子任务通知",
  readOnlyDefault: "默认只读",
  permissionReadHint: "默认只读。允许查看项目，不能修改文件或申请额外权限。",
  permissionAsk: "按需询问",
  permissionFull: "完全权限",
  permissionFullHint:
    "允许执行命令、联网及读写项目外的文件。普通操作不再逐项询问。",
  nativeApprovalDetail:
    "Codex 默认只读。修改文件或执行需要额外权限的命令前，会单独请求你的允许。",
  nativeApprovalOptions:
    "只有能核实范围的请求才可允许一次。可用操作以每张审批卡为准。",
  nativeExtensionLimits:
    "未接入原生 Skills 和 MCP。内建 review 由 Corax 提供。",
  nativeFlowScope:
    "按轮次查看已记录的活动。编号表示事件顺序，不代表执行依赖。仅展示最近保留的实例和活动，较早记录可能不完整。",
  workflow_expected: "预计分工",
  workflow_live: "实时工作流",
  workflow_final: "最终工作流",
  workflow_incomplete: "记录不完整，请核对运行日志",
  instanceTitle: "运行 Agent",
  runningAgents: "运行中的 Agent",
  openAgentMonitor: "打开 Agent 运行侧栏",
  monitorSettings: "运行监控",
  autoOpenMonitor: "自动展开运行 Agent",
  autoOpenMonitorHint:
    "编排开始或首次发现原生子 Agent 时展开。窄窗口或正在查看其他面板时保持原状。",
  showEndedAgents: "显示已结束的实例",
  showEndedAgentsHint: "控制右侧列表的默认显示，不影响左侧对话或历史记录。",
  showNativeChildren: "显示原生子 Agent",
  showNativeChildrenHint:
    "只显示原生服务已上报的子任务。隐藏后仍可在上下文和工作流中查看。",
  monitorScope:
    "这些显示偏好适用于本机所有项目。上下文提醒阈值在「Agent 编排」中按项目设置。",
  instanceHideChildren: "隐藏原生子 Agent",
  instanceObservationScope:
    "这里只列出已记录的实例。原生 Agent 未上报的子任务不会显示。",
  instanceRevealed: "正临时显示定位到的实例。",
  instanceFiltered: "当前选中的实例已隐藏。调整筛选或选择其他实例。",
  instanceMissing: "所选实例已不在当前列表中。请重新选择。",
  instanceCapacity:
    "最多显示 {limit} 个实例。优先保留运行中的主任务，部分记录可能未列出。",
  instance_main: "主 Agent",
  instance_reporter: "独立总结者",
  reporterInput:
    "只读总结 · 输入为已记录的步骤状态、重试次数、产物动作和证据编号。",
  instance_delegated: "编排步骤",
  instance_child: "原生子 Agent",
  instance_local: "本地核验",
  instance_waiting: "等待执行或绑定",
  instance_running: "运行中",
  instance_stopping: "请求停止",
  instance_completed: "已完成",
  instance_failed: "失败",
  instance_interrupted: "中断",
  instance_cancelled: "已停止",
  instance_retry: "已重试",
  instance_unknown: "结果未知",
  instance_skipped: "已跳过",
  instanceHide: "隐藏已结束项",
  instanceSelect: "选择实例与轮次",
  instanceFirstEvent: "首次记录 #{number}",
  instanceParent: "父实例",
  instanceViewParent: "查看父实例",
  instanceDetached: "父实例未核实",
  instanceRestart: "停止后重试",
  instanceActionSending: "正在发送操作请求。",
  instanceActionAccepted: "请求已受理，正在等待该实例更新。",
  instanceActionUnknown: "操作结果待确认，正在等待该实例更新。",
  instanceLimits: "仅可向运行中、支持追加的独立只读 Codex 执行者发送澄清。",
  toolActivity: "本轮工具活动",
  steerAsk: "追问",
  steerLabel: "补充当前步骤的说明",
  steerSend: "追加指令",
  steerScope: "每次尝试可追加一次。仅澄清已批准的任务，不改变权限或文件范围。",
  steerPending: "追加指令正在等待运行时回执。",
  steerAccepted: "运行时已受理追加指令，尚不能确认模型是否采用。",
  steerRefused: "运行时拒绝了追加指令。",
  steerUnknown: "追加指令的受理结果未确认，不会自动重发。",
  steerDenied: "未能追加。请核对当前尝试，并移除敏感信息。",
  instanceResize: "调整运行面板宽度",
  inputSnapshot: "派发前读取的文件",
  inputNone: "这次没有读取输入文件。",
  inputSnapshotLimits:
    "Corax 记录的是本次读取的版本，无法据此确认模型已接收或仍保留这些内容。",
  inputUsed: "最近一次输入（Token）",
  inputWindow: "模型窗口上限",
  inputTotal: "线程累计用量",
  estimatedLeft: "估算剩余",
  contextNative: "原生上报 · 占比按最近输入估算",
  contextWindowMissing: "原生用量 · 未上报窗口上限，无法估算占比。",
  contextWindowConflict: "原生上报的输入量超过窗口上限，无法估算占比。",
  contextSampleTime: "用量记录时间",
  contextCompactTime: "压缩记录时间",
  contextEstimate: "Corax 估算 · 仅计算本轮装配的输入",
  contextEstimateBasis: "输入共 {bytes} 字节，除以 4 后向上取整估算词元数。",
  apiResponseReceipts: "API 响应回执",
  apiUsageLimits:
    "以下为服务按每次响应上报的用量，不代表上下文窗口、线程累计量或费用。Corax 的输入字节估算单独记录。",
  apiRequestedModel: "请求模型",
  apiConnectionId: "连接编号",
  apiRequestedConnection: "请求连接编号",
  apiPlannedConnection: "计划指定的连接编号",
  apiConnectionUnknown: "无法从记录核实",
  apiResponseNumber: "第 {number} 次响应",
  apiResponseModel: "服务返回模型",
  apiNotReported: "未上报",
  apiInputTokens: "输入 Token",
  apiOutputTokens: "输出 Token",
  apiTotalTokens: "本次合计 Token",
  apiUsage: "响应用量",
  apiFirstResponseOnly:
    "仅记录了第一次响应。尚无第二份回执，无法判断第二次请求是否已发送或计费。",
  apiReceiptUnavailable: "尚无可用的响应回执，不能据此判断是否调用或计费。",
  contextCompacted: "上下文已压缩，等待新读数",
  contextCompactedNoSample: "上下文已压缩，未记录压缩后的用量。",
  contextStale: "连接或运行状态未知，原生用量读数可能过期。",
  contextStaleUnavailable:
    "连接或运行状态未知，读数可能过期。暂无可核实的窗口用量。",
  observationSync: "正在补齐对话记录，运行状态和用量可能已变化。",
  contextAlert: "最近一次输入已达到上下文提醒阈值。",
  contextAlertLabel: "上下文提醒",
  contextAlerts:
    "有 {count} 个运行实例的输入达到窗口上限的 {threshold}% 或以上。",
  contextRecorded: "Corax 本轮装配记录，不含原生线程自行保留的内容。",
  contextSkillSource: "内建 review · 本轮只读 MCP 资源",
  contextMemorySource: "已确认记忆",
  memoryManageModel: "管理模型专属记忆",
  memoryThread: "Codex · 当前线程（如已连接）",
  memoryCandidate: "候选执行者 · {model}",
  memoryTargetHint:
    "此处只切换本地记忆列表，不切换聊天模型或委派任务。文本 Agent 和交接消息不会收到这些记忆。",
  contextScopeUnknown: "范围未记录",
  contextRuleSource: "项目规则 · {file}",
  contextWorkspaceName: "工作区目录名",
  contextHistoryEmpty: "本轮未附带本地历史",
  contextHandoff: "已确认交接 · 摘要指纹 {digest}",
  handoffToolPending: "本轮允许只读交接，尚无可核实的工具调用记录。",
  handoffToolRead:
    "已核对只读调用 #{seq}。该记录不代表服务已收到节选或完成回答。",
  contextLimits:
    "仅显示可观测的输入与活动。已读取不代表仍驻留；未上报的工具、MCP、费用和内部内容不可见。",
  run_bound: "已绑定运行实例",
  run_stopping: "正在停止",
  runStop_sending: "正在请求停止整个编排。",
  runStop_accepted: "已请求停止整个编排，正在等待执行结果。",
  runStop_unknown: "停止请求的结果待确认，正在等待编排结束。",
  runStop_refused: "停止请求被拒绝。请核对当前运行后再试。",
  runStopPending: "等待停止",
  runStopUnknown: "待确认",
  agentPolicy: "Agent 编排",
  policyScope: "此项目下次编排时生效，不改变当前任务和原生权限。",
  policy_mode: "何时编排",
  policy_manual: "手动",
  policy_auto: "自动",
  policy_suggest: "建议",
  policy_participation: "编排后主 Agent 是否自己实现",
  policy_coordinate: "仅编排",
  policy_adaptive: "自主决定",
  policy_selfFirst: "优先自行实现",
  policyParallel: "并行上限",
  policyThreshold: "上下文提醒阈值",
  policy_report: "生成总结",
  policy_workflow: "编排结束后",
  policy_changes: "代码变更后",
  policyReporter: "编排总结模型",
  reporterDefault: "跟随主 Agent",
  reporterFacts:
    "独立模型仅接收步骤状态、重试次数和产物记录编号。需由 Codex 主持编排并手动审阅，原生聊天不受影响。",
  reporterUnavailable:
    "独立总结模型不可用。请核对 Codex 实例和模型，或在 Agent 编排设置中改为跟随主 Agent。",
  reporterManual: "手动总结仅生成本地清单和实现图，不调用模型。",
  policyApproval:
    "自动策略可提议分工。涉及文件、外部服务或工作区变更时仍需审核批准。",
  chooseExecutor: "@executor 需在设置中选好候选执行者，并在本次勾选。",
  participationDraft: "主 Agent 偏好：{role}",
  delegateCodex: "委派给独立 Codex 线程",
  delegateIndependent: "委派给独立执行者",
  invalidAddress: "请指定一个执行者并填写任务，例如 @codex 检查改动。",
  invalidCorax: "请补全 Corax 指令，例如 /corax orchestrate 检查改动。",
  policyPending: "尚未取得项目编排策略。可在请求前加“这次自己做：”直接发送。",
  suggestDraft: "建议编排（审阅后才执行）",
  autoDraft: "自动编排（仅符合条件的无文件分析可自动执行）",
  useExecutor: "本次使用候选执行者",
  secondExecutor: "第二个执行模型",
  singleExecutor: "仅使用一个执行模型",
  selfInstead: "交回主 Agent",
  selfPrefix: "这次自己做：",
  skipDelegation: "取消本次委派，改由主 Agent 处理。发送前可编辑。",
  defaultMain: "新对话的主 Agent",
  defaultMainHint:
    "只用于本项目的新对话。发送时，所选服务会收到你的消息。已有对话和草稿保留原接收方。",
  defaultMainMissing: "所选模型已不可用。请另选主 Agent 后再发送。",
  mainSaved: "已保存。下次新建对话时生效。",
  chooseMain: "请选择主 Agent",
  mainUnconfirmed: "无法确认这份草稿的接收方，请在发送按钮旁选择模型。",
  mainAgent: "主 Agent",
  textOnly: "默认仅文本",
  textPermission: "无工作区访问权限",
  textPermissionDetail:
    "当前通过 API 对话，未运行本机 Agent。模型不能直接读取或修改工作区文件，也不能运行命令。交接时可单独允许它读取已确认的节选。",
  messageTextAgent: "给文本 Agent 发消息",
  textPlaceholder: "输入消息或继续追问…",
  assistantReply: "助手回复",
  removePlan: "移除 /plan",
  removePlanHint: "当前 Agent 不支持原生 Plan。移除 /plan 并保留正文。",
  textStopPending: "等待文本 Agent 停止",
  stopAttempt: "停止此执行",
  commandTitle: "Corax 命令",
  commandOpen: "打开 Corax 命令菜单",
  coraxCommandsGroup: "Corax 命令",
  coraxCommandsHint:
    "在输入框中输入 /corax orchestrate、/corax delegate 或 /corax parallel 调用编排。",
  agentCommandsGroup: "Agent 原生命令",
  commandGoal: "填写目标（以消息发送）",
  commandCodexApi: "当前模型使用文本 API。请在发送旁选择本机 Codex 模型。",
  agentCommandsHint: "原生指令直接输入，例如 /plan；当前 Agent 决定是否支持。",
  commandIdle: "当前没有可停止的任务。运行时可从命令面板停止。",
  commandConflict: "草稿已有指令或执行者。请先处理当前草稿。",
  commandMigration:
    "原生指令是否可用取决于当前 Agent。委派任务请使用 /corax orchestrate。",
  handoffTitle: "确认交接内容",
  handoffNoExcerpt: "本次没有附加历史节选。请确认接收方后再发送。",
  handoffDetail:
    "仅将本次输入和下列脱敏历史节选发送给所选 Agent。不包含项目规则、工具记录和长期记忆。",
  handoffSend: "确认并发送",
  handoffToolHint:
    "可选：先请模型调用一次无参只读工具，核对成功后再发送节选和问题。最多两次请求，均可能计费。不能访问工作区，失败不自动重发。",
  handoffToolSend: "仅本次通过只读工具交接",
  handoffCancel: "取消交接",
  handoffReturned: "交接未完成。当前接收方：",
  handoffReselect: "重新选择",
  rebuildRejected: "原生 Agent 已拒绝创建线程。请检查配置后重新确认重建。",
  rebuildUncertain:
    "无法确认原生线程是否已创建。为避免重复创建，已暂停重建。仍可查看此前的对话。",
  rebuildBoundary: "此对话于 {time} 从摘要重建，较早的上下文可能不完整。",
  nativeRebuildNeeded: "原生线程已失效。请预览对话摘要，确认后在本对话中重建。",
  nativeFirstTurn:
    "此对话已重建。请先使用 Codex 发送一条消息，再切换主 Agent。",
  nativeHistory: "导入 Codex 历史",
  storageTemporary: "Codex 临时线程",
  storageTemporaryDetail:
    "在 Corax 里可以回看本组消息。Codex 不把这个临时线程保存到原生历史，退出后无法续接原线程。",
  storagePersistent: "Codex 持久线程",
  storagePersistentDetail:
    "此对话绑定了持久线程。能否续接取决于 Codex 中的原记录和当前权限。尚未核实它是否出现在官方客户端列表中。",
  storageLegacy: "旧版 Corax 记录",
  storageLegacyDetail:
    "此对话来自旧版本。可以回看本地消息，无法据此确认 Codex 中有可续接的线程。",
  storageUnknown: "Codex 保存方式未核实",
  storageUnknownDetail:
    "Corax 可以显示本组消息，但未收到可核实的线程保存方式。请以 Codex 自己的历史列表为准。",
  nativeCurrent: "核对此对话的原生记录",
  nativeCurrentScope:
    "仅核对此对话绑定的 Codex 线程。确认后只同步可验证的新增记录，草稿不会自动发送。",
  nativeCurrentConfirm: "同步到此对话",
  nativeRefresh: "刷新原生历史列表",
  approvalUnavailable: "当前连接或轮次无法核实这项审批，暂时不能答复。",
  historyOpenRefused: "无法核实这条对话，未打开。请检查项目或选择其他对话。",
  historySelectionNeeded:
    "已暂停发送。请重新打开对话、选择其他对话或新建对话。",
  historyRetryOpen: "重新打开此对话",
  nativeEmpty: "此项目没有可导入的原生记录。",
  nativeListIncomplete:
    "已达到扫描上限，可能还有其他对话未列出。可在 Codex 中查看更早的记录。",
  nativeScope:
    "仅列出当前项目最近的 100 条可用主对话。导入后在 Corax 本地续聊。首次发送前可再次导入以同步新消息。",
  nativeBusy: "原生线程正在使用中。请等待本轮结束后再试。",
  nativeUnknown: "无法确认原生线程状态。请核对原生端后重试，消息未自动重发。",
  nativeDiverged: "原生记录有变化。请先核对并重新导入，原有记录已保留。",
  nativeMismatch: "工作区或 Agent 实例不匹配，未连接原生线程。",
  nativeUnsupported: "当前 Agent 或版本不支持此操作。",
  commandUnsupported:
    "当前 Agent 不支持这条指令。要把它作为正文发送，请在开头加上「> 」。",
  nativeResume: "使用 Codex 或编排时会核对并尝试续接原生线程",
  rebuildPreview: "预览续聊摘要",
  rebuildConfirm: "在原对话重建上下文",
  rebuildWarning:
    "原线程不可恢复。确认后将创建新原生线程，下一轮只带入以下历史节选，可能不完整。旧审批和任务不会重放。",
  nativeTruncated: "已导入部分消息，内容经过裁剪或脱敏。",
  importedMessage: "从 Codex 历史导入",
};
export const enWorkbench: Record<keyof typeof zhWorkbench, string> = {
  ...enDiagram,
  ...enAttempt,
  modelNextTurn: "Use on next send",
  threadModel: "Current conversation model",
  followThreadModel: "Use the current conversation model",
  useProjectDefaultModel: "Use the project default model",
  chooseModel: "Choose a model",
  modelSpeed: "Turn speed",
  modelSpeedInherited: "Follow Codex",
  modelSpeedStandard: "Standard",
  modelSpeedStandardHint: "Use standard speed for this turn",
  messageUnassigned: "Message draft. Choose a model before sending.",
  modelChoiceUnavailable:
    "The selected model, reasoning effort or speed is no longer available. Choose again.",
  planComposerLocked:
    "Review the plan or wait for it to finish. Use Follow up in the Agents panel for supported running steps.",
  inspectNow: "Check current file",
  inspectHint:
    "Current contents cannot prove who wrote the file or confirm the original write.",
  inspect_matches: "Contents match the intended write",
  inspect_differs: "Contents differ from the intended write",
  inspect_missing: "File absent at inspection time",
  inspect_unavailable: "Unable to check this file safely",
  inspectFailed:
    "Workspace or run evidence could not be verified. Reopen the workflow.",
  workflowBlocked: "Blocked",
  followupPreview: "Ask the main agent about this run",
  followupFill: "Add to conversation draft",
  followupHint: "You can edit the draft in this conversation before sending.",
  followupOccupied: "Finish or clear your existing draft first.",
  followupUnavailable: "This conversation cannot accept a draft right now.",
  followupRequest:
    "Use these run records to explain what finished, what remains unconfirmed and what to do next. Analyze only. Take no actions.",
  followupRun: "Run {run} · Revision {hash}",
  followupLegend:
    "Steps follow the approved list. # refers to a record in this run. These records do not prove that tests passed or files are unchanged.",
  followupStep: "Step {number}",
  followupGraphStep: "Final graph step {number}",
  followupNoOutcome: "No step outcome recorded",
  workflowApiOutcomeReview: "API outcome needs review · request {callId}",
  followupStop: "Stop requested",
  followupRetry: "Retry requested",
  workflowCause: "Prerequisites without confirmed success:",
  workflowTargetExists:
    "A target already exists. Check the existing files and choose a different target in a new revision.",
  workflowInputChanged:
    "An input file changed during execution. Check its latest contents before creating a new workflow.",
  executorUnconfirmed:
    "The execution result and whether the agent stopped are unconfirmed. Check the native agent before running this step again.",
  workflowAttempt: "Attempt {number}",
  workflowUnbound: "No instance binding was recorded.",
  workflowUnavailable:
    "The instance cannot be verified. Recorded events are still available.",
  workflowLocate: "View instance",
  workflowRevise: "Create a revision for review",
  workflowAssignmentChanges: "Assignment and dependency changes",
  workflowBefore: "Previous",
  workflowAfter: "Current",
  workflowParentMissing: "The parent revision is unavailable for comparison.",
  workflowComparisonUnavailable:
    "Changes from the previous run could not be verified. You can still review this run.",
  workflowCycle: "Would create a cycle",
  workflowNative: "Native activity · observed relationships only",
  codex_turn_connection:
    "Codex could not connect to the service. Check your network connection.",
  codex_turn_stream_open: "Codex could not open the response stream.",
  codex_turn_stream_lost:
    "The Codex response stream disconnected. The reply may be incomplete.",
  codex_turn_limit:
    "Codex has reached its usage limit. Check your account quota.",
  codex_turn_overloaded: "The Codex service is overloaded. Try again later.",
  codex_turn_request:
    "Codex rejected this request. Check your input and model settings.",
  codex_turn_internal: "The Codex service reported an internal error.",
  nativeFlowPlan: "Native Plan",
  nativeProfileMissing:
    "Capabilities for this connection could not be verified.",
  nativeStream: "Streaming replies",
  nativeInterrupt: "Stop generation",
  nativeUsage: "Usage reports",
  nativeCompression: "Compaction notices",
  nativeCompact: "Compact context /compact",
  compactUnavailable:
    "Compaction is unavailable. Complete a regular Codex turn, then send /compact alone without selecting another model.",
  compactHint:
    "Ask Codex to compact this thread. Some details may be lost. Corax keeps the conversation history.",
  compactRunning: "Compacting context…",
  compactDone: "Context compacted. You can continue the conversation.",
  compactUnknown: "Context compaction could not be confirmed.",
  nativeChildren: "Child task notices",
  readOnlyDefault: "Read-only by default",
  permissionReadHint:
    "Codex is read-only by default. It cannot edit files or request additional access.",
  permissionAsk: "Ask as needed",
  permissionFull: "Full access",
  permissionFullHint:
    "Allow commands, network access and changes outside this project without routine prompts.",
  nativeApprovalDetail:
    "Codex is read-only by default. It asks before editing files or running commands that require additional access.",
  nativeApprovalOptions:
    "You can allow a request once when its scope is verified. Each card shows the available actions.",
  nativeExtensionLimits:
    "Native Skills and MCP are unavailable. Corax provides the built-in review.",
  nativeFlowScope:
    "Recorded activity by turn. Numbers show event order, not dependencies. Only recent instances and activities are shown. Older turns may be incomplete.",
  workflow_expected: "Expected assignments",
  workflow_live: "Live workflow",
  workflow_final: "Final workflow",
  workflow_incomplete: "Incomplete evidence. Check the run log.",
  instanceTitle: "Agents",
  runningAgents: "Running agents",
  openAgentMonitor: "Open the Agent monitor",
  monitorSettings: "Run monitoring",
  autoOpenMonitor: "Open Agents automatically",
  autoOpenMonitorHint:
    "Open when orchestration starts or the first native child agent appears. Keep narrow windows and other panels as they are.",
  showEndedAgents: "Show finished instances",
  showEndedAgentsHint:
    "Set the default for the right panel without changing conversations or history.",
  showNativeChildren: "Show native child agents",
  showNativeChildrenHint:
    "Only reported child tasks appear. Hidden tasks remain available in Context and Workflow.",
  monitorScope:
    "Display preferences apply to all projects on this device. Set the context alert threshold per project in Agent orchestration.",
  instanceHideChildren: "Hide native child agents",
  instanceObservationScope:
    "Only recorded instances appear here. Child tasks are visible only when the native agent reports them.",
  instanceRevealed: "Temporarily showing the selected instance.",
  instanceFiltered:
    "The selected instance is hidden. Adjust the filters or select another instance.",
  instanceMissing:
    "The selected instance is no longer in the list. Select another instance.",
  instanceCapacity:
    "Up to {limit} instances are shown. Active root tasks take priority, so some records may be omitted.",
  instance_main: "Main agent",
  instance_reporter: "Independent reporter",
  reporterInput:
    "Read-only summary · Input: recorded step outcomes, retry counts, artifact actions and evidence references.",
  instance_delegated: "Workflow step",
  instance_child: "Native child",
  instance_local: "Local check",
  instance_waiting: "Awaiting execution or binding",
  instance_running: "Running",
  instance_stopping: "Stop requested",
  instance_completed: "Completed",
  instance_failed: "Failed",
  instance_interrupted: "Interrupted",
  instance_cancelled: "Stopped",
  instance_retry: "Retried",
  instance_unknown: "Unconfirmed",
  instance_skipped: "Skipped",
  instanceHide: "Hide finished items",
  instanceSelect: "Select instance and turn",
  instanceFirstEvent: "First event #{number}",
  instanceParent: "Parent",
  instanceViewParent: "View parent instance",
  instanceDetached: "Unverified parent",
  instanceRestart: "Stop and retry",
  instanceActionSending: "Sending request.",
  instanceActionAccepted:
    "Request accepted. Waiting for this instance to update.",
  instanceActionUnknown:
    "Request unconfirmed. Waiting for this instance to update.",
  instanceLimits:
    "Only active, independent read-only Codex workers with steering support can receive clarifications.",
  toolActivity: "Tool activity for this turn",
  steerAsk: "Follow up",
  steerLabel: "Clarify this step",
  steerSend: "Send clarification",
  steerScope:
    "Once per attempt. Clarify the approved task without changing permissions or file scope.",
  steerPending: "Waiting for the runtime to acknowledge the clarification.",
  steerAccepted:
    "The runtime accepted the clarification. Model use is unconfirmed.",
  steerRefused: "The runtime declined the clarification.",
  steerUnknown:
    "Acknowledgment is unknown. The clarification will not be sent again automatically.",
  steerDenied:
    "Could not send. Check the current attempt and remove sensitive information.",
  instanceResize: "Resize agent panel",
  inputSnapshot: "Files read before dispatch",
  inputNone: "No input files were read for this attempt.",
  inputSnapshotLimits:
    "Corax recorded the versions it read. This does not confirm model receipt or retention.",
  inputUsed: "Last input (tokens)",
  inputWindow: "Model window",
  inputTotal: "Cumulative thread usage",
  estimatedLeft: "Estimated remaining",
  contextNative: "Native usage · ratio estimated from last input",
  contextWindowMissing:
    "Native usage · No window limit was reported, so the ratio is unavailable.",
  contextWindowConflict:
    "Reported input exceeds the native window limit. The ratio is unavailable.",
  contextSampleTime: "Usage recorded",
  contextCompactTime: "Compaction recorded",
  contextEstimate: "Corax estimate · Only the input assembled for this turn",
  contextEstimateBasis:
    "Input: {bytes} bytes. Estimated tokens equal bytes divided by 4, rounded up.",
  apiResponseReceipts: "API response receipts",
  apiUsageLimits:
    "Usage is reported by the service for each response. Context window, cumulative thread usage and cost are unavailable. Corax input estimates are recorded separately.",
  apiRequestedModel: "Requested model",
  apiConnectionId: "Connection ID",
  apiRequestedConnection: "Requested connection ID",
  apiPlannedConnection: "Connection ID in the approved plan",
  apiConnectionUnknown: "Unknown from available records",
  apiResponseNumber: "Response {number}",
  apiResponseModel: "Model returned by service",
  apiNotReported: "Not reported",
  apiInputTokens: "Input tokens",
  apiOutputTokens: "Output tokens",
  apiTotalTokens: "Tokens for this response",
  apiUsage: "Response usage",
  apiFirstResponseOnly:
    "Only the first response is recorded. Without a second receipt, we cannot tell whether the second request was sent or billed.",
  apiReceiptUnavailable:
    "No response receipt is available. This does not establish whether a request was made or billed.",
  contextCompacted: "Context compacted. Waiting for a new sample.",
  contextCompactedNoSample:
    "Context compacted. No subsequent usage was recorded.",
  contextStale: "Connection or run state unknown. Native usage may be stale.",
  contextStaleUnavailable:
    "Connection or run state unknown. Readings may be stale. No window usage is available.",
  observationSync:
    "Syncing conversation history. Run status and usage may have changed.",
  contextAlert: "The last input reached the context alert threshold.",
  contextAlertLabel: "Context alert",
  contextAlerts:
    "Active instances using at least {threshold}% of their context window for the last input: {count}.",
  contextRecorded:
    "Assembled by Corax for this turn. Excludes context retained by the native thread.",
  contextSkillSource: "Built-in review · Read-only MCP resource for this turn",
  contextMemorySource: "Confirmed memory",
  memoryManageModel: "Manage model-specific memories",
  memoryThread: "Codex · Current thread (if connected)",
  memoryCandidate: "Suggested executor · {model}",
  memoryTargetHint:
    "This only changes the local memory list. It does not change the chat model or assign work. Text agents and handoff messages do not receive these memories.",
  contextScopeUnknown: "Scope not recorded",
  contextRuleSource: "Project rule · {file}",
  contextWorkspaceName: "Workspace folder name",
  contextHistoryEmpty: "No local history attached to this turn",
  contextHandoff: "Confirmed handoff · Digest {digest}",
  handoffToolPending:
    "Read-only handoff allowed for this turn. No verified tool call on record.",
  handoffToolRead:
    "Verified read-only call #{seq}. This record does not confirm delivery of the excerpt or completion of the answer.",
  contextLimits:
    "Only observed inputs and activity are shown. Read items may no longer be resident. Unreported tools, MCP, costs and private context are unavailable.",
  run_bound: "Instance bound",
  run_stopping: "Stopping",
  runStop_sending: "Requesting a stop for the whole run.",
  runStop_accepted: "Stop requested. Waiting for the run to finish.",
  runStop_unknown: "Stop request unconfirmed. Waiting for the run to finish.",
  runStop_refused:
    "Stop request refused. Check the active run before trying again.",
  runStopPending: "Pending",
  runStopUnknown: "Unknown",
  agentPolicy: "Agent orchestration",
  policyScope:
    "Applies to the next workflow in this project. Existing work and native permissions are unchanged.",
  policy_mode: "When to orchestrate",
  policy_manual: "Manual",
  policy_auto: "Automatic",
  policy_suggest: "Suggest",
  policy_participation: "Main agent implementation role",
  policy_coordinate: "Coordinate only",
  policy_adaptive: "Let the agent decide",
  policy_selfFirst: "Implement first",
  policyParallel: "Concurrency limit",
  policyThreshold: "Context alert threshold",
  policy_report: "Generate summaries",
  policy_workflow: "After workflows",
  policy_changes: "After code changes",
  policyReporter: "Workflow summary model",
  reporterDefault: "Follow the main agent",
  reporterFacts:
    "An independent model receives only step outcomes, retry counts and artifact references. Workflows require a Codex lead and manual review. Native chat is unaffected.",
  reporterUnavailable:
    "Independent reporter unavailable. Check the Codex instance and model, or select Follow the main agent in Agent orchestration.",
  reporterManual:
    "Manual summaries use local evidence and diagrams only, without a model call.",
  policyApproval:
    "Automatic mode can propose assignments. Files, external services and workspace changes still require review and approval.",
  chooseExecutor:
    "For @executor, configure a suggested executor and select it here.",
  participationDraft: "Main agent preference: {role}",
  delegateCodex: "Delegate to a separate Codex thread",
  delegateIndependent: "Delegate to an independent executor",
  invalidAddress: "Name one executor and a task, e.g. @codex check changes.",
  invalidCorax:
    "Complete the Corax command, e.g. /corax orchestrate check changes.",
  policyPending:
    "Project policy unavailable. Start with “Do it yourself: ” to send directly.",
  suggestDraft: "Suggested orchestration (review before execution)",
  autoDraft:
    "Automatic orchestration (only eligible file-free analysis can run automatically)",
  useExecutor: "Use the suggested executor this time",
  secondExecutor: "Second execution model",
  singleExecutor: "Use one execution model",
  selfInstead: "Return to main agent",
  selfPrefix: "Do it yourself: ",
  skipDelegation:
    "Cancel delegation and edit the request for the main agent before sending.",
  defaultMain: "Main agent for new conversations",
  defaultMainHint:
    "Applies to new conversations in this project. When you send, the selected service receives your message. Existing conversations and drafts keep their recipients.",
  defaultMainMissing:
    "The selected model is unavailable. Choose another main agent before sending.",
  mainSaved: "Saved for new conversations in this project.",
  chooseMain: "Choose a main agent",
  mainUnconfirmed:
    "The draft recipient could not be verified. Choose a model next to Send.",
  mainAgent: "Main agent",
  textOnly: "Text only by default",
  textPermission: "No workspace access",
  textPermissionDetail:
    "This API chat does not run a local agent. The model cannot directly read or edit workspace files or run commands. You can separately allow it to read a confirmed excerpt at handoff.",
  messageTextAgent: "Message the text agent",
  textPlaceholder: "Write a message or follow up…",
  assistantReply: "Assistant reply",
  removePlan: "Remove /plan",
  removePlanHint:
    "Native Plan is unavailable. Remove /plan and keep the rest of the draft.",
  textStopPending: "Waiting for the text agent to stop",
  stopAttempt: "Stop this execution",
  commandTitle: "Corax commands",
  commandOpen: "Open Corax commands",
  coraxCommandsGroup: "Corax commands",
  coraxCommandsHint:
    "Type /corax orchestrate, /corax delegate or /corax parallel in the composer to invoke orchestration.",
  agentCommandsGroup: "Native Agent commands",
  commandGoal: "Draft a goal (sent as a message)",
  commandCodexApi:
    "This model uses a text API. Select a local Codex model next to Send.",
  agentCommandsHint:
    "Type native commands directly, such as /plan. Support depends on the selected Agent.",
  commandIdle:
    "Nothing to stop. Open the command palette while a task is running.",
  commandConflict:
    "Finish the existing command or assignment before adding another.",
  commandMigration:
    "Native command availability depends on the selected agent. Use /corax orchestrate for delegation.",
  handoffTitle: "Review handoff",
  handoffNoExcerpt:
    "No history excerpt is attached. Confirm the recipient before sending.",
  handoffDetail:
    "Only your message and these redacted excerpts will be sent to the selected agent. Project rules, tool results and long-term memory are excluded.",
  handoffSend: "Confirm and send",
  handoffToolHint:
    "Optional: ask the model to call a read-only tool with no arguments. Only after verification will we send the excerpt and question. Up to two requests may be billed. No workspace access or automatic retries.",
  handoffToolSend: "Use the read-only tool this time",
  handoffCancel: "Cancel handoff",
  handoffReturned: "Handoff not completed. Current recipient: ",
  handoffReselect: "Select again:",
  rebuildRejected:
    "The agent rejected thread creation. Check your settings before confirming again.",
  rebuildUncertain:
    "Thread creation is unconfirmed. Rebuilding is paused to avoid duplicates. You can still read earlier messages.",
  rebuildBoundary:
    "Rebuilt from a summary at {time}. Earlier context may be incomplete.",
  nativeRebuildNeeded:
    "The native thread is no longer available. Preview the summary and confirm to rebuild in this conversation.",
  nativeFirstTurn:
    "This conversation was rebuilt. Send a message with Codex before switching the main agent.",
  nativeHistory: "Import Codex history",
  storageTemporary: "Temporary Codex thread",
  storageTemporaryDetail:
    "You can read this conversation in Corax. Codex does not save this temporary thread in its history, so the original thread cannot be resumed after exit.",
  storagePersistent: "Persistent Codex thread",
  storagePersistentDetail:
    "This conversation is linked to a persistent thread. Resuming it depends on the original Codex record and current permissions. Visibility in the official client has not been verified.",
  storageLegacy: "Legacy Corax history",
  storageLegacyDetail:
    "You can read messages from this older version locally. The record does not establish whether Codex has a thread you can resume.",
  storageUnknown: "Codex storage unverified",
  storageUnknownDetail:
    "Corax can show these messages but could not verify how Codex stores the thread. Check the history list in Codex.",
  nativeCurrent: "Check this conversation’s Codex history",
  nativeCurrentScope:
    "Only the linked Codex thread is shown. Confirm to sync verified additions. Your draft will not be sent.",
  nativeCurrentConfirm: "Sync to this conversation",
  nativeRefresh: "Refresh native history",
  approvalUnavailable:
    "This request cannot be verified for the current connection and turn. Responses are disabled.",
  historyOpenRefused:
    "This conversation could not be verified or opened. Check the project or choose another conversation.",
  historySelectionNeeded:
    "Sending is paused. Reopen this conversation, choose another one, or start a new conversation.",
  historyRetryOpen: "Reopen this conversation",
  nativeEmpty: "No eligible native conversations in this project.",
  nativeListIncomplete:
    "Scan limit reached. Some conversations may be missing. Check Codex for older history.",
  nativeScope:
    "Up to 100 recent top-level conversations in this project. Continue locally in Corax. You can import again to sync new messages before your first send.",
  nativeBusy: "The native thread is busy. Wait for the current turn to finish.",
  nativeUnknown:
    "Native thread status is uncertain. Check the original client before retrying. No message was automatically resent.",
  nativeDiverged:
    "Native history changed. Review and import again. Local history was retained.",
  nativeMismatch:
    "The workspace or agent instance did not match. The native thread was not attached.",
  nativeUnsupported: "This agent or version does not support this operation.",
  commandUnsupported:
    "This agent does not support this command. To send it as text, start the message with “> ”.",
  nativeResume:
    "Corax will check and try to resume the native thread when you use Codex or orchestration",
  rebuildPreview: "Preview conversation summary",
  rebuildConfirm: "Rebuild in this conversation",
  rebuildWarning:
    "The original thread cannot be resumed. Confirm to create a new native thread. Only these excerpts will carry over on the next turn. They may be incomplete. Past tasks and approvals will not be replayed.",
  nativeTruncated: "Some imported messages were truncated or redacted.",
  importedMessage: "Imported from Codex history",
};
