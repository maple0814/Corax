# Corax 阶段计划

## 0. 产品定位

Corax 1.0 的目标是兼容原生 Agent 的桌面工作台。用户在一个长期对话里选择主 Agent，自主决定是否使用跨 Agent 编排、验收和总结。仅发布 macOS 和 Windows 桌面版本，不提供独立 Web 或移动端，不依赖 OMO 或 T3 Code。

所有探针、插件、Runner、桌面组件和未来的远程组件必须遵守 [严格安装、探针、插件与卸载规范](./spec/SPEC.md)。任何侵入性实现都必须先有资产清单、卸载计划、独立验证器和 fail-closed 失败语义。

当前开发基线为 [0.9](PLAN_0.9.md)，[1.0](PLAN_1.0.md) 正在实施与开发验证。Phase 0–9 保留各阶段当时的适用范围与前置条件。历史平台缺口和 [0015](decisions/0015-desktop-release-gates.md) 的正式发行门禁仍需补齐。

产品内核、Context/Memory/Harness 的目标边界、各 0.x 阶段任务与验收门禁见 [完整开发计划](./DEVELOPMENT_PLAN.md)。本路线图用于快速查看阶段关系；出现阶段细节差异时，以当前版本计划和完整开发计划共同约束，不得跳过其门禁。

本地产品路线先解决一个问题：

> 在本机用对话界面接管 Codex CLI，让用户可以创建会话、连续对话、查看流式输出、处理审批、停止运行，并在应用重启后恢复历史会话。

产品形态是“对话为主，执行细节可展开”：主界面展示消息和结果，命令执行、文件变更、审批请求、stderr 和运行状态放在可展开的活动面板中。Corax 不把 TUI 的 ANSI 输出直接当成产品协议。

## 1. 本地产品路线范围（0.1–0.4）

本节描述后续本地版本的完整范围，不等同于 Corax 0.1 的交付范围。0.1 的严格边界以 `PLAN_0.1.md` 为准。

### 必须完成

- 单用户、本机运行；
- 一个本地 Corax Runner；
- Codex `app-server` 长驻会话；
- 新建、发送、读取、恢复、停止 Codex 会话；
- 文本增量、命令执行、文件变更、审批和最终状态的统一展示；
- `workspace-write` 加人工审批作为默认安全配置；
- SQLite WAL 保存会话元数据、事件和快照；
- 应用重启后可恢复已完成会话，并把未确认的运行标成中断；
- Tauri 开发态桌面窗口和桌面 UI 开发服务器；
- Corax 自己的事件和错误协议。

### 本地路线之外

- 多用户、组织、RBAC、云端账号；
- 跨设备同步和远程 Runner；
- Codex 之外的 provider；
- 子 agent、并行 DAG、团队协作和自动规划；
- MCP 管理、插件市场、模型路由和账户编辑；
- 移动端应用和移动端本地执行。Corax 当前及可见路线中不规划移动端；
- 复杂 IDE diff/merge；
- 默认绕过 sandbox 或 approval；
- 直接解析 Codex TUI 的 ANSI 文本作为主要协议。

## 2. 基线架构

```text
Corax Desktop UI / Tauri WebView
        │
        │ Corax command + event protocol
        ▼
Corax Runner (Node.js / TypeScript)
        │
        │ stdio JSON-RPC
        ▼
Codex app-server
        │
        ▼
本机工作区和 Codex 认证环境
```

### 组件边界

- **Corax UI**：只负责对话、活动、审批和会话管理，不直接启动 Codex，不直接访问 SQLite 文件。
- **Corax Runner**：负责启动和监督 `codex app-server`，维护 JSON-RPC 请求、事件订阅、审批响应、取消、重连和本地状态。
- **Codex Adapter**：将 Codex app-server 的请求和事件映射为 Corax 自己的稳定协议。
- **SQLite Store**：保存会话、turn、事件、审批、进程和快照；所有变更可追踪。
- **Tauri Shell**：0.1 提供开发态窗口并监督项目内 Runner；未来可分发桌面阶段再负责自包含 sidecar 生命周期、系统权限和打包，业务协议保持在 TypeScript Runner 中。

### 关键技术决定

- Runner 使用 Node.js + TypeScript。Codex app-server 可以生成 TypeScript bindings，应优先使用生成类型，不手写猜测协议。
- Runner 与 app-server 首选 `stdio://`，避免第一版暴露本地端口。
- Desktop UI 与 Runner 使用 WebSocket 传递双向 command/event；开发阶段只由 Tauri 使用本地 UI 开发服务器加载静态资源。
- SQLite 使用 WAL；事件追加写入，定期保存 thread/turn snapshot。
- `codex exec --json` 只用于 Phase 0 的探针、健康检查和一次性任务降级，不作为第一版的长期会话后端。
- 所有 Codex 原始事件先转换成 Corax envelope，前端不依赖 Codex 原始字段。

建议的 Corax 事件最小结构：

```ts
type CoraxEvent = {
  eventId: string;
  type: string;
  seq: number;
  threadId: string;
  turnId?: string;
  itemId?: string;
  occurredAt: string;
  payload: unknown;
};
```

## 3. 阶段拆分

### Phase 0：项目和 Codex 接口探针

**目标**：确认本机 Codex CLI 与 app-server 的实际行为，建立不依赖 UI 的最小验证路径。

**工作内容**：

- 初始化 Corax 项目结构和 TypeScript 配置；
- 记录 Codex CLI 版本和生成的 app-server schema 版本；
- 实现 `codex exec --json` smoke probe；
- 启动 `codex app-server --listen stdio://`；
- 验证 `thread/start`、`turn/start`、文本 delta、`turn.completed`；
- 验证 `thread/list`、`thread/read`、`thread/resume`；
- 触发一个命令审批和一个文件变更审批，记录真实事件；
- 验证 `turn/interrupt` 和 app-server 异常退出；
- 确认工作目录、sandbox、approval 参数在创建 thread 时如何生效。

**产物**：

- `docs/decisions/0001-codex-transport.md`；
- `scripts/codex-smoke.ts`；
- 生成的协议类型或 schema 快照；
- 一份不包含 token 的探针输出；
- Codex 版本兼容策略。

**验收**：

- 干净测试目录中可以启动 Codex、发送一条消息、收到增量输出并区分成功与失败；
- 至少一次真实审批请求被识别并完成允许/拒绝闭环；
- 中断请求不会被误报为已完成；
- 未知事件字段不会导致探针崩溃。

**本阶段不做**：UI、历史页面、桌面打包、多会话并发和远程访问。

### Phase 1：单会话对话闭环

**目标**：实现 Corax 的第一个可用纵切，用户能用对话界面接管一个 Codex thread。

**工作内容**：

- 创建 Runner 进程和 app-server 子进程监督器；
- 实现 `thread/start`、`turn/start`、`turn/interrupt`；
- 一个 Corax 对话对应一个 Codex `threadId`；
- 同一 thread 同时只允许一个 active turn；
- 实现 UI：消息列表、输入框、发送、停止、连接状态、工作目录和 Codex 版本；
- 提供 Tauri 2 macOS 开发态桌面窗口和受监管的 Runner/Desktop UI 启动命令；
- 默认 sandbox 固定为 `read-only`、approval policy 固定为 `on-request`，直到 0.2 提供审批 UI；
- 展示 `agentMessage` 增量和 turn 完成状态；
- 将 stdout/stderr、协议错误、进程退出转换成可理解的 UI 状态；
- 使用 requestId、threadId、turnId、itemId 做请求和事件关联。

**验收**：

- 用户可以从 UI 启动会话、连续发送两轮消息并实时看到输出；
- 第二个 turn 不会与运行中的 turn 并发污染；
- Codex 不存在、认证失败、非零退出和进程崩溃都有明确错误；
- 点击停止后，UI 区分“已请求停止”和“Codex 已确认停止”；
- Corax 退出时不会留下自己创建的孤儿 app-server 进程。

**版本结果**：Corax `0.1`，完成“对话形式接管 Codex”的最小闭环和 macOS 开发态桌面 GUI。尚不包含可分发的自包含 Runner sidecar 或安装器。

### Phase 2：审批、工具活动和安全边界

第二阶段的可执行拆分、代码边界和发布门禁见 [PLAN_0.2.md](./PLAN_0.2.md)。必须先通过 0.1 的验收门槛，再开始 0.2 的功能实现。0.1 验收前可以准备不改变产品边界的工具链和协议契约，但不能提前启用 `workspace-write` 或实现未经确认的审批协议。

**目标**：让对话 UI 能安全展示 Codex 的执行过程，而不是只显示最终文本。

**工作内容**：

- 显示命令执行开始、受限增量输出、退出码和文件变更；超出上限的原始输出只保留摘要和截断诊断；
- 把命令、文件、权限和用户输入请求转换成审批卡片；
- 审批卡片绑定 thread、turn、item 和 approval id，拒绝过期或重复响应；
- 在审批 UI、协议门禁、人工确认闭环和安全决策记录完成后，默认使用 `workspace-write` + 人工审批；在此之前继续沿用 0.1 的 `read-only` + `on-request`；
- 记录工作目录、sandbox、approval profile 和 runner 版本；
- 对日志、错误、复制和持久化统一做敏感信息处理；
- 桌面 UI 到 Runner 的本地桥接只允许 loopback + 随机 token + Origin 校验；
- 前端不能直接指定绕过 sandbox 或 approval 的参数。

**验收**：

- 用户能看懂 Codex 正在执行什么命令或修改哪些文件；
- 允许和拒绝都会回到正确的 Codex 请求；
- 旧审批卡片、重复点击和过期请求都被安全拒绝；
- 未授权网页无法调用本地 Runner；
- 第一版默认配置不包含任何 bypass 开关。

**版本结果**：Corax `0.2`，具备可用的本地对话和执行反馈。

### Phase 3：本地持久化、恢复和多会话

**目标**：应用重启或连接断开后，用户仍能可靠地查看和恢复会话。

**工作内容**：

- SQLite schema：workspace、thread、turn、event、approval、runner_process、snapshot；
- 事件追加写入和定期 snapshot；
- 会话列表、搜索和切换；
- `thread/list` 与本地映射校验；
- 应用重启后恢复已完成 thread；
- 运行中断的 thread 标记为 `interrupted`，只能由用户显式重试；
- 客户端按 lastSeq 补齐事件，避免重复或丢失；
- 处理磁盘满、数据库损坏和 schema migration 失败；
- 诊断包导出，默认脱敏。

**验收**：

- 至少三个会话可切换；
- 应用重启后历史消息、工作目录和最终状态保持正确；
- 重启不会偷偷重复执行未确认的 turn；
- 断线重连后 UI 能恢复到一致状态；
- 诊断包不包含 Codex token 或未脱敏的认证数据。

**版本结果**：Corax `0.3`，完成本地可恢复会话。

### Phase 4：桌面交付稳定化

**目标**：把经过验证的 Runner 和 UI 交付为可安装、可分发的稳定本地应用。

**工作内容**：

- 使用 Tauri 2 打包桌面应用；
- Rust shell 只负责窗口、sidecar 生命周期、原生权限和更新，不承载业务状态；
- macOS 优先完成签名、权限和退出清理；
- 再验证 Windows 的进程信号、路径、编码和工作目录行为；Linux 不属于发布目标；
- 增加应用升级、Runner 版本和 Codex 版本诊断；
- 增加崩溃后残留进程清理和数据库备份入口。

**验收**：

- 用户可安装、启动、退出和重新打开 Corax；
- 桌面窗口关闭不会留下 Runner 或 app-server 孤儿进程；
- 升级不丢失会话数据；
- 桌面 UI 和 Runner 使用同一套 Corax command/event 协议。

**版本结果**：Corax `0.4`，完成单用户本地 Codex 桌面交付。

## 4. 0.5–0.9 与 1.0 路线

0.5–0.9 以单 Agent 编排为开发基线。执行计划可以有多个步骤、模型和 harness，但它们是顶级编排 Agent 调度的执行资源，不构成互相协作的 Agent 团队。这个开发基线不改变 1.0 的默认产品路径：用户先在长期 Corax 对话中选择主 Agent 并直接使用原生能力，只有用户或主 Agent 明确进入时才使用可选编排；普通 Corax resume 始终从本地 History 继续。

### Phase 5 / Corax 0.5：顶级编排模型和计划审阅

- 引入只读的 `OrchestrationProfile`；
- 顶级编排模型生成结构化 `PlanDraft` 和不可变 `PlanRevision`；
- UI 展示计划差异、风险、执行配置、权限和验收条件；
- 后端 `ApprovalGate` 校验 plan hash、workspace、profile 和 capability；
- 未经用户批准的 revision 不能创建 Run 或 dispatch；
- 需要扩大范围或改变副作用时创建新 revision 并重新审阅。

### Phase 6 / Corax 0.6：执行配置、DAG 和 Harness

- 引入 `ExecutionProfile`、capability manifest 和 harness registry；
- 将 Codex CLI/app-server 从业务编排中隔离为 adapter；
- 为 DAG 做纯函数编译、依赖校验、并发限制、retry、timeout 和恢复；
- 由用户为每个步骤指定 GPT、DeepSeek、Claude 等模型及对应执行 harness；
- 接入 API worker 和至少第二种真实 CLI/API 执行后端；
- 所有执行节点只能访问批准计划的 capability 和 workspace scope；
- 所有新增步骤或权限升级重新进入 plan review。

### Phase 7 / Corax 0.7：Memory 和持续上下文

- 区分完整 History、精选 Memory 和单次调用 Context；
- 建立 global/project/workspace/run/execution memory scope；
- 只允许有 provenance 和验证策略的内容进入长期记忆；
- 将记忆检索、规则、技能、计划和历史纳入有预算的 `ContextAssembler`；
- 提供记忆查看、撤销、过期、冲突和敏感信息治理。

### Phase 8 / Corax 0.8：Skills、MCP 和扩展生命周期

- 加入有 scope、优先级和 provenance 的 skill loader；
- 加入 session-scoped MCP registry、环境过滤、idle cleanup 和 shutdown；
- 插件安装、启用、停用、更新和卸载都经过 manifest、intent、receipt 和 identity 验证；
- 提供按依赖逆序的 typed cleanup、启动 reconciliation 和脱敏报告；
- 不清理用户工作区、用户记忆和未经 Corax 登记的外部资产。

### Phase 9 / Corax 0.9：多执行后端稳定化

- 稳定多个 CLI/API harness 的兼容矩阵；
- 完成执行 profile 管理、预算、并发、诊断和恢复；
- 流程图可回溯到计划节点、实际运行事件、文件、命令、测试和产物；
- 完成 macOS/Windows 安装、升级、卸载和恢复门禁；
- 形成 0.x 长期维护基线。

远程 Runner、云端组织功能和移动端控制都不属于当前已排期路线。若将来提出，只能作为独立产品决策重新评审；移动端不得承担本地执行。

### Phase 10 / Corax 1.0：原生工作台与可选编排

以 [0024](decisions/0024-native-agent-workbench.md) 为版本分界。先完成能力、权限和 0.9 历史迁移契约，再按 [开发计划](PLAN_1.0.md) 分段交付：

| 检查点 | 前置与交付 |
|---|---|
| CP10-0–2 | 契约与隔离探针通过后，按 [0027](decisions/0027-corax-conversation-and-model-selection.md) 打通本地同组续聊、最近五条分页、统一模型菜单、原生操作及跨实例上下文交接。 |
| CP10-3–5 | 在真实运行绑定基础上，交付可选编排、是否亲自实现的设置、各实例上下文和右侧 Agent 树。 |
| CP10-6–7 | 以持久化事实为基础，分别交付预期依赖、实时与最终执行图、可追溯的实现时序图或业务流程图、总结与用户核验。 |
| CP10-8 | 按 [验收计划](acceptance/1.0/README.md) 完成迁移、双平台实机和正式发布门禁。 |

## 5. 版本门槛

| 版本 | 交付定义 |
|---|---|
| `0.1` | 本地对话 UI 能连续驱动一个 Codex thread，并显示流式文本和结束状态 |
| `0.2` | 能展示工具活动并完成审批、拒绝和取消闭环 |
| `0.3` | 会话、事件和快照持久化，应用重启后可恢复历史 |
| `0.4` | Tauri 桌面交付稳定，单用户本地 Codex 接管可用 |
| `0.5` | 顶级编排模型、计划审阅和后端批准闸门 |
| `0.6` | DAG、ExecutionProfile 和可替换 Harness 执行后端 |
| `0.7` | 有 provenance 和策略约束的 Memory 与 Context |
| `0.8` | Skill、MCP、插件和可验证资源生命周期 |
| `0.9` | 多执行后端稳定化及 macOS/Windows 维护基线 |
| `1.0` | 原生 Agent 可独立完成工作；按需编排；同组续聊、实时可见、最终实现可核验，双平台有发布证据 |

## 6. 关键风险和决策记录

- Codex app-server 当前属于实验性接口，Phase 0 必须保存 CLI 版本、schema 版本和未知事件处理策略。
- Corax 不把 Codex 原始 JSON 暴露给前端，前端依赖自己的版本化事件 envelope。
- 桌面 UI 到 Runner 的本地桥接必须有访问控制；不能因为是 loopback 就默认信任所有来源。
- 取消只代表已发出取消请求，只有收到 Codex 的终态事件才能标记真正停止。
- 审批、工作目录、sandbox 和环境变量在创建 thread 时固定并记录。
- SQLite 中保存的是会话和事件元数据；大输出和附件使用受限文件引用，避免数据库无限增长。
- 任何 provider 或 CLI 的升级都先经过 Phase 0 探针，不直接假设兼容。

## 7. 第一项执行任务（Phase 0 历史基线）

第一项实际开发任务是 Phase 0 的 Codex 接口探针：

1. 创建 `apps/runner` 和 TypeScript 基础配置；
2. 生成或固定 app-server v2 协议类型；
3. 启动 `codex app-server --listen stdio://`；
4. 完成 `thread/start → turn/start → event stream → turn.completed`；
5. 将结果写成可重复运行的探针输出；
6. 记录协议和安全决策，再开始 UI。

在这个探针通过之前，不进入 Tauri 打包、编排或多 provider 开发。

在 [spec/SPEC.md](./spec/SPEC.md) 的 `Asset Manifest`、`plan → execute → verify` 卸载状态机、独立验证器和 S0–S4 测试门禁完成之前，不进入任何会修改系统配置、注册启动项、安装插件、写入全局目录或创建长期凭据的探针与安装器开发。
