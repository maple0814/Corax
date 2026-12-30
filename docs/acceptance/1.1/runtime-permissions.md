# 0174 · 对话权限与运行时验收

对应 [0174](../../decisions/0174-runtime-permissions.md)，替代 0172 的三档产品选择。参考 T3 `889bfcadaf4`。开发验证，非发行结论。

| 普通对话选择 | Codex 0.177.4（沙箱 / 审批 / 审查人） | Claude Code 2.1.335（请求值） |
| --- | --- | --- |
| 需要审批 | readOnly / untrusted / user | default |
| 自动接受编辑 | workspaceWrite / on-request / user | acceptEdits |
| 自动审查 | workspaceWrite / on-request / auto_review | auto |
| 完全权限 | dangerFullAccess / granular，保留 MCP 授权请求 / user | bypassPermissions |

在设置 → 通用 → 新对话默认权限中修改默认值。输入区权限选择按 Corax session ID 保存在桌面偏好存储中，保存后再发送，旧会话没有记录时采用需要审批。与 T3 默认完全权限不同，Corax 首次使用遵循项目的显式授权约束。Plan 不覆盖偏好，Codex 复用载体并逐轮替换策略；任一可写模式后需先完成受限轮才能直接压缩。编排与独立工具继续受原批准和隔离合同限制。

选择配置的远端模型后，权限菜单可显式启用本机 Claude Code，需服务商支持 Messages 流式接口。按当前组、模型连接和本机执行文件实例记住该选择。默认 API 仍为纯文本；仅有模型分类不能授权工具。Claude 通过原生 CLI stream-json 控制协议（不是 T3 的 SDK）逐轮新建受管进程，使用 Corax 历史交接，不读原生历史。Plan 使用 plan 和只读工具集。审批请求经单次回执转交，不保存永久许可。终态记录有效权限；本机 auto 运行时回报 default，显示降级。未识别权限或无法确认目标时停止，不自动改投。

## 本次证据（macOS arm64）

- `CORAX_TEST_CLAUDE_LOCAL=1 npm run quality:check` 在隔离权限改动副本运行：1477/1477，无跳过；lint、格式、类型、前端构建、敏感信息扫描通过。依赖审计高危门槛通过，minimatch 一项 moderate。`npm run rust:check`、`git diff --check` 通过。
- `npm run codex:smoke -- --workspace .` 真实 app-server 两轮流式通过。另以临时 HOME、回环模型验证真实 Codex 同线程六轮：监督拒绝未写、两种自动及完全权限写入隔离文件、内部只读禁止写入、再次监督拒绝未写。此项不证明自动审查器对高风险命令的裁决效果。
- `CORAX_TEST_CLAUDE_LOCAL=1 node_modules/.bin/tsx --test apps/runner/test/claude-permission.test.ts`：真实 CLI、Runner、SQLite 与受控 Messages 夹具。七轮覆盖拒绝、允许、重复决定、自动编辑、实际降级、完全权限、Plan、前文标记和审批中断；清单内 7 个进程、7 个监听、7 个目录全部回收，实例清理通过。没有调用付费 Claude 模型。
- `desktop:smoke -- --continuity` 隔离端口、Tauri 真窗口、受控 Codex：Plan → 自动接受编辑并中断 → 需要审批续问 → 压缩，320/768/1440 宽度及退出清理通过。`chat-permission.test.ts` 覆盖完全权限下的空表单确认、拒绝不支持的字段和重复回执。非空表单、身份验证挑战及 URL 授权未开放。真实浏览器、应用授权与 Claude 线上服务商桌面联调未实测。
- `npm run tauri:build` 未通过：工作树并行开发的 SessionPreviewTooltip 缺少 sessionPreviewLoading / sessionPreviewEmpty；隔离副本 Tauri 检查报告 Rust 2.10.3 与 JS 2.13.0 不匹配。未修改并行功能与依赖。Windows、安装包、签名和发行不计通过。

## 权限菜单视觉调整

仅调整输入区权限浮层，不改权限映射与默认设置。验收：四档均有名称和简短说明，右侧仅有一个选中标记；去除版本、能力列表等页脚，保留断线与降级提示。深浅主题和玻璃外观下弹层均为实色，窄窗可折行，切换和关闭正常。
