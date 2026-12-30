# Corax 1.1 · Provider 模型与 Agent 分类验收

对话底栏计量独立验收：[WP11-15 · 实际回执、回放与本地分词](live-conversation-meter.md)。

状态：开发切片完成；正式发行未声明。CP11-PA 的本机目录兼容性回归见 [local-codex-discovery.txt](local-codex-discovery.txt)，联合配置发现按 [0156](../../decisions/0156-local-agent-config-discovery.md) 实施。

本批关闭了 CP11-PA 至 CP11-PD 的代码与受控回归门禁：Provider 全局配置、首次引导、模型分类协议、用户覆盖、按 Agent 分组、Codex 本机发现预览/显式导入和全局持久化均已接入。

| 门禁                                                | 结果                                                                                                       | 证据                                                                                                                                                                                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型分类协议、规则和旧 Provider 兼容                | pass                                                                                                       | `packages/protocol/test/model-agent.test.ts`、`packages/protocol/test/envelope.test.ts`                                                                                                                                                                          |
| Provider 分类持久化和用户覆盖                       | pass                                                                                                       | `apps/runner/test/providers.test.ts`                                                                                                                                                                                                                             |
| 本机 Codex/Claude API 目录 discovery 预览与显式导入 | pass（真实 loopback API、真实 Claude 配置、双来源模型、重启读回和清理已实测；Codex app-server 仍保留回退） | [local-codex-discovery.txt](local-codex-discovery.txt)、[local-agent-config-discovery.txt](local-agent-config-discovery.txt)、[0157-local-api-model-catalog.md](../../decisions/0157-local-api-model-catalog.md)、`apps/runner/test/local-api-discovery.test.ts` |
| discovery 结果边界与 import 分离                    | pass                                                                                                       | `packages/protocol/test/envelope.test.ts`、`packages/protocol/src/result-target.ts`                                                                                                                                                                              |
| Desktop UI 首次引导、分类确认、发现预览             | pass（类型/lint/build）                                                                                    | `apps/desktop-ui/src/features/providers/ProviderPanel.tsx`、`npm run typecheck:desktop-ui`                                                                                                                                                                       |
| 全仓质量门禁                                        | pass                                                                                                       | 本次全仓门禁：1400/1400 tests，lint、格式、类型、Vite build、敏感信息扫描（1673 文件）和 npm audit 0 vulnerabilities；`npm run rust:check` 通过                                                                                                                  |

本机发现的实现只使用已验证的 Codex app-server `initialize` 与 `model/list` 合同，发现进程在启动前登记 manifest，停止后标记 removed。它不读取 `CODEX_HOME`、`auth.json`、token、API Key 或原生 History；发现失败和过期 ID 会 fail closed。

尚未关闭的门禁：

- 需要在实际安装了固定 Codex CLI 的 macOS/Windows 环境实测一次完整 Provider-only Runner UI 流程、manifest 清理和重启恢复；本机已直接实测受控 app-server discovery（Codex 0.177.4，公开模型 30 个），但这不替代完整桌面流程。
- CP11-PE 的真实 Agent 适配器路由和 CP11-PF 的 GPT → Claude Code → GPT 同组换模仍未完成。当前 Claude Code 仅有模型分类和 UI 分组，仓库没有可验证的 Claude Code discovery/执行合同。
- 正式发行仍需沿用 1.0 的 Windows、签名、公证、安装/升级/回退/卸载和真实 Codex 客户端互通门禁。
