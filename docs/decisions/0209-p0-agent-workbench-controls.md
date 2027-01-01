# 0209 · P0 Agent 工作台控制、扩展健康与运行状态

用户要求在已有多 Agent 和中转站实现上补齐 P0 控制。沿用 [0208](0208-extension-settings.md)、[0196](0196-cli-model-routing.md)、[0200](0200-agent-runtime-integrations.md) 的边界，参考 T3 的来源分层和 Alma 的生命周期看板。

## 范围

- Discovery 回执增加可选的稳定 `key`、`scope` 和 `owner`，旧四字段回执继续可读。Corax 只记录本机配置元数据，不修改第三方 Agent 文件。
- 桌面偏好保存哈希形式的单项扩展关闭覆盖。类别关闭仍然优先，单项关闭只影响 Corax 的发现列表，不影响 CLI 自身运行时。
- ExtensionReport 增加可选健康信息，统一表达配置异常、MCP 检查失败和阻止状态。旧回执没有健康字段时仍按原状态展示。
- 模型页面展示由 Provider、模型检测、Agent Profile 和工具/权限能力共同组成的能力矩阵。缺少实测 Profile 时显示未知，不能从模型名称推断权限。
- `session.status` 增加可选运行资源快照，记录后台工作、MCP 会话、子 Agent、审批和用户输入数量以及回收状态。快照只读，不改变关闭和派发的既有安全门禁。
- Runner 继续按 session、thread、turn 和已登记父子关系过滤迟到事件。资源计数只来自受管服务，不扫描或终止外部进程。

## 不做项

- 不修改 Codex、Claude Code、Gemini CLI、Antigravity 或 Grok Build 的原始配置。
- 不把发现结果当作能力验证，不把模型名当作权限证明，不把模型或 Skill 文本当作授权。
- 不新增 MCP 市场、远程执行、独立 Web/移动端或 OMO 依赖。
- 不改变原生审批、不可变修订、批准范围和 identity-scoped cleanup 合同。

## 边界与错误

后台任务按活动编排步骤（等待调度的运行至少计一项）和仍占用槽位的评估请求计数。可选的 nativeSessions 单独统计本对话在五个中转运行时中持有和正在释放的会话，释放失败只标记归属对话受阻。共享 app-server 与项目级终端没有单个对话归属，排除在计数之外。

- 新字段均为可选，协议解码器同时接受旧响应和带新字段的响应，未知字段继续拒绝。
- Discovery 的稳定 key 只用于本地显示覆盖，不能作为 Agent、权限或执行身份。
- 健康问题使用稳定代码 `discovery_failed`、`mcp_check_failed`、`configuration_invalid`、`blocked`。失败必须保留原始失败态并允许刷新。
- 运行快照不能覆盖 session 的主状态。停止、关闭和回收仍以既有 session、turn、manifest 和 provider 事实为准。

## 验收

单项隐藏上限为 128，达到上限时允许恢复。旧条目用同一算法生成显示指纹，缺失作用域显示未知。扩展总览合并本机发现与项目扩展异常，重试只读取状态、刷新发现或显式复测已启用的内置 MCP。模型检测与能力来源各自标注。运行快照随当前会话的状态与待处理变化读取，有活动或待回收资源时串行复查，切换或断线时取消。仅已确认启动且未结束的子回合计入活动数量。

- 旧 Discovery 和旧 ExtensionReport 能通过协议解码，新增字段在超长、非法枚举和重复 key 时被拒绝。
- 设置页可以按类别、来源、作用域和 Agent 过滤，单项关闭在冷启动后仍生效。
- MCP 检查失败、发现部分失败和配置阻止状态集中显示，并能重试。
- 模型能力矩阵对本机和中转模型同时显示 Provider、Agent、检测状态、权限、Plan、Tools、MCP、Skill 和验证来源。未知能力显示未知。
- `session.status` 在有后台任务、MCP 会话、审批、用户输入或子 Agent 时返回准确的有界计数，清理完成后回到零。
- 运行类型检查、协议/Runner/UI 测试、Rust 检查、桌面构建和 `git diff --check`，记录失败门禁及原因。
