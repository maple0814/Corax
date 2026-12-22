# Corax 0.1 验收记录

**状态：Corax 0.1 适用门禁全部通过；Windows 发布和完整卸载仍属于后续阶段**
**规范基线：** [DEVELOPMENT_PLAN.md](../../DEVELOPMENT_PLAN.md)、[PLAN_0.1.md](../../PLAN_0.1.md)、[SPEC.md](../../spec/SPEC.md)

本文件是 0.1 的验收证据索引。代码实现、静态审阅和 TypeScript 构建不能替代真实 Codex/Tauri/进程清理验收。只有矩阵中全部适用项为 `pass` 才能将版本标记为已交付。

## 当前检查点

| 检查点                          | 状态          | 结果                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CP-0.1-00` 计划和差距基线      | `done`        | 对照完整计划、0.1 计划和 SPEC 建立验收矩阵；识别请求幂等、陈旧终态、启动/中断失败状态、启动后 manifest/listener 清理路径和真实运行证据缺口。                                                                                                                                                                                                                                               |
| `CP-0.1-01` 生命周期问题复现    | `done`        | `server.lifecycle.test.ts` 用 fake app-server 稳定重现 session 重放建出第二个 thread、迟到 terminal 清掉新 turn、start response 丢失后错误回 idle、interrupt RPC 失败后卡在请求态。`npm run test` 16 项通过（其中 4 项是缺陷刻画），`npm run typecheck:runner` 通过。                                                                                                                      |
| `CP-0.1-02` 幂等与 turn 状态    | `done`        | Runner command 使用 2048 条/10 分钟的实例内 ledger，冲突 ID 拒绝；SessionService 串行化每个 session 的命令；旧 terminal 被忽略；start 不确定态阻止重试；interrupt RPC 失败恢复 running。`npm run test` 24 项通过、`npm run typecheck` 通过。                                                                                                                                               |
| `CP-0.1-03` 启动/失败/退出清理  | `done`        | Runner composition file 现为 294 行；manifest、transport、SessionService、TurnService 各有清晰所有者。fake app-server 覆盖 bind failure、process/listener manifest failure、shutdown manifest failure、Codex stop failure、active turn 崩溃和正常清理。`npm run test` 32 项通过、`npm run typecheck` 通过。                                                                                |
| `CP-0.1-04` UI reducer/事件时序 | `done`        | UI 事件归并已从 `App.tsx` 抽离；补齐 6 项 reducer 测试，覆盖去重、迟到旧 turn/旧 session、事件与 command result 乱序、停止请求态和未知 payload 字段。                                                                                                                                                                                                                                      |
| `CP-0.1-05` 质量门禁            | `done`        | 根目录提供 `lint`、`format`、`format:check`；65 项测试、TypeScript 检查、UI build、ESLint、Prettier、Rust fmt/check 和 macOS Tauri release binary build 均通过。                                                                                                                                                                                                                           |
| `CP-0.1-06` Codex + macOS Tauri | `done`        | [自动化与真实 Codex 验收](./checks-2026-12-22.md)、[原生窗口验收](./desktop-2026-12-22.md) 和[工作区选择验收](./workspace-selection-2026-12-22.md)覆盖对话、设置、活动、原生目录选择、取消、切换、发送和清理。 |
| `CP-0.1-07` 发布门禁            | `done`        | 所有适用于 0.1 的检查均为 `pass`。Windows 发布、安装器、完整卸载和后续编排能力未纳入本版范围。 |

## 验收矩阵

状态含义：`pass` 为有证据证明通过；`fail` 为执行并失败；`blocked` 为受环境或依赖阻塞；`not_run` 为尚未执行。缺少证据时不得填写 `pass`。

| 检查 ID        | 状态      | 自动化证据                                                                                                                                            | 人工/外部证据                                                                                                                             |
| -------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `01-ENV`       | `pass`    | —                                                                                                                                                     | macOS、Node、Rust、Corax、Codex CLI/app-server 版本及生成 schema 摘要已记录；无凭据或本机路径，见 [smoke 证据](./cli-smoke-2026-12-21.md) |
| `01-PROTOCOL`  | `pass`    | envelope 版本/字段/长度、事件序号、未知 payload 字段和 UI event 去重测试通过                                                                          | —                                                                                                                                         |
| `01-SESSION`   | `pass`    | requestId 同 payload replay、冲突 payload 拒绝和单 thread turn 生命周期测试通过                                                                       | 真实 app-server 同 thread 连续两轮 smoke 通过，见 [证据](./cli-smoke-2026-12-21.md)                                                       |
| `01-TURN`      | `pass`    | active turn gate、迟到 terminal、不确定 start 和终态/UI command result 乱序测试通过                                                                   | 真实 app-server 两轮顺序完成；UI 实际交互仍由 `01-DESKTOP` 追踪                                                                           |
| `01-INTERRUPT` | `pass` | Runner、reducer、共享 UI 和真实原生窗口均验证了停止请求只发送一次，且 `turn.interrupt_requested.seq < turn.interrupted.seq`；见 [检查](./checks-2026-12-22.md) 和 [窗口](./desktop-2026-12-22.md) | — |
| `01-FAILURE`   | `pass` | fake executable、Codex adapter、Runner process 和 i18n 测试覆盖缺失 executable、initialize 超时/拒绝、认证失败、畸形协议、初始化前/后退出；错误码稳定且脱敏 | 隔离 fixture 注入，不读取或修改用户凭据；见 [检查](./checks-2026-12-22.md) |
| `01-CLEANUP`   | `pass` | 正常 shutdown、EOF、重复信号、后代进程、篡改 manifest 和失败留证测试通过；原生窗口两次退出均核对 PID/PGID、listener、manifest、端口和实例目录 | 本次窗口运行两次均 `gone=true, portsClosed=true, removed=true`；见 [窗口](./desktop-2026-12-22.md) |
| `01-SECURITY`  | `pass` | loopback、精确 Origin/token、query token 拒绝、协议版本/长度、只读 `thread/start` 参数、同号 provider request 拒绝和脱敏测试通过 | — |
| `01-DESKTOP`   | `pass` | 原生 Tauri smoke 覆盖中文默认、英语切换、三档尺寸、空态居中、窄屏侧栏、长名称、IME、搜索高亮、提示词、设置分栏、只读权限、Codex 模型入口、主题、活动抽屉、就绪重连、同一 session/thread 两轮增量、停止和冷启动重启 | 真实窗口记录见 [原生窗口验收](./desktop-2026-12-22.md) |
| `01-COMPOSER-CONTEXT` | `pass` | 协议、模型解码、Git 元数据边界和桌面窗口输入框断言通过 | 真实 `model/list` 返回 27 个有界 Codex 选项；本仓库当前分支为 `main`；空 smoke 工作区显示无分支 | [原生窗口](./desktop-2026-12-22.md) |
| `01-SETTINGS-ACTIVITY` | `pass` | 设置页左右结构、语言/主题、只读权限提示、右下活动入口与抽屉开关均在真实 Tauri smoke 中通过 | cold/restart 两次窗口通过 | [原生窗口](./desktop-2026-12-22.md) |
| `01-WORKSPACE-PICKER` | `pass` | 原生目录选择、取消后继续发送、切换目录和第二目录发送 | [工作区选择验收](./workspace-selection-2026-12-22.md) |

## 已复现并关闭的生命周期问题

`CP-0.1-01` 先把下列缺陷稳定复现；`CP-0.1-02` 已完成修复并将测试转为回归断言：

- requestId replay ledger 防止 session/thread 和 turn 重复执行，并拒绝同 ID 不同 payload；
- 陈旧 terminal 不再清除当前 turn；
- app-server 已报告 `turn/started` 时，即使 start response 丢失也保留当前 turn；完全不确定时进入 `start_unknown`，阻止再次 dispatch 或关闭；
- interrupt RPC 失败恢复为 `running`，并以 `interrupt_failed` 返回；
- 每个 session 的命令通过串行队列，避免 turn.start 与 session.close 竞态。

## 本版明确不交付的范围

- Windows 原生构建、安装器、升级、Job Object 进程树清理和 Windows 发布验收属于 0.4；0.1 的真实桌面门禁限于 macOS 开发窗口。
- 完整卸载器、独立卸载验证器、未知资产 reconciliation 和卸载终态 `clean` 不由本次运行清理替代，保留到后续安装器和卸载阶段。
- PlanRevision、ApprovalGate、DAG 分工、顶级 Planner/Executor 分离、MemoryStore、WorkflowGraph 流程图以及 Claude/Grok/DeepSeek 等其他 Harness 不属于 0.1。
- 0.1 不提供自包含 Runner sidecar、独立 Web 产品或移动端客户端。

## 续项记录

| Check ID      | Requirement                                                  | Command or manual steps                                                                                 | Environment and version                                          | Expected result                                                                                              | Observed result                                           | Evidence path or hash                                                                                         | Status    |
| ------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------- |
| `01-SECURITY` | 验证 loopback、Origin、token、read-only 和脱敏边界 | `npm run test`，读取 fake executable 实际 stdin；核对日志与证据 | macOS arm64；CLI `codex 0.177.4`；Node `v24.14.1`；Rust `1.93.1` | 有效 Origin/token 连接成功；缺失/未登记 Origin、错误 token 被拒；Codex 请求固定 read-only；秘密不进 URL/日志 | 正反向桥接、参数和脱敏测试全部通过 | [检查](./checks-2026-12-22.md) | `pass` |
| `01-CLEANUP` | 验证真实 Tauri 窗口退出后本次进程树、listener、manifest 状态 | `npm run desktop:smoke`；记录关闭前后本次 PID/PGID、loopback listener 和 instance manifest | macOS 27.0.1 arm64；Codex `0.177.4` | Runner、Codex app-server 进程组和 listener 消失；成功路径 instance 清理；失败路径保留 manifest 和脱敏诊断 | 两次窗口运行均退出码 0，`gone=true`、`portsClosed=true`、`removed=true` | [原生窗口](./desktop-2026-12-22.md) | `pass` |
| `01-DESKTOP` | 验证 Corax 原生 Tauri 窗口对话与工作台交互 | `npm run desktop:smoke`；验证三档尺寸、窄屏导航、搜索/提示词/主题/活动、IME、两轮消息和停止 | macOS 27.0.1 arm64；Codex `0.177.4` | 同一 thread 两轮增量回复；设置与导航可用；停止先出现请求态，再出现 Codex terminal 后的 interrupted 态 | 冷启动和重启窗口均通过；三档宽度、空态居中、中英文、长名称、IME、查找高亮、提示词、主题、活动、就绪重连、流式文本及停止均通过 | [原生窗口](./desktop-2026-12-22.md) | `pass` |
| `01-WORKSPACE-PICKER` | 验证原生选择、取消和切换 | 真实 macOS Tauri debug 窗口；选择两个隔离目录、取消一次、在取消后的旧 workspace 发送，再切换并在新 workspace 发送 | macOS 27.0.1 arm64；Corax `0.1.0`；Codex `0.177.4`；Node `v24.14.1` | picker 返回 canonical directory；取消后原 Runner 可继续发送；切换清空旧对话，新 workspace 可创建并完成新 thread | 两个目录均在 UI 以 canonical path 显示；取消后第一目录仍为“就绪”并完成 `READY`；切换后旧对话计数归零，第二目录完成 `READY`；只读状态保持 | [原生 picker CUA 记录](./workspace-selection-cua-2026-12-22.md) | `pass` |

Runner bind、manifest、spawn、initialize、模型目录、Git 分支边界、崩溃、非零退出、request ledger、UI reducer 和原生窗口均有回归证据；当前 71 项自动化测试和真实 Codex/Tauri smoke 通过。详细范围和门禁见 [检查点定义](../../DEVELOPMENT_PLAN.md#21-三小时检查点和进度报告) 与 [0.1 验收要求](../../PLAN_0.1.md#task-5-01-证据和发布检查)。

## 证据存放约束

小型、脱敏、可审阅的摘要和 fixture 可以纳入 Git。原始长日志、截图、诊断包和进程转储保存在项目外；本文件或追加的逐项记录必须写明生成步骤和 SHA-256。不得保存 token、cookie、私钥、完整环境变量、认证错误原文或未脱敏用户路径。
