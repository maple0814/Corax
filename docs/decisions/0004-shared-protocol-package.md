# 0004：Corax command/event 契约使用共享协议包

- **状态：Accepted**
- **日期：2026-12-21**
- **关联规范：** [SPEC.md](../spec/SPEC.md)
- **关联计划：** [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)

## 背景

Corax 0.1 的 Runner 与桌面 UI 通过 command/event 协议通信。类型原先只定义在 `apps/runner`，UI 自己维护一份结构相似但校验更浅的 `CoraxEvent`，造成两个边界各自解释同一协议。0.1 计划要求稳定版本字段、请求关联、未知输入解码和明确大小上限。

## 决策

- 共享的 command、request envelope、event、result 和 decoder 放在 `packages/protocol`；
- Runner 和 UI 都依赖该包，调用边界必须把 `unknown` 解码成协议类型；
- `apps/runner/src/protocol/envelope.ts` 只保留兼容 re-export，后续调用方迁移完成后删除；
- Provider 原始事件、Codex JSON-RPC 类型不属于公共 Corax protocol；
- protocol 只表达当前真实实现。未来新增 plan/run/memory/harness 字段时，必须更新 schema、版本兼容策略和测试，不得预先生成空类型。

## 影响

- 根 workspace 增加 `packages/*`；
- UI 和 Runner 不能各自复制一套事件类型；
- 外部 command/event 进入业务状态机前必须先做运行时校验；
- 本 ADR 不定义持久化、计划审批或多 Harness 的最终事件结构。

