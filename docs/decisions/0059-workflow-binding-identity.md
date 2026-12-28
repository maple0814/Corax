# 0059 · 工作流的一次调用只能归属一次尝试

2026-12-26 · 06-C、07-B，延续 [0024](0024-native-agent-workbench.md) 和 [0053](0053-report-followup-and-receipts.md)。

同一运行的 `bound` 以原生线程与轮次的组合，或 API 的 `callId` 标识。重试不能清除先前的绑定记录，兄弟步骤也不能复用。桌面已有此检查，将它移至 Runner 构图、回放和桌面投影共用的 `consistentAttempts`。单条事件仍由 `isRunFact` 解码。重复绑定沿用 `workflow.unavailable / graph_inconsistent`，拒绝报告导出，不能凭重复回执认定实现成功。

不改 v1 格式、历史事件、旧版省略绑定的规则、实际派发、审批和重试策略；不在不同运行之间推定冲突。验证真实 SQLite 恢复、重复恢复与导出、同线程新轮次、不同线程同轮号、API 新旧调用和桌面证据展示。测试使用受控日志，不产生真实文件任务或模型请求。
