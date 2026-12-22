# 工作区选择验收 · 2026-12-22

**范围**：Corax 0.1 的本地目录选择和 Runner workspace 绑定。

## 自动化结果

`npm run desktop:smoke` 已通过冷启动、三档窗口、两轮流式对话、停止、空会话重启和进程清理。该探针故意通过 `CORAX_WORKSPACE` 注入隔离空目录，不打开系统目录选择器，因此只能证明注入路径的 Runner 生命周期，不能证明原生 picker 的点击行为。

静态门禁也已通过：`choose_workspace` 使用同一个 Tauri command，在返回前 canonicalize 并验证目录；普通开发启动不再把项目根目录当作默认 workspace；选择目录后旧 Runner 先关闭，再启动带显式 `--workspace` 的新 Runner，UI 只有重新 bootstrap 后才允许发送。

## 原生 picker 手工项

| check_id | requirement | command_or_manual_steps | environment_and_version | expected_result | observed_result | evidence_path_or_hash | status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `01-WORKSPACE-PICKER` | 左侧选择目录、取消选择和切换目录 | 用真实 macOS Tauri debug 窗口打开原生 picker，选择两个隔离临时目录、取消一次；取消后和切换后分别发送一轮 | macOS 27.0.1 arm64；Corax `0.1.0`；本机 Codex `0.177.4` | picker 返回 canonical directory；取消不破坏旧 Runner；切换后旧对话清空，新的 bootstrap/session/thread 使用第二个目录 | 两个 canonical workspace 均显示在 UI；取消后第一目录仍连接且能完成 `READY`；切换后旧对话计数归零，第二目录连接且能完成 `READY`；只读状态始终保持 | [原生 picker CUA 记录](./workspace-selection-cua-2026-12-22.md) | `pass` |

Windows 目录选择使用同一个 `choose_workspace` command，当前版本没有 Windows 原生进程树和 Job Object 验收；Windows 发布、安装器和进程树清理仍在后续阶段范围内。

真实原生窗口操作和运行后清理记录见[工作区选择 CUA 记录](./workspace-selection-cua-2026-12-22.md)。
