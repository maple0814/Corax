# Corax 1.1 · Provider 模型与 Agent 分类计划

> 本轮选模与执行规则见 [CLI 与中转站改造计划](PLAN_1.1-cli-model-routing.md)。下面的关键词分类和用户标注仅提供展示信息，可选目标由用户勾选、兼容性结果和实际 CLI 能力共同决定。

状态：实施中。CP11-PA 至 CP11-PD 的本地切片已完成；本机 Codex/Claude 配置联合发现按 [0156](decisions/0156-local-agent-config-discovery.md) 实施；CP11-PE/PF 的真实跨 Agent 运行仍未完成。

### CP11-PA 回归 · 原生目录误报接口不兼容

- 范围：本机模型列表与分类键统一按 Codex 原生 ID 合同解码。发现失败、不可用、过期分别提示；重读时移除旧预览，仅有本机配置也视为已初始化。
- 不做：不放宽兼容 API 校验，不改写或跳过原生模型，不自动导入，不读取原生凭据或修改用户数据。
- 验收：含方括号的合法模型可经发现、显式导入、重开原样读回；保留路由标识、越界分类键和非法目录被拒绝。用隔离 Provider Runner 复测本机真实目录与清理，和桌面窗口验收分开记录。

### CP11-PA2 · 本机 Codex 与 Claude Code 配置联合发现

- 范围：受控读取 Codex app-server 公开目录和 Claude Code `settings.json` 的公开模型字段；匹配模型到 Agent；弹窗按 Agent 图标/名称分组；显式确认后导入多个来源。
- 不做：不读取凭据、History 或 session，不宣称 Claude Code 真实执行能力，不因配置发现自动开启 Claude adapter。
- 验收：两个来源可部分成功、模型分组可核对、取消不写入、确认后重启读回来源和模型。Claude Code 执行仍单列真实运行时门禁。

## 当前实现进度

- 已新增协议级 `ModelAgentClassification`，支持 `codex`、`claude-code`、`deepseek`、`kimi`、`glm`、`gemini`、`grok`、`qwen` 和显式 `unknown`。
- 已新增按模型 ID 的系统关键字分类器：`gpt`/`sol`/`astra` → Codex，`claude`/`sonnet`/`opus` → Claude Code，`deepseek` → DeepSeek，`kimi` → Kimi，`glm` → GLM，`gemini`/`genimi` → Gemini，`grok`/`gork` → Grok，`qwen` → Qwen；匹配不区分大小写，未知模型保持 unknown。
- 已为 Provider 增加可选的 `modelAgents` 映射，兼容没有分类数据的旧 Provider。
- 新保存或刷新模型目录时会生成分类建议；用户覆盖通过 `provider.manage/classify` 按单模型持久化，来源记录为 `user/confirmed`。
- 已让模型菜单在存在分类数据时按 Agent 分组；没有分类数据的旧 Provider 继续使用原有 Provider 分组行为。
- 首次配置使用独立引导（CP11-PA3），模型提供方设置保留日常管理和手动重开引导入口。
- 已补充协议、Provider 持久化和桌面模型分组测试。
- 已接入受控 Codex app-server 的本机发现：Provider-only Runner 通过固定 `initialize`/`model/list` 合同读取版本和公开模型目录，发现预览与显式导入分离，导入后的 `local.codex` 元数据保存在全局 Provider 数据库。
- 发现进程在启动前写入当前实例 manifest，停止后标记为 removed；发现 ID 仅在 Runner 内存中保留五分钟，过期后必须重新发现。

当前切片完成了首次配置 UI、分类确认 UI 和 Codex 本机发现；Claude Code 的本机发现和真实 Claude 运行时仍需公开合同与实测。

### 外部发现前置条件

本仓库已验证 Corax 通过受管 Codex app-server 的 `initialize` 与 `model/list` 读取版本和公开模型目录，但没有验证 Codex 配置文件中可安全导入的 Provider schema，也没有验证 Claude Code 的官方配置文件路径、字段格式或只读 discovery 命令。因此发现路径只复用已验证的 app-server 合同，不能扫描未知文件、复制认证文件或猜测 CLI 输出。

在开放 Claude Code 发现前必须补齐：

1. 若扩展 Codex discovery 的认证状态或其他字段，必须先固定对应版本的公开只读合同；当前模型目录和版本合同已锁定。
2. Claude Code 固定版本的官方 discovery/version 命令或配置 schema，并记录平台差异。
3. 发现结果、导入预览和凭据引用的协议类型与敏感字段边界。
4. 外部 CLI 发现进程的 owner、intent、超时、退出和清理证据；发现到的 CLI 本身属于 external，不能纳入 Corax 卸载。
5. macOS/Windows 实测证据后，才开放其他 Agent 的发现按钮；当前“读取本机已有 Provider”只执行已验证的 Codex app-server 路径。

本计划解决一个 Provider 提供多个 Agent 模型的问题。Provider A 可以同时返回 `gpt-6.2-sol` 和 `claude-4.5-sonnet`。Corax 必须按模型选择实际 Agent，不能把整个 Provider A 绑定到单个 Agent。

## 目标

1. Corax 首次启动时引导用户完成全局 Provider 初始化。
2. 用户可以手动配置 Provider，也可以读取并导入本机已有 Provider。
3. 读取模型目录后，Corax 根据模型 ID 给出 Agent 分类建议。
4. 用户可以确认或修改每个模型的 Agent 分类。
5. 模型选择器按 Agent 展示模型，并同时保留 Provider、模型和 Agent 的完整身份。
6. 同一个 Provider 可以在同一组对话中承载多个 Agent。
7. 用户切换模型时保留 Corax 对话上下文，并按照新模型的分类切换 Agent 路由。

Provider 配置属于 Corax 应用范围，保存在全局 Provider 数据库中。workspace 只负责工作目录、History、Context、Memory 和工作区副作用，不参与 Provider 读取和模型分类。

## 不做

- 不根据 workspace 选择结果决定 Provider 是否存在。
- 不把 Provider 名称直接当成 Agent 名称。
- 不把模型名称推断结果当成已验证的工具、权限或编排能力。
- 不修改 Codex、Claude Code 或其他 Agent 的原生配置文件。
- 不把 API Key、OAuth token 或其他密钥写入模型分类、History、日志或 URL。
- 不在没有用户确认时静默导入本机 Provider。
- 不因模型分类变化改写已经完成的对话或历史记录。

## 核心数据关系

```text
Provider
  ├─ endpoint
  ├─ credentialRef
  └─ models
       ├─ modelId
       ├─ agentId
       ├─ classificationSource
       ├─ classificationStatus
       └─ capabilities
```

Provider 代表连接和认证，Model 代表 Provider 返回的模型 ID，Agent 代表 Corax 用于处理该模型的适配器和运行语义。

示例：

```text
Provider A
├─ gpt-6.2-sol       → Codex Agent
├─ gpt-6.3           → Codex Agent
├─ claude-4.5-sonnet → Claude Code Agent
└─ claude-4.5-opus   → Claude Code Agent
```

模型引用必须保留 `providerId` 和原始 `modelId`。Agent 分类是独立字段，不能编码进展示名称，也不能只通过模型品牌图标推导。

## CP11-PA3 · 独立首次引导（替代自动打开设置页）

- 范围：启动动画与应用级列表检查并行。仅首次确认空列表进入独立引导。连接方式 → 本机按来源确认导入或通用 API 测试并获取模型 → 搜索、核对并保存新对话默认模型。跳过、重启恢复、未配置工作台入口、错误重试和语言切换都不依赖选择项目。
- 不做：不静默扫描、不复制原生凭据、不自动发送测试消息、不改已绑定会话。首次启动不开放尚未接入的原生账号授权；账号适配仍按 Agent 连接计划独立验收。
- 验收：已有连接不重复引导，加载失败和待清理不当空列表。取消探测不写入连接，选中来源以外的数据不写入，保存后核对默认值，过期和未知模型拒绝。覆盖中断、跳过后重进、明暗主题、双语及 320 / 768 / 1440px。真实服务与替身证据分列。见 [CP11-PA3 验收](acceptance/1.1/provider-onboarding.md)。

## 首次启动流程

```text
启动 Corax
  ↓
启动全局 Provider Runner
  ↓
读取 ~/.corax/data/providers/settings.sqlite
  ↓
检查 Provider 初始化状态
  ↓
首次确认空配置或上次中断时显示独立引导（已有连接、已完成或主动跳过直接进入工作台）
  ├─ 配置新的 Provider
  └─ 读取本机已有 Provider
  ↓
展示发现结果和模型分类建议
  ↓
用户确认或修改
  ↓
保存全局 Provider 和模型分类，选择新对话默认模型
  ↓
进入工作台，用户选择 workspace
```

本机 Provider 的读取必须是显式操作。发现阶段只读本机配置并返回脱敏结果，导入阶段才把用户选中的 Provider 保存到 Corax。没有发现结果时仍允许用户手动配置 Provider。

已有全局 Provider 的用户不重复进入首次引导。设置页提供“重新读取本机 Provider”，用于安装新 Agent、修改本机配置或重新验证模型目录。

## 模型分类器

分类器接收 Provider ID 和原始模型 ID，输出分类建议。它需要支持规范化、精确匹配、前缀匹配、正则匹配、别名匹配和规则优先级。

建议的分类来源优先级如下：

```text
用户对单个模型的覆盖
  > Provider 专属规则
  > 系统默认模型名称规则
```

分类结果至少包含：

```ts
type ModelClassification = {
  agentId: string;
  source: "user" | "provider-rule" | "system-rule" | "runtime";
  ruleId?: string;
  status: "confirmed" | "suggested" | "unknown";
};
```

默认规则可以根据高置信模型前缀给出建议，例如 `gpt-*` 建议归类为 Codex，`claude-*` 建议归类为 Claude Code。无法匹配、规则冲突或只包含供应商别名的模型进入“未分类”，不能静默归入某个 Agent。

分类结果只说明目标 Agent。工具调用、文件修改、权限审批、编排和用户输入请求等能力仍由 Agent 适配器和运行时能力探测确认。

## 设置页和模型选择器

Provider 设置页增加模型分类确认区域，展示：

| 模型 ID              | 建议 Agent  | 来源     | 状态   | 操作       |
| -------------------- | ----------- | -------- | ------ | ---------- |
| `gpt-6.2-sol`        | Codex       | 系统规则 | 待确认 | 修改       |
| `claude-4.5-sonnet`  | Claude Code | 系统规则 | 待确认 | 修改       |
| `team-default-large` | 未分类      | 无匹配   | 待分类 | 选择 Agent |

输入框旁的模型选择器按 Agent 分组，同时显示 Provider 和模型：

```text
Codex
  Provider A · gpt-6.2-sol
  Provider A · gpt-6.3

Claude Code
  Provider A · claude-4.5-sonnet
  Provider A · claude-4.5-opus
```

选择结果必须携带完整接收方身份：

```text
providerId + modelId + agentId
```

规划模型、执行模型、主 Agent 和用户当前模型的默认分配都必须引用这个完整身份，不能只保存 Provider 或裸模型名称。

## 换模和同组续聊

用户在同一 Corax 对话中从 `Provider A · gpt-6.2-sol · Codex` 切换到 `Provider A · claude-4.5-sonnet · Claude Code` 时：

1. 保留 Corax 对话组和本地 History。
2. 根据上下文预算重新装配发送给新 Agent 的上下文。
3. 创建新的执行载体或交接实例，并记录换模原因、来源和新接收方。
4. 不重放旧工具调用、审批决定或工作区副作用。
5. 将后续消息路由到新 Agent，同时在消息和运行记录中保留完整 Provider、Model、Agent 身份。

## 实施阶段

### CP11-PA · Provider 首次引导与本机 Codex 发现

范围包括全局初始化状态、手动配置入口、受控 Codex app-server 发现入口、发现预览和用户确认导入。

退出条件是首次打开能进入引导，手动配置和 Codex 本机读取两条路径都能完成，workspace 尚未选择时仍能保存全局 Provider，切换 workspace 后读取同一 Provider 数据库；发现失败和过期回执 fail closed。

### CP11-PB · 模型分类协议和持久化

范围包括模型记录、分类结果、规则来源、确认状态、用户覆盖和向后兼容旧 Provider 数据。

退出条件是同一个 Provider 可以保存 GPT 和 Claude 模型的不同 Agent 分类，旧的 Provider ID、模型 ID 和凭据引用保持有效，分类异常不会破坏 Provider 连接。当前协议、持久化和向后兼容测试已通过。

### CP11-PC · 分类器和规则管理

范围包括模型名称规范化、默认规则、规则优先级、冲突处理、未分类状态和单模型覆盖。

退出条件是命中、未命中、冲突、别名、大小写、供应商前缀和规则覆盖都有确定结果。当前系统规则和 unknown 边界测试已通过；分类器是纯逻辑模块，不能读取 workspace 或执行副作用。

### CP11-PD · 设置页分类确认

范围包括模型列表、Agent 分类建议、确认、修改、批量修改、重新读取和错误状态。

退出条件是用户能看见每个模型的分类来源，能修正错误分类，未分类模型不会被伪装成 Codex 或 Claude Code。当前设置页下拉确认、首次引导和双语文案已接入。

### CP11-PE · 模型菜单和路由

范围包括按 Agent 分组的模型选择器、完整接收方身份、Planner/Executor/主 Agent 分配和真实派发路由。

退出条件是 Provider A 的 GPT 模型进入 Codex 路由，Claude 模型进入 Claude Code 路由，同一 Provider 的不同模型不会串用 Agent 适配器。

### CP11-PF · 换模续聊

范围包括同组上下文装配、Agent 交接、换模后的身份记录、旧任务保护和重启恢复。

退出条件是同一对话中至少完成 GPT → Claude Code → GPT 的往返，消息顺序、上下文边界、Provider、Model、Agent 身份和工作区副作用均可核对。

## 验收矩阵

1. 空 Provider 数据库首次打开显示引导，不要求先选择 workspace。
2. 手动配置 Provider 后，A 和 B 两个 workspace 读取相同的 Provider 和模型分类。
3. 从本机读取 Codex 后，用户可以在预览中确认导入公开模型目录；发现阶段不改变 Provider 数据库。
4. 一个 Provider 同时出现 GPT 和 Claude 模型时，模型分类结果正确分组。
5. 模型名称未匹配规则时显示未分类，不自动伪装成某个 Agent。
6. 用户修改单个模型分类后，重新读取 Provider 不覆盖用户确认结果，除非用户明确重置。
7. 同一 Provider 下的 GPT 和 Claude 模型使用不同 Agent 路由。
8. 模型菜单显示 Provider、Model 和 Agent，不能只显示裸模型名。
9. 同组换模保留 Corax History，不重放旧工具、审批或副作用。
10. Provider 凭据只存在系统凭据库，模型分类和路由日志不包含密钥。
11. workspace 删除、切换或重启不会删除或替换全局 Provider 和模型分类。
12. 发现失败、目录为空、规则冲突、Provider 不可用和分类保存失败都有稳定错误，不能静默采用旧分类。

## 现有代码差距

当前 `ProviderInfo.models` 仍是 `string[]`，见 [providers.ts](../packages/protocol/src/providers.ts)。`model-brand.ts` 只用于模型品牌展示，不能承担 Agent 路由。Provider-only Runner 目前只读取 Corax Provider SQLite，还没有本机 Provider 发现和首次引导状态。因此本计划需要新增模型分类协议、Provider 发现命令、持久化映射、设置页确认流程和模型菜单路由，现有 Provider 全局化边界继续保留。
