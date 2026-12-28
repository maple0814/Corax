# 0124 · 已登记备份的只读验证边界

**状态：已批准用于 1.0 persistence 验收；不开放恢复或覆盖命令。**

## 决定

Corax persistence 层提供只读的 `SqliteStore.verifyBackup(name)`，用于验证同一工作区目录内、由 Corax 创建并登记的 SQLite 备份。验证只接受 basename 形式的备份名，并核对：

- 备份和相邻 receipt 都是普通单链接文件，不能是符号链接、硬链接或路径穿越结果；
- receipt 为 `sqlite_backup`、`created`、`user_data`，workspace、locator、版本和 SHA-256 均匹配；
- 备份文件摘要与 receipt 一致；
- SQLite `integrity_check` 通过，schema migration 链和 event 边界有效；
- receipt 中记录的历史边界（若存在）与只读数据库一致。

验证返回受限的元数据：备份名、workspace ID、摘要、创建时间、schema 版本、event 数量和最大序号。它不返回路径、正文、凭据或原始事件。

## 不做的事

该方法不创建、复制、覆盖、迁移、挂载 WAL、修改 receipt、启动 `SqliteStore`、恢复会话或派发 Agent。它不替代 `migrateWorkspaceHistory`，也不把“可验证备份”解释成完整逐行历史比较。桌面恢复按钮、覆盖现有历史、导入外部 SQLite 和公开 RPC 另行决策，当前版本不启用。

## 失败边界

验证失败使用稳定错误码：`backup_not_found`、`backup_asset_invalid`、`backup_receipt_invalid`、`backup_workspace_mismatch`、`backup_digest_mismatch`、`backup_integrity_failed` 或 `backup_boundary_mismatch`。失败不产生新的文件或事件。

该决定落实 [0025](0025-workbench-boundaries.md) 中“备份必须登记、独占、非空并核对完整性、版本和事件边界”的约束；真实安装包升级、回退、Keychain、Windows 和正式发行门禁仍由 CP10-0/CP10-8 单独验收。
