# 0003：首个可交付版本以单一 Codex Harness 为基准

- **状态：Accepted for first delivery; revisitable before orchestration milestone**
- **日期：2026-12-21**
- **关联规范：** [SPEC.md](../spec/SPEC.md)
- **关联计划：** [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)、[PLAN_0.1.md](../PLAN_0.1.md)

## 背景

Corax 的最终产品是单 Agent 入口的编排系统：顶级模型负责编排，指定执行配置完成实现。用户决定第一版以一个 Codex 为基准，后续再扩展 Claude Code 等 Agent。当前开发计划分阶段引入 Plan/ApprovalGate、ExecutionProfile、DAG、Memory 和更多 Harness；如果现在定义为多 Harness 产品，会扩大首版范围并迫使协议依赖未验证的供应商差异。

## 决策

1. 首个可交付版本只支持一个本地 Codex app-server Harness；不承诺 Claude Code、Grok CLI、DeepSeek API worker 或其他外部执行后端。
2. 首版沿用 `PLAN_0.1.md` 的开发态 Codex 对话纵切和只读 sandbox。它是最终编排产品的基线，不宣称已交付 PlanRevision、用户批准后 dispatch、DAG、Memory 或完整 WorkflowGraph。
3. 代码可以保留窄的 provider-neutral 边界，但不得在第二个真实 Harness 接入前建立空泛、过度通用的 API。
4. 用户提出的“顶级模型只编排、其他模型实现”是后续核心产品约束。首版继续以 Codex 作为唯一实际 Agent/Harness；OrchestrationProfile 与 ExecutionProfile 的拆分在编排里程碑实施时再定型。
5. 后续增加 Claude Code、DeepSeek 或其他 provider/harness 必须单独更新版本计划、能力和安全映射、测试矩阵、协议迁移及清理规范。

## 备选方案

- **首版同时接入独立 Planner API 和 Codex executor。** 这更早体现最终角色分离，但增加 provider auth、两个模型运行时、计划上下文和成本/失败语义。此方案保留为后续版本可选择的迁移方向，不阻塞 Codex-only 纵切。
- **现在抽象完整多 Harness runtime。** 当前没有第二个真实 adapter 可验证，容易错误假设不同 CLI 的能力等价，因此不采纳。

## 影响

- 0.1 不提供模型/Agent 选择器，不暴露“已支持多个执行模型”；
- 所有 Codex 原始 JSON-RPC 细节限制在 Codex adapter；
- 只读 sandbox 是 0.1 固定约束；
- 最终产品目标仍然要求顶级编排模型、可替换执行 profile、计划审阅和真实流程图；
- 如果用户决定首个完整发行就必须分离 Planner 与 Executor，可以在 0.5 之前把第一项备选方案升级为首版范围，保留现有 Codex adapter 并新增 OrchestrationProfile。

## 待后续协商的问题

| 问题 | 当前工作假设 | 再决策时间 | 影响面 |
|---|---|---|---|
| 首版是否要独立于 Codex CLI 的 Planner 模型 | 暂不要求；首个纵切只提供 Codex | 计划审阅功能定型前 | Provider auth、成本、OrchestrationProfile、UI 设置 |
| Codex 是否在最终产品中既可做 Planner 又可做 Executor | profile 角色分开，但可绑定同一 Codex harness | 0.5/0.6 adapter 合同前 | 能力声明、Context 隔离、会话模型 |
| 非 Codex API executor 是否允许无 CLI harness | 预计允许，但需单独验证安全能力 | 第一个 API worker 版本前 | adapter、环境隔离、审批和事件证据 |

