# Corax 0.5 · 计划审阅

范围：[0016](decisions/0016-plan-admission.md) 的编排入口、只读 Planner、不可变修订和服务端审阅。普通对话只读；`/plan 任务` 生成详细计划。此阶段不调度、不写工作区、不接受旧协议单项放权。执行器归 0.6。

- CP05-1：`plan.review` 仅接受会话、修订、摘要和决定；持久化事件、读取及审批绑定校验。`plan-admission.test.ts` 拒绝所有越权路径。
- CP05-2：对话中生成、显示、拒绝、修改、确认。`plan-flow.test.ts` 通过真实 WS 和 SQLite 验证修订顺序、重复请求、错误摘要、伪造批准和历史回放；失败时没有可执行计划。
- CP05-3：打包 runtime 真实规划回合，确认审批前后目录为空；中英文、类型、构建、测试、审计与 macOS 回归。证据见 [验收索引](acceptance/0.5/README.md)。按 0015 暂缓 Windows 原生验收。
