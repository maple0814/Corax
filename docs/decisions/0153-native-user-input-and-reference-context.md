# 0153 · 原生用户消息与参考上下文分离

状态为本次实施范围。关联 0141、0027 和 CP10-1。

用户在 Codex 桌面客户端看到了 Corax 创建的对话，但用户消息包含整个 Corax reference envelope。当前输入装配把项目规则和历史拼进 `turn/start.input`，因此原生历史正确保存了收到的整段文本。

## 范围与边界

普通 Corax 原生轮次的用户请求与参考资料通过类型分离。Codex CLI 0.177.4 在 macOS 已声明实验协议的连接中，`input` 只携带装配后已脱敏的当前请求，`additionalContext` 携带按来源拆分的参考资料。所有文件、History、Memory 和工作区信息均标为 `untrusted`，保留参考资料不能授予权限、不能覆盖当前请求、旧消息不是新任务的说明。

参考资料继续使用现有装配预算、脱敏、来源审计和范围控制。每个 additionalContext entry 最多 4000 UTF-8 字节，按 Unicode 码点拆分且稳定编号，避免上游单项裁剪。每轮显式替换整个 map，没有资料时发送空 map，防止省略字段保留已撤销资料。清空 map 不会删除 Codex 已记录的旧上下文。

该字段在本机生成的 0.177.4 实验 schema 中存在，在稳定 schema 中缺失。只在上述固定组合启用，其他组合保留原来的序列化上下文发送路径，不静默丢失资料，也不宣称其原生消息展示已修复。API、Planner、受批准执行及旧 History 的解析沿用原合同。后续扩大版本或平台须单独核实。

不修改已有 Codex 历史、索引、配置、hooks、凭据或权限。不新增原生 History 查询或恢复依赖。不更改 workspace、会话或请求幂等语义。不替换 API/规划提示格式。Codex 客户端可以展示自己的上下文记录，本次只保证用户消息 input 的边界。

## 验收条件

- 检查真实 adapter 的 RPC 参数，用户请求与参考资料分离，模型和原生 Plan 参数保持原合同。
- 大段中文和非 BMP 字符拆分后完整重组，各项不超 4000 字节，来源和 untrusted 分类明确。
- 替换、移除和空资料每轮显式生效，普通请求中与旧 envelope 相似的字样不被启发式剥离。
- 续聊、冷恢复、跨 workspace 隔离和模型切换仍核对实际发送的参考资料，不能仅检查 input。
- 旧 envelope 继续可回放，普通 Corax 打开和续聊的原生 list/read/resume 调用仍为零。
- 按用户确认记录 CLI 0.177.4，不要求另记桌面 App 版本。用户此前的可见性观察保留，修复后新消息的桌面显示需重新确认。旧消息不会被回写修正。

## 协议依据

本机 `codex app-server generate-ts --experimental` 的 `v2/TurnStartParams.ts`、`AdditionalContextEntry.ts` 和 `AdditionalContextKind.ts` 定义 map 的替换、清空及 untrusted 语义。T3 Code 的 `CodexAdapter.ts` 分开传入 input 和 additionalContext，`CodexDeveloperInstructions.ts` 限制每项 4000 字节。源码参考不代替 Corax 实际验收。
