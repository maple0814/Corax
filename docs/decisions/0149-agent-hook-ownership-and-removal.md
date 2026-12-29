# 0149 · Agent Hook 的受控安装与卸载

- **状态：** User-approved policy; per-adapter implementation pending
- **日期：** 2026-12-29
- **关联：** [SPEC.md](../spec/SPEC.md)、[0136](0136-global-corax-root-and-uninstall.md)、[0141](0141-codex-history-visible-local-carriers.md)、[CP10-8](../acceptance/1.0/README.md)

## 背景

用户明确允许 Corax 在 Codex 或其它 Agent 上安装实现需求所必需的 hook，并要求 Corax 卸载时及时清除。

T3 Code 的 Codex 主聊天通过 app-server `thread/start` 创建线程并设置 `threadSource: "user"`；这个创建调用没有显式设置 `ephemeral`，也没有依赖 hooks 把对话补写进 Codex 历史。其 Codex adapter 会消费 `hook/completed` 通知，但没有据此向 Codex 配置注册 hook。T3 的 Claude adapter 则通过每次 SDK query options 注入 `SubagentStart`、`Stop` 回调，没有写入用户 Claude 配置；Claude skill 自带的 hooks 另由 Claude 运行时管理，T3 负责跟踪其进程生命周期。一次性文本生成路径会关闭 hooks。参考 [T3 CodexAdapter](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/server/src/orchestration-v2/Adapters/CodexAdapter.ts#L6652)、[T3 ClaudeAdapter](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapter.ts#L3268) 和 [T3 CodexTextGeneration](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/server/src/textGeneration/CodexTextGeneration.ts#L360)。

所以 Codex 主聊天列入原生 History 的当前合同仍为 Corax 经 app-server 创建 `ephemeral: false`、`threadSource: "user"` 的持久主线程。Hook 许可不能替换此合同，也不能让普通 Corax `resume` 依赖原生 History。当前 Corax 只承诺 Codex app-server Harness；其它 Agent 尚无版本化 hook 适配器合同。

## 决定

1. Agent hook 分为三类，adapter 必须声明具体类型，不能混为一个安装开关：①受支持 API 注入的 session/turn-local callback，只在绑定的 Agent 进程和会话内有效，随 query/session 结束解绑；②Agent 运行时报告的 native hook 事实，Corax 只解码和呈现，不写配置；③需要改写 Agent 共享配置或持久安装 hook 文件的 host-config hook。所有类别都必须按固定 Agent/runtime 版本定义事件与输入/输出合同；未核实版本或仅凭同名配置推测的 hook 禁止使用。当前 Codex 对话历史路径不需要安装 hook。
2. Session/turn-local callback 只能由适配器在已经启用对应产品能力后注入，并须限制到明确的 session/turn、记下来源和生命周期回执；session 关闭、Runner 停止或卸载时必须随受管进程释放。Native hook 事实只在固定协议合同及对应能力允许时消费。Host-config hook 默认关闭；启用前须向用户列出 Agent/version、安装范围、hook 事件、准确配置位置、外部行为和卸载方法，取得针对该 Agent 的明确启用后才可写配置。选择 workspace/Provider、启动 Agent 或打开 Corax 不等于安装授权。
3. Hook 的来源字段和事件回执只能证明 hook 实际返回的类型化事实。Hook 内容是不可信外部输入，不得授权 sandbox、原生审批、Corax 计划修订或工作区副作用，不得通过正文推断用户决定或 Agent/子 Agent 生命周期。
4. Host-config hook 每次外部写入前都要记录 intent 和 ownership receipt，至少包含 Agent/runtime 身份与版本、hook ID/版本、Corax 安装资产的规范路径和摘要、共享配置准确路径、精确配置项、安装前后摘要、用户作用域和清理策略。资产写入 `~/.corax` 中有独立清单身份的受管目录；共享 Agent 配置仍属 shared/external，不得把整个配置文件标记为 Corax-owned。Session/turn-local callback 不修改共享配置，不建立持久 hook 文件，但必须将 adapter/version/session/turn/hook ID 和卸载/解绑状态纳入可审计运行回执。当前 [0136](0136-global-corax-root-and-uninstall.md) 的全局 root manifest 和卸载器尚无逐 hook 资产/配置增量支持；在相应 schema、迁移、清理执行器和独立验证器完成前，禁止任何 host-config hook 写入。
5. 安装只做有界、可重复的结构化增量。不得覆盖未知配置或重写不相关内容；写入后重新读取并核对准确 hook 项、路径、权限和摘要。安装中断时只撤销仍能按 receipt 证明属于本次 Corax 的增量。身份、内容或归属不一致则保留现场并报告 `PARTIAL`/`BLOCKED`，不得猜测或扩大清理范围。
6. 卸载先停止相关受管 Agent 工作并验证 callback/session 已解绑；host-config hook 再核对运行态与配置引用 → 删除可证明属于 Corax 的精确注册项 → 验证注册项已不存在 → 确认无存活 hook → 最后删除不再被引用且路径、身份、摘要匹配的 Corax hook 文件。重试必须幂等。Hook 清理不能删除 Agent 本身、用户其它配置、凭据、原生线程或用户独立进程。
7. 用户在安装后改动共享配置时，卸载只能移除仍与 receipt 精确匹配的 Corax 配置项，并保留其余用户变更。如果无法安全区分或 hook 仍被引用，必须保留被引用的文件、报告确切残留和重试要求，最终状态不得为 `clean`。这满足不误删资产的优先级，不能为追求无残留而删除用户改动。
8. 每个 Agent hook adapter 单独声明能力和测试矩阵。第二个真实 Harness 的完整运行时支持、审批、停止、重启恢复、hook 崩溃和卸载均需独立实测；hook 的存在不算作第二种真实运行时支持证据。

本决策只收窄 [0148](0148-engineering-standards-1.0.md) 中“不安装 hook”的不做项：可为后续固定版本 Agent adapter 按本决策增加受控安装/撤销。0148 的其它 1.0 边界与证据门禁保持不变；Codex History 的具体路径继续由 [0141](0141-codex-history-visible-local-carriers.md) 约束。

## 范围与明确不做

- 本决策允许 future/per-adapter 的 session-local callback 与受控 host-config hook，并规定两者的授权、运行生命周期、归属、共享配置变更、升级和卸载边界；native hook event consumer 仍需其 Agent 版本合同。
- 本决策不安装通用 Hook，不直接向当前 Codex 配置注入 hook，不改变 Codex app-server 的持久载体策略，也不承诺当前版本支持 Claude Code 或其它 Agent。
- 为某个新 Agent 实现 hook 前，必须有独立版本/阶段计划、版本锁定的事件合同、能力声明、资产 schema/migration、安装和卸载实现及验收证据。

## 验收

- Session-local callback 只注册在准确的 Agent query/session，正常结束、停止、崩溃、替换进程和卸载后都不可继续触发，且不修改共享 Agent 配置。
- 已存在用户配置且包含未知字段、其它 hooks 或格式差异时，启用 Corax host-config hook 只追加精确的 Corax 项，不丢字段或重排不相关数据。
- 安装前崩溃、配置写后未回执、hook 文件摘要不符、Agent 版本变化、重复安装和重复卸载都有幂等或 fail-closed 结果。
- 未修改配置的卸载删除 Corax 注册及无人引用的 Corax hook 文件，并保留其它配置、Agent、凭据、线程和用户数据。
- 安装后用户修改无关配置时仍能只删除匹配的 Corax 项；用户改写/移除 Corax 项或另有引用时保留现场并报告 `PARTIAL`，不能误删用户资产。
- macOS 和 Windows 各自实测 hook 进程、文件权限、配置范围、卸载清理、冷重启与重试；静态检查和 fake Agent 不能替代平台门禁。
