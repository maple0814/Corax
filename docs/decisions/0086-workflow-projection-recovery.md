# 0086 · 持久化工作流恢复与桌面投影一致性

**状态：Accepted for 1.0 development slice**
**日期：2026-12-26**
**关联计划：** [PLAN_1.0.md](../PLAN_1.0.md)、[1.0 验收计划](../acceptance/1.0/README.md) 的 CP10-6 06-C

## 目标

验证一个已批准的工作流在 SQLite 冷重开后，仍能沿同一条事实链恢复为相同的 `WorkflowGraph`，再由 Desktop 的 `projectFlow` 和 `Workflow` 组件投影为同一组可访问节点、依赖链接、状态与证据编号。验证同时覆盖持久化边界对缺序、重复事件、错归属和范围/hash 冲突的拒绝或不完整结果。

## 范围

- 使用现有 `SqliteStore`、批准的 `PlanRevision`、有序 `run.fact` 和 `recoverInterrupted()`，分别覆盖原库重复冷重开、恢复后备份以及恢复前备份生成 workflow graph 的路径。
- 从冷重开的数据库事件读取 `PlanView`、`RunFact[]` 与 `WorkflowGraph`，调用 Desktop `projectFlow`。
- 使用静态 React 渲染检查 `Workflow` 的 `section.workflow`、节点 ID、依赖链接、状态、模型和证据编号。
- 保留独立备份副本，在两个独立连接中重复恢复，比较 graph、facts 和可访问标记。

## 明确不做

- 不添加协议字段、表结构、业务状态机、权限、调度或图数据格式。
- 不调用真实模型、原生 Agent、第二 Harness 或外部服务。
- 不把自动化测试通过写成完整的 06-C、F2、双平台或 1.0 发布通过。
- 不让 UI 根据临时网络事件生成事实，也不让测试通过磁盘源码推断运行结果。

## 验收条件

1. 完整终态运行冷重开两次后，`store.workflow()`、持久化 `workflow.graph`、facts、备份恢复后的 graph 和 `projectFlow(...).final` 深比较一致，第二次恢复不新增事实或 workflow 事件。
2. `Workflow` 的可访问节点使用稳定的 `${runId}-${stepId}` ID，所有依赖边链接到已渲染节点，节点状态、模型、harness 和 evidence 与 graph 一致。
3. 普通事件序号缺口和 event ID 冲突在追加阶段拒绝。run fact index 缺口、重复 index、错 hash、错误 revision/step 或文件范围不能生成完整 graph，恢复事件为 `workflow.unavailable` 或 UI phase 为 `incomplete`。
4. 两次独立恢复不新增业务事实、workflow 事件或执行请求。

本记录只关闭仓内自动化子项。真实多运行时、真实 F2、Windows、安装升级卸载和正式签名发行继续按验收矩阵单独取证。
