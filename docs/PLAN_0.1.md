# Corax 0.1 实施计划

## 1. 目标

Corax 0.1 的唯一交付目标是：在 macOS 本机通过 Tauri 桌面窗口中的对话工作台接管一个 Codex CLI 会话，完成连续两轮对话、流式显示 agent 文本、停止运行，并在进程退出时可靠清理 Corax 自己创建的子进程。Corax 的发布平台范围是 macOS 和 Windows 桌面端，移动端不属于本项目范围。

0.1 只支持一个本地 Codex app-server Harness，不引入 Claude Code、DeepSeek API worker、其他 Provider 或 Harness，也不宣称已实现最终版的 Planner/Executor 分离。最终角色分离、计划审阅和可替换执行配置仍是 Corax 产品目标；首版边界和可调整路线见 [决策 0003](./decisions/0003-first-codex-version-scope.md)。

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
- macOS 原生验收通过 `npm run tauri:dev` 执行；Tauri 窗口从项目内 Vite dev server 加载 UI，bootstrap 走固定 Origin 的 `/corax` 同源代理，WebSocket 再按 bootstrap 返回的端口直连 loopback Runner；不使用浏览器 smoke 冒充桌面证据；
- UI 依赖 Corax 自己的事件 envelope，不直接依赖 Codex 原始 JSON 或 ANSI；
- 运行临时目录位于项目专属 `.corax/dev/` 或由系统生成的、已登记的临时目录；
- Codex 工作目录由启动参数显式传入，并在 Runner 状态中记录；
- `codex exec --json` 只用于 Phase 0 smoke probe 或一次性健康检查，不作为长期会话后端。

## 5. 任务顺序

Tauri 2 开发壳、主窗口、开发启动编排及 macOS release binary 已纳入 0.1。Corax 的后续桌面发布目标是 macOS 和 Windows，不提供自包含 Runner sidecar 或系统安装器。

0.1 的所有 `requestId` 都是逻辑 command 的幂等键：客户端对同一 command 重试时复用 ID。Runner 的 replay ledger、容量上限、TTL 和冲突错误遵守 [决策 0005](./decisions/0005-runner-request-idempotency.md)。Runner 重启后不自动重放未确认命令；不可确定的 `turn/start` 或中断结果必须保留为不确定/恢复状态，不能复位为可再次执行。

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

自动化安全证据必须覆盖有效 Origin/token 连接、缺失与未登记 Origin 拒绝、错误 token 拒绝，并直接断言 Codex `thread/start` 的 `cwd`、`sandbox: "read-only"` 和 `approvalPolicy: "on-request"`。共享浏览器 UI smoke 只作辅助证据。

0.1 不交付自包含 Runner sidecar；开发桌面窗口通过项目内 Node Runner 与 Vite 启动。Codex CLI 和认证由用户现有安装提供。

### Task 4.1：对齐 OmO 桌面会话界面

**范围**：以 OmO 0.0.71 桌面应用的视觉层级为参考，独立实现项目侧栏、对话面包屑、空会话居中提问、首条消息后的底部输入区、右侧用户消息及无框回复。只使用 `apps/desktop-ui` 的会话状态。把提示词、连接详情和活动明细收进按需展开的控件；提供当前窗口内的消息查找、语言和跟随系统的明暗外观。

**不做**：不调用 OmO，不引入其代码、素材、字体、插件或配置；不增加历史库、项目切换、模型选择、附件、审批、终端和流程图。保留 Corax 品牌、单一只读 Codex 和原生系统标题栏。界面偏好只在本窗口有效。

**验收**：320 / 768 / 1440px 下输入、语言、侧栏和发送操作可达；空会话与首轮后的布局位置正确，长工作区名不挤出控件。验证查找、提示词、主题切换、中英文、输入法、停止两阶段、错误重连、活动展开、两轮流式消息、关窗和重启。执行工程质量门禁并在 `docs/acceptance/0.1/` 单独记录本轮结果。

### Task 4.2：工作区选择与目录绑定对话

**范围**：参考 OmO 的项目入口，在左侧提供 macOS/Windows 原生目录选择器。选择目录后，以该目录重新启动 Corax-owned Runner，并只允许在对应 Codex workspace 中创建 thread 和发送消息。切换目录时关闭旧 session、清空未持久化 UI 状态并使用新 Runner，不复用旧 workspace 的 thread。

**不做**：不保存最近目录、不实现项目历史和多 workspace 持久化、不读取目录内容、不把动态 cwd 做成未经验证的 Runner command、不增加 Web 或移动端目录选择器。`CORAX_WORKSPACE` 仅用于隔离原生 smoke，普通开发启动不再回退到项目根目录。

**验收**：未选择目录时发送入口禁用；选择目录后 bootstrap、session.started 和 `thread/start.cwd` 均为规范化目录；切换第二个目录后旧会话不串线；取消、非法目录和 Runner 重启失败均 fail closed；目录选择和 Runner 进程清理在 macOS/Windows 共用同一 Tauri command 路径。决策记录见 [0008](./decisions/0008-workspace-selection-and-runner-restart.md)。

### Task 4.3：独立设置页与 Codex 活动抽屉

**范围**：侧栏底部只保留带双语悬停和键盘提示的设置齿轮。设置为独立的左右分栏页面，左侧切换通用和外观，右侧修改语言、主题，并保留只读权限说明。移除聊天页语言入口和底部活动栏，改用右下角状态图标打开右侧活动抽屉。使用现有会话状态区分启动、运行、请求停止和终态，并按时间展示最近的真实活动。

**不做**：不增加持久化偏好、原始日志、命令详情、审批或新的 Runner 协议；不改变工作区和会话生命周期。

**验收**：在 320 / 768 / 1440px 桌面窗口验证入口可达、设置分栏、语言与主题切换、返回对话保留草稿和会话、活动入口不遮挡发送、右侧抽屉开关和空态。实际运行中验证活动状态跟随回合，停止请求保留忙碌标识直到收到终态，抽屉能显示最新活动；执行工程门禁并记录原生窗口结果。

### Task 4.4：对话输入区与项目上下文

**范围**：按用户提供的参考图，在空会话居中、已有消息底部使用同一个圆角输入框。左下显示只读权限及说明，右下搜索和选择本机 Codex 提供的模型及推理强度、快捷提问和发送/停止。下层显示目录和当前 Git 分支。按 [0009](./decisions/0009-desktop-composer.md) 更新 4.1 的模型入口限制和 4.2 的元数据读取范围。

**不做**：不接入其他 Agent、Provider 或模型路由，不更改全局 Codex 配置、审批或 sandbox；不提供附件、访问升级、Git 写操作或目录外元数据读取。

**验收**：三档宽度检查弹层可达、关闭、搜索、选项与发送按钮。模型与强度必须来自当前 Runner 的有界目录、纳入请求指纹并传给真实 `turn/start`；未选沿用 Codex 配置，非法选择拒绝。工作区切换不串用选项；重获焦点及手动刷新后反映分支变化。测试普通分支、无仓库、游离 HEAD、越界指针及异常文件。执行工程门禁及原生窗口验证。

### Task 5：0.1 证据和发布检查

必须为 20.2 的验收矩阵生成 `docs/acceptance/0.1/` 证据索引。每项记录采用 `check_id / requirement / command_or_manual_steps / environment_and_version / expected_result / observed_result / evidence_path_or_hash / status` 字段；状态只能是 `pass`、`fail`、`blocked` 或 `not_run`。不得把源码存在或命令未运行记为 `pass`。

必须保存以下脱敏证据：

- `codex-smoke` 的脱敏输出；
- Corax、Node、Rust、Codex CLI/app-server/schema 版本；
- 两轮连续对话输出；
- 并发 turn 拒绝或排队结果；
- stop requested 与终态的区别；
- Codex 缺失、启动/初始化失败、认证失败、崩溃和非零退出结果；
- 进程树清理前后结果；
- 未知事件字段兼容结果；
- isolated 资产 manifest 和清理验证结果；
- requestId 同 payload 重放结果、payload 冲突结果和 ledger 满载结果；
- `npm run test`、`npm run typecheck`、`npm run build`、`npm run lint`、`npm run format:check`、Rust check/build 结果。

证据不得包含 token、cookie、私钥、完整环境变量、未经脱敏的 workspace 用户路径或认证错误原文。大体积原始输出和截图保存在项目外，并在索引中注明 SHA-256；只有脱敏摘要、测试 fixture 和必要的非敏感版本信息进入 Git。

### Task 5.1：验收矩阵和关键路径

| ID             | 验收场景                | 通过条件                                                                                                |
| -------------- | ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `01-ENV`       | 工具版本                | 目标环境和 Codex/app-server/schema 版本已记录且无凭据                                                   |
| `01-PROTOCOL`  | Corax 协议边界          | 错误版本、畸形/超长消息、未知字段、event 去重都得到预期结果                                             |
| `01-SESSION`   | session 与 request 重放 | 重放相同 `session.create` 不多建 thread；冲突 payload 不调用 Codex                                      |
| `01-TURN`      | turn 关联               | 第二个 active turn 被拒；陈旧或重复终态不更改新 turn；连续两轮同 thread 完成                            |
| `01-INTERRUPT` | 停止状态                | 先 `interrupt_requested`，后在 Codex 确认终态时转为 `interrupted`；RPC 失败不伪报完成                   |
| `01-FAILURE`   | 进程和协议失败          | spawn、initialize、RPC、非零退出、崩溃均有稳定错误码且不遗留 listener/子进程                            |
| `01-CLEANUP`   | 清理                    | 清理只针对本次 instance；成功后无孤儿；失败时 manifest 和失败报告保留                                   |
| `01-SECURITY`  | 本地边界                | 有效/拒绝 Origin 与 token、loopback bind、Codex `thread/start` 只读参数及敏感信息脱敏均有直接自动化证据 |
| `01-DESKTOP`   | macOS Tauri GUI         | 同 thread 两轮、流式渲染、停止状态顺序和退出清理实际验证                                                |

每项至少包含一条机器可重复测试，或在明确标为人工场景的条目中附完整操作步骤和观察结果。fake app-server 测试不得替代 `01-DESKTOP`；CLI smoke 不得替代 UI 事件和停止状态验收。Runner 只有在 HTTP/WebSocket transport 关闭、manifest 登记的 Codex app-server 整个进程组退出并完成资产清理后才能按成功退出；Tauri 进程组回退不能单独证明 detached app-server 已清理。

## 6. 依赖关系

`CP-0.1-06` 续项按 [决策 0007](./decisions/0007-native-smoke-and-failure-contract.md) 拆分：A 核验本地桥接、脱敏和只读参数；B 仅在 debug feature 中驱动原生窗口，验证三档尺寸、中英文、两轮增量与停止；C 由窗口外复查进程组、listener、manifest、重启及强杀留证；D 核验协议版本、故障注入、错误翻译与证据索引。涉及 UI、Runner、共享协议、Tauri shell 和 scripts，不扩大 Codex 权限，不新增生产自动化接口或安装资产。未通过项保留失败记录并阻止 0.1 关闭。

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

实际开发按 [DEVELOPMENT_PLAN.md 第 21 节](./DEVELOPMENT_PLAN.md) 的三小时检查点执行。真实 Codex、macOS Tauri 或退出进程证据受当前主机状态影响时，必须保留 `blocked`/`not_run` 状态并继续补齐；不能因为已完成代码而越过 Task 5。
