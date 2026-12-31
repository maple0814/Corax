# Claude、Gemini、Grok · 按连接选择模型服务

[实施计划 D-1 / E-1 / D-2](../../PLAN_1.1-agent-connections.md) · [决策 0192](../../decisions/0192-provider-transports.md) · [脱敏日志与源码指纹](provider-transports-0192.txt) SHA-256：`f6166dc1973ea3e678983928e4c8949b2964e42cfdd8b32f3ca4fc7409ee2907` · [Gemini ACP 增补记录](provider-transports-gemini-acp.txt)。

环境：当前工作树 Corax 0.9.0，macOS arm64，Node 24.14.1，Codex CLI 0.177.4、Claude Code 2.1.335、Gemini CLI 0.69.0。以下结果限于列出的开发场景。参考 T3 的实例、认证和原生权限分离方式，以及 Alma 为不同协议创建客户端的做法。xAI API 文本连接与依赖 Cursor 账号的 Grok Build 原生执行独立；Gemini ACP 使用 Corax API Key，不能由 Gemini 本机目录导入单独授权。

| 范围 | 操作和观察 | 状态 |
| --- | --- | --- |
| 全局连接 | [Runner 测试](../../../apps/runner/test/provider-transports.test.ts)用受控服务验证同名模型、获取目录、保存、刷新、重开。核对实际请求地址、鉴权头、模型和回执，分类不改变派发。原有兼容连接回归通过。 | pass |
| 流式输出及切换 | Messages 分片与缓存用量正常；工具块、截断、跨分片凭据回显和取消不会触发再请求。通过 Runner 的 WebSocket 在同组按 Claude → Gemini → Grok 交接，确认前无目标请求，确认后能看到前文标记。上游为替身。 | pass |
| 本机发现 | 使用临时 Gemini 配置验证模型元数据、损坏文件、链接拒绝、保留其他来源；导入结果不可直接派发。仅核对本机 Gemini CLI 0.69.0 版本和接口信息。 | pass |
| Gemini CLI ACP | [增补记录](provider-transports-gemini-acp.txt)验证固定版 CLI 在临时 HOME 下完成 ACP initialize 与 session/new，无 Gemini 本机凭据、无模型请求；替身覆盖消息、工具事件、权限请求和完成回执。 | pass（受控握手与替身）；真实模型回合、权限效果和冷恢复未验证 |
| Claude Code | [本机 CLI 测试](../../../apps/runner/test/claude-permission.test.ts)使用本地模拟 Messages，检查专用请求头、权限批准与拒绝、Plan、中断、继续和权限模式。未使用 Anthropic 线上服务。 | pass |
| 桌面 | [Tauri 窗口夹具](../../../apps/desktop-ui/test/transport-window.tsx)检查三种预设的地址和探测参数、切换与手动改址清空密钥和旧预览、保存参数。窗口回归覆盖 1024 × 640 最小布局、中英文 320 / 768 / 1440 调试宽度及重启续聊；退出确认子进程消失、端口关闭和临时实例回收，隔离 History 按策略保留。 | pass |
| 真实服务与发行 | Anthropic、Google、xAI 线上目录和计费回合；Claude OAuth 与其他官方账号登录（当前暂缓）；Gemini ACP 真实模型回合和权限效果；Grok Build 原生执行和权限；Windows、签名、公证与安装升级均不计通过。 | not_run |

## 复测记录

- `CORAX_TEST_CLAUDE_LOCAL=1 node_modules/.bin/tsx --test apps/runner/test/provider-transports.test.ts apps/runner/test/claude-permission.test.ts apps/runner/test/local-api-discovery.test.ts apps/runner/test/providers.test.ts`：33/33 通过，含默认跳过的本机 Claude Code 测试。
- `npm run quality:check`：最新结果和测试计数见本页下方 Gemini ACP 增补记录。此前记录为 1,530 项，1,529 通过，0 失败，1 项跳过；当前全仓测试已新增 Gemini ACP 用例。
- `npm run desktop:smoke -- --local-history-ui` 和 `npm run desktop:smoke -- --continuity` 使用隔离副本和端口；`npm run codex:smoke -- --workspace .` 真实 app-server 两轮各 6 个流式增量，未记录上游模型版本。
- `npm run rust:check`、`git diff --check`、`npm run tauri:build` 通过，读取 macOS 应用包的 12 项资产清单并核对 SHA-256。仅为开发包。

## 后续实机验收

用各自获准的测试连接，在「设置 → 模型提供方 → 添加 API 连接」选择协议，读取模型并保存。分别核对重启后的模型目录、真实流式输出和用量，再在同一组切换连接，检查交接确认、中断和续聊。原生执行另按版本逐项核对工具、批准与拒绝、权限降级、停止和退出清理。记录平台、版本、模型、结果及脱敏回执，不记录密钥或对话正文。

Gemini ACP 专项边界与门禁状态见 [Gemini ACP 增补记录](provider-transports-gemini-acp.txt)。新增 native runtime 和 API 路由进入代码，不代表真实 Google 服务、受控目录下的文件写入/命令批准，或 Windows 运行已通过。
