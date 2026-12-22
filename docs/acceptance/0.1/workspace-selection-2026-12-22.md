# 工作区选择验收 · 2026-12-22

**范围**：Corax 0.1 的本地目录选择和 Runner workspace 绑定。

## 自动化结果

`npm run desktop:smoke` 已通过冷启动、三档窗口、两轮流式对话、停止、空会话重启和进程清理。该探针故意通过 `CORAX_WORKSPACE` 注入隔离空目录，不打开系统目录选择器，因此只能证明注入路径的 Runner 生命周期，不能证明原生 picker 的点击行为。

静态门禁也已通过：`choose_workspace` 使用同一个 Tauri command，在返回前 canonicalize 并验证目录；普通开发启动不再把项目根目录当作默认 workspace；选择目录后旧 Runner 先关闭，再启动带显式 `--workspace` 的新 Runner，UI 只有重新 bootstrap 后才允许发送。

## 原生 picker 手工项

| check_id | requirement | command_or_manual_steps | environment_and_version | expected_result | observed_result | evidence_path_or_hash | status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `01-WORKSPACE-PICKER` | 左侧选择目录、取消选择和切换目录 | 启动 `npm run tauri:dev -- --no-watch`，点击左侧“选择工作区”，选择两个临时目录并在第二个目录发送一轮；再取消一次选择 | macOS 开发窗口；Corax 0.1.0；本机 Codex 0.177.4 | picker 返回 canonical directory；取消不破坏旧 Runner；切换后旧 thread 被清空，新的 bootstrap/session/thread 使用第二个目录 | 当前环境的 CUA 无法发现未打包的 Tauri 开发窗口（进程存在但没有可操作的原生 AX app），未执行目录选择点击；没有把源码或 smoke 注入路径记为 picker 通过 | [决策 0008](../../decisions/0008-workspace-selection-and-runner-restart.md)、[Task 4.2](../../PLAN_0.1.md) | `not_run` |

Windows 目录选择使用同一个 `choose_workspace` command，当前版本没有 Windows 原生进程树和 Job Object 验收；Windows 发布、安装器和进程树清理仍在后续阶段范围内。
