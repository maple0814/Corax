# Corax 兼容矩阵

2026-12-27 · [0120 真实同组停止、切项目和 Runner 崩溃恢复](acceptance/1.0/CP10-1/local-stop-project-crash.txt)：两个同名项目、五个进程、六轮 Codex，未访问原生历史。正文区分已停止、生成失败和重启前未确认完成。[0121 第 145 条恢复与模型下架](acceptance/1.0/CP10-1/oldest-model-recovery.txt)双语受控窗口通过。见[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)与[实现差距](acceptance/1.0/implementation-status.md)。

2026-12-27 · [0118 支付并发与测试顺序](acceptance/1.0/CP10-7/payment-race-and-test-order.txt)：同组七次桌面启动，固定样例每版 7 项，复现 V1 并发记账和通知两次、V2 各一次；8 份图导出、原库和隔离备份重开通过。实现图提示测试结束后记录的变更。模型为替身，独立测试不计作图覆盖。见[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)。

2026-12-27 · [0117 只读交接的首份回执](acceptance/1.0/CP10-4/handoff-first-receipt.txt)：第二次响应返回前已有首包模型和用量；停止、失败、重开仍可查，完整成功时两份各显示一次。专项 43/43、两个 macOS 受控窗口及[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)通过。接口为替身，未替代真实跨运行时验收。

2026-12-27 · [0116 按本地提问查找旧组](acceptance/1.0/CP10-1/message-search.txt)：侧栏可主动查找当前项目中自己问过的话，结果不受已加载列表限制。145 组隔离库、双语三宽受控窗口、两项目三代 Runner 分别通过。v1 新增只读 `session.search`，SQLite v3 不变。见[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)。

2026-12-26 · [0110 API 执行者定向重试与断线回放](acceptance/1.0/CP10-3/paired-intervention.txt) · macOS 0.9.0 未冻结开发树；两个不同连接的 API 执行者、单次用户定向重试、兄弟隔离及两次回放在离线适配器下通过。该项不证明第二个真实工具运行时、真实写入策略矩阵或双平台兼容。

2026-12-26 · [0109 编排与原生两版图](acceptance/1.0/CP10-7/paired-recovery.txt) · 版本列表和相邻比较注明来源。原组修订后隔离恢复，原库、备份、恢复库各 38 条事件，回看零重发。离线受控分项，见[五步走查的剩余差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0108 同组换模追问](acceptance/1.0/CP10-7/paired-followup.txt) · 从编排图回填修订草稿时带上已核实的运行、步骤、尝试及文件回执。五次受控桌面启动通过，交接内容与实际请求核对一致。原生和 API 均为离线替身，详见[实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0107 实现与验收差距](acceptance/1.0/implementation-status.md) · [实现图测试回执](acceptance/1.0/CP10-7/native-test-trace.txt)可展开该次命令与已保留的输出，轮次中断与测试退出码分别显示。原组重开与备份恢复使用离线替身，真实超时记录只读复算，未补记通过。协议 v1 和 SQLite v3 不变。

2026-12-26 · [0106 实现与验收差距](acceptance/1.0/implementation-status.md) · [三次桌面启动](acceptance/1.0/CP10-5/paired-desktop.txt)：同名执行者可按连接和调用号区分；[API 执行回执](acceptance/1.0/CP10-4/api-attempt-receipts.txt)按成功尝试展示服务返回模型与用量，不推算窗口或费用。离线替身通过，真实服务另验。v1 新增可选成功事实字段，SQLite v3，需前后端配套，回退用升级前备份。

2026-12-26 · [0104 实现与验收差距](acceptance/1.0/implementation-status.md) · [双 API 执行与原组冷审](acceptance/1.0/CP10-3/paired-api.txt)：发送旁选主模型，明确编排并勾选已配置的 API 执行者后，可再指定一个不同的 API 引用；重启后可在原组审阅最近完成的未审 API 提案，启动仍需单独授权。[0103 实现图](acceptance/1.0/CP10-7/nested-sources.txt)允许手动选定子目录源码。现为 0.9.0 开发工作树，真实工具交接、完整走查和双平台发行仍未验齐。

2026-12-26 · [0102 实现差距与未过项](acceptance/1.0/implementation-status.md) · [真实 Codex 只读委派窗口](acceptance/1.0/CP10-5/desktop-delegation.txt)：同组并行两步，指定一步重试，逐实例用量与终图核对通过，模型意见为需复核。[macOS 开发门禁](acceptance/1.0/CP10-8/quality-current.txt) 1,129/1,129，临时签名包两项目四次启动通过。第二运行时、完整走查和双平台发行门禁未齐，未发行。

2026-12-26 · [0101 开发门禁](acceptance/1.0/CP10-8/quality-current.txt)全仓 1,129/1,129，macOS arm64 临时签名开发包通过四次无业务轮启动。本次真实 Codex 临时只读双轮通过，0099 超时保留。[按编号找回旧对话](acceptance/1.0/CP10-1/local-history-keyboard.txt)以受控窗口及隔离项目核对。[指定原生轮次](acceptance/1.0/CP10-7/native-report-basis.txt)使用隔离窗口和替身。[无正文轮次换模](acceptance/1.0/CP10-1/local-handoff-outcomes.txt)以本地替身核对。[并行重试中断](acceptance/1.0/CP10-6/interrupted-workflow-steps.txt)以隔离 Runner 和执行替身核对同组恢复。[真实 Codex 隔离 F2 四轮](acceptance/1.0/CP10-2/native-payment-window.txt)覆盖单次允许、拒绝、重复答复、取消与过期。[原生图窗口](acceptance/1.0/CP10-7/test-receipt-boundaries.txt)在正常终态前超时，另有真实数据只读重算及替身窗口双版回放。第二真实工具运行时、完整贯穿和双平台正式发行未通过。

2026-12-26 · [0087 同组 A → B → A](acceptance/1.0/CP10-1/model-roundtrip-0087.txt)真实 Codex 只读验证通过，四次进程启动、三个临时载体、三轮对话，原生历史接口调用为零。两个模型同属 Codex。见[本次开发验证](acceptance/1.0/CP10-8/native-test-evidence-build.txt)。

2026-12-26 · [0084](decisions/0084-retire-handoff-preview.md) 和 [0085](decisions/0085-off-page-import.md) 已完成本批开发验证。[换模后立即作废旧交接预览](acceptance/1.0/CP10-2/retire-handoff-preview.txt)，新提交独立确认，迟到回包不能补发。[主动重复导入页外已有组](acceptance/1.0/CP10-1/off-page-import.txt)，回到原本地组并保留分页、编号和草稿。[前台合成观测](acceptance/1.0/CP10-4/selection-observation.txt) 400/400，四组各 100 次，最高 P95 41.38 ms。见[0084、0085 开发包 1068 项](acceptance/1.0/CP10-8/selection-import-build.txt)。临时签名包两项目四次启动，零业务轮；真实运行、Windows 与正式发行门禁未齐。

2026-12-26 · [0083 开发包 1065 项](acceptance/1.0/CP10-8/payment-model-build.txt)：macOS 调试窗口通过[0083 支付修订中换模续聊](acceptance/1.0/CP10-1/payment-model-resume.txt)。使用同一连接的两种原生替身模型；重启后可比对静态节点，旧源码行差异明确不可用。临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0081、0082 开发包 1063 项](acceptance/1.0/CP10-8/diagram-feedback-build.txt)：macOS 调试窗口通过[0081 节点意见与换模追问](acceptance/1.0/CP10-7/diagram-feedback-followup.txt)和[0082 从意见定位独立总结者](acceptance/1.0/CP10-7/reporter-navigation.txt)。三进程同名连接交接、支付回放使用替身，独立总结者使用合成事件。临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0078～0080 开发包 1058 项](acceptance/1.0/CP10-8/plan-monitor-build.txt)：macOS 受控窗口通过[0078 本轮不委派](acceptance/1.0/CP10-3/current-turn-delegation.txt)、[0079 审阅前核对连接](acceptance/1.0/CP10-6/plan-connection-identity.txt)及[0080 默认显示运行中的实例](acceptance/1.0/CP10-5/running-instance-default.txt)。图窗口首次超时后复验通过。临时签名包两项目四次启动，零业务轮。本批未调用真实模型，未正式发行。

2026-12-26 · [0076、0077 开发包 1054 项](acceptance/1.0/CP10-8/live-native-build.txt)：macOS 受控窗口验证[0076 在线交接去重](acceptance/1.0/CP10-1/live-native-handoff.txt)和[0077 逐轮请求记录](acceptance/1.0/CP10-4/recent-run-recipients.txt)，侧栏与原生轨迹另经回放核对。临时签名包两项目四次启动，零业务轮。本批未调用真实模型，未正式发行。

2026-12-26 · [0074、0075 开发包 1049 项](acceptance/1.0/CP10-8/recipient-connections-build.txt)：macOS 受控窗口验证[0074 换模失败与重新选择](acceptance/1.0/CP10-2/native-recipient-return.txt)和[0075 同名实例与连接编号](acceptance/1.0/CP10-5/api-connections.txt)。真实 Codex 源码只读两轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0072、0073 开发包 1045 项](acceptance/1.0/CP10-8/payment-restart-build.txt)：macOS 受控窗口通过[0072 原库重开与备份恢复](acceptance/1.0/CP10-7/payment-original-restart.txt)、[0072 长列表实例定位](acceptance/1.0/CP10-5/instance-focus.txt)与[0073 原生报告按轮定位](acceptance/1.0/CP10-7/native-turn-record.txt)。临时签名包两项目四次启动，零业务轮。真实只读双轮沿用 0071 源码结果，未正式发行。

2026-12-26 · [0071 开发包 1044 项](acceptance/1.0/CP10-8/model-identity-build.txt)：macOS 调试窗口通过五轮换模往返与同名连接核对（受控数据）。源码真实 Codex 临时只读双轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0070 开发包 1043 项](acceptance/1.0/CP10-8/visible-status-build.txt)：macOS arm64 受控窗口、六份既有 SVG 离线渲染、源码真实 Codex 临时只读双轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0069 第六条对话换模续聊](acceptance/1.0/CP10-1/six-project-conversations.txt)和[F2 两版逐例核验](acceptance/1.0/CP10-7/payment-case-results.txt)通过，定向 13/13，全仓 1042/1042。macOS 调试窗口使用原生替身；本次只改探针、测试和文档，未重新打包。

2026-12-26 · [0068 工作流开发包 1042 项](acceptance/1.0/CP10-8/return-executor-build.txt)：macOS arm64 调试窗口复验改派与前台合成流（400/400，最高 P95 41.22 ms）。源码真实 Codex 临时只读双轮通过，临时签名包两项目四次启动、零业务轮。未正式发行。

2026-12-26 · [0067 工作台开发包 1033 项](acceptance/1.0/CP10-8/view-continuity-build.txt)：macOS 隔离窗口通过历史筛选、补放状态、工作流改派和实现图切版。源码真实只读双轮，临时签名包零业务轮，前台计时与正式发行待验。

2026-12-26 · macOS arm64：[0066 本地重启后选模](acceptance/1.0/CP10-2/restart-model.txt)验证受控回放；[全仓 1033 项和临时签名开发包](acceptance/1.0/CP10-8/restart-model-build.txt)未验真实活动中断和 Windows。

2026-12-26 · macOS arm64：[0065 流式回答中断及同组换模型](acceptance/1.0/CP10-1/active-local-restart.txt)使用原生替身，全仓 1030 项通过；[0033 真实 Codex 重启](acceptance/1.0/CP10-0/native-restart-real.txt)仅握手零模型轮。真实模型活动中异常退出仍待验。

## 1.0 开发工作树（包版本 0.9.0，未发行）

2026-12-26 · [0064 开发包 1027 项](acceptance/1.0/CP10-8/routing-replay-build.txt)；[0063 开发包 1025 项](acceptance/1.0/CP10-8/opt-out-build.txt)。macOS arm64 临时签名，锁屏无法取得最终前台样本，Windows 和正式发行未验齐。

此前（2026-12-26）：[0053/0054 开发包](acceptance/1.0/CP10-8/cleanup-paths-build.txt)全仓 993/993、清理路径回归、四份 Mermaid/SVG 离线导出和 macOS 开发验证通过；真实业务矩阵、Windows 与正式发行仍未满足。
此前补充（2026-12-26）：[0055 最近列表开发包](acceptance/1.0/CP10-8/recent-message-order-build.txt)验证用户消息先于 turn/start 时立即更新本地排序；不改变 resume 来源或回合状态。

| 入口 | 当前可用范围 | 证据与限制 |
|---|---|---|
| 当前 macOS 开发包 | 0.9.0，ad-hoc 签名，未冻结 | [当前包内生命周期复验](acceptance/1.0/CP10-8/macos-package-current.txt)：arm64 包的 11 项资产 preflight、签名完整性和四次零业务轮启动通过。工作树最新质量门禁为 [1,248/1,248](acceptance/1.0/CP10-8/quality-current.txt)。包内生命周期、源码测试和真实模型分项分别记录；Windows、发行签名、公证与安装器升级/回退仍未通过。 |
| 工作区历史与续聊 | 每项目收起仅列最近五条，「展开更多」分页；重开只读 Corax 本地历史 | [0027](decisions/0027-corax-conversation-and-model-selection.md) · [0114 折叠排序与跨项目复验](acceptance/1.0/CP10-1/recent-five.txt) · [第六条对话与五轮换模](acceptance/1.0/CP10-1/return-model-window.txt) · [真实模型跨进程续聊](acceptance/1.0/CP10-1/local-cold-model.txt)。普通打开和续聊均不调用原生 `thread/list`、`thread/read`、`thread/resume`。切换模型沿用原组，按范围携带公开上下文。 |
| 启动确认前中断 | 原组保留待确认的本地消息，换模时不转发该条正文 | [0094 重开与后续发送](acceptance/1.0/CP10-1/restart-before-confirmation.txt)以 SQLite 回滚、原生替身和受控桌面窗口分别核对，非真实上游进程异常。 |
| 发送旁选模 | 已配置的原生和 API 模型统一选择，模型与连接决定本轮主 Agent | [同名连接、搜索和发送](acceptance/1.0/CP10-2/connection-labels.txt)及[未选草稿与双向恢复](acceptance/1.0/CP10-2/composer-recipient-state.txt)使用合成客户端。无需 `/model`；同名项按完整连接标识路由。 |
| 此前 macOS 开发包 | 0.9.0，选模、委派与重连 | [选模错误与引用判定](acceptance/1.0/CP10-2/selection-policy.txt)、[两次重连及漏收补放](acceptance/1.0/CP10-5/intervention-replay.txt)使用隔离替身。另有真实 Codex 0.177.4 只读双轮、包内两项目四次零轮启动。真实原生审批、第二工具运行时与完整贯穿场景另验。 |
| 此前 macOS 开发包 | 0.9.0，对话模型与原生审批 | 2026-12-26 · [开发包](acceptance/1.0/CP10-8/follow-approval-build.txt)全仓 988/988、临时签名和四次无业务轮启动通过。[选模及历史](acceptance/1.0/CP10-2/follow-model.txt)、[审批回执](acceptance/1.0/CP10-2/approval-feedback.txt)使用隔离夹具。[锁屏期间三个窗口场景未完成](acceptance/1.0/CP10-8/covered-window.txt)；原生允许、真实写入、第二工具运行时和双平台发行未通过。 |
| 此前 macOS 开发包 | 0.9.0，逐实例用量依据 | 2026-12-26 · [开发包](acceptance/1.0/CP10-8/context-reading-build.txt)：984/984、离线 Rust、真实 Codex 源码双轮、临时签名及包内四次无业务轮启动通过。[双语读数和裁剪回放](acceptance/1.0/CP10-4/context-reading-basis.txt)通过；最终版前台计时 blocked，08-A 未整体通过。 |
| 同组切回原模型 | 四个独立 Runner，A → B → A | [0049 真实源码验证](acceptance/1.0/CP10-1/local-model-roundtrip.txt)召回 B 新增信息，重开仅核对 Corax 本地历史和回执，原生历史 RPC 为零。两模型同属 Codex；第二真实工具运行时 blocked。 |
| 此前 macOS 开发包 | 0.9.0，指令与执行者检查 | [开发包与核验](acceptance/1.0/CP10-8/command-preflight-build.txt)记录 2026-12-25 全仓 837/837、离线 Rust、双语调试窗口、临时签名及两项目四次无模型启动通过。真实原生权限、专用账户、第二工具运行时、完整 F2/F3 和双平台发行待验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，运行实例与实现图 | 2026-12-25 · [运行实例与实现图开发包](acceptance/1.0/CP10-8/instance-diagram-build.txt)：全仓 827/827、离线 Rust、macOS 临时签名及两项目四次无模型启动通过。前台计时未完成；实机业务轮、专用账户、第二工具服务、完整 F2/F3 和双平台发行待验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，总结超时与部分运行 | 2026-12-25 · [总结超时与部分运行开发包](acceptance/1.0/CP10-8/reporter-deadline-build.txt)：全仓 822/822。首次审计 HTTP 400，单独复查及全量重跑通过。离线 Rust、macOS 临时签名构建和两项目四次无模型启动通过。总结使用隔离替身，完整实机矩阵、专用账户、第二工具服务、F2/F3 与双平台发行待验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，按接收方恢复 | 2026-12-25 · [按接收方恢复的开发包](acceptance/1.0/CP10-8/cold-handoff-build.txt)：全仓 805/805，依赖审计异常退出后单独复查及全量重跑均通过。离线 Rust、两类调试窗口、macOS 临时签名构建和两项目四次无模型启动通过。文本冷续使用隔离替身；真实持久续接、原生写入、第二工具服务、完整 F2/F3 和双平台发行待验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，终答、长任务观测与异步实现图 | 2026-12-25 · [终答、长任务观测与异步实现图开发包](acceptance/1.0/CP10-8/async-guards-build.txt)：全仓 792/792、Rust、macOS 临时签名构建与两项目四次无模型启动通过。支付回调和图调试窗口使用替身。前台隐藏失焦，0 个有效样本；本轮未重发真实模型请求。专用账户、原生写入、第二工具服务、完整 F2 和双平台发行待验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，单次只读交接 | 2026-12-25 · [单次只读交接开发包](acceptance/1.0/CP10-8/handoff-tool-build.txt)：全仓 769/769、Rust、macOS 临时签名构建和两项目四次无模型启动通过。历史窗口使用替身；真实工具服务、专用账户、原生权限和双平台发行仍待验。08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，同组恢复与发送回执 | 2026-12-25 · [同组恢复与发送回执开发包](acceptance/1.0/CP10-8/resume-binding-build.txt)：全仓 751/751、Rust、macOS 构建、临时签名及两项目四次无模型启动通过。调试窗口的历史、续聊和项目切换均通过，原生端为替身。此前真实双轮首轮连接失败，未重发；前台采样、真实权限及双平台发行仍待验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，满页后的原生历史核对 | 2026-12-25 · [满页后历史核对与开发包](acceptance/1.0/CP10-8/discovery-pages-build.txt)：定向 67/67，全仓先 742/744，修正两处循环游标夹具并加满页回归后 745/745。离线 Rust、macOS 临时签名开发包和两项目四次无模型启动通过。[窗口与双轮复验](acceptance/1.0/CP10-8/discovery-pages-smoke.txt)：历史调试窗口（模拟原生端）未通过；源码真实临时 Codex 双轮未通过。本次未执行包内业务轮；此前失败保留。专用账户冷续、第二工具运行时和双平台发行仍待验。08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0，原生历史冲突检查 | 2026-12-25 · [原生历史冲突与开发门禁](acceptance/1.0/CP10-8/discovery-build.txt)：定向 66/66，全仓 744/744；Rust通过；macOS 开发包构建通过；包内无模型生命周期通过；源码临时双轮未通过；临时签名完整性通过。本次历史用例使用原生替身和隔离 SQLite；专用账户冷续、第二工具运行时、Windows 与正式发行待验。 |
| 此前 macOS 开发包 | 0.9.0，停止期间迟到回执修复 | 2026-12-25 · [停止期间迟到回执与开发包复验](acceptance/1.0/CP10-8/send-stop-final-build.txt)：新增 6 项回归；项目切换、全仓 733 项、Rust、macOS 构建、临时签名完整性及包内四次无模型启动通过。真实原生能力、前台计时及双平台发行待验。 |
| 此前 macOS 开发包 | 0.9.0，桌面在途编辑保护；[源码临时双轮未通过](acceptance/1.0/CP10-8/draft-clear-native.txt) | 2026-12-25 · [在途草稿开发验证](acceptance/1.0/CP10-8/draft-clear-build.txt)：全仓质量门禁通过（727 项通过），Rust 通过，macOS 开发包构建通过，包内无模型生命周期通过。包内真实模型、Windows 与正式发行另验，08-A 未通过。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，项目默认主 Agent、历史/续聊/项目切换窗口和 727 项质量门禁通过 | [此前开发包](acceptance/1.0/CP10-8/main-default-build.txt)：真实原生写入、第二种真实运行时、Windows、正式签名公证和发行门禁仍未完成。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，[原组导入与重建回执](acceptance/1.0/CP10-1/history-receipts.txt) | [开发验证](acceptance/1.0/CP10-8/history-receipts-build.txt)：全仓 723/723，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，[连接回执](acceptance/1.0/CP10-0/connection-receipts.txt) | [开发验证](acceptance/1.0/CP10-8/connection-receipts-build.txt)：全仓 721/721，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，[对话保存方式](acceptance/1.0/CP10-1/native-persistence.txt) | [开发验证](acceptance/1.0/CP10-8/native-persistence-build.txt)：全仓 715/715，历史与续聊调试窗口、临时签名完整性及两项目四次启动通过。本次未重发真实模型请求，08-A 仍未通过。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，[单步干预回执](acceptance/1.0/CP10-5/attempt-feedback.txt) | [开发验证](acceptance/1.0/CP10-8/attempt-feedback-build.txt)：全仓首次 711/712，进程组退出检查失败；单测 4/4，原命令复验 712/712。历史、续聊窗口及两项目四次启动通过。未重发真实模型请求，08-A 仍未通过。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，[停止整个编排](acceptance/1.0/CP10-5/run-stop.txt) | [开发验证](acceptance/1.0/CP10-8/run-stop-build.txt)：708 项测试、双语续聊窗口与两项目四次启动通过。本次未重发真实模型请求；上次源码首轮连接失败，08-A 仍未通过。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，[主对话失败原因](acceptance/1.0/CP10-2/native-turn-failure.txt) | [开发验证](acceptance/1.0/CP10-8/native-turn-failure-build.txt)：705 项测试、历史窗口与包内四次启动通过，源码临时双轮未通过。包内本次仅验生命周期，上包首轮失败后未重发，跨会话记忆待验。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，687 项测试、续聊窗口、源码临时双轮及四次启动通过 | [开发验证](acceptance/1.0/CP10-8/command-menu-build.txt)：[同包五轮首轮失败](acceptance/1.0/CP10-8/command-menu-runtime.txt)；[命令菜单](acceptance/1.0/CP10-2/command-menu.txt)的运行中停止使用模拟原生端。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，685 项测试、历史窗口、源码临时两轮及四次启动通过 | [开发验证](acceptance/1.0/CP10-8/rebuild-pending-build.txt)：包内仅验生命周期；[重建待核对](acceptance/1.0/CP10-1/rebuild-pending.txt)使用模拟原生端。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，683 项测试、历史窗口与四次启动通过 | [开发验证](acceptance/1.0/CP10-8/rebuild-ownership-build.txt)：源码实机冒烟未通过，包内只验生命周期。[重建场景](acceptance/1.0/CP10-1/rebuild-ownership.txt)使用隔离原生端。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，679 项测试、三档窗口及四次启动通过 | [源码与包内实测](acceptance/1.0/CP10-8/memory-assembly-build.txt)：两项真实调用首轮均失败，未进入跨会话记忆轮。 |
| 跨会话记忆 | 已确认记录按完整条目装入，规则读取期间完成的撤销对本轮生效 | [模拟原生端与 SQLite 重开](acceptance/1.0/CP10-4/memory-assembly.txt)。先前发出的上下文不会因此清除。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，构建前 666 项；验收器更新后 673 项通过 | [源码与包内实测](acceptance/1.0/CP10-8/execution-failure-build.txt)：源码临时双轮、四次启动、受审创建、校验、评估和导出通过。记忆轮超时，未走到备份与回放。 |
| Codex 候选执行错误 | 同次绑定、明确失败、八类本机原因 | [模拟故障和双语窗口](acceptance/1.0/CP10-3/execution-failure.txt)。未知和旧记录保留通用错误。 |
| 此前 macOS 开发包 | 0.9.0 临时签名，645 项测试和包内四次启动通过 | [源码与包内实测](acceptance/1.0/CP10-8/upgrade-recovery-build.txt)：源码首轮超时，包内执行者绑定后失败。此前实测仅适用于相应的旧包。 |
| 0.9 历史升级与回退 | macOS v2 → v3；旧 Runner 只打开独立恢复的 v2 副本 | [原版备份、六次故障及进程回退](acceptance/1.0/CP10-0/upgrade-recovery.txt)。固定源码重建旧 Runner，合成历史与模拟原生端。未测旧签名 GUI、安装器和 Windows。 |
| Codex 0.177.4 / macOS arm64 | 只读对话、停止、按需使用受管临时线程 | [会话](acceptance/1.0/CP10-1/01-macos.md) · [临时线程三轮](acceptance/1.0/CP10-1/live-native.txt) · [双项目五轮](acceptance/1.0/CP10-1/live-projects.txt)：流式中断后同线程取回首轮标记。Corax 续聊不要求在官方客户端可见。其他版本不开放新增能力。 |
| 显式导入与旧客户端兼容 | 仅用户主动导入时读取外部历史，导入后从 Corax 续聊 | [主动导入窗口](acceptance/1.0/CP10-1/local-import-window.txt)使用替身。旧版[跨进程原生恢复](acceptance/1.0/CP10-1/cold-processes.txt)与[单 ID 可见性复核](acceptance/1.0/CP10-1/native-scope.txt)不作为普通续聊证据。账户过滤不覆盖 API key 登录和部分旧记录。 |
| Codex 原生 Plan / macOS arm64 | 0.177.4，能力查询同时提供 Plan、Default；单轮只读，原组追问恢复 Default | [原生模式](acceptance/1.0/CP10-2/native-plan.txt)。真实临时 Codex 实测模式通知和计划项，持久恢复与 API 切回仅模拟。无交互问答工具、原生写入、放行审批、Review 或追加指令。 |
| Codex 主动压缩 / macOS arm64 | 0.177.4，当前已激活的主线程，普通聊天成功且空闲后单独发 `/compact` | [主动压缩与同组追问](acceptance/1.0/CP10-2/native-compact.txt)。真实临时线程，持久恢复仅模拟；不选择新模型、不切组、不重复压缩，通知能力与命令能力分列。 |
| 历史选择与重新打开 | 拒绝单组时保留列表，当前组发送对象丢失时暂停发送 | [原组与草稿恢复](acceptance/1.0/CP10-1/selection-recovery.txt)。窗口模拟明确拒绝；错线程、回放缺口无法修复时仍断开，不能用新会话掩盖失败。 |
| 切回项目与未发正文 | 同窗最多记住 16 个项目选择、32 份草稿 | [桌面切组与模拟项目切换](acceptance/1.0/CP10-1/window-selection.txt) · [同窗三代 Runner](acceptance/1.0/CP10-1/projects-window.txt)。模型、交接和审批不随草稿恢复。窗口退出不保存。固定目录回执与原生替身，未验系统选择器或真实持久恢复。 |
| 临时线程断线恢复 | Runner 仍在线时补齐消息，按原请求或消息号重查 | [真实临时线程和桌面会话流](acceptance/1.0/CP10-1/live-reconnect.txt)。后台完成、无效游标、丢帧补查和原组追问通过。非持久线程冷启动或原生工具验证。 |
| 同组分页回放 | 每页最多 256 条或 512 KiB，单次恢复最多 128 页 | [macOS 三页回放及边界](acceptance/1.0/CP10-1/replay-pages.txt)。模拟原生端、真实 SQLite；超过页数或出现未补齐的缺口时提示恢复不完整。 |
| 原生预览与增量 | 导入前复核实例、原生 ID、显示标题和更新时间；变化须刷新重选 | [模拟首次与增量](acceptance/1.0/CP10-1/preview-consistency.txt) · [外部纯压缩增量](acceptance/1.0/CP10-1/compact-import.txt)。已核实的纯压缩只更新原组导入位置并提示缺口。预览不保证识别同秒同标题的正文变动。旧命令未带预览时仍按原范围重列及校验头部。 |
| 导入后的分歧 | 按当前绑定代次复核上次导入前缀；恢复时比对两次响应 | [模拟历史、冷重开与回滚](acceptance/1.0/CP10-1/native-prefix.txt)。限已记录的编号、状态和脱敏公开内容。首次预览不含正文，旧记录不补签。 |
| 旧客户端原生绑定与摘要预览 | 本代次普通轮次有完整原生完成项时比对脱敏公开内容 | [五次独立启动与桌面预览](acceptance/1.0/CP10-1/public-receipt.txt)。合成原生数据域，旧记录不补正文基线；内部包装只核对可提取的原问题。普通续聊不经过此入口。 |
| 导入题名和搜索 | 同一 Runner 的当前窗口内搜索已加载的对话；同名按编号区分 | [两组切换、改名和筛选](acceptance/1.0/CP10-1/session-labels.txt) · [按可见状态筛选](acceptance/1.0/CP10-1/visible-status.txt)。不存标题，不从正文生成题名；退出或换项目后重新编号。查找更早的组可继续展开。 |
| 主 Agent / 兼容 API | 用户选择、项目级新对话默认、受限历史交接、文本回复 | [可选只读工具](acceptance/1.0/CP10-2/handoff-tool.txt) 限有公开节选的普通交接，逐次核对；不提供工作区访问或远端恢复。 [交接](acceptance/1.0/CP10-2/02-macos.md) · [双语权限与草稿](acceptance/1.0/CP10-2/text-capabilities.txt) · [编辑后旧确认失效](acceptance/1.0/CP10-2/draft-guard.txt)。文本 API 无原生 Plan、本地技能或 Codex 推理档位；无真实第二工具运行时。 |
| 输入框模型和推理强度 | 区分跟随线程、当前登记值和下一次手选 | [双组切换、重连和记忆](acceptance/1.0/CP10-2/composer-thread.txt) · [首发拒绝与交接失效](acceptance/1.0/CP10-2/draft-binding.txt)。模拟端与内存客户端；未激活不猜目录默认模型，未知档位不补值，手选失效可撤销。登记值不证明服务商内部路由。 |
| 编排草稿 | 未点名时显示参与偏好，明确委派或勾选候选时提示独立执行 | [中英文表单和模拟分工](acceptance/1.0/CP10-3/participation.txt)。以审阅卡和实际绑定核对最终分工。 |
| 输入区权限菜单 | 按当前连接显示 Codex 版本、可用模式和通知能力 | [握手与重连](acceptance/1.0/CP10-2/connection-capabilities.txt)。显示通知不代表能控制子任务或执行压缩。[普通原生轮默认只读，Plan 和内建审查只读](decisions/0092-native-turn-approval-scope.md)。未选草稿不预告 Codex 权限。 |
| 原生审批卡 | 只处理当前已连接轮次的请求；同轮最多接收 512 项、同时待办最多 32 项 | [长轮去重](acceptance/1.0/CP10-2/approval-binding.txt) · [同号冲突](acceptance/1.0/CP10-2/approval-wire.txt) · [实机文件和命令](acceptance/1.0/CP10-2/command-approval-ui.txt)。可核实范围的普通原生请求可允许一次；[可用动作](decisions/0090-native-approval-decision-set.md)取原生请求与当前权限交集，v1 可选字段 `availableDecisions`，保留旧 `onlyDecision` 读取。 |
| macOS 恢复与审批开发包 | 本地临时签名，0.9.0 | [620 项测试、双语窗口、真实临时双轮和包内四次启动](acceptance/1.0/CP10-8/continuity-approval-build.txt)。非正式发行。 |
| 组合输入与快捷键 | 设置搜索、模型和权限菜单、会话草稿、放大的实现图 | [macOS 窗口与键盘](acceptance/1.0/CP10-8/keyboard-build.txt)。检查组合态和键码 229 的合成事件，未覆盖系统输入法、读屏或 Windows。 |
| 大字号与窄屏 | 界面与输入字号 20px，320、768、1440px 三档 | [320px 活动入口与复验](acceptance/1.0/CP10-8/attempt-detail-build.txt) · [中文浅色、英文深色窗口](acceptance/1.0/CP10-8/large-layout-build.txt)。macOS 调试窗口核对控件边界、中心点命中、焦点和草稿；非系统辅助技术或真实设置持久化验证。 |
| 长对话回看 | 上滚时跟随正在阅读的消息，退出搜索后恢复位置 | [128 对合成消息的 macOS 组件检查](acceptance/1.0/CP10-8/transcript-build.txt)。仅当前挂载的对话；换组、重启后不恢复位置。未验证真实长任务分页。 |
| 编排总结模型 | 默认跟随主 Agent，或显式审阅同一 Codex 实例的独立总结者 | [独立总结与用量](acceptance/1.0/CP10-7/07-macos.md)。独立选择限 macOS 0.177.4、可核实数据域和本机目录；只发编号化运行事实。临时线程单独记录，不支持跨服务总结、审批或再委派。手动生成仅用本地证据。[在途关闭与两次重开](acceptance/1.0/CP10-7/assessment-close.txt)区分明确不可用与没有回执。 |
| 工具式提案实验 | 仅 macOS 0.177.4 受管临时实例，普通桌面未启用 | [一次提案、审阅后独立分析](acceptance/1.0/CP10-3/analysis-tool.txt)。手动策略、仅编排、无文件输入或写入；审批与工具回执分离。[编辑后追问的三轮专项](acceptance/1.0/CP10-3/analysis-followup.txt)首次未完整通过，[隔离复验](acceptance/1.0/CP10-3/analysis-followup-recheck.txt)三轮通过。未验持久工具和自动结果回送。 |
| Corax 编排 | 三种编排与三种主 Agent 策略、批准范围内新建根文件、步骤干预 | [策略和回执](acceptance/1.0/CP10-3/03-macos.md) · [本轮触发与取消](acceptance/1.0/CP10-3/draft-routing.txt) · [新输入实机只读九格通过](acceptance/1.0/CP10-3/policy-fidelity.txt)，[旧输入自动 / 优先自行实现复验失败](acceptance/1.0/CP10-3/policy-matrix.txt)。仅受限无文件分析可自动派发。[受审新建矩阵未通过](acceptance/1.0/CP10-3/create-matrix.txt)：6 种组合有真实候选和 Runner 新建回执，不代表原生工具写入或子任务控制。 |
| 编排上下文 | 规划轮优先保留问题和已确认摘要，参考资料按预算裁剪 | [自然语言、点名与显式入口](acceptance/1.0/CP10-3/planning-budget.txt)以模拟原生端核对发送量；[开发包临时五轮](acceptance/1.0/CP10-8/planning-budget-build.txt)覆盖单独的受审新建和校验，不表示模型实际窗口占用。 |
| 运行观察 | 上下文读数和估算、实例侧栏、工作流、按轮次查看原生活动 | [上下文](acceptance/1.0/CP10-4/04-macos.md) · [侧栏](acceptance/1.0/CP10-5/05-macos.md) · [工作流](acceptance/1.0/CP10-6/06-macos.md) · [按尝试定位](acceptance/1.0/CP10-6/attempt-navigation.txt)。原生视图限最近保留的实例与工具记录，不从事件先后推断依赖。缺少上报时不估算费用或私有状态。 |
| 单次尝试 | 分开显示派发、绑定、停止请求、错误与公开正文 | [输入版本和原生工具回执](acceptance/1.0/CP10-5/attempt-detail.txt)。视图保留本次证据号；无派发记录不推断读取，未收到绑定不推断接单。 |
| 运行归属 | 按批准修订、运行、步骤和尝试核对绑定与干预 | [冲突与回放](acceptance/1.0/CP10-5/run-ownership.txt)。异常日志保留，无法核实的实例不提供控制。桌面历史与图窗口为模拟数据，未验原生跨运行时干预。 |
| 交接未完成 | 说明草稿接收方，重选后需重新确认 | [迟到回执与草稿](acceptance/1.0/CP10-2/delivery-reconcile.txt) · [双语调试窗口与回执](acceptance/1.0/CP10-2/handoff-recipient.txt)。模拟文本服务和原生端，未验第二种真实工具运行时。 |
| 旧原生绑定增量导入 | 需主动确认，保留草稿；不参与普通续聊 | [按绑定查找、导入和续发](acceptance/1.0/CP10-1/current-history.txt)。旧路径替身验证，未核实真实专用账户。 |
| 执行结果未确认 | 侧栏、工作流、追问和[总结首屏](acceptance/1.0/CP10-7/summary-outcome.txt)标明未知，保留运行级失败 | [双语窗口与前台合成流复验](acceptance/1.0/CP10-6/unconfirmed-executor.txt)。三实例和状态各 100 次，P95 均低于 42 ms，未测真实模型延迟。 |
| 单步追加 / macOS arm64 | Codex 0.177.4，已批准的独立只读执行者，每次尝试一条澄清 | [0119](acceptance/1.0/CP10-5/worker-steering.txt) 真实固定双步骤，指定轮次受理一次，受控桌面验证重试及重连。受理不证明执行，不开放主线程、子任务、写入步骤或 API。 |
| 同模型定向重试 / macOS arm64 | Codex 0.177.4 两个临时只读执行轮次并行，指定独立执行者停止后重试 | [原生回执、工作流定位和恢复](acceptance/1.0/CP10-5/delegation-restore.txt)。旧轮已中断，新线程完成，兄弟执行未重启。真实 Runner、SQLite 及桌面投影，未测可见窗口操作、追加指令或跨运行时。 |
| 运行实例选择 | 当前窗口保留 32 组明确选择；工作流定位可往返上下文 | [侧栏与工作流回放](acceptance/1.0/CP10-5/monitor-selection.txt)。按项目、组、逻辑线程和首次事件核对，不保存控制状态。 |
| 原生压缩通知 | 同一实例与轮次内去重，仅在线且确认运行中或停止中提示等待新读数 | [模拟压缩重放](acceptance/1.0/CP10-4/compaction-replay.txt)。每份用量在进程内保留最近 64 个压缩编号，无编号仅合并相邻通知。 |
| 上下文提醒 | 最近输入占比按整数向下取整；按项目阈值标记当前列表的运行实例 | [边界与中英文窗口](acceptance/1.0/CP10-4/context-alerts.txt)。实例间不合计用量；无分母、压缩或连接失效时不提示。 |
| 模型记忆 | 按当前 Codex 线程或输入框明确选模管理，可切换查看旧候选 | [模型归属与窗口](acceptance/1.0/CP10-4/memory-target.txt)。无有效绑定且未选模时无模型范围，文本主 Agent 不通过交接读取记忆。 |
| 工作流文件校验 | 同一次派发内按文件核对输入摘要 | [模拟冲突、重试与恢复](acceptance/1.0/CP10-6/input-receipts.txt)。摘要冲突时拒绝生成完成图。旧日志无派发输入时无法补证。 |
| 工作流文件操作 | 区分内容提供者、Corax 新建、本地校验和未确认意图 | [双语窗口与合成运行记录](acceptance/1.0/CP10-6/file-receipts.txt)。可定位具体尝试，缺实例时保留记录。预期摘要不证明写入。 |
| 终态记录追问 | 预览所选修订的步骤、分次干预和产物记录，填入原对话的空草稿 | [双语窗口和证据核对](acceptance/1.0/CP10-6/workflow-followup.txt)。[窗口内自执行与显式发送](acceptance/1.0/CP10-6/followup-window.txt)使用固定原生替身，[macOS 调试窗口整套通过](acceptance/1.0/CP10-6/followup-window-recheck.txt)。[真实重试后五轮](acceptance/1.0/CP10-6/retry-followup.txt)由测试客户端模拟用户主动发送，原主线程准确返回两个证据号。未验证工具自动回送。 |
| 追问与导出对照 | 按获批清单编号，顺序不同时附终图序号；文件动作注明尝试 | [双语回填、文件和备份回放](acceptance/1.0/CP10-6/followup-provenance.txt)。未记录单独终态时不把绑定或写入意图标作中断。只核对草稿，不自动发送。 |
| 上次运行的差异 | 启动前同组最后一份终图，独立核对比较记录 | [三次运行重开与双语窗口](acceptance/1.0/CP10-6/run-comparison.txt)。合成执行凭据。前图或日志缺失时不显示“无变化”，不补算旧图。 |
| 每轮上下文来源 | 项目规则、内建审阅、确认记忆的范围、历史游标、交接指纹和委派输入版本 | [同名项目切换、撤销与回看](acceptance/1.0/CP10-4/04-macos.md)。只记录 Corax 的装配与已收到的回执。旧记录缺少范围或片段裁剪时不推断归属；未核验外部原生记忆。 |
| 运行监控设置 | 本机自动展开、结束项和原生子 Agent 显示偏好 | [筛选与实例定位](acceptance/1.0/CP10-5/05-macos.md) · [256 项显示上限](acceptance/1.0/CP10-5/instance-capacity.txt)。macOS 隔离窗口、模拟事件及存储替身验证；尚未验双端安装后重启。[前台合成流复验](acceptance/1.0/CP10-5/attempt-detail.txt)在一次窗口隐藏未起测后取得 400 个有效样本；最高 P95 47.59 ms，未验真实多模型时延。 |
| 实现图 | 有界 JS / TS 根文件解析、版本定位、意见、脱敏导出、重启后手动总结中断轮、[指定原生轮次](acceptance/1.0/CP10-7/native-report-basis.txt) | [图与报告](acceptance/1.0/CP10-7/07-macos.md) · [简单短路与异常边](acceptance/1.0/CP10-7/branch-evidence.txt)。打开源码和认可须核实原目录与文件版本；旧记录缺少目录身份时仅回看、指出遗漏和导出。静态证据与同轮受限 Node 测试回执分列，无执行版本或分支覆盖保证。 |
| 搜索与核验节点 | 已选节点被筛掉时收起操作，意见失败提示对应原版本和节点 | [支付回调三版窗口](acceptance/1.0/CP10-7/node-feedback.txt)。最近 64 条失败提示仅在本次会话面板内保留，成功意见单独持久化。 |
| 函数变量与局部流程 | 顶层标识符直接绑定的函数和箭头表达式，含隐式返回、变量初始化 | [多文件 V1/V2 的局部路径与源码行](acceptance/1.0/CP10-7/payment-paths.txt)。不跟随导入，不合并跨文件同名符号；嵌套函数体不计入外层调用。 |
| 实现图定位实例 | 同一文件的创建与校验分别定位，支持[返回原版原节点](acceptance/1.0/CP10-7/diagram-return.txt) | [双语窗口和反例](acceptance/1.0/CP10-7/artifact-attempts.txt)使用合成事实；文件动作不证明具体行曾执行。 |
| 实现图源码差异 | 同组相邻两版、同一根文件；最近四份有源码的报告只在内存中保留 | [新增、回退与冷重开](acceptance/1.0/CP10-7/source-diff.txt) · [重连、关闭与迟到回执](acceptance/1.0/CP10-7/source-close.txt)。每版最多 1024 行，最多 128 条改动、每条正文 512 字符、总计 16 KiB。不是 Git Diff。关闭会话、重启或版本淘汰后不补取旧源码。 |
| 原生报告明细 | 按所选版本核对请求模型、起止事件、工具和主实例 | [原轮定位与返回](acceptance/1.0/CP10-7/native-turn-record.txt) · [超限和列表裁剪](acceptance/1.0/CP10-7/activity-limit.txt)。模拟活动，单轮超出 32 项标记证据不全；移出 64 条活动列表的明细不能从其他轮次补齐。 |
| 实现图键盘操作 | 上下键浏览搜索结果，Enter 或空格定位，图形区方向键平移 | [macOS 调试窗口](acceptance/1.0/CP10-7/diagram-navigation.txt)：已验选词事件保护和放大、缩放、两种图之间的选中位置。系统输入法、读屏和 Windows 另验。 |
| 图反馈与历史恢复 | 缺失节点可回填原组草稿，用户显式发送；意见按版本和节点保存 | [原库重开与隔离恢复](acceptance/1.0/CP10-7/payment-original-restart.txt) · [此前同组两轮及备份回看](acceptance/1.0/CP10-7/payment-window.txt)。固定替身，三个进程分别验证修订、原库和备份；备份由测试程序恢复，不代表产品提供一键还原。 |
| 离线导出 | 时序图和流程图均可导出 SVG、Mermaid | [macOS 停服后重开](acceptance/1.0/CP10-7/offline-export.txt) · [参与者、方向和深层跳转](acceptance/1.0/CP10-7/diagram-directions.txt)。[Mermaid 11.12.2 与 librsvg 独立重开](acceptance/1.0/CP10-7/mermaid-offline.txt)：macOS 上单文件及多文件两版共 12 份导出通过，未验 Windows 或人工审图。 |
| 总结中的工作流与短路路径 | 按批准的版本、运行事实核对终态；支持简单操作数组成的混合与、或判断 | [终态和意见](acceptance/1.0/CP10-6/terminal-evidence.txt) · [复合判断与出口](acceptance/1.0/CP10-7/compound-guards.txt)。旧图原样回看，按新规则无法定位时需重新生成。不覆盖任意表达式、嵌套函数体或真实分支覆盖率。 |
| 平台 | macOS 开发验证；Windows 尚未实测 | [文件操作开发包、605 项测试与四次启动](acceptance/1.0/CP10-8/file-receipts-build.txt) · [上一包 603 项测试、四次启动与包内五轮](acceptance/1.0/CP10-8/attempt-detail-build.txt) · [返回原图开发包](acceptance/1.0/CP10-8/diagram-return-build.txt) · [实现图定位开发包](acceptance/1.0/CP10-8/artifact-attempts-build.txt) · [迟到回执开发包与四次启动](acceptance/1.0/CP10-8/delivery-reconcile-build.txt) · [真实双轮连接失败](acceptance/1.0/CP10-1/temporary-transport.txt) · [交接接收方开发包、临时签名与四次启动](acceptance/1.0/CP10-8/handoff-recipient-build.txt) · [组内同步包](acceptance/1.0/CP10-8/current-history-build.txt) · [未确认结果开发包](acceptance/1.0/CP10-8/unconfirmed-executor-build.txt) · [重试追问包](acceptance/1.0/CP10-8/retry-followup-build.txt) · [键盘定位包](acceptance/1.0/CP10-8/diagram-navigation-build.txt)及[该包真实临时五轮](acceptance/1.0/CP10-8/diagram-navigation-runtime.txt) · [窗口、包内运行与阻断项](acceptance/1.0/CP10-8/08-macos.md)。未满足双平台签名、升级、回退及卸载门禁。 |

## 0.9 历史基线

|入口|版本和模型|能力|验证边界|
|---|---|---|---|
|Codex app-server|0.177.4 / sunhub/gpt-6.3-astra|对话、只读规划、只读验收意见|包内整链实测通过|
|Codex app-server|0.177.4 / sunhub/gpt-6.2-astra|隔离 JSON 候选|包内审批后实测通过，见 [验收](acceptance/0.9/README.md)|
|Codex 目录|deepseek/deepseek-v4-pro、deepseek/deepseek-v4-flash|上游路由|本机返回 executor_failed，不能视为兼容|
|DeepSeek HTTPS|v1 / deepseek-v4-pro|候选文本、显式授权文件|模拟合约通过；真实凭据缺失，blocked|
|自定义提供方|OpenAI 兼容 `GET /models`、`POST /chat/completions`|模型发现、规划、执行、只读验收|[模拟合约与 macOS 凭据验证](acceptance/0.9/providers.md)；未验证真实第三方服务和 Windows 凭据库|
|本地校验器|1 / sha256|只读摘要|不是语言模型，不判定语义或测试通过|

只允许后端把候选写到批准的一级新文件；没有默认换模、覆盖、执行命令、删除。切换模型需提交新计划。导出报告保存在对应 workspace 的 history.sqlite 同级，保留用户资产回执。报告只含关联 ID、摘要、依赖、耗时和执行状态。通过 UI 的运行证据序号对照原文。工作区隔离目录及备份见 0.4 说明。
