# 0028 · 本地续聊重启时的原生进程边界

2026-12-25，CP10-0/1 的恢复补强。沿用 SPEC 和工程规范中的归属核验、结果未知时拒绝派发及资产保留要求，适用于 0027 的本地续聊和旧兼容入口。

## 范围与边界

Runner PID 消失只能证明 Runner 已退出。将历史中的在途状态恢复成 interrupted 之前，还须确认该 Runner 已记录的原生 PID 和 Unix 进程组均已消失。只有 ESRCH 作为消失证据，EPERM 或无法验证时保持拒绝。此检查只发送信号 0，不终止其他进程。

启动原生适配器前，将 runner_process 的原生阶段记为 spawning。取得 spawn 身份时，立即持久化 PID 和进程组，再等待握手。spawning 意图没有后续身份且 Runner 已退出时，保留结果未知。正常关闭和启动回滚须先停止原生进程，确认停止后才把 Runner 记录标为 exited。未确认清理时保留 running 记录和资产清单。

边界错误沿用内部 persistence 错误体系。旧 Runner 存活返回 persistence_runner_already_active。原生 PID 或组仍存在返回 persistence_native_process_active。记录损坏、spawn 身份缺失或不可验证分别返回 persistence_runner_identity_unknown、persistence_native_process_unknown 或 persistence_runner_identity_unverifiable。拒绝时不改写旧状态、绑定、回执或恢复事件。原生进程消失后可以重新打开，不自动重发旧消息。

workspace 路径迁移在复制前使用相同检查，避免旧 Runner 死亡但旧原生执行仍存活时发布历史副本。无需更改协议版本或 SQLite schema。

## 明确不做

不按 PID 猜测归属并清理旧进程，不自动放行未知 spawn，不继承旧审批，不重试未知模型请求，不扩大原生写权限。不把替身的存活行为当作真实 Codex 收到 EOF 后的行为。旧版已标记 exited 的记录缺少当时的停止证明，本次无法追补该历史事实。

## 验收

合成进程验证 Runner 已死而原生 PID 仍活着时拒绝恢复，组长结束而组成员仍活着时仍拒绝，停止后重试只恢复一次。损坏身份和未完成 spawn 保持拒绝。检查回滚不留下恢复事件或新 owner。通过真实 Runner、WebSocket、stdio 和 SQLite 的独立进程测试，证明本地续聊跨实例保持逻辑组、只在新消息时创建临时载体，原生 list/read/resume 零调用，旧 messageId 不重复派发。

真实模型异常退出、Windows Job 继承与进程树、双平台发行另验。恢复无法核实时，当前实现拒绝启动该 workspace 的 Runner，保留数据和现场以供核对。

特别是 spawning 意图尚未记录 PID 时，后续即使看不到进程，也缺少证明其归属和停止的依据，当前不自动解除该意图。底层 recoverInterrupted 仍用于隔离数据副本的事件投影恢复，不能作为生产启动入口，生产启动统一经过 claimRunnerProcess。

按 [0033](0033-native-restart-probe.md) 补充了[真实原生残留门禁证据](../acceptance/1.0/CP10-0/native-restart-real.txt)。受控暂停真实 Codex 后使其 Runner 崩溃，新 Runner 在候选 Agent 启动前拒绝，旧原生进程退出后重开成功。全过程无模型请求。进行中的真实模型异常恢复、自然 EOF、仅成员残留及 Windows 仍须各自验收。
