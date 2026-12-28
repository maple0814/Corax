export const zhDiagram = {
  diagramTitle: "总结与实现图",
  diagramDirectoryChanged: "目录已更换，无法比较这两个版本。",
  diagramFiles:
    "输入工作区相对路径，如 src/payments/callback.ts。多个文件用逗号分隔，留空仅分析已核验产物。",
  diagramGenerate: "总结最近一次运行",
  diagramBasis: "总结依据",
  diagramLatest: "最近一次运行",
  diagramGenerateTurn: "总结所选轮次",
  diagramSnapshotScope:
    "图中源码取自生成报告时的工作区。该轮的测试回执不能证明这个版本通过了测试。",
  diagramNativeRange: "原生轮次 #{start}–#{end}",
  diagramScopeNote:
    "文件变更和测试回执来自所选轮次。图按当前源码生成，可能与当时的版本不同。",
  diagramMissingTurn: "所选轮次已无法核对，请重新选择。",
  diagramSnapshotMissing: "当前记录中找不到对应的报告版本。",
  diagramVersion: "实现版本",
  diagramWorkflowOrigin: "编排运行",
  diagramNativeOrigin: "原生轮次",
  diagramCompare: "与上一版比较",
  diagramCompareScope:
    "− 上一版，+ 当前版。比较文件内的静态节点、分支层级、顺序、短路和异常路径。",
  diagramNoChanges: "未发现节点或异常路径差异，源码仍可能有变化。",
  diagramPreviousOnly: "仅上一版记录了此文件，无法判断节点是否删除。",
  diagramCurrentOnly: "仅当前版记录了此文件，无法判断节点是否新增。",
  diagramNodesUnavailable: "分析结果不完整，无法比较此文件的节点。",
  diagramNoNodes: "两版都没有可比较的静态节点。",
  diagramPartialNodes: "静态分析不完整，仅比较已记录的节点。",
  diagramLevel: "层级",
  diagramStatic: "静态代码证据 · 不代表实际调用顺序或测试通过。",
  diagramTest: "未关联测试回执",
  diagramTestReceipt: "本轮测试命令回执 · 未验证版本和分支覆盖",
  diagramTestTurnStopped: "本轮{status}。下方退出码只说明各条测试命令的结果。",
  diagramTestLaterFiles:
    "这次测试结束后，又记录了以下文件变更。请重新测试以核对修改后的代码。",
  diagramTestCommand: "测试命令",
  diagramTestMissing: "现有记录无法核对这条命令的明细。",
  diagramTestNoOutput: "未保留命令输出。",
  diagramRetry: "重试次数",
  diagramRetryUnknown: "未提供重试记录",
  diagramChanges: "已记录的文件变更",
  diagramModel: "模型意见",
  reporterUnverified: "无法从当前记录核对独立总结者的运行实例。",
  diagramFlow: "业务流程图",
  diagramSequence: "UML 时序图",
  diagramZoom: "缩放",
  diagramExpand: "放大查看",
  diagramFind: "查找文件或符号",
  diagramChooseNode: "请选择一个搜索结果，再查看源码或记录意见。",
  diagramText: "按源码顺序查看节点",
  diagramNavigate: "↑ ↓ 浏览结果，Enter 或空格定位节点。",
  diagramPan: "使用方向键平移图形。",
  diagramSource: "查看此行源码",
  diagramDiff: "与上一版比较文件源码",
  diagramDiffScope:
    "− 上一版行号，+ 当前版行号。方括号标明换行符，∅ 表示无换行。仅对比两次生成图时的文件内容。",
  diagramDiffNoFile: "上一版未记录同名文件，无法比较源码。",
  diagramDiffSame: "两次记录的文件内容相同。",
  diagramDiffLimit: "文件或改动超过比较上限，无法展示完整差异。",
  diagramDiffUnavailable:
    "未能取得两版源码。重启、关闭对话或旧版本移出缓存后，仍可对比静态节点。",
  diagramRequest: "在原对话中要求修订",
  diagramCreatedReference:
    "运行 {run} · 步骤 {step} · 第 {attempt} 次尝试 · 文件创建回执 #{index}",
  diagramVerifiedReference:
    "运行 {run} · 步骤 {step} · 第 {attempt} 次尝试 · 文件校验回执 #{index}",
  diagramDraft: "请核对这处实现，说明是否需要调整。",
  diagramDraft_accepted:
    "我已认可图中的这个节点。请复核相关实现，说明是否还需调整。",
  diagramDraft_missing: "我在图中标记了这处遗漏。请核对实现并补上缺失的逻辑。",
  diagram_accepted: "认可此节点",
  diagram_missing: "指出遗漏",
  diagramOpinion: "仅记录意见，不批准执行。",
  diagramFeedbackUnknown: "未能确认意见已保存",
  diagramDismiss: "关闭提示",
  diagramExport: "脱敏导出",
  diagramSaved: "已保存在当前项目的历史数据目录",
  diagramExportFailed: "导出失败，请核对当前项目的历史数据目录。",
  diagramExportUnknown: "无法确认导出结果，请核对当前项目的历史数据目录。",
  diagramTextFallback: "导出失败时的文本替代（已脱敏）",
  diagramFailure: "报告不可用，请先结束一轮对话并核对文件范围。",
  diagramBasisStale:
    "无法核实原工作区或运行记录。请在原项目完成新一轮对话，再生成实现图。",
  diagramInput:
    "最多选择 12 个不同的 JS / TS 文件。请用 / 分隔目录，不能包含 ..、隐藏目录或 node_modules。",
  diagramRecord: "运行记录",
  diagramTurnModel: "本轮请求模型",
  diagramTurnEvents: "开始 {start} · 结束 {end}",
  diagramReturn: "返回实现图",
  diagramLocateFile: "在实现图中查看",
  diagramFileUnavailable: "暂无与此回执匹配的实现图节点。",
  diagramFileEvidence: "这些记录对应整个文件，不能证明此行已执行。",
  diagramToolsUnavailable: "无法从当前保留的实例中核对本轮工具明细。",
  diagramToolsEmpty: "本轮没有记录工具活动。",
  diagramToolsClipped:
    "本轮已记录 {count} 项工具活动，当前列表仅保留 {shown} 项。",
  diagramRecordMissing: "无法核对这次编排的运行证据。以下保留原报告快照。",
  diagramCaller: "调用方",
  diagramLaneFile: "F{file} · {name}",
  diagramSelected: "手动选取，未关联产物摘要",
  diagramNoMatch: "未找到匹配节点，请核对是否缺少此分支。",
  diagram_entry: "入口",
  diagram_call: "调用",
  diagram_await: "等待",
  diagram_condition: "条件",
  diagram_otherwise: "否则",
  diagram_return: "返回",
  diagram_throw: "抛出",
  diagram_catch: "捕获",
  diagram_finally: "进入清理",
  diagram_resume: "清理结束，恢复原出口",
  diagram_cleanup: "返回前清理",
  diagram_always: "无论结果",
  diagram_normal: "正常完成",
  diagram_next: "继续",
  diagram_yes: "是",
  diagram_no: "否",
  diagram_error: "异常",
  source_missing: "文件丢失或不能安全读取",
  source_limit: "部分内容超过分析上限",
  source_invalid: "部分源码无法解析",
  source_stale:
    "文件版本已变化，或无法核实原工作区。请核对原项目与文件版本后再试。",
  source_empty: "没有可分析的代码，仍可查看运行记录。",
  source_partial: "部分文件或表达式未纳入静态分析",
  evidence_incomplete: "证据不完整",
};
export const enDiagram: Record<keyof typeof zhDiagram, string> = {
  diagramTitle: "Summary and implementation",
  diagramDirectoryChanged:
    "The directory changed. These versions cannot be compared.",
  diagramFiles:
    "Enter workspace-relative paths such as src/payments/callback.ts, separated by commas. Leave blank for verified artifacts only.",
  diagramGenerate: "Summarize latest run",
  diagramBasis: "Summary source",
  diagramLatest: "Latest run",
  diagramGenerateTurn: "Summarize selected turn",
  diagramSnapshotScope:
    "Source was captured when this report was generated. Test receipts from this turn do not verify that snapshot.",
  diagramNativeRange: "Native turn #{start}–#{end}",
  diagramScopeNote:
    "File changes and tests belong to the selected turn. The diagram uses current source, which may have changed since then.",
  diagramMissingTurn:
    "This turn can no longer be verified. Select another turn.",
  diagramSnapshotMissing:
    "The matching report version is not available in the current history.",
  diagramVersion: "Implementation version",
  diagramWorkflowOrigin: "Workflow run",
  diagramNativeOrigin: "Native turn",
  diagramCompare: "Compare with previous version",
  diagramCompareScope:
    "− Previous, + current. Compares static nodes, nesting, order, short circuits and error paths within each file.",
  diagramNoChanges:
    "No node or error path differences found. Source code may still differ.",
  diagramPreviousOnly:
    "Recorded only in the previous version. Node removals are unknown.",
  diagramCurrentOnly:
    "Recorded only in the current version. Node additions are unknown.",
  diagramNodesUnavailable:
    "Incomplete analysis. Nodes in this file cannot be compared.",
  diagramNoNodes: "Neither version has static nodes to compare.",
  diagramPartialNodes:
    "Static analysis is incomplete. Only recorded nodes are compared.",
  diagramLevel: "Depth",
  diagramStatic:
    "Static source evidence. Execution order and test coverage are unverified.",
  diagramTest: "No test receipts linked",
  diagramTestReceipt:
    "Test commands in this turn · Version and branch coverage unverified",
  diagramTestTurnStopped:
    "Turn status: {status}. Each exit code below applies only to its test command.",
  diagramTestLaterFiles:
    "File changes were recorded after this test finished. Run the test again to check the updated code.",
  diagramTestCommand: "Test command",
  diagramTestMissing:
    "The retained history cannot verify this command’s details.",
  diagramTestNoOutput: "No command output retained.",
  diagramRetry: "Retries",
  diagramRetryUnknown: "No retry data provided",
  diagramChanges: "Recorded file changes",
  diagramModel: "Model opinion",
  reporterUnverified:
    "The retained records cannot identify the independent reporter instance.",
  diagramFlow: "Business flow",
  diagramSequence: "UML sequence",
  diagramZoom: "Zoom",
  diagramExpand: "Open large view",
  diagramFind: "Find a file or symbol",
  diagramChooseNode: "Select a result to view its source or leave feedback.",
  diagramText: "Nodes in source order",
  diagramNavigate:
    "Use ↑ ↓ to browse results, then Enter or Space to locate a node.",
  diagramPan: "Use the arrow keys to pan the diagram.",
  diagramSource: "Show source line",
  diagramDiff: "Compare file source with previous version",
  diagramDiffScope:
    "− Previous line number, + current line number. Brackets show line endings; ∅ means none. Compares file contents at diagram generation only.",
  diagramDiffNoFile:
    "No file with the same name was recorded in the previous version.",
  diagramDiffSame: "The two recorded files are identical.",
  diagramDiffLimit:
    "The file or changes exceed the limit for a complete comparison.",
  diagramDiffUnavailable:
    "Both source versions are required. After a restart, session close or cache eviction, you can still compare static nodes.",
  diagramRequest: "Request a revision in this conversation",
  diagramCreatedReference:
    "Run {run} · Step {step} · Attempt {attempt} · File creation receipt #{index}",
  diagramVerifiedReference:
    "Run {run} · Step {step} · Attempt {attempt} · File verification receipt #{index}",
  diagramDraft:
    "Review this implementation and explain whether it needs any changes.",
  diagramDraft_accepted:
    "I accepted this diagram node. Review the implementation and flag any remaining issues.",
  diagramDraft_missing:
    "I flagged missing behavior at this diagram node. Check the implementation and add the missing logic.",
  diagram_accepted: "Accept node",
  diagram_missing: "Flag missing behavior",
  diagramOpinion: "Feedback only. Does not authorize execution.",
  diagramFeedbackUnknown: "Feedback could not be confirmed",
  diagramDismiss: "Dismiss notice",
  diagramExport: "Redacted export",
  diagramSaved: "Saved in the history directory for this project",
  diagramExportFailed:
    "Export failed. Check the history directory for this project.",
  diagramExportUnknown:
    "Export result unconfirmed. Check the history directory for this project.",
  diagramTextFallback: "Redacted text fallback for the failed export",
  diagramFailure: "Report unavailable. Finish a turn and check file scope.",
  diagramBasisStale:
    "Could not verify the original workspace or run. Complete a new turn in the original project before generating a diagram.",
  diagramInput:
    "Choose up to 12 distinct JS / TS files. Use / between directories and omit .., hidden folders and node_modules.",
  diagramRecord: "Run record",
  diagramTurnModel: "Model requested for this turn",
  diagramTurnEvents: "Start {start} · End {end}",
  diagramReturn: "Return to diagram",
  diagramLocateFile: "View in diagram",
  diagramFileUnavailable: "No diagram node matches this receipt yet.",
  diagramFileEvidence:
    "These receipts apply to the file. They do not prove this line ran.",
  diagramToolsUnavailable:
    "This turn’s tool details cannot be verified from the retained instances.",
  diagramToolsEmpty: "No tool activity was recorded for this turn.",
  diagramToolsClipped:
    "Tool activities recorded for this turn: {count}. Still in the list: {shown}.",
  diagramRecordMissing:
    "Workflow evidence could not be verified. The saved report snapshot is shown below.",
  diagramCaller: "Caller",
  diagramLaneFile: "F{file} · {name}",
  diagramSelected: "Manual selection, no linked artifact digest",
  diagramNoMatch: "No matching node. Check for a missing branch.",
  diagram_entry: "Entry",
  diagram_call: "Call",
  diagram_await: "Await",
  diagram_condition: "If",
  diagram_otherwise: "Else",
  diagram_return: "Return",
  diagram_throw: "Throw",
  diagram_catch: "Catch",
  diagram_finally: "Finally",
  diagram_resume: "Resume after cleanup",
  diagram_cleanup: "Before return",
  diagram_always: "Always",
  diagram_normal: "Normal completion",
  diagram_next: "Next",
  diagram_yes: "Yes",
  diagram_no: "No",
  diagram_error: "Error",
  source_missing: "A file is missing or unavailable for safe reading",
  source_limit: "Analysis limit reached",
  source_invalid: "Some source could not be parsed",
  source_stale:
    "The file changed or the original workspace could not be verified. Check the project and file version, then try again.",
  source_empty: "No code to analyze. Run evidence is still available.",
  source_partial:
    "Some files or expressions were excluded from static analysis",
  evidence_incomplete: "Incomplete evidence",
};
