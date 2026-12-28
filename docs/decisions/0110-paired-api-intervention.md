# 0110 · 同组 API 执行者定向重试与断线回放

2026-12-26 · CP10-3/4/5/6/8。延续 [0102](0102-desktop-delegation.md)、[0104](0104-paired-api-executors.md)、[0105](0105-paired-desktop-restart.md) 与 [0106](0106-api-attempt-receipts.md)。

**范围和契约。** 在同一 Corax 对话、同一已批准不可变修订中，以两个不同连接的 API 执行者并行运行两个只读步骤。用户只能从实例详情点击“停止后重试”发出 `attempt.retry`；重试必须绑定当前 session、run、revision、hash、step 和原 attempt，并受该步骤剩余 retryPolicy 限制。定向重试只替换目标执行者，兄弟步骤不能重新派发。断开桌面 WebSocket 后，Runner 继续保存事实；重连仅回放缺失事件，不自动重试或重新发送。

**受控走查。** 新增显式 `--paired-intervention`，仅在全新受管项目使用离线 API 适配器。规划模型为 api1 的固定夹具，两个执行者使用不同连接的同名 worker。guard 第一次 API 请求绑定独立 callId 后等待 UI 的重试；notify 保持在途。用户定向重试后 guard 使用新的 callId 和 attempt 2，notify 只完成一次。适配器不执行工具、不联网、不写工作区；响应与用量均为固定回执。测试只观察 UI 发出的实际 `attempt.retry`、事件和回放，不合成命令或拦截业务动作。

**边界。** 不把 `attempt.stop` 当作可恢复暂停；停止后的 attempt 不再重试。未知远端 API 回执不能被推断为未接收，离线夹具仅证明 Corax 本地首次调用尚未写入。首次尝试无 `intent`、`created` 或文件产物，第二次仍只读。无审批卡、无原生线程、无额外计划、无额外对话组；该夹具使用 manual report，因此只核对完成的 WorkflowGraph，不把缺少总结当作执行事实。本走查不替代真实服务、真实工具运行时、完整 F3、Windows 或正式发行验收。

**验收。** 核对一个会话、一个主轮、两个执行实例、三个 API callId（guard-1、notify-1、guard-2），guard 的事实序列为 dispatch/bound/stopping/retry/dispatch/bound/succeeded，notify 为 dispatch/bound/succeeded；notify 的 callId、回执和用量只出现一次。断线前后各一次重连回放，缺失事件按 session 序号逐条一致；无 `attempt.stop`、`run.cancel`、`turn.interrupt`、重复 `run.start` 或额外 `turn.send`。工作流图和总结关联第二次 guard 成功事实，退出后 SQLite 只保留一组和该次运行。
