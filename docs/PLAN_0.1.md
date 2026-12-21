# Corax 0.1 实施计划

## 1. 目标

Corax 0.1 的唯一交付目标是：在 macOS 本机通过 Tauri 桌面窗口中的对话工作台接管一个 Codex CLI 会话，完成连续两轮对话、流式显示 agent 文本、停止运行，并在进程退出时可靠清理 Corax 自己创建的子进程。Corax 的发布平台范围是 macOS 和 Windows 桌面端，移动端不属于本项目范围。

0.1 是 macOS 本地开发形态，包含可启动的 Tauri 桌面 GUI，但不是安装器或可分发的自包含桌面包。它只运行隔离探针和项目内的本地 Runner，不写全局配置、不安装插件、不注册启动项、不创建长期凭据，也不依赖 `oh-my-openagent`。

严格的侵入性资产和卸载约束位于 [spec/SPEC.md](./spec/SPEC.md)。0.1 必须在启动 Codex app-server 和绑定 Runner listener 前，把对应资产的 intent 写入本次实例 manifest；关闭失败时保留 manifest 并报告未完成，不得扩大清理范围。本版的验收验证针对本次运行创建的进程、listener 和临时目录。完整卸载状态机、独立卸载验证器以及卸载终态 `clean` 属于未来引入安装器或其他宿主侵入能力时的门禁，不能由 0.1 的运行退出清理替代。

## 2. 0.1 的完成定义

完成以下全部条件，才可以称为 Corax 0.1：

- 在指定测试工作区启动 Corax Runner；
- Runner 启动 `codex app-server --listen stdio://`，并使用生成或固定的协议类型通信；
- UI 可以创建一个 Codex thread；
- 用户可以连续发送两轮消息；
- agent 文本以增量事件显示，最终状态明确区分完成、失败和中断；
- 一个 thread 同时只有一个 active turn，第二个并发发送被拒绝或明确排队；
- 用户点击停止后，UI 先显示“已请求停止”，收到 Codex 终态后才显示“已停止”；
- Codex 缺失、认证失败、协议错误、非零退出和 app-server 崩溃都有可理解的错误；
- Corax 正常退出后没有遗留 Corax 自己创建的 Runner 或 app-server 孤儿进程；
- 未知 Codex 事件字段不会导致 Runner 或 UI 崩溃；
- 探针和运行日志不包含 token、cookie、私钥或完整认证环境。

## 3. 0.1 明确不做

- 自包含 Runner sidecar、安装器、自动更新和系统启动项；
- 插件安装器、IDE 插件、shell hook、PATH 修改、URL scheme 和文件关联；
- 全局配置、Keychain/Credential Manager/Secret Service 写入；
- 长期 token、证书、远程 Runner 和云端账号；
- SQLite WAL、历史搜索、跨重启恢复、多会话和断线补齐；
- 审批卡片、详细命令/文件活动面板和自动审批；
- 多用户、远程执行、移动端、其他 provider、子 agent、DAG、MCP 和模型路由；移动端不在 Corax 的发布计划内；
- 直接解析 Codex TUI 的 ANSI 文本；
- 任何 `--dangerously-bypass-approvals-and-sandbox` 或等价绕过配置。

审批和持久化分别属于后续 0.2/0.3 计划。0.1 的安全策略是使用隔离测试工作区和只读能力配置，避免在没有审批 UI 的情况下产生工作区副作用。

## 4. 固定技术边界

```text
Tauri 2 desktop shell (window + process lifecycle)
          │ Tauri WebView
React + TypeScript UI
          │ Corax command/event protocol
          ▼
Node.js + TypeScript Corax Runner
          │ stdio JSON-RPC
          ▼
Codex app-server
```

- Runner 使用 Node.js + TypeScript；Rust 仅提供 Tauri 窗口和进程生命周期壳；
- app-server 使用 stdio，不监听 TCP/WebSocket 端口；
- UI 到 Runner 的本地桥接只监听 loopback，并使用随机 session token 和严格 Origin 校验；Codex app-server 本身仅走 stdio；
- UI 依赖 Corax 自己的事件 envelope，不直接依赖 Codex 原始 JSON 或 ANSI；
- 运行临时目录位于项目专属 `.corax/dev/` 或由系统生成的、已登记的临时目录；
- Codex 工作目录由启动参数显式传入，并在 Runner 状态中记录；
- `codex exec --json` 只用于 Phase 0 smoke probe 或一次性健康检查，不作为长期会话后端。

## 5. 任务顺序

Tauri 2 开发壳、主窗口、开发启动编排及 macOS release binary 已纳入 0.1。Corax 的后续桌面发布目标是 macOS 和 Windows，不提供自包含 Runner sidecar 或系统安装器。

### Task 0：建立项目骨架和严格边界

**产物**：

- `apps/runner` 的 Node/TypeScript 项目入口；
- `apps/desktop-ui` 的最小 Tauri WebView 界面，使用 React/Vite；
- workspace 解析和测试工作区选择；
- Corax 版本常量和运行模式 `dev-isolated`；
- 项目内临时目录清理工具；
- 不执行全局写入的开发启动命令。

**门禁**：

- 不创建安装器、插件、系统服务、全局目录或持久凭据；
- 所有 Corax 创建的进程和临时文件都有本次运行的实例 ID；
- 退出时能够清理实例自己的进程树和临时目录。

### Task 1：Codex 协议探针

**产物**：

- `scripts/codex-smoke.ts`；
- Codex CLI 和 app-server schema 版本记录；
- stdio JSON-RPC framing、request/response 和 notification parser；
- `thread/start → turn/start → event stream → turn.completed` 证据；
- 非零退出、协议错误、超时和未知字段的测试输出。

**要求**：

- 探针只运行 isolated 模式；
- 运行前登记本次 process、临时目录和输出文件；
- 不读取或复制 Codex token；
- 输出经过脱敏；
- probe 结束后验证没有遗留 app-server 进程和临时 socket。

**验收**：

- 在干净测试工作区可重复运行；
- 能区分增量文本、turn 完成、turn 失败和进程异常；
- 添加未知字段后 parser 仍能完成；
- 中断探针后可以再次运行，且没有扩大清理范围。

### Task 2：Runner 进程监督

**产物**：

- app-server spawn 和退出处理；
- PID、启动时间、可执行文件路径、父子关系和实例 ID 记录；
- requestId、threadId、turnId、itemId 关联；
- 单 active turn gate；
- interrupt、超时、异常退出和最后一刻进程清理。

**验收**：

- Codex 不存在时不会留下半启动 Runner；
- app-server 崩溃后 Runner 返回明确错误；
- 同一个 thread 的并发 turn 被拒绝或排队；
- Runner 只终止自己创建且 identity 匹配的进程；
- 同名的用户 Codex/Node 进程不会被影响。

### Task 3：Corax command/event 协议

**最小 command**：

```text
session.create
turn.send
turn.interrupt
session.status
session.close
```

**最小 event**：

```text
session.started
turn.started
message.delta
turn.completed
turn.failed
turn.interrupt_requested
turn.interrupted
runner.error
runner.exited
```

每个事件至少包含 `eventId`、`seq`、`sessionId`、可选 `threadId`/`turnId`/`itemId`、时间和版本化 payload。前端必须按 ID 去重，不能只依赖网络到达顺序。

### Task 4：桌面对话 UI

**产物**：

- 消息列表；
- 输入框和发送按钮；
- 停止按钮；
- Tauri 2 macOS 窗口壳和开发态启动编排；
- 连接、Runner、Codex 和 turn 状态；
- 当前工作目录和 Codex 版本；
- 增量文本渲染；
- 错误状态和重新启动入口。

**验收场景**：

1. 用 `npm run tauri:dev` 启动 Corax 桌面窗口，创建 thread；
2. 发送第一条消息，看到增量回复和完成状态；
3. 发送第二条消息，仍在同一 thread 中；
4. 运行中点击停止，先看到请求状态，再看到 Codex 终态；
5. 关闭 Corax，确认 Runner 和 app-server 都退出；
6. 重新启动后可以创建新会话，但不假装恢复未持久化的旧 turn。

0.1 不交付自包含 Runner sidecar；开发桌面窗口通过项目内 Node Runner 与 Vite 启动。Codex CLI 和认证由用户现有安装提供。

### Task 5：0.1 证据和发布检查

必须保存以下本地证据：

- `codex-smoke` 的脱敏输出；
- CLI/schema 版本；
- 两轮连续对话输出；
- 并发 turn 拒绝或排队结果；
- stop requested 与终态的区别；
- Codex 缺失、认证失败、崩溃和非零退出结果；
- 进程树清理前后结果；
- 未知事件字段兼容结果；
- isolated 资产 manifest 和清理验证结果。

证据不得包含 token、cookie、私钥、完整环境变量或未脱敏的认证信息。

## 6. 依赖关系

```text
Task 0
  ↓
Task 1 ───────┐
  ↓           │
Task 2        │
  ↓           │
Task 3        │
  ↓           │
Task 4        │
  └───────────┴→ Task 5
```

Task 1 未通过前，不开始 Task 4。Task 0 的严格边界门禁未通过前，不运行任何侵入性探针或安装器。Task 5 未通过前，不把结果称为 Corax 0.1。

## 7. 0.1 风险处理

- app-server schema 改变：记录版本，未知字段忽略并记录 warning，不让 UI 崩溃；
- app-server 退出：先记录退出原因，再确认进程树已清理；
- turn 中断不确定：保持 `interrupt_requested`，不标记 `interrupted`，直到收到终态或明确报告超时；
- 用户取消 Corax：停止接受新 command，按实例 ID 清理自己的进程和临时文件；
- 清理失败：保留 manifest 和失败报告，状态为 `PARTIAL`/`BLOCKED`，不删除未知资源；
- 工作区路径异常：拒绝启动，不自动猜测或切换到其他目录；
- Codex 认证失败：显示认证错误，不能读取、复制或清除 Codex 凭据。

## 8. 0.1 之后的入口

只有 Corax 0.1 的证据全部通过后，才进入：

- 0.2：工具活动和审批卡片；
- 0.3：SQLite 事件、历史和恢复；
- 0.4：Tauri 桌面交付；
- 0.5：Plan 审阅、本地 DAG 和流程图；
- 后续桌面版本：Windows 支持、更多 provider 和远程 Runner。移动端不在发布计划内。
