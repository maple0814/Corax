# 0148 · 1.0 工程规范与证据门禁

- **状态：** Accepted
- **日期：** 2026-12-28
- **范围：** Corax 工程规范、1.0 原生 Agent 工作台、协议/History/事件投影和发行验收
- **关联：** [ENGINEERING_STANDARDS.md](../ENGINEERING_STANDARDS.md)、[0024](0024-native-agent-workbench.md)、[0025](0025-workbench-boundaries.md)、[0146](0146-native-chat-flow-and-transcript-pages.md)、[SPEC.md](../spec/SPEC.md)、[1.0 验收矩阵](../acceptance/1.0/README.md)

## 背景

现有工程规范 0.4 主要覆盖 0.1/0.2 的目录、协议、权限、进程和基础质量门禁。1.0 增加了 Corax 产品对话与原生载体绑定、可选编排、原生 Agent 观察、三类用户决策卡、Corax History 正文分页和跨平台发行证据。若不把这些约束写入工程规范，代码容易把原生历史当作 Corax resume，把 Agent 文本当作运行事实，或者把合成测试当作真实 Provider/发行验收。

## 决定

1. 将 [ENGINEERING_STANDARDS.md](../ENGINEERING_STANDARDS.md) 升级为 0.5。0.x 的安全、资源和目录约束继续有效，新增的 1.0 条款是同一规范中的强制边界。
2. Corax 产品对话、原生 Agent、原生权限和 Corax 编排保持独立。用户选择当前主 Agent；编排是可选策略。Corax 发起的工作区副作用必须在 dispatch 前绑定不可变修订、批准范围、工作区、执行身份、能力和版本，并重新核验；被拒绝的编排步骤不得改走原生路径。Provider、模型目录、主 Agent 和编排策略属于 Corax 应用级配置，不随 workspace 切换而替换。
3. Corax conversation ID 是续聊和 workspace 隔离主键；native carrier 以 provider instance、generation、native ID 和保存方式绑定。主 carrier 创建显式传 `threadSource: "user"` 并要求持久载体。普通打开、冷续聊和正文分页只读 Corax History，不调用原生 History RPC，也不修改 Codex 配置或安装 hook。
4. Agent 侧栏和流程图只能消费已解码的类型化事实。原生 child 必须有经过核验的父子来源、thread/turn 身份和生命周期状态；公开进度只接受明确标注为 commentary 的内容，最终结果只接受类型化公开 Agent message。缺失来源或字段显示 unknown/未报告，禁止从 Agent 文本、工具输出、网络到达顺序或模型总结推断。
5. 运行中的工具、文件活动和公开 commentary 可以进入主对话投影；回合完成、失败或中断后，主对话只保留用户输入和最终公开答复。原始事件必须保留，终态投影不得重新展示工作过程。`user_input`、`approval.*` 和 Plan/Revision review 使用独立状态、卡片、命令和回执，不能跨类响应。
6. 正文旧消息使用 Corax 专用的有界分页游标。游标绑定 workspace、conversation 和 thread，消息按稳定 ID 合并并保持可见消息锚点。不得复用 workspace 会话列表 cursor，不得用 `session.replay(lastSeq)` 模拟向旧方向分页，不得在普通 resume 调用原生 History；无效、跨组、损坏或无进展游标必须明确失败。
7. Context、History 和 Memory 继续使用不同的数据模型和生命周期。进入 Context 的内容必须带 source、scope、provenance 和 trust level；Memory 写入必须经过来源、验证、脱敏和可撤销策略；History 是事实记录，不能被总结或 Memory 替代。
8. 质量证据必须区分 `pass`、`fail`、`blocked`、`not_run` 和 `not_in_scope`。协议替身、合成回放、静态检查和开发态 UI 只能证明对应的本地合同，不能替代固定 Provider 的真实运行、真实 Tauri 窗口、至少两种真实运行时或 macOS/Windows 发行验收。每次复验新增证据，保留失败摘要、可复现命令和 SHA-256，不覆盖历史失败记录。

## 范围与明确不做

- 包含：工程规范 0.5、1.0 工作台边界、Corax History 规则、类型化 Agent 事实、三类决策卡隔离、Context/History/Memory 生命周期和证据状态。
- 不包含：修改 Codex 内部实现、安装 hook、开放未经固定版本实测的 Provider 能力、把 T3 代码或运行时引入 Corax、或用文档证据代替真实发行验收。

## 验收

- `ENGINEERING_STANDARDS.md` 版本号、优先级、1.0 条款和本决策互相链接，且不削弱 SPEC 的资产与 fail-closed 规则。
- 受影响的协议、Runner、UI、History、Agent 观察、资源清理和安装生命周期变更，均能在当前版本计划和验收矩阵找到范围、不做项、命令、平台、夹具、预期/实际结果和证据状态。
- 未实际执行的 CP10 门禁保持 `not_run` 或 `blocked`，不能因为类型检查、构建或合成测试通过而声明正式发行。
