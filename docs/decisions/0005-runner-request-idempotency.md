# 0005：Runner command requestId 的幂等语义

- **状态：Accepted for 0.1; revisitable with durable storage**
- **日期：2026-12-21**
- **关联规范：** [SPEC.md](../spec/SPEC.md)
- **关联计划：** [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)、[PLAN_0.1.md](../PLAN_0.1.md)

## 背景

桌面客户端在超时后可能不知道 Runner 是否已执行命令。若用新 ID 重试 `session.create` 或 `turn.send`，Runner 可能创建重复 thread 或重复 turn。0.1 尚无持久化存储，因此无法跨 Runner 重启提供持久幂等记录，但必须在同一 Runner 实例的重连和请求重试期间阻止重复副作用。

## 决策

1. `requestId` 标识一个逻辑 command。传输层重试必须复用原 ID；新的用户意图必须生成新 ID。
2. Runner 对 request ID、command kind 和规范化 payload 计算 fingerprint，并维护实例内 replay ledger。
3. 同 ID、同 fingerprint 的并发请求共享同一次执行；完成后在 ledger 有效期内返回相同 result，不重复发布由 command 本身产生的事件或副作用。
4. 同 ID、不同 fingerprint 返回 `request_id_conflict`，不执行任何业务逻辑。
5. 成功和失败的最终 result 均保留 10 分钟，最多保留 2048 条。到上限且尚无条目过期时，新 command 返回 `request_ledger_full`；不得提前淘汰有效条目来腾空间。
6. ledger 只存协议字段和 bounded result，不存 token、完整环境或未脱敏的原始 stderr。它不跨 Runner 进程重启；进程重启后，UI 不自动重放结果不明的命令。
7. TTL 过期后原 ID 不再受幂等保证。UI 的自动重试必须短于 TTL，且只能对同一逻辑请求复用 ID。

## 备选方案

- **每次重试都创建新 requestId。** 简单，但无法避免 session/turn 重复副作用，拒绝。
- **0.1 写入持久幂等表。** 跨进程保证更强，但会提前引入持久化/恢复语义；延期到 0.3 决定是否把 replay ledger 纳入 SQLite。
- **到上限时淘汰最旧结果。** 可能在仍可重试窗口内重复执行副作用，拒绝。

## 影响

- 协议错误码新增 `request_id_conflict` 和 `request_ledger_full`。
- Runner command dispatch 必须统一经过 idempotency boundary，不能在 WebSocket handler 内先执行再缓存。
- fake app-server 测试必须证明 thread/turn 调用次数只增加一次，重放 result 字段一致，冲突请求没有业务调用。
- 0.3 持久化阶段必须重新审查重启后的 requestId 存储、保留期、数据库迁移和恢复语义。

## 复核条件

若实测命令速率、超时窗口或 payload/result 规模使 10 分钟/2048 条不能满足约束，必须先更新此决策、调整上限并补充容量测试，再修改实现。
