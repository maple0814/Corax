# 0022 · 桌面工作台与系统标题栏

0.9 桌面 UI。遵循 [0008](0008-workspace-selection-and-runner-restart.md) 与 [0009](0009-desktop-composer.md)，只参考桌面产品的可见布局与交互。项目树展示当前工作区的真实会话，目录切换沿用原生选择与 Runner 重启。右侧面板展示 Corax 的活动、上下文及执行证据，不嵌入外部宿主。模型、权限和分支不产生新的授权。设置导航、分栏宽度和收起状态仅在当前窗口生效。

macOS 主窗口采用系统叠加标题栏，保留系统交通灯，标题栏空白可拖动。只为 macOS 的 `main` 窗口增加 `core:window:allow-start-dragging`，不授予文件、命令或窗口创建权限。Windows 保留原生窗口框架。无新增持久资产或安装项；局部事件监听在组件卸载时释放。回归验证原生窗口宽度、工具栏、抽屉与退出清理。

原生目录选择与 Runner 引导只接受 `main` 主窗口及当前构建的本地根页面。macOS WebView 的 `tauri://localhost` 允许省略根斜杠；同页锚点不改变来源。拒绝其他页面、查询参数、端口、主机或窗口，沿用 `workspace_selection_unavailable`。验收覆盖根地址变体、拒绝边界及实际系统目录选择器。
