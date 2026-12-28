# 0146 · 原生对话流、Agent 来源与正文分页

**状态：** 按用户要求纳入 Corax 1.0。仅规定五项对话与 Agent 工作台行为，不改变 0.9 的已验收结论。

## 背景

Corax 已有独立的本地对话 ID、原生载体绑定、活动时间线、用户输入卡、权限请求和 Agent 侧栏，但它们尚未组成一致的生命周期。已完成的回合仍在主对话保留工作过程，正文也没有按需读取旧消息的入口。T3 只提供产品概念参考，行为、协议和兼容性必须由 Corax 自己的本地契约与证据证明。

## 决策

1. **分离产品对话和执行载体。** Corax conversation ID 是续聊与 workspace 隔离的主键；每个 native carrier 以 provider instance、generation、native ID 和保存方式绑定到该 conversation。产品重开只读 Corax History，不调用原生 History。Corax 创建主 Agent carrier 时显式传 `threadSource: "user"` 并要求持久载体；原生子 Agent 只有在 Codex 提供并通过校验的父子来源事实后才标记为 `native_subagent`。历史缺少来源时保留 `legacy/unknown`，不猜测。
2. **工作过程仅在回合运行时出现在主对话。** 当前回合可显示已持久化、可关联的命令、文件活动和明确公开的 commentary。回合进入完成、失败或中断终态后，主对话只显示用户输入和 Agent 最终公开答复；工具/进度行及其展开内容从主对话投影中移除。原始 Corax 事件仍按既有 History 保留供事实核对，终态投影不得删除或改写事件。
3. **三类用户动作保持独立。** Agent 询问方案或补充信息使用绑定当前 session/thread/turn/item 的 `user_input` runtime request；原生工具权限使用 `approval.*`；Corax 工作流的不可变修订批准使用 Plan/Revision 审阅。三者使用独立状态、卡片、命令和回执，回答 user input 不能授权权限、批准修订或触发工作区副作用。
4. **侧栏只呈现类型化 Agent 事实。** 实例来自 Corax `run.fact` / 已批准 dispatch 或经过验证的原生父子通知。原生子 Agent 记录包含稳定线程与轮次身份、已核实的父实例、来源、生命周期状态和可用的公开进度/结果。公开进度仅接受固定 Codex 版本明确标注为 commentary 的内容，并按现有脱敏和长度限制处理；终态结果只接受类型化、公开的 Agent message。未提供的字段显示为未报告，不从 Agent 文本或工具文本推断子 Agent。
5. **正文旧消息使用独立的 Corax History 游标按需分页。** 初次视图加载有界的最近消息页；用户请求更早内容时按稳定序号游标读取前页，并把消息按稳定 ID 合并。扩展必须保留首个可见消息锚点和相对偏移。不得复用 workspace 会话列表 cursor，不得用 `session.replay(lastSeq)` 冒充向旧方向分页，也不得在普通 resume 中调用原生 History。分页结果须绑定已打开的 conversation、workspace 和 thread；无效游标、错组、损坏页或无进展必须明确失败，不静默跳页。该决策在正文分页范围内替代 [0025 的长对话阅读位置“不引入历史读取”约束](0025-workbench-boundaries.md#长对话阅读位置08-b)，保留其不写偏好、不写滚动日志、切组释放锚点的约束。

## 范围与不做项

- 包含：主线程来源标记、原生子任务公开进度/结果观察、终态主对话投影、三类请求卡边界回归、Corax History 正文分页和阅读锚点测试。
- 不包含：修改 Codex 配置或安装 hook；原生 thread/list、thread/read、thread/resume；开启未验证的 Provider 能力；从文本猜测 Agent、权限或结果；改变原生 sandbox / approval；删除或压缩既有 History 事件；改变 workspace 左侧最近五条分页；把 T3 的组件、数据库或运行时引入 Corax。
- 如果固定 Provider 版本没有发出可核实的公开进度或结果，UI 只能显示已验证的生命周期状态和“未报告”；该 Provider 能力需单独实测，协议替身不能作为实机证据。

## 验收

- 新建和换代主 carrier 请求 `threadSource: "user"`、`ephemeral: false`；Corax conversation ID 与 native ID 独立，普通重开、冷续聊和分页的原生 History RPC 计数为零。
- 运行回合可见工具和明确公开的 commentary；完成、失败、中断及重开回放后主对话都不显示对应过程行，只保留用户输入和最终公开答复。事件记录本身不变。
- 同一个 `user_input` 请求只显示用户决策卡；native approval 只显示权限卡；Plan/Revision review 只显示编排批准卡。跨类响应和终态/重复响应均被拒绝。
- 合成和 Runner/SQLite 回放中，原生子 Agent 的来源、父节点、thread/turn、状态和可用公开进度/结果来自经过解码的类型化事件；虚构 Agent 文本不能建立实例，错根、错组、迟到事件不能覆盖终态。
- 正文分页覆盖 0 条、单页、恰好页界、超过两页、同一 turn 多条 delta、导入消息、活动回合、无效/跨组/重复游标、载入旧页时滚动锚点保持、回到最新和切换 workspace。测试只读取 Corax 本地 History。
- 本地自动化、真实 Tauri 窗口、固定 Codex 版本和跨平台发行证据分别记录；没有实际执行的门禁保持 `not_run`，不以开发完成代替 CP10 阶段验收或正式发行。
