# 0055 · 用户消息创建时立即更新本地历史顺序

2026-12-26 · CP10-1 01-F，延续 [0027](0027-corax-conversation-and-model-selection.md)、[0037](0037-off-page-local-selection.md)。

## 范围与边界

`message.created` 是用户已经提交到 Corax 本地历史的持久事件。Runner 在写入该事件后立即更新当前 workspace 会话和线程的 `updated_at`，但不改变 idle、starting 或其他回合状态，也不创建原生历史记录。桌面收到 live `message.created` 后刷新 `session.list`，让最近列表在 `turn.started` 延迟、丢失或排队时仍能把当前组置顶。

排序仍由已核验的 `updated_at DESC, conversation_id DESC` 决定；最近五条、分页、页外选中项和项目边界继续沿用 [0037](0037-off-page-local-selection.md)。重复事件由现有事件 ID 幂等保护，不重复改变对话内容或列表条目。

不因为输入框编辑、草稿回填、模型菜单切换或未确认的发送请求更新时间；只有持久化的 `message.created` 事件触发该顺序变化。不调用原生 `thread/list`、`thread/read` 或 `thread/resume`，不改变 resume 的 Corax 本地来源。

## 验收

用旧组列表提交用户消息，在不产生 `turn.started` 的情况下读取 `session.list`，确认当前组更新时间和顺序变化、状态仍为 idle；重复事件不产生第二条消息。桌面 live 事件刷新后，侧栏立即置顶，分页和页外选中项不丢失。真实模型、Windows 和发行门禁另列。

## 2026-12-26 回归证据

桌面事件刷新边界已提取到 `apps/desktop-ui/src/app/history-refresh.ts`。生产 `use-conversation` 与桌面 smoke 夹具共用同一事件白名单和失败语义：历史事件不刷新，live `message.created` 在没有 `turn.started` 时刷新 `session.list`，连接已失效时不显示历史错误。

`node --import tsx --test apps/runner/test/persistence.test.ts apps/desktop-ui/test/session-labels.test.ts apps/desktop-ui/test/history-refresh.test.ts` 通过 11/11。`npm run desktop:smoke -- --local-history` 在 macOS 调试窗口通过，覆盖 320/768/1440 宽度；夹具只注入一条 live `message.created`，目标组从第二位升至第一位，稳定编号和导入标题保持不变，未等待或注入 `turn.started`。本次仍未调用真实模型，Windows、完整前台发送矩阵和正式发行门禁另列。
