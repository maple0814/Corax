# 0013：只投影绑定到活动回合的执行详情

适用范围为 [CP-0.2-03A](../PLAN_0.2.md#cp-02-03a补齐命令和文件活动详情)。本机 `0.177.4` 的 `generate-ts` 核对了 `ItemStartedNotification`、`ItemCompletedNotification`、`CommandExecutionOutputDeltaNotification` 及文件操作枚举。隔离 schema 目录已删除。真实事件与窗口另验。

- v1 新增 `activity.updated`，必须具备 session/thread/turn/item；旧 `item.started`、`item.completed` 保留为无详情的历史摘要。仅提取 `commandExecution`、`fileChange` 和 `item/commandExecution/outputDelta`。`inProgress` 映射到 `running`，完成只认 `completed/failed/declined`。没有收到完成证据时，回合结束或恢复只能显示结果未知。审批、诊断和回合摘要复用已有事件，活动不会触发执行。
- 错绑、无效字段、迟到或无起点的输出不投影。命令与输出都在广播和写入前过滤。文件只接受工作区相对展示名和操作类型，外部路径隐藏，不存 diff。每回合最多 32 项，超限仅记录一次 `activity_limit`；每项最多 16 个路径、2 KiB 命令、8 KiB 输出，每回合输出最多 32 KiB。输出按完整行合并并限制增量次数，敏感前缀延后过滤；只在未收到增量时使用完成项的聚合输出。截断后不追加内容，保留关联和明确提示。
- 不新增磁盘资产、计时器和监听。结束、进程退出或关闭时释放临时缓冲。沿用 SQLite 先写后发、慢连接断开后按序补齐；诊断摘要不含命令、文件名、输出或原始 ID。客户端使用同版本 Runner，旧数据无需迁移。
