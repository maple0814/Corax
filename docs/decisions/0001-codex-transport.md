# 0001：Corax 0.1 的 Codex 传输边界

## 状态

已验证，适用于 Corax 0.1。

## 决策

Corax Runner 通过子进程启动 `codex app-server --listen stdio://`，使用逐行 JSON-RPC 消息与 app-server 通信。Corax 不把 Codex TUI 的 ANSI 输出作为协议，也不在 0.1 中暴露 app-server TCP/WebSocket 监听器。

`codex exec --json` 保留为一次性 smoke probe 和健康检查路径，不作为连续会话的后端。

## 已验证环境

- Codex CLI：`0.177.4`；
- Node.js：`v24.14.1`；
- Corax：`0.1.0`；
- 传输：stdio；
- 工作目录：显式传入测试工作区；
- 会话：`thread/start` 使用 `ephemeral: true`，避免探针创建长期 Codex 会话。

## 最小握手

```text
initialize
initialized
thread/start
turn/start
notifications until turn/completed
```

`initialize` 的 `clientInfo` 必须包含 Corax 名称和版本。`thread/start` 使用显式 `cwd`，探针使用 `ephemeral: true`。`turn/start` 发送 `UserInput[]`，文本输入形如：

```json
{"type":"text","text":"..."}
```

## 已观察事件

本机 smoke 观察到以下通知类型：

```text
thread/started
thread/status/changed
turn/started
item/started
item/agentMessage/delta
item/completed
thread/tokenUsage/updated
account/rateLimits/updated
turn/completed
```

还观察到 Codex 侧的 MCP startup、hook 和 remote-control 通知。Corax Runner 必须忽略未知通知并保留可诊断的类型记录，不能把 provider-specific notification 直接暴露成 UI 的稳定协议。

## 进程与隔离约束

- `spawn` 使用参数数组和 `shell: false`；
- stdin、stdout、stderr 独立管道；
- smoke 使用 `dev-isolated` 模式、项目内唯一 instance 目录和资产 manifest；
- 进程在 spawn 之前先登记 planned asset，spawn 后补写 PID、启动时间和 identity；
- 退出时先终止自己创建的 app-server 进程树，再删除该 instance 的临时目录；
- 不按进程名清理外部 Codex/Node 进程；
- 不打印、复制或清除 Codex 认证信息；
- smoke 完成后没有遗留本次实例的 `.corax` 临时目录。

## 尚未锁定

以下内容留给后续任务，不能从本记录推断：

- approval request 的完整 payload 和响应方法；
- `turn/interrupt` 后每一种终态的完整映射；
- app-server schema 的跨版本兼容范围；
- 多 thread 并行和历史恢复；
- Corax UI 与 Runner 的最终通信实现。
