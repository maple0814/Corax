# 决策 0011：Corax 0.3 使用 Runner-owned SQLite WAL

**状态：** Accepted for the 0.3 persistence slice

## 背景

Corax 0.3 需要在 Runner 内保存会话、事件、审批、进程和快照，并在断线或冷启动后恢复可验证的历史。UI 不能直接读取数据库，且当前项目没有 SQLite ORM 或 native addon。引入一个新的 native dependency 会扩大 macOS/Windows 构建和卸载边界。

## 决策

Runner 使用 Node.js `node:sqlite` 的 `DatabaseSync` 作为本地 SQLite adapter，数据库位于项目级 Corax data 目录下按 canonical workspace identity 分区：

```text
.corax/data/workspace-<sha256-prefix>/history.sqlite
```

adapter 负责：

- `PRAGMA foreign_keys = ON` 和 `PRAGMA journal_mode = WAL`；
- 有版本的 `schema_migrations`，migration 失败时回滚并 fail closed；
- `workspace`、`conversation`、`thread`、`turn`、`event`、`approval`、`runner_process`、`snapshot` 表；
- 事件先写入再广播，`event_id` 幂等，`seq` 在 Runner stream 内单调；
- 数据库连接关闭前执行 WAL checkpoint；
- SQLite 文件、`-wal`、`-shm` 在 `.corax/data/<workspace-id>/asset-manifest.json` 中作为 `user_data` 资产记录，权限限制为目录 `0700`、文件 `0600`；默认卸载保留，用户显式删除数据时再处理。
- 临时 Runner manifest 在创建数据库前登记持久化 intent；正常退出清理临时 instance 时，data directory 的 ownership receipt 继续保留，避免把用户会话数据变成无主资产。

开发环境使用 Node `^22.18.0 || >=24.0.0`，覆盖 `node:sqlite`、回滚所需的 `DatabaseSync.isTransaction` 和工具链要求。启动时模块加载、migration、WAL 初始化和恢复任一失败，都不得继续接受会修改状态的 command。受监管的 Runner 启动参数仅抑制 `ExperimentalWarning`，保留其他 warning listener；数据库 adapter 的诊断仍通过稳定错误码返回。

审批发送前，必须在 `approval` 表中用 session、thread、turn、item 和 approval ID 原子地将 `requested` 改为 `sending`。重启发现前者时记 `expired`，后者记 `unknown`；不自动补发决定。已脱敏的对话与事件是持久历史，Context 只额外记录来源及预算审计。流式输出的未完成词和疑似凭据在内存中按 item 暂存，达到上限只发截断标记，异常退出可能丢失尚未确认的尾部。

## 不采用的方案

- 不直接让 UI 读取 SQLite 文件；
- 不把事件写入工作区或 instance 临时目录；
- 不引入 `better-sqlite3`、`sqlite3`、ORM 或自带 native binary；
- 不用现有的 manifest JSON 代替会话事实记录；manifest 只负责资源归属和清理证据；
- 不在 0.3 自动恢复未确认的 turn、approval 或副作用。

## 约束和后续门禁

此决策只覆盖 0.3 的本地历史基础设施，不关闭 0.2 的发布门禁。macOS 五分钟审批过期和窗口重连已有[开发态证据](../acceptance/0.3/README.md)。Windows 原生构建/清理及两平台安装、升级配置仍缺验证，0.2 和 0.3 均不能标记为发布通过。后续版本如需自包含 Node sidecar 或替换 SQLite runtime，必须补充迁移、备份、卸载和平台兼容决策。
