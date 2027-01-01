# 0200 · 多 Agent 工作台首版接入方式

**状态**　首版接入范围按用户最新要求调整。具体驱动为首选技术方案，逐平台验证后启用。对应[多 Agent 工作台计划](../PLAN_1.1-multi-agent-workbench.md)。本记录调整 [0196](0196-cli-model-routing.md) 中所有 Agent 统一经 CLI 调用的后续设计约束。[0197](0197-codex-relay-permissions.md)、[0198](0198-agent-relay-permissions.md) 的版本证据仅适用于原实现。

## 选择依据

优先选能控制原生会话、双向工具审批、停止和事件归属的公开接口。由厂商运行时负责推理和工具循环，Corax 管理实例、交接、权限边界、调度及本地记录。CLI 可用于发现版本、启动进程或提供协议服务。SDK 也可能启动厂商二进制。区分工作台调用接口、实际运行程序和模型请求目的地，分别验证。

按用户的四组入口组织 Codex、Claude Code、Google 和 Grok Build。Google 下保留 Gemini CLI 与 Antigravity CLI 两个可明确选择的运行时。首版对五个运行时逐一验收。Grok 指 xAI 的编程 Agent Grok Build。此处“首版”指本次聚合工作台首版，历史阶段仍按 [0003](0003-first-codex-version-scope.md) 执行。

## 三种接入方式

### Codex · app-server

复用 [CodexAppServer](../../apps/runner/src/codex/app-server.ts) 的双向 JSON-RPC over stdio。每个实例隔离进程、配置和转发，保留线程与回合 ID，处理命令和文件变更审批、增量、停止及终态。先完成同一在线线程连续三轮，再评估同实例并发。普通冷恢复继续遵循 [0027](0027-corax-conversation-and-model-selection.md)。本机 0.180.0 的 `codex app-server --help` 声明默认 stdio，现有接入已有[受控证据](../acceptance/1.1/cli-model-routing.md)。

### Claude Code · 官方 TypeScript Agent SDK

首选 `@anthropic-ai/claude-agent-sdk`，在 Runner 管理的隔离环境以 `query()` 和异步消息流承载多轮。优先用 `pathToClaudeCodeExecutable` 指向已核验的本机 Claude Code，记录 SDK、二进制版本和来源。SDK 自带二进制的打包、许可、更新、平台依赖与回收单独核验。已有 [stream-json 路径](../../apps/runner/src/claude/runtime.ts) 保留为显式兼容方案，按实例固定实现，禁止失败后自动切换或重发。

按需核验工具白名单、模式生效值、配置来源、环境、插件、MCP 和会话持久化。只有落到询问的调用才会触发 `canUseTool`。必须另测自动放行、原生规则、计划模式和拒绝路径，确保已批准范围可被执行层实际约束。SDK 接管前对照现有四档、双站、停止、历史隔离和工具回执，逐项达到原路径的已验能力。官方资料见 [Agent SDK 概述](https://code.claude.com/docs/en/agent-sdk/overview)和 [TypeScript 接口](https://code.claude.com/docs/en/agent-sdk/typescript)。

### Gemini CLI、Antigravity CLI、Grok Build · ACP

从 [Gemini ACP 客户端](../../apps/runner/src/gemini/acp-client.ts) 提取 stdio、JSON-RPC 分帧与限额、请求关联、初始化、会话创建、增量、权限回调、取消和清理。每个驱动单独实现程序识别、协议扩展、认证、模型切换、权限映射、沙箱和转发校验。未知扩展不得触发工具或完成其他请求。

| 运行时 | 首选入口 | 已知依据与下一项验证 |
| --- | --- | --- |
| Gemini CLI | `gemini --acp` | 现有 0.73.0 路径验证 `gemini-cli` 身份，保留 [0193](0193-gemini-acp-without-account-auth.md) 与 0198 的项目、模式和单次审批边界。拆分后复测完整路径。 |
| Antigravity CLI | `agy acp` | Google 官方提供独立 ACP 服务。先验证固定版本、独立工作进程、身份、配置域与可用模型，再测授权、工具、停止和清理。与 Gemini CLI 分开记录结果。本机未找到 `agy`。见 [Google ACP](https://antigravity.google/docs/ide/extensions/acp/)和[迁移说明](https://antigravity.google/docs/cli/gcli-migration/)。 |
| Grok Build | `grok agent --no-leader stdio` | 本机 `@xai-official/grok` 1.0.112 的隔离初始化返回 ACP v1。优先直连该运行时，避免依赖共享 leader。下一步核验身份、认证、会话、模型、审批、停止和平台隔离。见 [Grok 安装包](https://www.npmjs.com/package/@xai-official/grok)。 |

**Grok 握手记录**　Windows x64，探针 `corax-grok-acp-init` v1。使用项目内临时空目录与独立 HOME，受限环境，无登录凭据。将两种 API 目标及代理指向关闭的本机回环端口。仅发送 `initialize`（ID 1、协议 1、空客户端能力），按 ID 读取响应，随后关闭 stdin。返回 JSON-RPC 2.0、协议 1、会话能力键 `list/resume/close`，缺少 `agentInfo`，另收到 `_x.ai/mcp/servers_updated` 通知。退出码 0，临时目录和清单已清理。未创建会话或发送模型请求。能力声明仅用于后续测试设计。

Grok 的程序身份需结合受核验的实际可执行文件、版本、启动参数和固定握手结构。身份不明时拒绝派发。现有 Gemini 的身份校验继续生效。本机 T3 Code 快照的 Grok Build 入口使用 `@cursor/sdk`，另有账号及沙箱约束。该路径保留作比较，首版验证用户本机 Grok Build。不同路径的令牌、模式和测试结论各自隔离。

## 统一约束与启用条件

1. **身份与迁移**　运行时标识采用 `codex`、`claude-code`、`gemini`、`antigravity`、`grok-build`。旧 `#gemini` 仍指 Gemini CLI，旧 `grok` 模型分类仅供展示。扩展[目标引用](../../packages/protocol/src/model-ref.ts)与[路由能力](../../packages/protocol/src/model-routing.ts)时保留旧数据及严格解码。实例绑定实际驱动、版本、二进制身份、认证域及连接修订。切换实现需新代次并重新核对权限。旧端无法识别时只读展示已有回合。
2. **配置与选模**　导入经确认的非敏感副本。原生认证与自定义站点分别建实例。沿用 [0151](0151-agent-connection-methods.md) 的凭据归属。当前暂缓新增社交登录流程。模型选择精确绑定运行时、连接和模型 ID。只检测用户勾选的模型。按站点实测请求目的地、凭据范围和返回模型。Google 两个运行时独立测试。现有 `xai` 目录、Grok 图标、CLI 的地址覆盖参数或 ACP 初始化均不足以开放 Grok 中转。
3. **验收分层**　每个运行时至少打通一个明确的认证与模型路径，验收连续三轮、流式结果、工作区内受控工具、需审批操作的允许与拒绝、取消、断线、冷重开、资源清理。工具、Plan、权限档位、站点兼容、委派和工作树写入按组合分别出证。未证实的选项保持不可用，单个运行时缺失时其他已验运行时可独立工作。首版缺任何目标的基础验收须列为缺口。
4. **控制与发布**　先对齐 [SPEC §8.1.1](../spec/SPEC.md) 的进程与转发器登记，以及 SDK 依赖和资产归属，再按阶段启用。对话续接使用 Corax 本地 History。原生审批仅归本次请求。所有 Corax 派发的工作区副作用继续按已批准的不可变修订、身份、能力及范围核对，拒绝后不得改道。没有匹配驱动或核验失败时返回 `capability_unavailable` 或 `binding_changed`，不自动改选运行时、模型、账号或站点。
