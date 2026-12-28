# 0142 · 原生 Agent 的用户输入请求

状态：按用户要求纳入 1.0 CP10-2。仅为已核实 Codex 原生 Default turn 增加 user-input 请求闭环；不修改 0025 对原生 Plan 模式的边界。

## 背景

Codex Agent 有时需要用户在执行中选择方案，或补充一个自定义答案。Codex app-server 以 `item/tool/requestUserInput` 发出结构化请求，并等待客户端按问题 ID 回答。T3 Code 将它作为运行中的 `user_input` runtime request，放在输入区显示问题卡，答案送回同一 Provider 请求；它与工具权限审批分开。

Corax 继续维护自己的 History 和事件协议，不依赖 T3 的运行时、数据或组件。这里借鉴的是该请求生命周期和输入区交互。

## 决定

1. **沿用原生请求。** Corax 只接收 Codex app-server 的 `item/tool/requestUserInput`，不通过 prompt 猜测 Agent 是否需要提问，也不另起模型生成问题。请求必须属于当前已绑定的主 Agent session、thread、turn 和 item。当前只开放经核实的 Codex `0.177.4` Default turn；原生 Plan、未知版本、文本 API 和其他没有该能力证明的运行时不开放。`item/tool/call` 不在本决定范围内。
2. **按 T3 runtime request 生命周期呈现。** Runner 将原生请求映射为 Corax 的待答 `user_input` runtime request 和有界结构化问题；composer 一次显示一个问题，显示题目进度、选项和自定义回答入口。单选项选择后短暂确认并自动进入下一题；最后一题的单选项自动提交整份答案。Other 或无选项的自由文本由用户明确继续/提交，返回上一题时保留已填答案。请求期间不创建新对话、不创建新 Agent、不转入 Corax 编排或权限审批卡。卡片直接绑定原请求所属的当前 turn。
3. **原样回送原生答案结构。** 用户为每个问题提交一个或多个答案字符串，按公开 question ID 形成 `answers` 映射。Runner 再映射回原生问题 ID，并对原 JSON-RPC 请求返回 Codex 定义的 `{ answers: { [questionId]: { answers: string[] } } }`。选项值使用原生选项标签；`isOther` 允许自定义文本。答案是该原生 Agent 的输入，不是权限、计划修订或副作用授权。
4. **一次结算，不猜测送达。** runtime request 只允许从 pending 进入一次 resolved。Runner 先按 Corax 的既有持久事件路径记录用户答案，再向同一原生请求发送响应；响应失败记为送达失败，不自动重发。重复、迟到、错组、错 turn、错 item 或 question ID 无效的回答不得触碰其他请求。收到 turn 终态、Runner 停止或原生进程失效后，请求显示为不可继续回答，不能恢复成另一个 turn 的待办。
5. **维持协议和资产边界。** Corax 对桌面只暴露解码后的 runtime request；原生 JSON-RPC ID 仅留在 Runner 内存，不进入事件、History 或 UI。问题数量、选项数与文本长度有界。`isSecret` 问题不在本能力支持范围内，因为用户答案会回到模型并成为本地对话事实。问题与答案依照 Corax History 的既有用户数据保留策略管理。

## 验收

- `A / B / Other` 卡片显示在当前对话输入区；一次显示一道题，选择 A 或 B 后按 T3 行为自动推进，最后一题选项自动提交；Other 输入和无选项自由文本需用户继续/提交。所有答案都回到提出问题的同一原生请求和 turn。
- 多问题可以返回上一题；已选选项和自定义文本保留，并最终按原 question ID 组装，不创建新用户 turn 或新对话消息。
- 多问题请求按 question ID 收集答案；重复请求、重复答复、未知问题 ID、错 session/thread/turn/item 均不会产生第二次响应或串到其他对话。
- UI 断线后可从 Corax 事件回放还原当前仍可回答的卡片；Runner 或原生进程重启后不伪造 live capability、不自动恢复旧原生回调、不自动重发答案。
- 回答写入事件后原生响应失败时显示送达未确认，不重复发送；原生 turn 终态后卡片关闭并保留结果状态。
- 权限审批仍走 `approval.*`；Plan 与编排修订审批仍沿用各自合同。回答不得提升 sandbox、批准文件或命令、确认 Corax revision，或授权新的工作区副作用。
- 固定 Codex 协议夹具、Runner/SQLite 与真实桌面窗口分开留证。协议夹具不能替代固定 Codex 版本的实机兼容性证据。

## 证据来源

- [T3 Code Codex adapter](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/server/src/orchestration-v2/Adapters/CodexAdapter.ts)：将原生 server request 映射为 runtime request、turn item，并将按问题 ID 收到的答案映回 Codex。
- [T3 Code pending user-input panel](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx)：在输入区展示选项和多步问题。
- [T3 Code user-input panel navigation tests](https://github.com/pingdotgg/t3code/blob/889bfcadaf405963515686a7731335a37ebe337a/apps/web/src/components/chat/ComposerPendingUserInputPanel.navigation.browser.test.tsx)：覆盖单选自动推进、键盘焦点保留、自定义输入取消自动推进和问题位置恢复。
- [Codex 0.177.4 app-server test client](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-test-client/README.md)：该固定版本的客户端文档包含 `request_user_input` 交互处理；实验性协议仍需按 Corax 的实际运行路径单独验收。
