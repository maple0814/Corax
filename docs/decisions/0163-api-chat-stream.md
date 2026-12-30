# 0163 · 兼容 API 对话的增量输出

范围：用户指定主 Agent 的普通对话、文本交接及单次只读工具交接的最终答复。按用户要求，更新 [0026](0026-1.0-harness-release-boundary.md) 的非流式限制和 [0031](0031-api-response-observation.md) 的回执顺序。沿用协议 v1、SQLite v3 和同一份历史，不增加权限、资产或调用次数。

- 按 [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) 请求 stream 和 include_usage。仅转发单一 assistant 的公开文本。未按请求流式返回而直接返回 JSON 时，沿用原来的整包校验，不重发、不模拟逐字输出。结构化规划、候选和首包工具请求仍须完整解码，不对话展示原始结构。
- 每次 HTTP 响应至多 1 MiB，答案至多 65536 字符，沿用本轮 90 秒和取消信号。逐帧校验 UTF-8、选择、模型、终止原因、工具限制与可选元数据；错误、畸形、超限、缺少正常结束标记按 provider_response 失败。不得回显凭据、推理字段、未知元数据或错误正文。停止、超时、关闭均释放 reader，禁止重发。
- 片段发布前核实同一活动轮次、连接、凭据和会话绑定，变化按 binding_changed 停止。每次答复共用一个 itemId，按序提交 message.delta；停止或断流仅保留已提交的未完成内容。成功后按 0031 在终态前至多提交一条 agent.observed，交接含两份回执，缺报不补数。JSON 保持原有顺序。不从文本推算 Token。

验收：首段送达而上游尚未发出后段；中文跨字节、注释、多帧、用量尾帧、历史重开、交接、取消、换凭据、截断、跨片段脱敏、异常响应、无回执和旧 JSON。开发替身、真实服务、桌面和发行分别取证；初始状态均为 not_run。
