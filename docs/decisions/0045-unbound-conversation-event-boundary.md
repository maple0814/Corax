# 0045 · 未绑定对话的事件边界

2026-12-25，CP10-5 05-C。补充会话选择、Runner 重启和事件回放的归属约束。

## 决定

Desktop conversation reducer 在没有 `sessionId` 时，不得被普通 Runner 事件绑定。只有处于首轮发送创建中（`turnStatus=starting`）或创建结果未知时的 `session.started` 可以建立会话绑定；空闲状态下的 unsolicited `session.started` 也必须拒绝。其余事件必须等待 `session.create` 或 `session.open` 的结果先提供目标会话。即使创建请求处于未知状态，也不能用普通事件猜测会话归属。

已关闭并退休的 session 仍由 `retiredSessionIds` 拒绝。事件被拒绝时不推进 `lastSequence`、不记录 `seenEventIds`、不创建消息、活动、实例或工作流投影。这样可以避免共享 Runner 流在窗口切换、重连或启动阶段将另一组对话的首条事件写入当前空状态。

## 不做项

不改变已绑定会话的 session/thread 过滤，不改变迟到 `session.started` 解决不确定创建的兼容行为，不持久化 Desktop 监控选择，也不把普通事件当作会话发现协议。

## 验收

向空闲状态注入其他 session 的 `session.started` 或 `message.created`，状态保持空且序号不前进；首轮创建中或不确定创建收到匹配回执后正常绑定；关闭后退休 session 的事件继续被拒绝。验证使用 Desktop reducer 和回放测试，不能替代多窗口实机走查。
