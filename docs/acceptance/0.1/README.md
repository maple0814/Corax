# Corax 0.1 验收记录

**状态：进行中，尚未通过交付门禁**  
**规范基线：** [DEVELOPMENT_PLAN.md](../../DEVELOPMENT_PLAN.md)、[PLAN_0.1.md](../../PLAN_0.1.md)、[SPEC.md](../../spec/SPEC.md)

本文件是 0.1 的验收证据索引。代码实现、静态审阅和 TypeScript 构建不能替代真实 Codex/Tauri/进程清理验收。只有矩阵中全部适用项为 `pass` 才能将版本标记为已交付。

## 当前检查点

| 检查点 | 状态 | 结果 |
|---|---|---|
| `CP-0.1-00` 计划和差距基线 | `done` | 对照完整计划、0.1 计划和 SPEC 建立验收矩阵；识别请求幂等、陈旧终态、启动/中断失败状态、启动后 manifest/listener 清理路径和真实运行证据缺口。 |
| `CP-0.1-01` 生命周期问题复现 | `done` | `server.lifecycle.test.ts` 用 fake app-server 稳定重现 session 重放建出第二个 thread、迟到 terminal 清掉新 turn、start response 丢失后错误回 idle、interrupt RPC 失败后卡在请求态。`npm run test` 16 项通过（其中 4 项是缺陷刻画），`npm run typecheck:runner` 通过。 |
| `CP-0.1-02` 幂等与 turn 状态 | `done` | Runner command 使用 2048 条/10 分钟的实例内 ledger，冲突 ID 拒绝；SessionService 串行化每个 session 的命令；旧 terminal 被忽略；start 不确定态阻止重试；interrupt RPC 失败恢复 running。`npm run test` 24 项通过、`npm run typecheck` 通过。 |
| `CP-0.1-03` 启动/失败/退出清理 | `done` | Runner composition file 现为 294 行；manifest、transport、SessionService、TurnService 各有清晰所有者。fake app-server 覆盖 bind failure、process/listener manifest failure、shutdown manifest failure、Codex stop failure、active turn 崩溃和正常清理。`npm run test` 32 项通过、`npm run typecheck` 通过。 |
| `CP-0.1-04` UI reducer/事件时序 | `done` | UI 事件归并已从 `App.tsx` 抽离；补齐 6 项 reducer 测试，覆盖去重、迟到旧 turn/旧 session、事件与 command result 乱序、停止请求态和未知 payload 字段。 |
| `CP-0.1-05` 质量门禁 | `done` | 根目录提供 `lint`、`format`、`format:check`；43 项测试、TypeScript 检查、UI build、ESLint、Prettier、Rust fmt/check 和 macOS Tauri release binary build 均通过。 |
| `CP-0.1-06` Codex + macOS Tauri | `in_progress` | [真实 Codex CLI smoke](./cli-smoke-2026-12-21.md) 通过：同 thread 连续两轮、两轮增量文本校验、进程和实例清理均通过；[Tauri build/launch check](./tauri-build-2026-12-21.md) 证明 release build、Vite、Runner health 和开发退出清理通过；[UI browser smoke](./ui-browser-smoke-2026-12-21.md) 通过同 thread 两轮和停止顺序。仍需实际 Tauri GUI accessibility/window process-tree evidence。 |
| `CP-0.1-07` 发布门禁 | `not_started` | 所有适用验收项通过后才能执行。 |

## 验收矩阵

状态含义：`pass` 为有证据证明通过；`fail` 为执行并失败；`blocked` 为受环境或依赖阻塞；`not_run` 为尚未执行。缺少证据时不得填写 `pass`。

| 检查 ID | 状态 | 自动化证据 | 人工/外部证据 |
|---|---|---|---|
| `01-ENV` | `pass` | — | macOS、Node、Rust、Corax、Codex CLI/app-server 版本及生成 schema 摘要已记录；无凭据或本机路径，见 [smoke 证据](./cli-smoke-2026-12-21.md) |
| `01-PROTOCOL` | `pass` | envelope 版本/字段/长度、事件序号、未知 payload 字段和 UI event 去重测试通过 | — |
| `01-SESSION` | `pass` | requestId 同 payload replay、冲突 payload 拒绝和单 thread turn 生命周期测试通过 | 真实 app-server 同 thread 连续两轮 smoke 通过，见 [证据](./cli-smoke-2026-12-21.md) |
| `01-TURN` | `pass` | active turn gate、迟到 terminal、不确定 start 和终态/UI command result 乱序测试通过 | 真实 app-server 两轮顺序完成；UI 实际交互仍由 `01-DESKTOP` 追踪 |
| `01-INTERRUPT` | `not_run` | reducer、Runner 和共享 React UI 的中断顺序回归通过，见 [UI smoke](./ui-browser-smoke-2026-12-21.md)；原生 Tauri GUI 仍待验证 | macOS Tauri GUI 的“请求停止 → Codex 终态”顺序尚未运行 |
| `01-FAILURE` | `not_run` | fake executable 覆盖 Codex 缺失、initialize RPC 拒绝、启动前崩溃和启动后非零退出；Runner 启动清理通过 | 真实 CLI 认证失败场景未运行，也未做隔离凭据故障注入 |
| `01-CLEANUP` | `not_run` | fake child shutdown、失败保留 manifest 和真实 smoke app-server 清理通过 | GUI 退出前后进程树、listener 和 Tauri Runner 清理尚未实测 |
| `01-SECURITY` | `pass` | loopback/Origin/token、read-only 参数、凭据脱敏和协议长度测试通过；smoke 只保留脱敏摘要 | — |
| `01-DESKTOP` | `not_run` | 共享 UI browser smoke 已通过 | macOS Tauri accessibility 两轮、stream、stop、关闭进程树完整记录 |

## 已复现并关闭的生命周期问题

`CP-0.1-01` 先把下列缺陷稳定复现；`CP-0.1-02` 已完成修复并将测试转为回归断言：

- requestId replay ledger 防止 session/thread 和 turn 重复执行，并拒绝同 ID 不同 payload；
- 陈旧 terminal 不再清除当前 turn；
- app-server 已报告 `turn/started` 时，即使 start response 丢失也保留当前 turn；完全不确定时进入 `start_unknown`，阻止再次 dispatch 或关闭；
- interrupt RPC 失败恢复为 `running`，并以 `interrupt_failed` 返回；
- 每个 session 的命令通过串行队列，避免 turn.start 与 session.close 竞态。

## 仍未关闭的 0.1 缺口

- 尚无真实 Tauri GUI 两轮对话、停止请求与 Codex 终态的实际 UI 顺序、关闭窗口后的 Runner/app-server 进程树证据；
- Codex 认证失败仍未在隔离凭据环境中实测；真实认证文件不得为了验收而修改；
- Windows 原生构建和退出清理不属于当前 macOS 0.1 门禁，保留到计划中的双平台交付阶段。

Runner bind、manifest、spawn、initialize、崩溃、非零退出、request ledger 和 UI reducer 已有自动化回归断言；当前 43 项自动化测试和真实 CLI smoke 通过，但仍不代表真实 Tauri 窗口的停止次序与退出进程树已验收。详细范围和门禁见 [检查点定义](../../DEVELOPMENT_PLAN.md#21-三小时检查点和进度报告) 与 [0.1 验收要求](../../PLAN_0.1.md#task-5-01-证据和发布检查)。

## 证据存放约束

小型、脱敏、可审阅的摘要和 fixture 可以纳入 Git。原始长日志、截图、诊断包和进程转储保存在项目外；本文件或追加的逐项记录必须写明生成步骤和 SHA-256。不得保存 token、cookie、私钥、完整环境变量、认证错误原文或未脱敏用户路径。
