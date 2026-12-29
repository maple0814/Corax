# 0141 · Corax 原生载体出现在 Codex 会话历史

状态：按用户要求采用，用于 1.0 CP10-1。Corax 本地 History 仍是 Corax 对话组和 resume 的唯一事实来源。

## 背景

Corax 使用 workspace 下的本地 History 保存逻辑对话。为避免把 Corax resume 交给原生 Agent，当前本地 Codex 载体以 `ephemeral: true` 创建，因此不会落盘，也无法在 Codex 会话历史中找到。

T3 Code 当前主 Codex 对话走 app-server `thread/start`，指定 `threadSource: "user"`，并未设置 `ephemeral`；它没有通过安装 hooks 或改写 Codex `config.toml` 把对话补写进原生历史。T3 的一次性 `codex exec --ephemeral` 文本生成路径则关闭 hooks，与主聊天持久化路径无关。Codex app-server 协议定义 `ephemeral` 控制线程是否物化到磁盘，`threadSource` 是来源分类。

参考：

- [Codex app-server `thread/start` 协议](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/thread.rs)
- [Codex `ThreadSource` 类型](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/thread_data.rs)
- [T3 Code Codex app-server 路径](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/server/src/orchestration-v2/Adapters/CodexAdapter.ts#L10289)
- [T3 Code 一次性 exec 的 hook 禁用参数](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/server/src/textGeneration/CodexTextGeneration.ts#L371)

## 决定

1. Corax 为选中的 Codex Agent 创建本地执行载体时，通过受支持的 app-server `thread/start` 请求 `ephemeral: false` 和 `threadSource: "user"`，保留已核实的 workspace、`read-only` sandbox 与 `on-request` approval policy。只有确认 Codex 返回非 ephemeral、工作目录正确且是独立主线程后，Runner 才提交 binding 并派发回合。
2. `threadSource: "user"` 用于把线程分类为用户发起的主会话；持久落盘由 `ephemeral: false` 决定。两者都不能代替 workspace、实例、权限和回执核验。
3. 在本决策的 Codex 对话历史路径中，Corax 不读取、恢复、重命名、直接写入或删除 Codex 的历史索引，不写 Codex `config.toml`，不注册 hook 或宿主插件。Corax 的创建线程是经公开 app-server 接口新建的用户历史记录，之后归 Codex 和用户所有；卸载或普通清理不得删除它。其它版本化 Agent hook 的安装与卸载边界由后续 [0149](0149-agent-hook-ownership-and-removal.md) 决策规定，不改变本项合同。
4. Corax `History` 继续保存完整逻辑对话。普通打开和 resume 只读取 Corax 本地记录，不调用 `thread/list`、`thread/read` 或 `thread/resume`。Codex 线程只是对应原生回合的持久执行载体，不决定 Corax 对话组能否继续。
5. 一个未中断的 Codex 载体可承载多轮原生回合。Runner 重启、切换到 API 后再切回 Codex 或需要重建载体时，Corax 从本地 History 装配有界公开上下文，并创建新的持久 Codex 线程；因此一个 Corax 逻辑对话可能对应多个 Codex 历史项。API-only 回合不创建 Codex 历史项。
6. 创建结果未知时保留不确定回执，不自动重建或重发。若 Codex 已创建线程但 Corax 未确认，线程可能留在 Codex 历史中；Corax 不以清理该外部记录来补偿。

## 验收

- Runner 请求断言 Corax Codex carrier 使用 `ephemeral: false`、`threadSource: "user"`、正确 workspace、read-only sandbox 和 on-request approval；实际返回必须为持久、独立主线程。
- Corax 本地打开、重启和续聊继续使用本地 History；将 `thread/list`、`thread/read`、`thread/resume` 设为失败后仍能打开并续聊，调用数为零。
- API-only 回合不创建 Codex 线程；切回 Codex 后使用新持久 carrier，且不自动重放旧工作或审批。
- 使用受支持 Codex 版本实际检查 Codex 客户端会话历史，确认一轮真实 Corax Codex 对话可见，并记录 CLI 版本。按用户确认，本机桌面 App 的独立版本号不作为必填验收资料。协议替身通过不能替代此项；未实测前不得宣称客户端可见性已验收。
- 检查 Corax 不修改 Codex 配置、hooks、索引或已有线程，不清理已创建的 Codex 历史。
