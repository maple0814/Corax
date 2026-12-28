# 0039 · 存储信息与运行缓存设置

- **状态：** Accepted for 0.9
- **日期：** 2026-12-25
- **关联规范：** [SPEC.md](../spec/SPEC.md)
- **关联计划：** [PLAN_1.1-workbench-ui.md](../PLAN_1.1-workbench-ui.md)

## 背景

用户需要在桌面设置中查看 Corax 的本地存储位置，并能清理可重建缓存。Corax 当前没有独立的磁盘缓存目录。工作区历史、Memory、Provider 配置、扩展注册表、备份和资产回执都属于需要保留和校验的用户数据或资产，不能由普通的「清除缓存」动作删除。

## 决策

1. 设置新增设备级「存储」页面。页面通过版本化 Runner 命令读取当前工作区的真实存储位置、文件大小和可用状态。UI 不自行拼接工作区 hash，也不直接读取 SQLite 或文件系统。
2. 页面展示历史库、Memory、Provider 配置和扩展注册表的位置。路径由 Runner 根据已绑定 workspace 和实际数据库路径生成，响应不包含凭据内容、token 或文件内容。
3. 「清除缓存」只清除 Runner 内可重建的运行时缓存。当前范围包括模型目录缓存和实现图的内存来源缓存。它不删除文件，不修改 History、Memory、Provider、Extensions、备份、日志、workspace 或 Codex 外部数据。
4. 清理命令必须是显式枚举的 `runtime_cache` scope，不能接收任意路径、glob 或 `all`。Runner 在 ready 状态下执行，使用请求幂等 ledger，返回清理结果。没有磁盘缓存时显示「没有可清除的磁盘缓存」。
5. 存储页面属于设备级设置，不跟随项目设置 scope 切换。无 Runner 连接时显示已知的偏好存储说明和不可用状态，不猜测历史路径。

## 不做

- 不删除历史 SQLite、WAL、SHM、Memory、Provider、Extensions、备份、日志、诊断包或 workspace 内容。
- 不清理 `CODEX_HOME`、系统 cache、`TMPDIR`、Tauri app-local runtime 目录或任何未登记的外部资产。
- 不增加新的磁盘缓存目录，不改变卸载策略，不提供「删除所有本地数据」快捷操作。

## 验收

- 中英文存储页面能显示当前 workspace 的历史库、Memory、Provider 和 Extensions 路径及字节数。
- 路径来自 Runner 响应，UI 不直接访问 SQLite，不根据 basename 猜测路径。
- 清理 `runtime_cache` 后模型目录和实现图来源缓存可重新生成，历史事件、Memory、Provider、备份和 workspace 文件的 hash 与计数不变。
- Runner 未连接、Codex 已退出、请求重复和清理失败时显示稳定状态，不显示原始文件系统错误。
- 320、768、1440px、中文和英文设置页通过 UI 回归，Runner 类型检查、协议测试和完整质量门禁通过。
