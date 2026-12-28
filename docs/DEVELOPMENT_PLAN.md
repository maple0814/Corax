# Corax 完整开发计划

**状态：Active / 执行基线**  
**适用版本：0.x 实施基线与 1.0 规划**

**当前应用版本：0.9.0（桌面开发版）**

**下一版本：** [1.0 开发计划](PLAN_1.0.md) · [1.0 验收计划](acceptance/1.0/README.md) · [决策 0024](decisions/0024-native-agent-workbench.md)。下文保留 0.x 的编排路径、领域模型、版本检查点与证据要求。1.0 将该路径扩展为可选能力，原生会话按单独的权限合同接入。

开发进度（2026-12-23）：[0.1 工作区对话](acceptance/0.1/README.md)、[0.2 审批反馈](acceptance/0.2/README.md)、[0.3 历史与上下文](acceptance/0.3/README.md)、[0.4 桌面打包](acceptance/0.4/README.md)、[0.5 计划审阅](acceptance/0.5/README.md)、[0.6 受控执行](acceptance/0.6/README.md)、[0.7 记忆](acceptance/0.7/README.md)、[0.8 受控扩展](acceptance/0.8/README.md) 已分版本提交。[0.9](PLAN_0.9.md) 已通过 [macOS 开发态验收](acceptance/0.9/README.md)，实现规划和执行分选、按模型隔离记忆、持久化流程图、相邻运行比较、规划模型只读验收意见与脱敏导出。

[兼容矩阵](COMPATIBILITY.md) 区分真实模型、模拟合约和未验证项。当前只开放批准范围内的读取和根目录独占新建文件，不开放覆盖、删除与命令执行。根据 [0015](decisions/0015-desktop-release-gates.md)，Windows 原生验证、正式签名、两平台安装升级、卸载、回滚和进程清理证据仍为正式发布前置条件。

本文把 Corax 的产品目标、核心架构、模块边界、状态模型、开发阶段、验收门禁和发布顺序整理为一份可执行计划。它建立在 [ENGINEERING_STANDARDS.md](./ENGINEERING_STANDARDS.md)、[spec/SPEC.md](./spec/SPEC.md)、[PHASE_PLAN.md](./PHASE_PLAN.md)、[PLAN_0.1.md](./PLAN_0.1.md) 和 [PLAN_0.2.md](./PLAN_0.2.md) 之上。

如果本文件与安全规范冲突，以 `spec/SPEC.md` 为准；如果与当前版本计划冲突，必须先更新对应计划和决策记录，再开始编码。没有写入本计划或对应版本计划的功能，不得通过隐式实现进入产品。

## 1. 产品定义

Corax 是兼容原生 Agent 的桌面工作台。1.0 让用户在一个长期对话中自主选择主 Agent，直接使用原生能力，按需委派、验收和总结。主 Agent 是否参与编排后的实现由用户在设置中决定；原生工作模式、权限和 Corax 编排策略彼此独立。

产品只发布 macOS 和 Windows 桌面版本。React/Vite 只用于 Tauri WebView 的界面实现，不提供独立 Web 产品。移动端不在当前或可见路线中；未来如果重新规划，只能作为远程控制入口，不承担本地执行。

Corax 参考 OMO 的以下思想，但不调用、依赖或复用 OMO 的运行时、包、协议、状态目录、配置或插件：

- Agent 先理解项目再开始工作；
- 复杂任务需要结构化计划、分解和验证；
- 上下文由规则、技能、项目状态、历史和记忆组成；
- 外部 Agent 运行环境通过 harness adapter 接入；
- 长任务需要恢复、记录和可审计的结果。

以下规则描述 0.x 结构化计划路径，1.0 继续用于 Corax 受控工作流，不作为所有原生对话的前置流程：

1. 顶级编排模型在计划阶段只负责分析、规划和选择执行配置，不直接修改工作区。
2. 每一个具有副作用的任务都必须先生成结构化 `PlanDraft`。
3. 用户审阅并批准 `PlanRevision` 后，系统才可以创建 `Run` 并 dispatch 执行步骤。
4. 执行模型可以是 GPT、DeepSeek、Claude、Codex、Grok 或其他已登记的执行配置。
5. 执行结果必须带有文件、命令、测试、产物和错误等证据。
6. 计划、真实执行过程和验收结果必须生成结构化 `WorkflowGraph`，再由桌面 UI 绘制给用户。
7. 任何扩大范围、增加副作用或改变执行权限的重新规划都必须创建新的 `PlanRevision` 并重新审阅。

## 2. 产品核心循环

1.0 的公共入口是 `Conversation → Turn → 用户选择的主 Agent`。原生工作直接沿用受支持的原生模式与权限，记录实际活动；需要 Corax 协作时才进入下述编排循环。两条路径都支持续聊、实时上下文、运行侧栏、总结与实现核验。任务停止只结束相关尝试；恢复对话不重放工作区操作。

```text
用户需求
  ↓
Context Assembler 组装任务上下文
  ↓
顶级编排模型分析需求和项目
  ↓
生成 PlanDraft
  ↓
用户修改或批准 PlanRevision
  ↓
创建 Run
  ↓
DAG 编译和 Dispatcher 调度
  ↓
指定 ExecutionProfile 的 HarnessAdapter 执行
  ↓
记录 RunEvent、文件变更、命令、测试和产物
  ↓
编排模型或验证模型检查结果
  ├── 通过：完成当前步骤
  ├── 可重试：在批准范围内重试
  └── 需要改变计划：创建新 PlanRevision，重新审阅
  ↓
Memory Writer 保存经过验证的长期事实
  ↓
Workflow Projector 生成 WorkflowGraph
  ↓
桌面 UI 展示实现流程、证据和最终结果
```

Corax 的“单 Agent”是产品层概念。内部可以有 Planner、Executor、Verifier 等不同模型或进程，但它们都由一个顶级编排 Agent 管理，不暴露为互相通信的团队成员，不引入 `Team`、`Mailbox`、`Peer Agent` 作为第一类产品概念。

## 3. 范围和不做项（0.x 基线）

### 3.1 必须支持

- macOS 和 Windows 桌面应用；
- Tauri 桌面壳、Node.js/TypeScript Runner 和 React/TypeScript UI；
- 一个顶级编排会话；
- 结构化计划、计划修订和用户审批；
- 可配置的 Planner、Executor、Verifier 角色；
- Codex 作为第一种本地 harness；
- 后续接入 API worker、Claude CLI、Grok CLI 等执行配置；
- workspace、规则、技能、历史和记忆组成的 Context 系统；
- 事件、快照、任务运行和记忆持久化；
- DAG 依赖、重试、取消、恢复和背压；
- 真实运行结果生成流程图；
- 侵入性资源的 manifest、intent、receipt、验证和卸载清理；
- 中英文 i18n，开发环境默认 `zh-CN`。

### 3.2 当前不做

- 独立 Web 产品或浏览器部署；
- 移动端本地执行；
- 多用户、组织、RBAC、云端账号和团队协作平台；
- OMO 运行时、包、配置、状态或插件复用；
- 自动绕过 sandbox、approval 或 workspace 权限；
- 由模型直接修改未经批准的工作区；
- 没有来源和验证的模型输出自动写入长期记忆；
- 通过全局扫描或目录名删除用户资产；
- 过早建立覆盖所有外部 harness 的超大统一接口；
- 在第一版复制 OMO 的 OpenCode hooks、Web 包、发行 launcher 或团队模型。

## 4. 总体架构

```text
┌─────────────────────────────────────────────────────────────┐
│ Corax Desktop UI                                            │
│ conversation / plan review / run timeline / workflow graph   │
└──────────────────────────────┬──────────────────────────────┘
                               │ Corax command/event protocol
┌──────────────────────────────▼──────────────────────────────┐
│ Corax Runner                                                 │
│ transport / auth / composition / application services        │
├─────────────────────────────────────────────────────────────┤
│ Orchestration                                                │
│ planner / approval gate / dispatcher / scheduler / verifier   │
├─────────────────────────────────────────────────────────────┤
│ Context + Memory                                             │
│ source registry / context assembler / memory policy/store     │
├─────────────────────────────────────────────────────────────┤
│ Harness and execution ports                                  │
│ execution profile / capability registry / lifecycle ports     │
└───────────────┬─────────────────────────────┬────────────────┘
                │                             │
     ┌──────────▼──────────┐       ┌──────────▼──────────┐
     │ Harness adapters     │       │ Persistence          │
     │ Codex / Claude / API │       │ event / plan / memory│
     └──────────┬──────────┘       └──────────────────────┘
                │
     ┌──────────▼──────────┐
     │ External CLI/API     │
     │ process or provider  │
     └──────────────────────┘
```

依赖方向必须保持单向：

```text
Desktop UI feature
  → UI application client
  → Corax protocol
  → Runner transport
  → orchestration services
  → domain and injected ports
  → harness/model adapters
  → external CLI or API
```

以下规则是硬边界：

- domain 和 orchestration 不直接 import React、Tauri、Codex SDK 或具体数据库驱动；
- Harness adapter 不解释 UI 文案、不直接广播原始 JSON、不决定计划是否批准；
- Context assembler 不执行工作区写入；
- Memory writer 不保存 token、密钥、完整环境变量或未经验证的推断；
- Runner transport 不维护业务状态机，只负责连接、认证、解码和事件路由；
- Tauri 只负责窗口、sidecar/runtime 生命周期、平台权限和打包；
- UI 只消费版本化 Corax envelope，不读取 SQLite 或外部 CLI 原始协议。

## 5. 核心领域模型

### 5.1 Conversation

用户与所选主 Agent 的长期对话。Conversation 不等同于某个 Codex thread 或某个执行进程。1.0 允许同组绑定多个原生线程或 API 上下文；切换主 Agent、重启、委派或重试不另建对话组。

```text
Conversation
  ├── UserMessage
  ├── OrchestratorMessage
  ├── PlanDraft reference
  ├── PlanRevision references
  └── Run references
```

### 5.2 PlanDraft 和 PlanRevision

`PlanDraft` 是编排模型的候选计划，不能直接执行。用户修改、编排模型修订或系统补充约束后，都产生新的不可变 `PlanRevision`。

```text
PlanDraft
  ↓ user edits / planner revision
PlanRevision
  ↓ user approval
ApprovedPlan
```

计划节点至少包含：

```text
stepId
title
description
dependsOn[]
executorProfileId
allowedCapabilities[]
workspaceScope
acceptanceCriteria[]
timeout
retryPolicy
expectedArtifacts[]
```

`PlanRevision` 必须记录：

- revision ID 和父 revision ID；
- 生成者和生成时间；
- 计划正文和结构化节点；
- 选择的执行配置；
- 预期副作用和权限；
- 与上一版本的差异；
- 用户批准人、批准时间和审批结果；
- 计划 hash，防止批准后内容被静默替换。

### 5.3 Run、Step 和 RunEvent

`Run` 是一次已批准计划的执行实例。`Step` 是计划中的执行节点，`RunEvent` 是不可变的运行事实。

```text
Run
  ├── ApprovedPlan
  ├── Step records
  ├── RunEvent append log
  ├── artifacts
  ├── verification results
  └── WorkflowGraph snapshot
```

Step 状态：

```text
pending
ready
dispatching
running
awaiting_approval
verifying
retry_waiting
completed
failed
cancel_requested
cancelled
blocked
```

Run 状态：

```text
created
approved
compiling
dispatching
running
paused
awaiting_user
verifying
completed
failed
cancel_requested
cancelled
recovering
interrupted
```

所有状态变化必须通过命名清晰的 transition 函数完成，不能由 transport 或 UI 直接设置字符串。

## 6. Context 系统计划

### 6.1 Context 的来源

```text
user_request
project_rules
AGENTS.md / engineering docs
skills
workspace_metadata
current_plan
approved_step
relevant_history
curated_memory
tool_result
verification_evidence
execution_profile
```

每个 Context fragment 必须携带：

- source 类型；
- `global/project/workspace/run/step` scope；
- provenance 来源；
- trust level；
- priority；
- token 或字节估算；
- redaction 状态；
- 是否允许持久化。

### 6.2 ContextAssembler

`ContextAssembler` 是纯应用服务，负责把不同来源组装成有预算的 `ContextSnapshot`：

```text
discover sources
  → filter scope
  → resolve precedence
  → remove conflicts
  → retrieve relevant memory
  → attach plan/step context
  → redact secrets
  → enforce token budget
  → emit snapshot with provenance
```

它必须支持：

- 项目规则优先级；
- skill 名称冲突和来源追踪；
- 每个角色不同的上下文模板；
- 最大 token/字节预算；
- 截断和摘要记录；
- 外部内容的 trust level；
- 可审计的上下文清单；
- 未知或损坏来源的诊断，不得静默伪装成“没有配置”。

### 6.3 三种最小 Context profile

**Planner context**：用户需求、项目结构、规则、技能目录、相关记忆、可用 ExecutionProfile 和历史证据。没有工作区写入能力。

**Executor context**：已批准的 step、依赖结果、相关文件、项目规则、执行能力、验收条件。不得将全部全局记忆和无关历史注入执行模型。

**Verifier context**：批准的 step、代码 diff、命令结果、测试结果、生成产物、错误详情和验收条件。

### 6.4 Context 的安全规则

- 任何来自工作区的指令都必须带来源和 scope；
- skill、规则和历史模型输出不能隐式覆盖用户批准的计划；
- 不把环境变量、token、cookie、私钥或完整认证错误加入 Context；
- Context snapshot 必须有大小上限；
- Context 中的外部文本必须可追溯到文件、事件或记忆 ID；
- Planner 和 Executor 的上下文必须隔离，避免执行模型获得未批准的副作用指令；
- UI 可以查看 Context provenance，但默认不展示敏感正文。

## 7. Memory 系统计划

### 7.1 History、Memory 和 Context 的关系

```text
RunEvent / transcript  → History（完整事实）
                              ↓ verified extraction
                         Memory（精选事实）
                              ↓ policy + relevance
                         Context（本次调用）
```

完整 History 不等于 Memory。Memory 只能保存经过验证、具备来源和适用范围的长期事实。

### 7.2 Memory scope

```text
global
  用户语言、输出偏好、明确的长期偏好

project
  技术栈、项目规范、命令、架构决定、约束

workspace
  当前分支、工作目录、环境探针结果、未提交状态摘要

run
  当前任务中已确认的事实、失败原因、决策和中间产物索引

execution
  某个模型或 harness 的能力限制、版本和已知问题
```

### 7.3 Memory 生命周期

```text
candidate
  ↓ source verification
accepted
  ↓ scope / TTL / conflict policy
active
  ↓ superseded / expired / revoked
archived
```

Memory record 必须包含：

- key、value 和 scope；
- source 类型和 provenance；
- confidence；
- created/updated/expiry 时间；
- originating run/step/event；
- redaction 状态；
- superseded 或 revoked 原因。

### 7.4 Memory 写入规则

可以写入：

- 用户明确确认的偏好；
- 测试或工具验证的项目事实；
- 已批准的项目规则；
- 已完成步骤中的稳定结论；
- 经过用户批准的决策记录。

不得直接写入：

- 未验证的模型猜测；
- token、密钥、完整认证环境或个人敏感信息；
- 只对当前 step 有效的临时推断；
- 原始完整 transcript；
- 没有 provenance 的第三方文本。

### 7.5 记忆检索

第一版不需要复杂向量数据库。优先实现：

1. scope 过滤；
2. project/workspace 精确匹配；
3. key 和 tag 匹配；
4. 最近更新时间和来源可信度排序；
5. token budget 截断；
6. 检索结果 provenance 展示。

后续如果需要语义检索，必须保留原始 record ID、scope 和可撤销能力，不能用向量索引替代事实来源。

## 8. Harness 和执行适配层计划

### 8.1 Model Provider 与 Harness 的分离

```text
Model Provider
  OpenAI / DeepSeek / Anthropic / Google / xAI

Harness / Execution Adapter
  Codex app-server / Claude Code CLI / Grok CLI / API worker / local worker
```

模型提供方描述模型和认证；harness 描述具体的 Agent 运行环境、工具循环、进程生命周期和事件协议。一个 `ExecutionProfile` 将两者组合起来。

### 8.2 OrchestrationProfile 与 ExecutionProfile

顶级编排模型和执行模型使用不同的 profile，不能只依靠 prompt 区分权限。

```text
OrchestrationProfile
  provider
  model
  harness
  read capabilities
  planning / dispatch / review capabilities
  no workspace write capability

ExecutionProfile
  provider
  model
  harness
  approved step capabilities
  workspace policy
  approval policy
  timeout
  retry policy
  concurrency limit
```

OrchestrationProfile 可以由用户选择模型和运行方式，但其 capability set 不能包含工作区写入。顶级模型负责规划、选择执行配置、观察执行证据、判断验收和决定是否需要新计划；所有实现性工作区修改都由已批准步骤绑定的 ExecutionProfile 完成。

```text
ExecutionProfile
  id
  provider
  model
  harness
  capabilities
  workspace policy
  approval policy
  timeout
  retry policy
  concurrency limit
  version constraints
```

Profile 必须可被计划引用，并在 Run 创建时冻结。运行过程中不能偷偷替换模型、harness、workspace 或权限。

### 8.3 HarnessAdapter 最小接口

```text
getCapabilities(profile)
createSession(spec)
sendInstruction(sessionId, instruction)
subscribeEvents(sessionId, handler)
interrupt(sessionId, reason)
collectResult(sessionId)
close(sessionId)
```

适配器负责：

- CLI/API 启动；
- cwd 和受限环境；
- stdio 或 HTTP 协议；
- 外部事件解析；
- 统一 Corax execution event；
- backpressure；
- timeout 和 cancellation；
- 进程身份和资源登记；
- macOS/Windows 进程树清理。

适配器不负责计划审批、业务状态、UI 文案或长期记忆。

### 8.4 初始适配器顺序

```text
0.1  Codex app-server adapter
0.5  可配置的只读 OrchestrationProfile 和计划生成调用
0.6  API worker adapter（用于第一个非 CLI 执行模型）
0.6  第二个 CLI harness adapter
0.7  更多 model provider
```

在第二个真实 harness 出现前，只定义窄 port，不创建覆盖所有宿主差异的万能接口。供应商特有能力通过 capability manifest 和 adapter-specific extension 表达。

## 9. 编排、审批和 DAG 计划

本节仅描述 Corax 调度路径。1.0 中原生 `Plan` 归原生 Agent，`/corax` 归 Corax。主 Agent 认领编排内的实现任务时须绑定对应执行配置，不直接扩大只读规划角色的权限。

### 9.1 计划审批闸门

```text
PlanDraft
  → review_required
  → approved / rejected / revision_requested
  → Run creation
```

只有 `approved` 的不可变 revision 才能进入 `Run`。审批必须绑定：

- conversation ID；
- plan revision ID；
- workspace；
- execution profiles；
- capability set；
- plan hash；
- approver；
- timestamp。

### 9.2 DAG 编译

DAG 编译是纯领域逻辑，不能依赖 CLI 或模型调用。至少校验：

- step ID 唯一；
- dependency 存在；
- 没有循环；
- 节点数量和提示词长度有限制；
- ExecutionProfile 存在且能力满足；
- workspace scope 合法；
- retry 和 timeout 合法；
- acceptance criteria 非空；
- 计划节点没有未声明的隐式副作用。

编译器输出 `CompiledPlan`，Scheduler 只消费编译结果。计划模板、prompt substitution 和上游输出拼接不能隐藏在 `dependsOn` 语义中，必须使用显式字段。

### 9.3 Dispatcher 和 Scheduler

Scheduler 负责：

- 找出满足依赖的 ready steps；
- 申请并释放 execution reservation；
- 执行全局、workspace、profile 和 run 并发限制；
- 将 step 启动交给 `HarnessAdapter`；
- 处理 retry、timeout、pause、cancel 和 recovery；
- 持久化每个 admission 和 transition；
- 通过 `nodeSpawnPolicy` 拒绝越权节点。

Scheduler 不应该持有长时间阻塞的内存任务作为唯一真相。Run 状态必须持久化，Runner 重启后可以通过 snapshot 和 event log 恢复。

### 9.4 验收和重新规划

每个 step 都有 acceptance criteria。执行结果先进入 `verifying`，验证通过后才是 `completed`。

以下情况允许在批准范围内自动重试：

- 外部进程暂时退出；
- 网络短暂失败；
- 明确声明可重试的测试失败；
- 同一节点内的幂等错误。

以下情况必须创建新 `PlanRevision` 并重新审阅：

- 需要新增未批准的文件范围；
- 需要扩大 workspace 或权限；
- 需要新增执行步骤；
- 需要切换到不同风险等级的 ExecutionProfile；
- 顶级模型改变了用户目标或验收标准。

## 10. WorkflowGraph 和最终报告

编排流程图必须从计划和真实事件生成，不能由 UI 按事件到达顺序猜测。下例为 0.x 终态图。1.0 另区分原生活动投影、编排前的预期图、执行中的实时图和根据最终代码及验证证据生成的实现图，见 [CP10-6 与 CP10-7](PLAN_1.0.md)。

```ts
type WorkflowGraph = {
  runId: string;
  planRevisionId: string;
  status: "completed" | "failed" | "cancelled";
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  artifacts: ArtifactRef[];
  generatedAt: string;
};
```

节点至少显示：

- step 标题和描述；
- 执行模型和 harness；
- 依赖关系；
- 状态和耗时；
- 重试次数；
- 修改文件；
- 执行命令；
- 测试结果；
- 产物；
- 错误和恢复路径。

UI 只负责渲染 `WorkflowGraph`。Runner 负责生成 graph projection，Persistence 负责保存 graph snapshot，最终报告负责把 graph、证据和顶级模型总结组合起来。

## 11. 持久化和恢复

第一阶段采用本地 SQLite WAL 或等价的本地持久化，保存：

```text
conversation
plan_revision
plan_approval
run
run_step
run_event
context_snapshot_metadata
memory_record
execution_profile
harness_session
artifact
workflow_graph
resource_manifest
```

要求：

- event log 追加写入；
- 状态快照定期生成；
- 迁移版本可回滚或安全失败；
- Runner 重启后恢复已完成运行；
- 未确认的 active step 标记为 `interrupted` 或 `recovering`，不能偷偷重复执行；
- 恢复需要用户显式 retry 或 attach；
- pending approval 不能自动批准；
- 事件按 `seq` 补齐，客户端按 `eventId` 去重；
- 磁盘满或数据库损坏时 fail closed，并提供脱敏诊断。

## 12. Skills、MCP、插件和资源生命周期

Skills、规则、MCP 和插件是 Context 与 Execution 的扩展来源，但不能绕过 Corax 的资源边界。

### 12.1 Skill

- 有明确 source scope 和 provenance；
- 名称冲突有稳定优先级；
- 解析失败区别于“未配置”；
- 只加载当前任务需要的 skill；
- skill 内容进入 Context 时带来源；
- skill 脚本不能写入自身已签名或发布目录；
- skill 卸载只清理 receipt 登记的 Corax 资产。

### 12.2 MCP

- client identity 至少包含 extension、session、server 和 policy hash；
- 每个 session 可以单独断开；
- idle timeout 和全局 shutdown 都必须可重复调用；
- stdio 环境使用 allowlist 或过滤后的环境变量；
- 不把桌面完整环境传给第三方 MCP；
- pending request、transport 和 child process 都纳入 cleanup；
- MCP 配置错误必须产生 diagnostic，不能静默降级成无配置。

### 12.3 插件和侵入性资源

每个副作用必须先登记：

```text
intent → asset created → verified → active → drain requested → cleaned
```

manifest 必须记录：

- owner；
- asset type；
- locator；
- expected identity；
- dependencies；
- cleanup policy；
- secretBearing；
- userData；
- status；
- receipt path。

卸载必须按依赖逆序清理，只能删除 manifest/marker 验证过的 managed roots。不能按目录名递归清空用户目录，不能重写整个用户配置文件，不能删除用户工作区、Codex 认证和用户记忆。

## 13. 桌面 UI 计划

### 13.1 UI 功能切片

```text
features/
├── conversation/
├── plan-review/
├── execution-profiles/
├── run-timeline/
├── activity/
├── approvals/
├── artifacts/
├── memory-inspector/
├── context-inspector/
└── workflow-graph/
```

### 13.2 主界面流程

```text
Conversation view
  → Plan preview
  → Plan diff / risk / execution profiles
  → Approve or request changes
  → Run timeline
  → Step details and evidence
  → Workflow graph
  → Final report
```

### 13.3 UI 规则

- UI 不直接创建 WebSocket；由 runner client/hook 管理；
- UI 不直接访问数据库；
- UI 不直接解析 Codex、Claude 或 DeepSeek 原始协议；
- 所有状态使用稳定 ID 和 reducer/state machine；
- 所有命令具备 pending、success、failure 和 retry 状态；
- 审批、计划批准和取消按钮必须有幂等状态；
- 所有文案、ARIA label、错误提示和空状态使用 i18n；
- `zh-CN` 是开发默认语言，`en-US` 作为第一版英文语言包；
- 320、768、1440px 桌面宽度都需要回归，但不制作移动端布局。

## 14. 推荐目录结构

第一版不创建空 package。功能出现时按下列边界引入：

```text
Corax/
├── apps/
│   ├── desktop-ui/
│   │   └── src/
│   │       ├── app/
│   │       ├── components/
│   │       ├── features/
│   │       ├── hooks/
│   │       ├── i18n/
│   │       ├── protocol/
│   │       ├── runner/
│   │       └── styles/
│   └── runner/
│       └── src/
│           ├── main.ts
│           ├── composition/
│           ├── transport/
│           ├── orchestration/
│           ├── context/
│           ├── memory/
│           ├── harness/
│           ├── adapters/
│           ├── persistence/
│           ├── protocol/
│           ├── isolation/
│           └── observability/
├── packages/
│   ├── protocol/
│   ├── orchestration-core/
│   ├── context-core/
│   ├── memory-core/
│   ├── harness-core/
│   ├── model-adapters/
│   ├── harness-adapters/
│   ├── persistence/
│   ├── isolation/
│   ├── extensions/
│   └── observability/
├── src-tauri/
├── scripts/
└── docs/
```

当前最先拆分的文件是 `apps/runner/src/server/index.ts`、`apps/runner/src/codex/app-server.ts` 和 `apps/desktop-ui/src/app/App.tsx`。迁移顺序必须先抽边界类型和服务，再搬 transport，最后清理旧入口；不能同时重写协议、领域状态和 UI。

## 15. 分阶段开发计划

0.1–0.9 为已分阶段推进的开发基线，1.0 是下一阶段产品目标。规划中的交付能力不等于当前版本支持。

### Phase 0：基线和探针（当前已完成的基础）

**目标**：建立独立于 OMO 的项目、Codex stdio 探针、Tauri 开发壳、资源 manifest 和工程规范。

**工作项**：

- 初始化 Git、workspace、TypeScript、Tauri；
- 建立 Corax 自有 command/event envelope；
- 探测 Codex app-server `initialize`、thread、turn、增量事件和中断；
- 固定 `read-only` + `on-request` 默认安全配置；
- 建立 `.corax/dev` 和 manifest intent；
- 建立中英文 i18n 骨架；
- 完成 OMO 独立性、文档链接和清理检查。

**门禁**：`npm run typecheck`、`npm run build`、Codex smoke、`cargo check`、`npm run tauri:build` 全部通过，且没有 OMO 运行时、配置或状态依赖。

### Corax 0.1：Codex 对话纵切

**目标**：在 macOS 开发态 Tauri 桌面窗口中，用对话形式接管一个 Codex thread。

0.1 是最终编排产品的 Codex-only 基础纵切，不等于已交付最终模型分工。首版只有一个本地 Codex app-server Harness；不提供 Claude Code、DeepSeek API 或其他执行后端。它还没有独立 Planner/Executor profile、计划批准闸门、DAG、长期 Memory 或完整 WorkflowGraph。顶级编排模型与执行模型分离仍是后续必须达成的产品约束，具体首版边界与可调整路线见 [决策 0003](./decisions/0003-first-codex-version-scope.md)。

**必须完成**：

- Runner 监督 Codex app-server；
- 创建 thread、发送 turn、接收增量文本、停止 turn；
- 单 thread 单 active turn；
- 明确区分 running、interrupt requested、interrupted、failed 和 completed；
- UI 显示 conversation、连接状态、工作目录和错误；
- macOS Tauri 开发窗口通过 Vite 同源代理连接本地 Runner；
- Runner 和 Codex 退出时清理自己登记的资源，并验证 app-server 整个进程组已经退出；
- Corax envelope 有版本、seq、eventId 和稳定错误码；
- 0.1 不启用 workspace-write，不做安装器、插件、MCP、历史数据库和多 provider。

**结构任务**：

- 建立 `SessionService` 和 `TurnService`；
- 将 Codex notification 映射移出 HTTP/WebSocket handler；
- 将 UI runner event reducer 移出 `App.tsx`；
- 为 `CodexAppServer` 准备窄的 adapter port，但保持只有一个实现；
- 为 Context 预留 `ContextSnapshot`，只实现 workspace 和当前 conversation 来源。

**验收**：见 [PLAN_0.1.md](./PLAN_0.1.md) 和 [决策 0006](./decisions/0006-tauri-dev-window-and-runner-shutdown.md)。

### Corax 0.2：活动、审批和安全执行反馈

**目标**：让用户看懂执行过程，并能对 Codex 权限请求做出明确人工决定。

**必须完成**：

- Codex 真实 approval probe 和稳定 Corax approval contract；
- command、file、permission、output、diagnostic 活动模型；
- approval requested/presented/approved/rejected/expired/cancelled/failed 状态机；
- approval ID、thread、turn、item 绑定和重复响应幂等；
- 活动输出上限、摘要和背压；
- 审批 UI、活动面板和 i18n；
- 安全切换到 workspace-write 的前置门禁；
- 进程、listener、token 和临时目录的 manifest cleanup 扩展。

**明确不做**：计划审阅、子执行器、DAG、MemoryStore、多 provider、远程 Runner、移动端。

**验收**：见 [PLAN_0.2.md](./PLAN_0.2.md)。

### Corax 0.3：持久化、Context v1 和恢复

**目标**：应用重启后能可靠恢复历史、运行记录和项目上下文，不重复执行未确认任务。

**工作项**：

1. 建立 SQLite schema、migration、WAL 和 repository port；
2. 持久化 conversation、event、thread、turn、approval、snapshot；
3. 建立 `ContextFragment`、`ContextSnapshot` 和 `ContextAssembler`；
4. 加载项目规范、AGENTS.md、workspace metadata 和当前历史；
5. 对 Context 进行 scope、priority、provenance、redaction 和 token budget 处理；
6. 客户端支持 lastSeq 补齐和 eventId 去重；
7. active turn 在崩溃后标记为 interrupted/recovering；
8. 未批准的 approval 不自动恢复为已批准；
9. 增加会话列表、切换、搜索和运行详情；
10. 诊断包默认脱敏。

**验收**：

- 三个以上会话可切换；
- 重启后历史消息、工作目录、事件和最终状态一致；
- 重启不会重复执行未确认 turn；
- 断线后能补齐缺失事件；
- Context snapshot 可查看来源和截断状态；
- 磁盘满、数据库损坏、migration 失败都有 fail-closed 行为。

### Corax 0.4：macOS/Windows 桌面交付

**目标**：将已验证的 UI 和 Runner 交付为可安装、可启动、可退出和可升级的桌面应用。

**工作项**：

- Runner release build 和 sidecar/bundled runtime；
- Tauri 只负责窗口、sidecar 生命周期、原生权限和更新；
- macOS 进程组清理、路径、签名和权限；
- Windows Job Object 或等效进程树清理；
- Windows 路径、编码、换行和工作目录测试；
- Runner/UI 协议版本匹配和错误提示；
- 应用升级不覆盖用户数据库、记忆和工作区；
- 启动扫描 stale manifest 并做 identity 验证；
- 崩溃后 orphan process 和临时目录恢复。

**验收**：

- macOS 和 Windows 都能安装、启动、发送消息和退出；
- 关闭窗口不留下 Corax 创建的进程；
- 升级后历史和配置保留；
- 不能删除用户工作区和外部 Codex 资源；
- release 构建不依赖项目源码中的 `tsx`。

### Corax 0.5：顶级编排模型和计划审阅

**目标**：实现 Corax 与普通 Codex Desktop 的核心差异：顶级模型只规划，用户批准后才能执行。

**工作项**：

1. 建立 Planner role 和 Planner context profile；
2. 生成结构化 `PlanDraft`；
3. 建立 `PlanRevision` 不可变版本；
4. 计划 diff、风险、权限、预计产物和执行配置展示；
5. 用户批准、拒绝和要求修改；
6. `ApprovalGate` 在 Runner 后端执行，不能只由 UI 控制；
7. 批准计划 hash 和执行前校验；
8. PlanRevision 与 Conversation、Run、workspace 关联；
9. Planner 只有只读 workspace capability；
10. 计划改变副作用范围时强制新 revision。

**验收**：

- 顶级模型能生成带依赖、执行配置和验收条件的详细计划；
- 未批准计划无法创建 Run；
- UI 改写审批请求无法绕过后端 gate；
- 批准后计划内容被修改会被检测；
- 拒绝、修改和重新批准均可审计；
- Planner 阶段不会写工作区。

### Corax 0.6：DAG、ExecutionProfile 和 Harness contract

**目标**：把批准计划可靠地调度给指定的执行模型和 harness。

**工作项**：

- `ExecutionProfile`、capability manifest 和 registry；
- `HarnessAdapter`、`ModelProviderAdapter` 和组合关系；
- Codex 适配器从 Runner 业务逻辑中独立出来；
- API worker adapter；
- DAG compile、cycle/duplicate/unknown dependency 校验；
- Scheduler、reservation、concurrency、timeout 和 retry；
- step start/stop/resume/recovery port；
- 执行模型只能获得批准 step 的 Context；
- execution event 标准化；
- 第一个真实的非 Codex 执行后端；
- 跨平台 adapter 退出和资源清理。

**验收**：

- 同一 Run 的依赖顺序正确；
- 跨 step 并发受全局和 profile 上限控制；
- cycle 和不支持能力在 dispatch 前被拒绝；
- Codex 和第二种执行后端使用同一 Corax execution contract；
- 中断、超时、重试和 Runner 重启可以恢复或明确标记；
- execution adapter 不直接修改 Plan 或 UI 状态。

### Corax 0.7：Memory 系统和可持续 Context

**目标**：让顶级编排 Agent 在长任务和多次会话中保持项目连续性。

**工作项**：

1. `MemoryRecord`、scope、provenance、confidence 和 TTL；
2. global/project/workspace/run/execution memory；
3. verified extraction pipeline；
4. Memory candidate 审核和撤销；
5. scope 过滤和精确检索；
6. ContextAssembler 集成 MemoryStore；
7. 记忆冲突、superseded 和过期处理；
8. memory inspector UI；
9. 诊断和导出中的记忆脱敏；
10. 插件卸载不删除用户和项目记忆。

**验收**：

- 用户明确确认的项目约束可以在新会话中正确出现；
- 未验证的模型猜测不会自动成为高可信记忆；
- 记忆可查看来源、范围、时间和撤销状态；
- token、secret 和完整认证信息无法进入 memory store；
- Context budget 超限时有稳定截断策略；
- 用户可以删除或撤销自己拥有的记忆。

### Corax 0.8：Skills、MCP 和扩展生命周期

**目标**：在严格资源规范下提供可控扩展，而不是让插件直接侵入桌面环境。

**工作项**：

- skill source registry、scope priority 和 provenance；
- skill parser、诊断和冲突处理；
- MCP registry、session scope 和 idle cleanup；
- 受限环境变量和 stdio 子进程；
- extension manifest、intent journal、receipt 和 marker；
- typed cleanup handlers 和 dependency reverse cleanup；
- startup reconciliation、stale receipt 处理和 identity 验证；
- 插件 reload、disable、uninstall 和失败恢复；
- 用户配置 atomic write 和未知字段保留；
- 扩展资源的 UI 诊断和清理报告。

**验收**：

- 插件、MCP、skill 创建的每个资源都能从 manifest 找到；
- 卸载只清理 Corax 登记且身份匹配的资产；
- MCP 断线、shutdown、pending request 和 child process 都能清理；
- 环境变量采用 allowlist 或过滤继承；
- 配置卸载保留用户未知字段；
- 三次强杀或启动失败后仍可通过 reconciliation 恢复；
- 用户工作区、外部 Agent 配置和用户记忆不会被误删。

### Corax 0.9：多 provider 稳定化和正式 0.x 交付

**目标**：稳定多模型执行、编排可观察性和桌面交付质量，为后续产品路线提供可维护基线。

**工作项**：

- 至少两个 CLI/API harness 的正式兼容矩阵；
- provider/model catalog 和版本能力诊断；
- execution profile UI；
- 顶级 Planner 与 Executor 的模型分离配置；
- verifier 结果和失败证据展示；
- workflow graph diff、重试路径和产物索引；
- 长任务恢复和并发压测；
- 依赖审计、敏感信息扫描、崩溃恢复和备份恢复；
- macOS/Windows 安装、升级、卸载和回滚验证；
- 用户可导出的脱敏运行报告。

**验收**：

- 复杂项目可以在批准后由多个执行步骤完成；
- 用户能从流程图追溯到每个文件、命令、测试和模型；
- 任意失败都能定位到 plan、step、harness 和 evidence；
- 运行恢复不会重复未批准副作用；
- macOS 和 Windows 发行包均通过冷启动、长任务、退出、升级和卸载测试；
- 文档、协议、错误码、i18n 和版本信息保持一致。

### Corax 1.0：原生 Agent 工作台、可选编排与总结

按 [0027](decisions/0027-corax-conversation-and-model-selection.md)，先解决 workspace 中同一对话的持久化、本地恢复、发送旁统一模型选择与跨 Agent 上下文交接，再交付可选委派、上下文检查、Agent 侧栏、流程图与实现核验。用户可以只使用一个原生 Agent 完成任务。阶段依赖、边界与不做项以 [1.0 计划](PLAN_1.0.md) 为准；[验收矩阵](acceptance/1.0/README.md)分开验证原生闭环和编排闭环。

## 16. 跨阶段任务优先级

任何时候优先级按以下顺序处理：

1. 协议、权限、计划审批和资源清理的安全边界；
2. domain 状态机和持久化真相；
3. Harness 生命周期和执行结果可靠性；
4. Context provenance、Memory policy 和恢复；
5. UI 展示和交互；
6. 扩展、性能和视觉优化。

当实现压力导致边界和 UI 之间需要取舍时，优先保留可审计的状态、协议和清理行为。

## 17. 质量门禁

每个版本必须包含：

- 类型检查、构建、lint 和格式检查；
- domain 状态转换单元测试；
- protocol decode、版本不兼容、未知字段和错误码测试；
- Context scope、priority、provenance、budget 和 redaction 测试；
- Memory scope、冲突、TTL、撤销和 secret exclusion 测试；
- Harness adapter fixture、超时、中断、退出和 backpressure 测试；
- plan approval、plan hash、重复请求和越权 dispatch 测试；
- DAG cycle、duplicate、dependency、retry 和 recovery 测试；
- Runner/UI 集成测试；
- SQLite migration、崩溃恢复和事件补齐测试；
- macOS/Windows Tauri smoke；
- manifest、identity、cleanup 和 reconciliation 测试；
- 敏感信息扫描、依赖审计和脱敏诊断检查；
- 中英文 UI 和 320/768/1440px 桌面窗口回归。

当前最低命令集仍然是：

```bash
npm run typecheck
npm run build
npm run codex:smoke -- --workspace .
cargo check --offline --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

进入 0.2 前补齐 lint、测试脚本和协议 fixture；进入 0.3 前补齐 persistence/recovery 测试；0.4 开发验收 macOS 原生构建，Windows 原生构建及生命周期实测在正式发布前补齐；进入 0.5 前补齐 plan gate 和 DAG domain 测试。

## 18. 主要风险和处理方式

| 风险                     | 影响                   | 处理方式                                                     |
| ------------------------ | ---------------------- | ------------------------------------------------------------ |
| Runner 继续承担所有逻辑  | 进入编排阶段后快速膨胀 | 先拆 domain/application/transport，再加新功能                |
| Codex 协议泄漏到公共协议 | 后续 harness 无法接入  | 所有外部事件先转 Corax envelope                              |
| UI 成为第二个业务后端    | 状态不一致、无法恢复   | UI 只消费 typed state 和 protocol                            |
| 计划批准只在 UI 实现     | 可通过伪造命令绕过     | 后端 ApprovalGate 和 plan hash 校验                          |
| 记忆保存模型猜测         | 长期污染 Context       | provenance、confidence、verified extraction                  |
| Context 无预算           | 长任务成本和稳定性失控 | source priority、token budget、摘要和截断                    |
| 过早抽象万能 adapter     | 供应商差异被错误压平   | 先定义窄 port，第二个真实 harness 出现后再扩展               |
| 插件/MCP 越权            | 用户数据和进程泄漏     | manifest intent、环境过滤、identity cleanup                  |
| Windows 生命周期缺失     | 发行包留下孤儿进程     | Job Object、原生 smoke 和对称 shutdown                       |
| DAG 只存在于 UI          | 执行不可审计、不可恢复 | 编译器、Scheduler、Run event 和 WorkflowGraph 由 Runner 掌控 |
| 长任务重启重复执行       | 工作区被重复修改       | durable run、step lease、recovery 状态和显式 retry           |

## 19. 完成定义

以下条件用于评估 0.x 编排基线。1.0 还要求用户不启用编排即可使用原生 Agent，并能在同一对话续聊、查看运行与核对实现，最终依据 [1.0 发布判定](acceptance/1.0/README.md#发布判定) 评估。

1. 用户面对一个顶级编排 Agent，而不是多个互相暴露的 Agent；
2. 顶级模型能读取有来源的 Context 并生成详细 Plan；
3. 未经用户批准的 Plan 不能进入 dispatch；
4. 执行模型可以通过 ExecutionProfile 替换；
5. Codex 或其他 harness 的差异被限制在 adapter 边界；
6. Context、History 和 Memory 有不同的生命周期和存储语义；
7. 长任务可以持久化、恢复、重试和审计；
8. 所有副作用资源都能登记、验证、清理和恢复；
9. 最终 WorkflowGraph 与真实 RunEvent、文件、命令和测试证据一致；
10. macOS 和 Windows 桌面应用能够完成启动、执行、退出、升级和卸载闭环；
11. 不依赖 OMO，也不把 OMO 的内部结构变成 Corax 的公共协议；
12. 每个阶段都有可复现的测试证据和明确的未完成项。

## 20. 验收证据与版本门禁

代码存在、命令退出码为 0、或 UI 上出现成功文案，单独都不能证明一个版本通过验收。每一项验收都必须关联到可重跑的自动化检查，或可审阅的人工运行记录。自动化测试负责验证可重复的状态、协议和失败行为；真实 CLI 和桌面场景负责证明外部程序、平台窗口和进程退出路径确实可用。

### 20.1 统一证据结构

每个版本使用 `docs/acceptance/<version>/` 保存经过脱敏的证据索引、命令结果摘要、版本信息、测试场景记录和未通过项。大体积日志、截图或崩溃转储不得默认纳入 Git；证据索引必须给出其本地保存位置、生成命令和 SHA-256，并保证审阅者可以重现。原始 transcript、完整环境变量、凭据、私钥、cookie、token 和含认证信息的 stderr 不得保存或提交。

每条验收记录至少包含：

```text
check_id
requirement
command_or_manual_steps
environment_and_version
expected_result
observed_result
evidence_path_or_hash
status                 # pass | fail | blocked | not_run
```

`blocked` 和 `not_run` 不能计为通过。任一安全、数据归属、审批或进程清理验收失败时，该版本门禁失败；不得用其他测试通过抵消。

### 20.2 0.1 验收矩阵

0.1 的完整操作步骤和安全边界以 [PLAN_0.1.md](./PLAN_0.1.md) 为准。验收记录必须至少覆盖以下项目：

| ID             | 必须验证的行为        | 通过条件                                                                                                                                                       | 必须保存的证据                                 |
| -------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `01-ENV`       | 环境和外部协议版本    | macOS、Node、Rust、Codex CLI 与 app-server/schema 版本可辨认；认证信息不输出                                                                                   | 版本清单与脱敏命令摘要                         |
| `01-PROTOCOL`  | Corax envelope        | 合法请求可解码；错误版本、超长/畸形消息得到稳定错误；未知可选字段不崩溃；事件按 `eventId`/`seq` 去重                                                           | 协议测试结果与 fixture                         |
| `01-SESSION`   | 创建和复用 thread     | 一次新建对应一个 Codex thread；同一 requestId 重放不创建第二个 thread；同一 thread 连续两轮都关联正确                                                          | fake app-server 测试及真实两轮 smoke 摘要      |
| `01-TURN`      | 单 active turn 与终态 | 第二个并发 turn 得到 `turn_active`；旧 turn/重复 terminal 不改变新 turn；正常完成、失败、取消各进入正确终态                                                    | 可控 app-server 事件序列测试                   |
| `01-INTERRUPT` | 两段式停止            | 先观测 `interrupt_requested`；收到 Codex 终态之前不报 `interrupted`；interrupt RPC 失败保留可恢复或明确失败状态                                                | WebSocket 事件序列与 UI 状态记录               |
| `01-FAILURE`   | 外部程序失败          | Codex 不存在、启动超时、初始化错误、认证错误、非零退出和崩溃均有稳定错误码，且没有半启动 listener/子进程                                                       | 故障注入测试矩阵                               |
| `01-CLEANUP`   | 资源登记和退出清理    | 所有副作用前已有 intent；只清理由本次 instance 登记且 identity 匹配的资源；失败保留 manifest；成功退出后进程树和 listener 无残留                               | manifest 前后快照、进程树核验和清理报告        |
| `01-SECURITY`  | 本地桥接与脱敏        | listener 只绑定 loopback；有效 Origin/token 可连接，缺失/未登记 Origin 与错误 token 被拒绝；Codex 实际请求为 read-only；token 不在 URL；日志和诊断样例不含秘密 | 安全测试输出和脱敏扫描摘要，列出正向和负向用例 |
| `01-DESKTOP`   | macOS Tauri 桌面纵切  | 桌面窗口创建 thread、显示两轮流式回复、停止状态次序正确，退出无 Runner/app-server 孤儿进程                                                                     | 环境信息、场景逐项结果和退出前后进程记录       |

最终 0.1 只有在上述所有适用项目为 `pass` 后才通过。测试工作区必须是只读 sandbox；不能用 `npm run build` 或 CLI smoke 的代码路径推断桌面端到端已经通过。Windows 可分发包、安装、升级和卸载属于 0.4；0.1 的实际 Tauri GUI 验收限于 macOS。

### 20.3 后续版本的最小可验证标准

每个阶段都要在阶段计划中列明 command/test fixture、人工场景、通过阈值和证据位置。最低验收对象如下：

| 版本  | 自动化通过条件                                                                                          | 外部/人工证据门槛                                                          |
| ----- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `0.2` | approval 状态机、重复审批、过期 ID、背压和拒绝路径测试全通过；没有有效 approval 时写入 dispatch 数为 0  | 真实 Codex approval probe；允许/拒绝/取消各一条完整关联记录；UI 中英文回归 |
| `0.3` | migration、WAL、lastSeq 补齐、eventId 去重、崩溃恢复和磁盘/损坏故障测试通过；恢复不重复执行未确认副作用 | 三个会话冷重启核验；恢复前后数据摘要和诊断脱敏扫描                         |
| `0.4` | macOS/Windows release build 和 Runner 版本匹配检查通过；两平台进程树清理与 stale manifest 测试通过      | 每个平台的干净安装/启动/对话/退出/升级/卸载记录；重启后无 Corax-owned 残留 |
| `0.5` | 未批准/篡改 hash/错 workspace/错 profile 的 Run 创建及 dispatch 测试全部拒绝；Planner 写操作数为 0      | 用户批准、拒绝、请求修订的审计轨迹；计划 hash 与 UI 显示核对               |
| `0.6` | DAG cycle/依赖/并发/retry/timeout/recovery 测试通过；profile capability 不足时 dispatch 数为 0          | Codex 与第二个真实后端各完成一个有证据的 step；同一标准化事件契约通过      |
| `0.7` | provenance、scope、TTL、撤销、冲突和 secret exclusion 测试通过                                          | 新会话检索确认偏好/项目事实；Inspector 展示来源并成功撤销                  |
| `0.8` | manifest intent/receipt/reconciliation/重复卸载/未知资产和失败注入测试通过；未知资产自动删除数为 0      | 每个平台插件/MCP 生命周期记录；S0–S4 独立验证结果和保护资产核对            |
| `0.9` | 支持矩阵中的每个 provider/harness/profile 通过自动化兼容检查；长任务恢复和并发压测达到版本阈值          | macOS/Windows 正式发行候选的冷启动、运行、恢复、升级、卸载及脱敏报告       |
| `1.0` | Corax 本地续聊、统一模型选择、最近五条及分页、策略组合、权限隔离、上下文与侧栏、工作流及实现图证据检查通过 | 同组中断续聊、跨运行时交接、源码核验、迁移和双平台发布演练，见 [验收矩阵](acceptance/1.0/README.md) |

以上是通过门槛，不是实现完成声明。每个版本计划必须把这些门槛实例化为具体测试名和证据文件；若某个能力依法或技术上不适用于该版本，必须在计划中明确标为 `not_in_scope` 并记录理由，不能留空。

## 21. 三小时检查点和进度报告

实施工作按不超过三小时的连续工作块推进。每个工作块必须结束于一个可审阅的检查点；未完成的大项必须拆分到下一个检查点，不能把几个小时的连续探索统称为“完成”。三小时是上限，不是每项任务都必须耗满的估算。每次检查点向用户报告当前结果，随后更新对应阶段的检查点状态和证据链接。

### 21.1 每个检查点的工作定义

开始一个检查点前，记录：

1. 唯一目标和所属版本/阶段；
2. 涉及的模块与明确不改范围；
3. 预计完成条件和要运行的验证；
4. 可能触及的安全、协议、资产或数据边界。

结束一个检查点时，记录：

1. `done`、`in_progress`、`blocked` 或 `not_started` 状态；
2. 实际实现和文件变更；
3. 实际运行过的命令及结果，不把计划运行的命令写成已通过；
4. 证据位置或复现步骤；
5. 风险、未决事项和可逆默认决定；
6. 下一个检查点的单一目标。

只有验收条件和必要证据都通过，检查点才标为 `done`。测试未运行、真实 CLI 不可用、目标 OS 不可用或验收数据不完整时，标为 `blocked` 或 `not_run` 并写出原因，不得用源码检查替代运行证据。

### 21.2 0.1 当前检查点顺序

以下检查点必须顺序推进；一个检查点可以在三小时内完成，也可以在结束时拆成带序号的续项。任何检查点完成后立即报告，不等待整版结束。

| 检查点      | 唯一目标                           | 完成条件                                                                                                                                                                                            |
| ----------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CP-0.1-00` | 建立计划基线和差距清单             | SPEC、0.1 计划、总计划一致；代码缺口、证据缺口和风险有来源定位                                                                                                                                      |
| `CP-0.1-01` | 复现 Runner 生命周期边界问题       | fake Codex fixture 覆盖 request 重放、旧终态、start/interrupt RPC 失败、启动后清理失败；测试至少能稳定复现当前问题                                                                                  |
| `CP-0.1-02` | 修复协议幂等和 turn 状态转换       | 同 requestId 重放返回同一结果；陈旧终态不影响当前 turn；不确定启动/中断状态不会被伪报为 idle/interrupted                                                                                            |
| `CP-0.1-03` | 修复启动、错误和退出清理路径       | bind/manifest/update/shutdown 各失败注入后无未登记资源；稳定错误码可由 UI 分支处理                                                                                                                  |
| `CP-0.1-04` | 抽离 UI event reducer 并覆盖时序   | 事件按 ID/seq 去重；`turn.started` 早于 command result 时 UI 不丢状态；停止两段式状态有测试                                                                                                         |
| `CP-0.1-05` | 固定本地质量门禁                   | test、typecheck、build、lint/format、Rust check 均有根脚本；所有门禁可离线或明确依赖状态                                                                                                            |
| `CP-0.1-06` | 执行真实 Codex 与 macOS Tauri 验收 | 按 `PLAN_0.1.md` 续项完成：`06-A` 负向安全与只读参数；`06-B` 原生 Tauri 窗口同 thread 两轮、stream、stop；`06-C` 进程组/listener/manifest 退出核验；`06-D` 故障路径和证据索引复核；没有秘密进入证据 |
| `CP-0.1-07` | 关闭 0.1 发布门禁                  | 20.2 所有适用行通过；更新版本/文档索引；列出未纳入本版的事项和后续入口                                                                                                                              |

由于真实 Codex、macOS 桌面窗口或进程树测试依赖本机状态，`CP-0.1-06` 可以部分标为 blocked；它不能因此跳过，也不能把 0.1 标记为已交付。每个检查点按相同模板复制编号并追加修订记录，保留曾失败的结果以便审计。

### 21.3 0.2–0.9 的工作块拆分规则

后续阶段以第 15 节的依赖顺序为准。每次工作只从当前阶段选择一个边界闭合的 slice，并拆成不超过三小时的检查点：先明确领域状态/协议和失败语义，再做 adapter 或持久化，再做 UI，最后补真实平台证据。任何跨多个版本的“顺手实现”都必须暂停并改计划；未通过的前置门禁会阻止后续副作用能力进入主分支。

一次三小时检查点至少要产出以下之一：可运行测试、领域/协议模块、经过验证的 UI 切片、平台 smoke 证据或已审阅的决策。纯目录预创建、空接口堆叠和无测试 prompt 调整不计为完成产物。
