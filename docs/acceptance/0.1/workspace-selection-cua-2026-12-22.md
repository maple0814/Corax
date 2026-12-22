# 原生工作区选择 CUA 记录 · 2026-12-22

**Check ID**：`01-WORKSPACE-PICKER`  
**结果**：`pass`

## 环境

- macOS 27.0.1 (26A434), arm64
- Corax 0.1.0；Tauri 2.10.3
- Node.js 24.14.1；Rust 1.93.1；Codex CLI/app-server 0.177.4
- 两个空测试目录在忽略的 `src-tauri/target/corax-picker-test/first` 与 `second` 下创建，测试后移除。
- CUA 当时不能附着到 Tauri CLI 启动的裸开发可执行文件。为操作真实系统目录面板，使用项目自身 Tauri debug bundle 和临时构建配置，将窗口指向同机 Vite `http://127.0.0.1:4173/`。配置只存在于本次命令参数，仓库配置未修改。窗口中的 `choose_workspace`、Runner、Codex app-server 和 UI 都是 Corax 实际实现；picker 来自 macOS 原生 `FileDialog::pick_folder()`。

## 操作与观察

1. 在原生 picker 选择第一个空目录。Corax 左侧工作区名、路径栏和新会话标题都显示该目录；Runner 显示“已连接/就绪”，Codex 版本为 `0.177.4`，权限为“只读”。
2. 再次打开原生 picker 并按“取消”。picker 关闭后仍显示第一个目录；Runner 保持“已连接/就绪”，输入框恢复可用，没有切换到其他 workspace。
3. 在取消后的同一 workspace 发送 `Reply READY only. Do not call tools or read files.`。UI 显示同一对话中的用户消息、Codex 的 `READY` 回复和“回合完成”。
4. 打开 picker 并选择第二个空目录。切换期间旧对话计数回到 0；新 Runner bootstrap 完成后，工作区名、路径栏和新会话标题均显示第二目录，连接状态为“就绪”，权限仍为“只读”。发送同一条无工具测试消息后，UI 显示 `READY` 和“回合完成”。
5. 另一次切换回第一个目录后再次取消，第一目录仍可用；取消后发送同一测试消息也完成并返回 `READY`。此步骤补充验证取消后的旧 Runner 不只是仍连接，而且能继续处理 turn。

目录名和绝对路径不在本记录中保存；上面记录的是 UI 对实际临时目录的 canonical path 核对结果。CUA 直接观察到原生对话框、目录选中项、UI workspace/连接/权限状态以及 Codex 回合结果。未保存窗口截图或完整日志。

## 清理

- 关闭测试窗口后，Corax Runner、Corax 创建的 Codex app-server 和 `127.0.0.1:4310` listener 均不存在。
- 停止同机 Vite dev server；`127.0.0.1:4173` listener 关闭。
- 删除两个隔离临时 workspace。没有改动用户 workspace 或其他 Codex 进程。

本记录是本次原生 CUA 操作的脱敏直接观察摘要；完整操作边界和状态位于 [工作区选择验收](./workspace-selection-2026-12-22.md)。
