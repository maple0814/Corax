# 0195 · Windows 目录选择与 Runner 启动

按 [0008](0008-workspace-selection-and-runner-restart.md)、[0129](0129-desktop-runtime-validation.md)、[0131](0131-desktop-runner-reconnect.md)、[0168](0168-open-projects-and-task-strip.md) 和 [0194](0194-unassociated-conversations.md) 修复 Windows 目录交接。

## 复现

Windows 原生选择结果经 Rust 规范化后带扩展路径前缀。Node 24.10.0 的 realpathSync 解析带此前缀的盘符目录时返回 EISDIR。开发 Runner 在就绪前退出，下一次选择收到了上一进程的非零退出码。便携版在等待就绪帧时已报告启动失败。

## 边界与验收

- 选择对象保留规范路径与打开的目录句柄，仅用经过同一目录身份核验的普通盘符或 UNC 路径启动 Runner。主项目替换前核验，附加项目、重连与无项目对话沿用同一转换。目录不可用或更换时返回 workspace_invalid。
- 旧实例的正常退出与 Windows Job 清空仍是替换条件。runner_shutdown_incomplete 表示无法确认关闭，涵盖非零退出，提示按实测语义显示。v1 通信、原生权限和历史分区规则沿用原合同。
- 核验含中文与空格的目录、同名目录替换拒绝、旧实例异常退出、A → B → A 与同窗附加项目。开发窗口和便携包分别记录。
