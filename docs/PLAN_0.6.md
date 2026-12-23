# 0.6 · 经审阅的执行

范围：审批后明确启动，Runner 按依赖调度。CP06-1：冻结 profile、目录设备和 inode、批准摘要，校验并发、取消、超时和重试（execution.test.ts）。CP06-2：全新只读 Codex thread 和 DeepSeek HTTPS 模型返回候选文本，独立本地文件校验器返回 SHA-256；Runner 独占新建，先记录 intent 后回读；每次派发都重新准入。CP06-3：恢复、会话历史和双语控件，包内实际生成 greeting.txt 并验证，演练重复启动。见 [证据](acceptance/0.6/README.md)。

不支持命令、覆盖、删除、创建目录或自动重放。重启中的运行标记中断，再执行必须重新规划。无凭据时禁用外部 API，模拟服务不算真实供应商验证。发布边界遵循 0015。
