# 0196 · Agent 通过 CLI 执行，用户按中转站选择模型

**状态**　产品方向及选模流程已确认。本文记录 [1.1 改造计划](../PLAN_1.1-cli-model-routing.md) 的设计边界。涉及外部请求、凭据、权限及清理的实现按 [SPEC](../spec/SPEC.md) 与固定版本实测逐项开放。

## 起因

改造前的 [Provider 服务](../../apps/runner/src/providers/service.ts) 保存或刷新时会重新获取整份模型目录。[模型选择器的数据源](../../apps/desktop-ui/src/features/workbench/composer-models.ts) 将目录展开为选项，按分类决定图标分组。用户需要先决定使用哪些模型，只验证选中的部分，并在同一个对话里区分中转站 A 与 B 的同名模型。

改造前的 [工作区服务](../../apps/runner/src/server/index.ts) 在监听前启动 Codex，[启动入口](../../apps/runner/src/main.ts) 将其退出与 Runner 生命周期关联。[对话准入](../../apps/runner/src/server/turn-admission.ts) 还允许单独的 API 目标。左下角的桥接状态无法说明用户所选 CLI 是否可执行。

## 本轮决定

1. **执行方**　Corax 提供统一图形界面和后台进程管理，用户选择的本机 Agent CLI 负责对话、任务及其原生工具循环。旧版 [0151](0151-agent-connection-methods.md)、[0192](0192-provider-transports.md) 中的通用 API 直连目标纳入迁移。目录读取和经用户确认的兼容性检测属于设置操作。保留连接协议以核验目标，本轮排除协议转换代理和隐式回退。
2. **配置来源**　按 [0138](0138-global-corax-provider-configuration.md) 在应用内跨项目保存配置。扩展 [0156](0156-local-agent-config-discovery.md)、[0157](0157-local-api-model-catalog.md) 的目录预览，逐来源确认可导入的非敏感连接设置。自定义连接使用 Corax 的配置副本，官方登录交由对应 CLI 保管。导入和检测分开，授权发现只覆盖目录读取。
3. **用户选择**　手动添加、首次引导和本机导入遵循同一规则。先展示候选，勾选后按批次精确验证。只有用户选择且通过兼容性检测的组合进入对应 Agent 的可用列表。刷新目录、修改名称、重启和搜索均不得触发模型探测。检测失败允许逐项重试。
4. **模型身份**　唯一名称用于展示。桌面选项以 Agent、连接 UUID、精确模型 ID 区分。模型品牌与旧分类只用于展示。运行时另绑定认证方式、协议、配置修订、工作区、对话、轮次和实例代次。切换仅影响本对话下一轮，实际接收方按每轮事实记录。
5. **会话与权限**　按 [0027](0027-corax-conversation-and-model-selection.md) 使用 Corax 本地历史。跨服务材料按 [0025](0025-workbench-boundaries.md) 确认。按 [0024](0024-native-agent-workbench.md) 区分原生审批与编排批准。模型验证只证明已测能力，工具、权限、审批、恢复和清理逐项实测。第二真实运行时按 [0026](0026-1.0-harness-release-boundary.md) 单独取证。

## 实施合同

- **外部检测**　[0175](0175-provider-onboarding.md) 的普通引导与获取目录继续保持零推理。新增「检测并加入」作为单独的显式操作。按 SPEC §4.1 先定义探针版本、目标集合、请求上限、费用提示、隔离与清理清单，登记意图并取得对应确认。以请求 ID 去重。无法确定结果的尝试留待用户核对。
- **多协议与导入**　现行 SPEC §8.1 绑定单个连接的显式协议，0157 限制本机地址和密钥用途。实施前须先对齐规范，写明用户确认后的地址保存范围、同一站名下各已核验协议的独立身份和凭据归属、替换及卸载规则。协议检测限用户确认的目的地和候选接口。跨地址不得复用旧 Key。沿用现有系统凭据库，暂按用户补填独立 Key 设计。
- **真实 CLI**　分别核对 Codex app-server 的启动覆盖、Claude Code 原生 Messages 的目标与凭据隔离、[Gemini CLI ACP](0193-gemini-acp-without-account-auth.md) 的自定义地址支持。T3 提供实例和模型身份的设计参考，Alma 提供启动时注入配置的参考。ACP 适配器环境变量、模型目录、握手或图标均不能替代真实 CLI 的目的地验证。

验收按[本轮计划](../PLAN_1.1-cli-model-routing.md)执行。历史验收记录仅对应原构建，旧库迁移和新路由分别留证。

## 2026-12-31 · 实施及验证范围

- 协议 envelope 沿用 v1，路由版本独立。设置库用 model_routing 保存来源、目录修订和逐模型结果，用 model_intent 去重，用 model_check_lease 串行化同站检测。跨进程回执校验模型、请求 ID 和修订。中断保留未知状态，30 秒租约到期后可显式重试。
- 设置与引导共享配置表单及勾选组件。每次只提交已确认集合中的单项。自动模式每项最多各一次 Responses、Messages，显式 Anthropic 和 Gemini 各检测本协议。导入保存经预览的地址和非敏感来源字段。重命名维持 UUID。
- 工作区按需启动默认 Codex，启动前同步把 deferred 更新为 spawning。崩溃后只回收严格匹配且已核对 Runner 退出的未启动记录，启动中身份不明时保留现场。各站独立进程、单轮令牌与监听，原生协议逐事件核对模型。普通 Codex 对话走 0141 用户线程，任务使用临时线程，Corax 管理会话连续性。
- 回合记录从准入时保存站名与目标引用。自定义站的普通项目对话按 [0197 · Codex](0197-codex-relay-permissions.md) 和 [0198 · Claude Code 与 Gemini CLI](0198-agent-relay-permissions.md) 逐版本开放权限与工具审批。受控脚本和发布限制见[1.1 验收](../acceptance/1.1/cli-model-routing.md)。
