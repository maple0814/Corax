# 0047 · 原生子轮的根与直接父轮

2026-12-25，CP10-4/5。补充 [0025 的委派观测归属](0025-workbench-boundaries.md#委派观测归属04-ab05-ac)。受影响的是 Runner 已启用的 Codex 0.177.4 通知观察器。

## 范围与依据

同一临时线程可连续承载不同用户轮次。在第二轮开始后，第一轮的子线程和子轮可能才首次被观察器看到，仅凭同一父线程、工作目录和未见过的子轮号不能推翻通知中明确的旧归属。嵌套任务还有另一个边界：子线程登记后、首轮开始前，直接父线程可能已进入下一轮。

固定版本的 [Thread](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/schema/typescript/v2/Thread.ts) 给出 `parentThreadId`；[SubAgentSource](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/schema/typescript/SubAgentSource.ts) 的 `thread_spawn.parent_thread_id` 是另一处父线程身份。[Turn](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/schema/typescript/v2/Turn.ts) 的 `rootTurnId` 指向最初一轮，可能为 null。[TurnStartParams](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/schema/typescript/v2/TurnStartParams.ts) 的 `parentTurnId` 是入参，不能假定通知也提供。Corax 启动主轮和独立候选时没有传入外部根。

## 决定

1. `thread/started` 的显式来源必须是与父线程一致的子任务来源。只登记关联，不据此发出运行实例。保留兼容既有精简通知的父线程、工作区和活动归属检查。
2. `turn/started` 与 `turn/completed` 若给出非空值（非 null、非缺省）的 `turn.rootTurnId`，必须是有效原生键，且等于所绑定的主轮或委派尝试的原生轮。非法值或冲突直接忽略，不占用子轮去重键、不结束活动实例。没有该字段或为 null 时沿用原校验，不能借此证明未携带根标识的迟到首报属于哪一轮。
3. 每个子线程登记时固定直接父轮。父轮结束后撤销尚未运行的子线程关联，已运行的子轮可接收原轮用量和终态，但不能借父线程下一轮自行重绑。再次登记需重新通过相同边界。沿用持久事件和父子定位规则，无新增对外错误码。
4. 主轮、独立委派和总结者各自作为根，显式根必须等于该原生轮自身。`turn/start` 回执在登记模型和轮次前核对，冲突沿用 `codex_protocol_error`，不自动重试。通知在缓存压缩帧、收取规划结果、结算审批、写入观测或候选答案之前核对；冲突通知不改变状态。子轮仍以绑定的最初一轮为准，不能改用子轮自身。该规则不增加新的上游字段要求。

## 不做项与验收

不从时间、文本、模型或线程编号推测归属，不跟随外部历史，不引入新权限、请求、持久字段或子任务调度。普通重开遵循 [0027](0027-corax-conversation-and-model-selection.md)，新临时载体不沿用旧载体的通知。测试覆盖同载体连续两轮、换载体、错误根首次到达、非法来源、迟到终态、嵌套父轮复用、合法子轮复用、委派重试与原组 SQLite 回放。协议核对和通知注入不证明真实 Codex 会按该次序投递；完整实机 F3 另验。

补充验收：挂起启动回执时注入冲突首报；等待审批时注入冲突终态后仍可拒绝；压缩 ACK 前后、委派回执前后的错误帧不抢占正确结果；错误 RPC 不改变模型或绑定执行实例；独立总结者拒绝外部根并接收自己的读数。
