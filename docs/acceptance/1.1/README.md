# Corax 1.1 · 验收索引

[桌面界面更新](desktop-ui-refresh.md) 记录工作台、同名模型选站、会话概览、设置与版本提示的截图、受控验证、Windows 便携包实测和待核验项。

[受管 Agent 与多 Agent 工作台](managed-agent-profiles.md) 记录六项功能、Windows 五运行时切换、同名模型跨站路由、配置修订与运行资源控制。记录 SHA-256 为 `a879ebe39d007b71b40d059cdd36fc0e2401a9497a14c608199ed51c78092dc4`。

[P0 Agent 工作台控制](p0-agent-workbench-controls.md) 记录扩展单项显示、失败复测、站点与权限矩阵、运行资源快照、Windows 打包运行时和隔离 WebView2 组件交互验证。记录 SHA-256 为 `199247d30d1db92b6dec2c30d582c4e7d04c480ed261cb9c7f6727ce5a6ba68f`。

[独立扩展设置](extension-settings.md)：MCP、Skills、Hooks 与 Computer Use 独立入口、Corax 内置审阅技能/MCP 分开控制、按类别本机发现和 Windows 便携包生命周期验证。

[多 Agent 工作台](multi-agent-workbench.md) 记录 Windows 五运行时连续对话与同一会话切换、跨对话看板、原生子线程追问、工作树提议与跨平台缺口。

[本机 CLI 与中转站](cli-model-routing.md) 已记录 Windows 受控端点、选模组件、便携包、迁移与崩溃恢复结果。双平台发行门禁为 `blocked`。

[无项目对话](unassociated-conversations.md)：独立历史与记忆、项目隔离、macOS 开发窗口首轮及冷重开通过；窗口使用模拟 Agent。

[设置界面整理](../../PLAN_1.1-settings-organization.md) 已通过全仓质量检查和 macOS 设置专项测试 `npm run desktop:smoke -- --settings-ui`。在 320、768、1440px 下核验了搜索、焦点、渠道凭据浮层、切换语言和草稿保留。完整桌面回归仍有流式渲染、多项目通知定位和全局搜索三处失败。详见[脱敏验收记录](settings-organization.txt)，SHA-256 为 `28e32e2da7c50288bbb1bc91cae5cc822cbcc2062f7cdd27ac075b875a5e7c7c`。

[Claude、Gemini、Grok 接入](provider-transports.md)：API 协议、本机 Claude Code、Gemini ACP 实现及真实服务和平台未实测边界。新增 Agent 官方账号登录暂缓。

[CP-01～20 工作台复查](workbench-review.md)：本轮故障修复、跨模块回归、桌面窗口和本地打包结果。

[CP-07～20 项目工具](project-tools.md)：终端、成果与交接、项目知识、搜索与待处理、模型与用量、定时检查和扩展发现。

[CP-06 变更审阅与交付](change-review.md)：本地 Git、回合审阅、重启、窗口和打包证据。

[Corax 桌面标志](desktop-brand.md)：启动、侧栏与关于页的渲染、macOS 应用包和 Windows 图标格式核验。

[云笺与夜航](desktop-themes.md)：主题与强调色、键盘切换、偏好恢复及开发窗口检查；原生窗口单独记录。

[工作台对话与任务验收](workbench-conversation.md)：本轮已记录 macOS 受控回归、真实 Codex 流式检查及未通过项，以下 Provider 切片结果不适用于此项。

对话底栏计量独立验收：[WP11-15 · 实际回执、回放与本地分词](live-conversation-meter.md)。

[对话权限 · 当前四档、运行时与验证范围](runtime-permissions.md)；[历史三档记录](chat-permission.md)。

## Provider 模型与 Agent 分类验收

[CP11-PA3 独立首次引导](provider-onboarding.md) 替代下表中旧版设置页首次引导的入口和验收结果。

状态：开发切片完成；正式发行未声明。CP11-PA 的本机目录兼容性回归见 [local-codex-discovery.txt](local-codex-discovery.txt)，联合配置发现按 [0156](../../decisions/0156-local-agent-config-discovery.md) 实施。

本批关闭了 CP11-PA 至 CP11-PD 的代码与受控回归门禁：Provider 全局配置、首次引导、模型分类协议、用户覆盖、按 Agent 分组、Codex 本机发现预览/显式导入和全局持久化均已接入。

| 门禁                                                | 结果                                                                                                       | 证据                                                                                                                                                                                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型分类协议、规则和旧 Provider 兼容                | pass                                                                                                       | `packages/protocol/test/model-agent.test.ts`、`packages/protocol/test/envelope.test.ts`                                                                                                                                                                          |
| Provider 分类持久化和用户覆盖                       | pass                                                                                                       | `apps/runner/test/providers.test.ts`                                                                                                                                                                                                                             |
| 本机 Codex/Claude API 目录 discovery 预览与显式导入 | pass（真实 loopback API、真实 Claude 配置、双来源模型、重启读回和清理已实测；Codex app-server 仍保留回退） | [local-codex-discovery.txt](local-codex-discovery.txt)、[local-agent-config-discovery.txt](local-agent-config-discovery.txt)、[0157-local-api-model-catalog.md](../../decisions/0157-local-api-model-catalog.md)、`apps/runner/test/local-api-discovery.test.ts` |
| discovery 结果边界与 import 分离                    | pass                                                                                                       | `packages/protocol/test/envelope.test.ts`、`packages/protocol/src/result-target.ts`                                                                                                                                                                              |
| Desktop UI 首次引导、分类确认、发现预览             | pass（类型/lint/build）                                                                                    | `apps/desktop-ui/src/features/providers/ProviderPanel.tsx`、`npm run typecheck:desktop-ui`                                                                                                                                                                       |
| 全仓测试与当前定向质量检查                          | pass                                                                                                       | 串行全仓测试 1532 通过、0 失败、1 跳过；当前 TypeScript 检查、桌面生产构建与 `npm run rust:check` 通过。敏感信息扫描及 high severity npm audit 结果见 [Gemini ACP 增补记录](provider-transports-gemini-acp.txt)。                                                |

本机发现的实现只使用已验证的 Codex app-server `initialize` 与 `model/list` 合同，发现进程在启动前登记 manifest，停止后标记 removed。它不读取 `CODEX_HOME`、`auth.json`、token、API Key 或原生 History；发现失败和过期 ID 会 fail closed。

尚未关闭的门禁：

- 需要在实际安装了固定 Codex CLI 的 macOS/Windows 环境实测一次完整 Provider-only Runner UI 流程、manifest 清理和重启恢复；本机已直接实测受控 app-server discovery（Codex 0.177.4，公开模型 30 个），但这不替代完整桌面流程。
- CP11-PC 的 Codex Responses 自定义 API 原生实例尚未交付。这是 API Key 接入，不属于暂缓的官方账号或社交登录；需独立完成连接身份、凭据隔离、权限、取消、同组切换和重启验收。
- CP11-PE 的真实 Agent 适配器路由和 CP11-PF 的 GPT → Claude Code → GPT 同组换模仍未完成真实服务验收。Claude Code API gateway/native runtime 与 Gemini ACP 路由已接入并有受控测试；真实服务回合、完整换模、权限效果和跨平台运行仍按 [Provider transport 报告](provider-transports.md) 的状态处理。xAI/Grok 当前为 API 文本 transport，不代表 Grok Build native runtime。
- 正式发行仍需沿用 1.0 的 Windows、签名、公证、安装/升级/回退/卸载和真实 Codex 客户端互通门禁。
