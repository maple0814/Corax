# 0090 · 精确保留原生审批的可选动作

**状态：1.0 native approval correction。** 适用于 [0088](0088-native-approval-forwarding.md) 定义的原生审批；不改变工作流授权、原生 sandbox 或既有执行范围。

**日期：2026-12-26**

## 背景

Runner 会分别收到 Codex 提供的 `accept`、`decline`、`cancel` 动作，再根据 workspace、命令类型和额外权限检查收窄允许范围。现有 `onlyDecision` 只能表达“仅允许某一种否定动作”，不能表达原生仅提供 `accept + cancel` 或 `accept + decline`。解码器清除 `onlyDecision` 后，界面会把两种否定动作都开放；到期和停止处理也可能向原生提交它没有提供的动作。

这与 0088 的“只能转交原生请求列出的单次允许决定”和“不改变拒绝、取消、过期语义”冲突。

## 决策

1. `approval.requested` 和 `approval.resolved` 在可用时携带经边界解码的确切 `availableDecisions`。新 Runner 按原生请求和本地权限交集生成该集合；缺失集合的旧历史事件继续使用原有兼容解释。
2. UI 只展示并接受 `availableDecisions` 中的动作。Runner 在响应时再次验证该集合和当前会话、轮次与请求绑定。事件中的 `onlyDecision` 保留为旧读取兼容字段及单一否定动作提示，不能扩大动作集合。
3. 过期时只在集合包含 `decline` 的情况下自动提交 `decline`。否则拒绝未决原生 RPC 并记录过期，不发送未提供的决定。停止整轮前必须确认每个待答复都提供 `cancel`；否则使用已经验证的原生中断路径，不部分回答审批卡。
4. 这项更正不自动批准、不重试审批、不改变原生或工作流权限、不迁移或重写旧事件。

## 范围和不做项

- 修复解码类型、持久事件 payload 校验、卡片动作、Runner 响应、过期与停止行为。
- 增加不对称动作组合、权限收窄、旧 payload 兼容和真实回执/拒绝断言。
- 桌面 smoke 握手继续使用独立请求阶段，并分别给请求、卡片、点击回执和轮次结束报告超时位置。
- 不扩大 02-B 既有 F2、Agent 同轮测试、真实 Diff、完整负向矩阵和双平台门禁的验收结论。

## 验收条件

- 原生 `[accept, cancel]` 不提供 `decline` 按钮，原生 `[accept, decline]` 不提供 `cancel` 按钮。
- 本地工作区、命令或额外权限检查移除 `accept` 后，Runner 与 UI 都拒绝该动作。
- 到期和整轮停止只透传原生提供的动作；无可用 `decline` 时零 `decline` RPC，无全体 `cancel` 时零部分取消 RPC。
- 旧事件、错会话/轮次、重复答复、完整桌面握手和过程清理回归均通过。
- 真实失败现场保留；隔离 fixture 局部通过不能标记 02-B 完成或正式发行。
