# Corax 安全、执行、探针、插件与卸载规范

<!-- Canonical specification path: ./docs/spec/SPEC.md -->

**状态：Normative / 强制规范**

**规范修订版本：1.1**（增加 [1.0 版本边界](../decisions/0024-native-agent-workbench.md)、[原生 Agent 用户输入请求](../decisions/0142-native-user-input-requests.md) 和 [Agent Hook 受控生命周期](../decisions/0149-agent-hook-ownership-and-removal.md)；0.x 运行权限不变）

本文中的 `MUST`、`MUST NOT`、`SHOULD`、`SHOULD NOT` 和 `MAY` 具有规范含义。任何安装器、探针、Runner、编排器、Harness adapter、插件、桌面壳、更新器或未来的远程组件，都必须遵守本文。

本文为整个 Corax 项目及其后续组件制定长期约束，不表示下列所有资产类型、编排能力或卸载机制都已在 Corax 0.1 中实现。Corax 的发布平台范围是 macOS 和 Windows 桌面端。移动端不属于当前或已排期范围，未来若重新立项，只能作为远程调用入口。0.1 仅提供 macOS 开发态桌面 GUI 和本次运行的本地 Runner/Codex app-server/listener 生命周期；其退出清理不等同于完整卸载，也不得将运行实例清理报告为卸载终态 `clean`。0.1 的具体交付范围见 [PLAN_0.1.md](../PLAN_0.1.md)。完整产品和阶段边界见 [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)。

## 0. 产品范围、版本和术语

Corax 是以一个长期对话为入口的桌面工作台。0.x 的编排路径由顶级 Agent 调度执行资源；[1.0](../PLAN_1.0.md) 规划支持用户选择主 Agent、直接使用原生能力和可选编排。Corax MUST NOT 把“多个执行配置”实现为未经编排器和用户授权的 peer-agent 网络。

首个可交付版本以一个本地 Codex app-server Harness 为唯一外部 Agent 执行基准。首版 MUST NOT 宣称支持 Claude Code、Grok CLI、DeepSeek API worker 或其他 Harness。后续接入其他模型提供方或 Harness，必须由独立版本计划、能力清单、适配器决策和测试矩阵批准。首版只接入 Codex 不得成为把 Codex 原始协议提升为 Corax 公共协议的理由。

本规范区分：

- **OrchestrationProfile**：顶级编排模型的模型/运行配置及只读编排能力；
- **ExecutionProfile**：被批准计划节点引用的具体模型、Harness、工作区范围和执行能力；
- **Harness**：执行模型运行时和工具循环的接入方式，例如 Codex app-server；
- **Provider**：模型或 API 的提供方，例如 OpenAI、DeepSeek 或 Anthropic；
- **PlanRevision**：不可变、可审阅、可哈希的计划版本；
- **Run/Step**：一次已批准计划的执行实例及其步骤；
- **RunEvent**：描述实际状态变化和外部副作用的关联事件；
- **Context**：为一次模型调用组装的有预算输入；
- **History**：对话和运行产生的完整、可追溯事实；
- **Memory**：从 History 中按策略筛选、验证并跨调用保留的事实。

各能力按版本计划逐步启用。长期 MUST 不能当成本版已经实现的证据；本版计划未包含的功能必须报告为未交付，不得用 UI 占位、模型 prompt 或手工流程宣称完成。

## 0.1 运行期授权和编排闸门

所有模型输出、Harness 输出、工作区文件、skill、MCP 响应和历史内容都属于不可信输入。模型生成的计划是提案，不是副作用授权。

0.x 的计划审阅及 1.0 由 Corax 调度的受控工作流 MUST 满足以下条件：

1. Planner 可以读取获准的 workspace/context 并生成 `PlanDraft`，但 MUST NOT 获得工作区写能力。
2. 可执行计划必须固定为不可变 `PlanRevision`，包括 workspace scope、ExecutionProfile、capability、依赖、验收标准、超时和 retry policy，并计算稳定 hash。
3. 用户批准必须绑定确切的 plan revision/hash、workspace、执行配置和 capability 集合。
4. Runner 在每个 dispatch 前必须再次校验批准状态、hash、workspace identity、profile identity 和 capability；UI 显示“已批准”不能代替 Runner 校验。
5. 批准只授权计划明确列出的行为。任何扩大目标、workspace、权限、网络、模型风险等级或副作用的改动，都必须生成新 revision 并重新审阅。
6. Harness 无法证明自己满足已批准的 workspace/capability 边界时，Runner MUST 拒绝 dispatch，不得静默降级或扩大权限。
7. 重复或重放的批准/dispatch 请求必须幂等，不能创建第二个 Run 或重复执行同一副作用。

Corax command 的 `requestId` 是逻辑命令的幂等键，客户端超时后重试同一命令时 MUST 复用原 ID。每个 Runner 实例必须维护有大小和 TTL 上限的 request ledger：相同 ID、相同命令和相同 payload 的并发重放只能执行一次，后续调用等待或返回同一 command result；相同 ID 绑定不同命令或 payload 时，必须以稳定 `request_id_conflict` 错误拒绝。成功和失败结果都必须缓存到 TTL 结束，避免不确定副作用被重复触发。0.1 的 ledger 仅在当前 Runner 实例内有效；Runner 重启后客户端不得自动重放未确认命令，持久化幂等记录属于后续版本的明确工作项。ledger 不得保存认证秘密或完整环境。

0.1 尚未实现 PlanRevision/ApprovalGate。0.1 MUST 固定 `read-only` sandbox，并不得以 `on-request` 策略、TUI 文本或未经人工处理的 approval notification 推导出工作区写入授权。审批 UI 和安全 profile 切换的门禁见 [PLAN_0.2.md](../PLAN_0.2.md)。

### 0.1.1 1.0 原生操作与委派的版本边界

仅适用于 [0024](../decisions/0024-native-agent-workbench.md) 目标。原生写入路径启用前，MUST 完成开发入口与适配器决策对齐、真实权限和审批探针、工作区隔离与清理验收。没有对应能力证明时 MUST 拒绝该组合，不能通过提示词或自动回应审批模拟权限。0.x 和隔离探针仍执行原有限制。

- 原生回合由用户选定的原生 Agent 按可核验的工作区、模式及权限执行。原生工具请求只转交原生审批，不要求另造 Corax 计划。MUST 记录授权来源、实例、轮次、审批归属与实际可观察的操作；缺失证据明确标记，不能宣称完整。切换、重启或导入不得沿用未决授权。
- 在 [0142](../decisions/0142-native-user-input-requests.md) 固定范围内，原生 Agent 发起的 `user_input` 是对话交互，不是权限请求。答案只能回给同一 session、thread、turn、item 和原生问题，不得被解释为 sandbox、工具审批、Corax 计划批准或工作区副作用授权。
- Corax 派发的工作区副作用，包括编排期间由主 Agent 认领的实现步骤，仍受 §0.1 约束。自动委派不等于写入批准。只读、原生 Plan、仅编排等限制 MUST 在相应角色与子任务上执行；不得通过换身份、切换路径或重试扩大权限。
- 选择顶层 Agent 只能使用已登记实例的已验证能力。上下文交接、外部历史导入及 Reporter 读取源码须按作用域和接收方控制。原生历史和凭据属于外部资产，MUST NOT 直接修改外部索引、接管其他客户端的活动写入或自动清理外部线程。Agent callback 和 native hook event 只能按 [0149](../decisions/0149-agent-hook-ownership-and-removal.md) 的固定版本合同及 session 生命周期使用；需要写入共享配置的 host-config hook 还须经过明确安装授权和资产卸载门禁。Codex 持久用户线程仍使用公开 app-server 创建合同，不安装 hook 来补写历史。

## 0.2 工作区与执行副作用边界

workspace、Git 工作树、项目文件和 Harness 生成的代码始终是用户数据。用户在 Corax 中选择 workspace，只表示在该目录内按当前版本权限开展工作，不转移资产所有权。

0.1 MUST 使用显式 workspace 路径和只读 sandbox。不得允许 Runner、Planner 或 UI 通过 path、symlink、junction、工作目录切换或 fallback 参数越过已选择 workspace；无法规范化或验证 workspace 时必须拒绝启动。

按 [决策 0009](../decisions/0009-desktop-composer.md)，桌面分支信息只允许 Runner 在所选工作区内有界读取 Git 指针与 HEAD；无法验证归属时省略分支。0.x 的 Codex 模型菜单只可选择当前 Codex app-server 返回并经 Runner 验证的模型及推理强度，不得借选择参数传入路径、权限、审批、Provider 或任意配置。选择不能提升权限，也不能改变用户的全局配置。

在 1.0，发送按钮旁的统一模型菜单可以列出已登记且经 Runner 验证的原生与 API 模型；连接身份参与模型引用和路由，模型切换只改变后续调用，Corax 本地 History 仍是同组续聊来源。该规则见 [0027](../decisions/0027-corax-conversation-and-model-selection.md)。普通 Corax `resume` 不回到原生 Agent 的 `thread/list`、`thread/read` 或 `thread/resume`；原生历史读取只允许用户主动导入或显式兼容入口。0.x 的 Codex-only 菜单规则不应被解释为 1.0 的完整 provider 目录，也不能把 workspace `.env` 当作桌面 Runner 的凭据来源。

后续允许写入的版本必须为每个 Run/Step 持久化：

- workspace canonical identity 和允许范围；
- ExecutionProfile、Harness、进程 identity 和 capability；
- 计划批准 hash；
- 创建、修改、删除和重命名文件的路径及前后 hash 或可验证 patch；
- 命令、退出码、有限长度的输出摘要、测试结果和产物引用；
- 开始/结束/中断时间和结果可信度。

失败、超时、断线或 Runner 崩溃后，若无法确认 Harness 是否仍在写入，Run/Step 必须进入 `interrupted`、`recovering` 或等价的不确定态。系统 MUST NOT 把不确定状态显示为完成，也 MUST NOT 自动重放可能产生非幂等副作用的 Step。工作区被用户或外部进程同时修改时，Corax 不得无确认地覆盖或回滚这些修改。

Corax 只能停止由本次 manifest 登记且 identity 匹配的 Harness 进程。用户独立启动的 Codex 进程、Codex daemon、认证、全局配置和历史仍属于 external；Corax-owned Codex app-server 子进程即使使用 Codex CLI，也只能按本次进程 identity 停止，不能把整个 Codex 安装视为 Corax-owned。

## 0.3 Context、History 和 Memory

Context、History 和 Memory MUST 使用不同的数据模型、写入策略和生命周期：

- History 保存可追溯的对话和 RunEvent，是事实记录；
- Memory 保存经策略筛选并验证的长期事实，不是完整 transcript；
- Context 是每次模型调用动态组装的快照，受 scope、trust、provenance 和 token/字节预算限制。

每个进入模型 Context 的项目规则、skill、记忆、历史摘要和工具结果必须带 source、scope、provenance 和 trust level。外部文本不能覆盖用户明确要求、已批准计划、sandbox 或 capability policy。Planner、Executor 和 Verifier 的 Context 必须按角色隔离，执行模型只获得当前已批准 Step 所需内容。

Memory 只有在来源明确、通过验证或用户确认、完成脱敏并具备适用范围后才可成为 active。模型猜测、未验证输出、完整认证环境、密钥、token、cookie、私钥和纯临时 Step 状态 MUST NOT 自动进入长期 Memory。Memory 必须支持来源查看、过期/替代/撤销和用户删除；应用或插件卸载不得删除用户拥有的 Memory，除非用户对精确数据范围单独确认删除。

Context 组装失败、预算溢出或来源损坏必须产生可诊断状态。系统不得静默丢弃关键用户约束，也不得把“未能加载”伪装成“没有该约束”。

## 0.4 RunEvent 和 WorkflowGraph 证据

对 Corax 编排运行，持久化的 PlanRevision 和 RunEvent 是工作流事实来源。WorkflowGraph 是从计划依赖、实际状态事件、外部执行结果和验证证据投影生成的只读视图。以下关联要求适用于该编排路径：

- UI MUST NOT 仅凭临时网络事件、到达顺序或模型最终文字猜测节点状态和依赖；
- 事件至少关联 `conversationId`、`planRevisionId`、`runId`、`stepId`、`eventId`、单调 `seq`、时间和来源 Harness；
- 文件、命令、测试、approval、artifact 和错误证据必须关联到产生它的 Step；
- 事件丢失、序号缺口或持久化失败时，流程图必须显示 `incomplete`/`unknown` 并触发恢复，不能显示为完整成功；
- 模型总结不能取代可验证的事件或工具证据；
- 重启恢复后必须按持久化事件重建 graph，不能因为 UI 重开而重放执行。

1.0 无编排的原生回合只投影已持久化的可观测事实，用工作区、对话、实例、轮次和有序事件标识关联，不虚构批准、任务依赖或 Agent。每个实例的上下文计量 MUST 区分实测、记录、估算、不可用。预期图不得标记为实际执行；实现时序图或业务流程图 MUST 绑定源码版本和证据来源，区分静态关系、运行证据、模型推断和过期引用。图表确认不构成执行授权。渲染和导出不得运行不可信脚本、加载外部内容或越权读取文件。

0.1 只有单会话和 turn 事件，不得宣称已提供完整实现流程图。完整 graph projection 的版本范围见 [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)。

## 0.5 Harness 与 Provider 边界

Provider 和 Harness 是独立维度。API provider 不等于 CLI Harness，CLI 名称也不保证其支持某个模型、权限或事件能力。

- 供应商协议、原始事件、认证处理和进程操作只能留在相应 adapter 内；
- Runner 和 UI 只消费 Corax 自有、版本化且解码后的契约；
- ExecutionProfile 必须固定 provider、model、Harness、版本约束、capability、workspace policy、approval policy、timeout 和 retry policy；
- 不支持已批准 capability 的 Harness 必须在 dispatch 前 fail closed；
- Corax 不得把某个 CLI 的特性假设为其他 provider 的通用特性；
- 在第二个真实 Harness 接入前只维护满足 0.1 所需的窄 adapter seam，不得为了未来供应商预建无验证的万能接口。

首版仅支持一个本地 Codex app-server Harness。Claude Code、Grok CLI、DeepSeek API worker 或其他 Harness 的支持必须进入后续版本计划；接口扩展不得改变既有 RunEvent、PlanRevision 或数据归属语义，除非有带迁移策略的决策记录。

## 0.6 本地桌面到 Runner 的桥接

Corax 0.1 的桌面验收形态是 macOS Tauri 开发窗口，不是裸浏览器、Tauri release binary 或可分发安装包。该窗口从项目内 Vite dev server 加载 UI；UI 通过 Vite 同源 `/corax` 代理获取 bootstrap，再通过 bootstrap 返回的 loopback port 直接建立 WebSocket。该开发代理属于桌面内部实现，不构成独立 Web 产品。

Runner 的本地桥接必须满足：

- TCP listener 只能绑定 IPv4 loopback `127.0.0.1`；不得绑定 `0.0.0.0`、局域网或公网接口。
- bootstrap 只向精确配置的 UI Origin 返回短期随机 session token；缺失 Origin 和未登记 Origin 必须拒绝。
- WebSocket 必须同时验证精确 Origin、Corax protocol subprotocol 和 token subprotocol。token 不得出现在 URL、日志、诊断包或持久化 manifest 中。
- bootstrap 响应必须 `no-store`。不得返回 wildcard CORS header，也不得把校验错误静默降级成允许访问。
- Vite 代理只在同源 bootstrap 请求没有 Origin 时补写固定开发 Origin `http://127.0.0.1:4173`；已有 Origin 必须原样交给 Runner 校验，不得把任意值覆盖成可信 Origin。
- 自动化安全验收必须包含允许与拒绝两类用例：未登记 Origin、缺失 Origin、错误 token 均被拒绝；有效 Origin/token 能建立连接。
- Codex `thread/start` 必须显式传入规范化 workspace、`sandbox: "read-only"` 和 `approvalPolicy: "on-request"`。测试必须断言这些实际请求参数，不能仅检查 UI 标签。

0.1 不为静态资源/custom protocol 路径新增第二套认证入口，不将 bootstrap 改为任意来源可读，也不引入 native command 暴露 Runner token。若后续分发包需要不同的桥接方式，必须在 0.4 桌面交付计划中单独设计和验证。

0.4 起，打包模式只能由应用资源中的受管 Runner 启动；启动前校验资源身份和版本。只允许静态主窗口按实例经原生 IPC 获取内存中的短期连接参数。禁用发布包 HTTP bootstrap，不得回退到开发代理；WS 必须验证平台精确 Origin、协议和本实例令牌。关闭或替换时撤销本次凭证，保留用户历史和备份。卸载只移除受管应用资源及核验匹配的临时资产，不得修改外部 CLI 和认证。

### 0.6.1 桌面验证与失败边界

- 原生窗口探针只能在显式启用的 debug 测试构建、固定本机开发 Origin 和隔离空工作区中执行仓库内固定脚本。不得增加任意脚本、命令、凭据或文件访问入口。探针必须操作真实界面并独立核对事件，禁止直接代发业务命令或伪造终态。窗口外必须复查本次进程、端口和实例目录。
- 0.1 的 command、result、error 与 event 都必须携带协议版本 1。未经解码、版本不匹配、无关联 ID 或过长的命令必须在 dispatch 前拒绝；不能关联的解析错误仅作协议诊断。bootstrap 和 WebSocket 路由不接受查询参数。
- Codex 进程启动、初始化、认证、协议和运行失败必须通过稳定错误码传递；不得转发认证原文。入站服务端请求不得当作同 ID 的 RPC 响应，0.1 不批准任何工具请求。无法确认的执行结果继续阻止重放。
- 在 spawn 后、初始化 RPC 前登记进程实际 identity。正常关窗优先通过父子管道 EOF 让 Runner 排空并关闭；重复关闭共享同一结果。进程组 identity 丢失或必须强杀时，即使随后观察到进程已消失，也必须保留清单和脱敏失败记录，不得报告正常退出。

### 0.6.2 桌面 UI 偏好

按 [0175](../decisions/0175-provider-onboarding.md)，额外允许 `corax.desktop.onboarding.v1` 仅存一个不超过 16 字节的固定 ASCII 步骤枚举（welcome / local / api / model / skipped / completed / deferred）。与下述显示偏好同属用户数据，升级和普通卸载保留，仅按精确键清理。任何表单、发现结果、连接或模型身份都不进入该键。新对话默认模型属于既有应用 Provider 库，沿用该库的资产登记与卸载策略。

桌面 UI 可以在 Tauri WebView 的本地存储中保存明确列出的非敏感显示偏好。该存储只允许包含界面语言、输入发送快捷键、时间显示方式、会话列表排序、主题模式、内置配色、对比度、对话宽度、系统默认、跟随界面或已选择的本机字体族名和字号、代码换行、浮层不透明度、推理强度显示、侧栏分区可见性、停止前确认和动效偏好。存储键必须带 Corax 专属命名空间和 schema 版本；读取必须限制字节数、校验版本并逐字段解码有限枚举、布尔值或有步长和上下限的整数。字体字段另按 [0034](../decisions/0034-system-fonts.md) 允许带 local: 前缀的单个受限字体族名，匹配当前系统清单后才可生效；清单、别名、搜索词及字体路径不得持久化。格式无效或版本未知时使用安全默认值，不执行存储内容。

此项数据归类为 `scope=user`、`owner=user_data` 的应用偏好。不得把 Provider/API 密钥、凭据引用、工作区路径、对话内容、History、Memory、命令、模型响应或执行权限写入 UI 偏好存储。写入失败不能阻止当前窗口应用选择；界面必须提示重启后无法保留该更改。恢复外观默认值只能重置外观字段，不能触碰 Provider、History、Memory、工作区数据、其他 WebView 存储或系统凭据。

普通应用卸载和升级保留用户偏好数据。应用内清理只能按准确的 Corax schema key 处理；不得按 origin 下的全量 WebView 存储、目录名或宽泛匹配删除数据。Corax 不得注册宿主插件、启动项、shell hook、协议、额外进程或网络监听来保存这些偏好。

## 1. 核心不变量

Corax 的所有具有系统侵入性的动作都必须可登记、可停止、可撤销、可验证。

卸载完成后，Corax MUST 不再：

- 运行任何 Corax UI、Runner、sidecar、探针、插件 worker 或 app-server 子进程；
- 注册或保持任何未按 [0149](../decisions/0149-agent-hook-ownership-and-removal.md) 登记和验证的 Corax 启动项、服务、计划任务、host-config Agent hook、URL scheme、文件关联或宿主插件；
- 监听或持有任何 Corax 创建的端口、socket、pipe、lock 或临时通道；
- 保留由 Corax 写入的用户 PATH、环境变量、shell/Agent 配置增量；卸载前必须按归属回执精确撤销，无法核验时结果为 `PARTIAL`/`BLOCKED`；
- 持有仍有效的 Corax 专属 token、密钥、证书、凭据或远程租约；
- 在用户工作区继续执行任务、恢复任务或写入文件；
- 在重启、重新登录、宿主启动、定时唤醒或按需唤醒后重新出现。

“卸载成功”不是“应用包被删除”。只有所有必需的 Corax-owned 侵入性资产均已停止、删除或撤销，并且验证没有未知残留时，结果才可以标记为 `clean`。

## 2. 独立性和外部边界

Corax 是独立项目。Corax MUST NOT 调用、依赖或复用 `oh-my-openagent` 的运行时、包、配置、状态目录、socket、进程协议或内部数据格式。

Corax 仅交付 macOS 和 Windows 桌面应用，不提供独立 Web 产品。Tauri WebView 和仅用于桌面开发的 Vite 服务器属于桌面实现。

Codex CLI 是外部依赖。Corax MUST NOT 把 Codex 的安装、认证、全局配置、历史状态或用户独立启动的进程登记为 Corax-owned，也 MUST NOT 在普通卸载中删除它们。按 [0149](../decisions/0149-agent-hook-ownership-and-removal.md) 明确授权时，只能登记和撤销 Corax 自己追加的准确 hook 配置项，不能据此接管或删除整个 Agent 配置。

工作区是用户数据边界。Corax 创建的应用状态、诊断文件和临时文件可以登记；项目源代码、Git 工作树、用户手工修改和 Codex 产生的结果默认都是 `external` 或 `user_data`，不得因卸载而删除或回滚。

## 3. 资产清单是强制真相

Corax MUST 维护版本化的 `Asset Manifest`。资产清单必须在任何实际系统修改之前持久化并 flush 成功，不能在动作完成后凭记忆补登记。

每项资产至少包含：

```text
asset_id
asset_type
scope                  # app | user | workspace | system | remote
locator                # 规范绝对路径、注册 ID、PID identity 或远端 resource ID
created_by             # Corax component + version
created_at
owner                  # corax_owned | shared | external | user_data
creation_intent_id
expected_identity      # hash / inode / PID start time / remote version
permissions
dependencies
cleanup_policy
user_data              # true | false
secret_bearing         # true | false
status
```

资产类型至少包括：

- 应用包、Tauri sidecar、Runner、探针和插件代码；
- 插件依赖、下载包、更新包、编译产物和缓存；
- UI、Runner、probe、plugin worker、Codex app-server 进程；
- PID、lock、Unix socket、named pipe、loopback listener；
- launchd、systemd、Windows Service、Task Scheduler、桌面 autostart；
- shell rc 修改、PATH/environment 修改、URL scheme 和文件关联；
- SQLite、`-wal`、`-shm`、snapshot、日志、crash dump、诊断包；
- Keychain、Credential Manager、Secret Service、证书、私钥和 token；
- workspace 创建、修改、删除、重命名和恢复点；
- 未来的远程 Runner、设备注册、租约、订阅、队列、对象和 workload token。

### 3.1 归属规则

- `corax_owned`：由 Corax 本次安装明确创建，且 identity 可验证。卸载器可以按规范自动删除或撤销。
- `shared`：Corax 修改了已有的共享资源。卸载器只能撤销 Corax 的精确增量，并保留其他修改；无法区分时必须停止并请求确认。
- `external`：Codex、系统、用户或第三方创建。卸载器不得删除。
- `user_data`：会话、工作区结果、日志、诊断包和用户选择保留的数据。默认保留，只有用户选择“删除本地数据”时才处理。

资产的归属不能只依赖文件名、目录名、进程名、端口号、扩展名或模糊 glob。自动删除至少需要同时满足：Corax 专属标识、预期路径/资源 ID、manifest identity 匹配、创建记录匹配，以及没有外部所有者冲突。

### 3.2 未登记资产门禁

任何未登记的 Corax 资产都视为实现缺陷。卸载器发现“系统中有 Corax 迹象但 manifest 中没有对应项”时，MUST：

1. 将结果标记为 `unknown`；
2. 停止自动删除该项；
3. 生成可审阅的路径/资源报告；
4. 使最终状态不能为 `clean`。

## 4. 探针和插件的侵入性等级

### 4.1 探针模式

探针必须声明 `probe_id`、版本、作用域、工作目录、环境变量、网络需求、预期输出和资产清单。

- **isolated probe**：只能在 Corax 项目临时目录或用户明确选择的测试目录内运行；不得安装全局组件、改 shell、注册启动项、写入用户配置、创建长期凭据或打开非 loopback 监听。该模式可在没有卸载器的情况下运行。
- **invasive probe**：任何触及系统目录、用户配置、宿主插件、PATH、启动项、密钥库、外部服务或长期 socket 的探针。运行前必须创建 asset intent、写入 manifest、展示准确变更清单并获得明确确认。

探针在没有成功写入 manifest 和恢复依据时，MUST NOT 执行侵入性动作。探针中途崩溃时，卸载器必须能够仅凭 intent journal 找到并清理已创建资产。

### 4.2 插件安装

插件必须安装在 Corax 专属目录，并拥有独立 `plugin_id`、版本、依赖和清理记录。插件安装前必须登记：

- 插件代码、依赖和缓存路径；
- 宿主注册点、hook、命令、菜单、URL scheme 或文件关联；
- 插件进程、socket、权限和临时目录；
- 插件创建的用户数据和 workspace 修改；
- 卸载顺序和恢复依据。

插件卸载必须先停止插件任务和进程，再撤销注册、权限和 socket，最后删除代码与依赖。插件创建的用户数据和外部资源不得被当作插件代码自动删除。

Corax 0.1 暂不安装 IDE、Shell 或第三方宿主插件；如果未来引入，必须先扩展本文和对应的资产测试矩阵。

## 5. 卸载模式和状态机

卸载器 MUST 支持 `plan`、`execute`、`verify` 三个阶段。默认先生成计划，不能把发现资产直接当成删除授权。

至少提供以下范围：

1. **应用包**：停止并删除 Corax 应用包和启动器；保留运行时、配置和用户数据；
2. **应用与运行时**：增加 Runner、sidecar、探针、插件、socket、缓存和 Corax-owned 启动项；
3. **应用与本地数据**：增加 Corax-owned 配置、SQLite、日志和诊断包；
4. **彻底清理**：在用户逐项确认后增加 Corax-owned 凭据、证书、workspace 回滚和远程撤销。

默认卸载至少必须清理所有侵入性运行时资产。会话数据、日志、诊断包和 workspace 内容必须单独显示为“保留”或“删除”，不能隐藏在同一个确认按钮中。

卸载状态为：

```text
DISCOVERED
  → PLANNED
  → DRAINING
  → STOPPED
  → REMOVING
  → VERIFYING
  → CLEAN

任何阶段都可能进入：
  PARTIAL
  BLOCKED
  ROLLBACK_INCOMPLETE
```

卸载操作必须幂等。资产不存在、进程已经退出或资源已经撤销可以作为成功；重试不得扩大删除范围或创建新资产。每个动作必须记录 `planned/running/succeeded/skipped/failed/rolled_back`、时间、证据和错误。

## 6. 停止、清理和删除顺序

### 6.1 Drain

卸载开始后，Corax MUST 先阻止新会话、新 turn、新审批、新插件加载和新远程连接。UI、Runner、app-server、探针和插件 worker 进入 `draining`。

正在运行的 Codex turn 必须先发送 interrupt，并等待明确的终态事件。仅收到“取消请求已发送”不能标记为已停止。超时后应标记 `interrupted`，再按已验证的进程 identity 处理子进程。

### 6.2 进程 identity

Corax 只能清理由自己创建且能证明归属的进程。manifest 至少记录 PID、启动时间、可执行文件规范路径、版本、父进程关系、实例 ID 和工作目录。

卸载器 MUST NOT 按 `node`、`codex`、`runner` 或应用名称杀死所有同名进程。发现同名但 identity 不匹配的进程时，必须保留并报告。

停止顺序：

1. Corax UI/Tauri；
2. Corax Runner；
3. Corax 插件 worker 和探针；
4. Corax 创建的 Codex app-server；
5. 已关闭且 owner/identity 校验通过的 socket、pipe、PID 和 lock 文件。

协议退出优先，其次温和信号，最后才允许对 identity 已验证的 Corax 进程强制终止。活动 socket、监听器、未知 owner 或无法验证的孤儿进程不得盲删，相关项必须 `BLOCKED` 或 `PARTIAL`。

Runner 正常退出只能在以下条件全部成立后标记实例清理成功：HTTP listener 与 WebSocket server 均已确认关闭；本次 manifest 登记的 Codex app-server 进程组已不存在；process/listener/token 资产状态已更新；受管理的 instance 目录已按 manifest 规则移除。仅观察到 Runner 主进程退出不等于整个 app-server 进程树已清理。

停止 app-server 时，POSIX Runner 必须按启动时记录的 PID、进程组 ID、规范可执行文件路径、启动时间和父进程 identity 发送信号，并等待整个进程组消失；只等待直接子进程退出不够。Windows 的等效进程树监管属于 0.4 桌面交付，必须使用 Job Object 或经验证的等价机制。超时或 identity 无法确认时保留 manifest 和失败状态，不得猜测性地按进程名、端口或旧 PID 清理。Tauri 开发壳可以在限定宽限期后终止本次受管 Runner 进程组，但该回退不能被记录为 app-server 清理成功；退出证据仍须独立检查 manifest、listener 和 app-server 进程组。

### 6.3 · 1.0 实现核验资产

实现快照、用户核验意见和来源摘要属于对应工作区历史事件，按历史备份和保留策略管理；不保存原始源码、私有推理或凭据。用户主动导出的 `report-<uuid>.mmd` 和 `report-<uuid>.svg` 与 JSON 报告同属 `user_data/run_report`，必须先登记独立 `.receipt`，再独占创建，校验摘要。卸载默认保留，明确彻底删除时按原有用户数据资产核验规则处理，归属或内容未知不删。渲染器只使用有界结构和本地文本；不得执行用户代码、加载远程资源或根据模型输出打开文件。手动分析仅在用户选定文件范围内；自动分析仅使用已验证的产物，读取时重新核对版本和工作区。未验证分支不可标成通过。

## 7. 平台资产清理

### macOS

- `launchd` Agent/Daemon、登录项、桌面 autostart、URL scheme、LaunchServices 注册必须逐项登记；
- 只能删除 Corax 创建且 identity 匹配的 plist/注册；
- 删除前必须执行对应的 unload/bootout，并验证重启和重新登录不会恢复；
- Keychain 项必须使用 Corax 专属 label 和创建记录，不能按通用 issuer 或名称批量删除。

### Windows

- Services、Task Scheduler、Run/RunOnce、启动目录、URL Protocol、文件关联、Environment Path 和 Credential Manager 必须逐项登记；
- 只能删除作者、路径、标识和创建记录都匹配的 Corax 项；
- 不能删除用户已有的 Codex、Node、Git 或系统环境变量；
- named pipe、端口和进程必须通过 owner/实例校验清理。

Corax 不发布 Linux 客户端。Linux 资产清理不属于当前产品支持范围，未来若改变平台策略，必须先补充独立的平台规范和验收方案。

### 共享配置和环境变量

Corax 只能删除自己追加的精确路径、精确变量或带边界标记的配置块。共享文件必须保存原始 hash 和 Corax 增量；如果用户在安装后继续修改，卸载器不得覆盖用户修改，只能跳过并报告。

## 8. SQLite、日志、缓存和凭据

- SQLite 删除前必须停止所有连接，完成 checkpoint、`integrity_check`、备份校验，并确认没有活动 WAL 写入；不能只删除 `.db` 而留下 `-wal`/`-shm`；
- 默认卸载保留会话、事件、快照、日志和诊断包，并明确展示保存位置；彻底清理才允许删除；
- 日志和诊断包可能包含路径、命令、stderr、prompt 和代码，删除或导出必须遵守脱敏策略；
- Corax-owned token、refresh token、workload token、私钥和证书在“彻底清理”中必须删除并尽可能调用远端 revoke；
- Codex 的登录 token、全局配置和历史状态默认保留；删除 Codex 资产不属于 Corax 卸载；
- 凭据删除失败、远端撤销不可达或状态未知时，卸载结果必须为 `PARTIAL` 或 `pending_revocation`，不能报告 `CLEAN`；
- 备份是独立资产，除非用户明确选择销毁，不得随卸载自动删除。

### 8.1 用户配置的模型提供方

用户主动添加的 Provider 只可由 Runner 使用。设置命令通过已有受鉴权桥传递 Key；禁止在日志、回传、历史、配置库、报告、URL、命令行、Web 存储中保存 Key。凭据仅写入 macOS Keychain 或 Windows Credential Manager 的 Corax 专属服务；身份绑定配置库位置、连接 UUID 和规范化地址。新增前持久化意图并拒绝覆盖未知凭据；读回核验，移除或更新前记录清理意图，删除后核验。失败须保留待清理记录并提供重试，不能明文回退。卸载时保留用户配置，彻底清理必须按登记身份逐项移除本地凭据，不撤销提供方账户或外部 Key。凭据库不可用或身份不明则保留并报告。Provider 目录和角色是独立用户配置，不进入历史备份。

兼容 API 的可选 Agent/提供方标识只用于界面显示，使用封闭枚举并按 Provider 连接 UUID 保存。它不能改变连接、模型引用、主 Agent、凭据、权限或实际 Harness；尤其 Claude 标识不等于已接入 Claude Code。旧连接和旧 Runner 缺少标识时继续可读，不得从 URL、模型名或未知字段推断能力。

仅允许用户指定的 HTTPS 地址（本机环回也可 HTTP），不得自动跟随重定向。变更目的地址不得携带旧 Key。模型目录、Plan 和 Exec 结果均须有界解码；执行模型更换、连接替换须重新审批。用户选择 API Plan 表示允许向该服务发送规划上下文和验收证据，不授权工具或工作区写权限。

按 [0192](../decisions/0192-provider-transports.md)，显式选择的 API 协议属于全局连接身份，变更协议和变更地址同样要求新 Key、新连接 UUID。旧连接不变。Gemini CLI 的公开模型名仅供本机导入目录，不授权执行程序或导入认证。

#### 8.1.1 1.1 用户选择与 CLI 路由（0196）

用户确认导入的非敏感配置副本、目录、选择、检测意图和结果属于应用 Provider 库的用户数据，随该库备份、恢复及彻底清理。只复制校验后的配置名、地址和模型参数。本机登录及凭据保持 external。保存连接继续按 8.1 创建独立凭据。配置身份变更创建新 UUID。目录鉴权与检测相互独立，显式选择的原生接口限定在该站地址，按连接、模型和 CLI 分别记录能力。已有全量目录只作为候选。新目标引用须携带 CLI 身份，旧版回合可读。

兼容性探针 corax.model.compat.v1 在 Runner 内执行，无子进程、项目数据、文件、工具、额外地址和环境变量输入。提交前展示站点、模型、接口、请求上限及可能费用。仅对确认的模型向该站各候选原生接口至多发送一次受限的流式请求。请求前把 ID、目录版本、模型和待核对状态提交到 SQLite，终态记录脱敏结果。请求超时、取消、退出均关闭流。未知结果不得自动重试。彻底清理随应用数据库进行，外部计费记录由服务所有者管理。

按 [0200](../decisions/0200-agent-runtime-integrations.md)、[0201](../decisions/0201-workbench-runtime-leases.md)、[0202](../decisions/0202-relay-worker-and-board.md)、[0203](../decisions/0203-acp-session-and-worktree-evidence.md)、[0204](../decisions/0204-grok-build-responses.md) 和 [0205](../decisions/0205-antigravity-google.md)，可通过原生协议或官方 Agent SDK 驱动已核验的运行时。单轮路径按回合登记进程、临时目录和仅限回环的原生协议转发器。在线复用路径按会话登记上述资产，按轮核对转发、审批与取消归属并在终态撤销。无法核对归属时禁止复用。退出按身份停止进程、关闭监听并清理自有临时目录。转发器只向绑定的同一站点发送匹配模型的原生协议请求，密钥只在 Runner 内解析，禁止协议转换、跨站重试和把真实 Key 下发给工具。任何未核验的 CLI、协议或权限组合禁止派发。

### 8.2 Agent 账号登录和自定义连接

[0161 隔离探针](../decisions/0161-claude-code-f2.md)仅以受管临时进程和单次回环转发验证用户指定的 api2，外部 Key 只在父进程内存和发往原地址的 HTTPS 请求头使用。实例登记后才能创建隔离目录、启动进程和监听；退出核验身份并关闭，异常保留清单。不写入宿主配置、用户项目或长期凭据。

Agent 的认证方式必须由实际运行时提供。原生账号登录仅经该适配器受支持的公开命令，由用户明确发起，固定支持版本与平台。默认沿用已验证的 Codex 外部登录域；首个 Codex 设备登录切片仅在本机桌面已连接工作区、Codex 明确报告需要账号且未登录时发起。由官方 CLI 保管和续期 OAuth 凭据；Corax 不读写其凭据文件、不注销外部账户、不经自定义 API 转发账号令牌。设备授权仅将短期用户码通过同一受鉴权桌面桥显示，不进入请求回执缓存、日志、SQLite、History、诊断、URL 或剪贴板自动写入。绑定受管 app-server 与单次尝试；取消、进程退出或超时停止等待并回收状态。卸载按外部认证保留，不删除或接管该账号的状态。

自定义 API 与 OAuth 在每个启用的 Agent 实例上互斥，凭据范围和模型协议由运行时明确验证。通用兼容 API 保持 8.1 合同，从未验证的品牌、OAuth 状态或任意地址不能推断 Agent 能力。详见 [0151](../decisions/0151-agent-connection-methods.md)。未过对应能力与清理验收前，不启用新增运行时或把通用连接当成该运行时。

### 8.3 桌面渠道

按 [0167](../decisions/0167-desktop-channels.md)，渠道设置和凭据意图归应用设置库，密钥归系统凭据库，禁止持久化扫码挑战、外部访问令牌、消息正文或将其送入日志、桌面偏好和 History。凭据按专属身份登记、验证、撤销并保留失败意图。普通卸载保留用户配置，清理本地数据前须验证所有渠道凭据已断开且无遗留，否则阻止删除。外部应用、机器人和聊天归用户，断开只移除本机凭据。出站长连接与轮询在建立前登记，停用或退出终止；自动回复仅限明确启用的渠道与所选文本模型，不授予执行、审批或工作区读取能力。

## 9. Workspace 修改

Corax 必须记录 workspace 中由自己产生的创建、修改、删除和重命名，至少包含路径、原始 hash/内容引用、当前 hash、session/turn 和是否用户确认。

卸载默认保留 workspace。若提供“撤销 Corax 修改”：

1. 先生成 diff 和恢复计划；
2. 仅在当前 hash 仍等于 Corax 最后写入 hash 时自动恢复；
3. 用户后续修改、symlink 变化、路径替换或冲突时跳过；
4. 所有恢复都有备份或 patch；
5. 无法建立恢复点时禁止执行。

Corax 不得把工作目录、Git 仓库或 Codex 工作树当作 Corax-owned，也不得因为卸载而递归删除工作区。

## 10. 远程资产预留

Corax 0.1 没有远程 Runner、云账号或多端同步。未来加入后，远程 Runner、设备注册、租约、token、队列、订阅、对象存储和 gateway 都必须记录远端 resource ID、endpoint、region、创建者和撤销操作。

远程清理顺序必须是：停止调度 → 撤销租约/设备/token → 停止 Runner → 删除 Corax-owned 远程资源 → 查询验证。网络不可达或返回未知状态时，不能假定删除成功，最终状态必须是 `pending_remote_verification` 或 `PARTIAL`。

## 11. 验证、证据和失败关闭

卸载器必须支持独立的验证器，不能只读取卸载器自身的“成功计数”。验证至少覆盖：

- Corax UI、Runner、sidecar、probe、plugin worker 和 Corax app-server 无存活进程；
- Corax-owned listener、socket、pipe、lock、PID 和启动项不存在；
- 已选择的配置、缓存、日志、数据库和凭据达到预期状态；
- Codex 外部认证、用户工作区和第三方资源未被误删；
- 重启、重新登录、宿主启动、定时触发和按需唤醒后没有 Corax 复活；
- manifest、intent journal 和清理报告与实际资产一致。

最终报告按资产列出：

```text
removed
retained
external
skipped
failed
unknown
```

只有在所有必需侵入性资产已核验，且 `failed`、`unknown` 和未解释变更均为零时，最终状态才可以是 `clean`。权限不足、owner 不匹配、hash 不符、数据库锁、活动进程、路径解析异常、manifest 损坏和远程未知状态都必须 fail closed。

### 11.1 测试状态链

卸载测试使用独立测试机或可回滚环境，采集器和证据放在安装目录之外：

```text
S0  安装前基线
S1  安装但未启动
S2  启用功能并运行探针/会话/插件
S3  卸载器退出后
S4  注销、冷重启并启动相关宿主后
```

每个支持的 OS、安装渠道和安装作用域必须验证：

- 自有资源残留为零；
- 未解释变更为零；
- 受保护资源误删或误改为零；
- 重启后无复活；
- 取消、崩溃、文件占用、权限拒绝、凭据库不可用、清单缺失、升级中断后都能重试到同一终态；
- 重复卸载不会新增变更；
- 注入一个未登记残留和一个延迟启动项时，独立验证器会判定失败。

卸载清理失败的测试必须保留失败现场、清理清单和下一步说明，不能通过隐藏错误、扩大删除范围或把 `PARTIAL` 改成 `CLEAN` 来通过验收。

## 12. 实现门禁

在以下内容完成前，Corax 不得实现任何侵入性安装器、插件安装器、Agent host-config hook 安装器、全局探针、系统启动项或自动更新器：

1. `Asset Manifest` 和 intent journal 数据模型；
2. `plan → execute → verify` 卸载状态机；
3. 进程/socket/启动项/配置/凭据/workspace 的归属判定；
4. 幂等卸载和 fail-closed 错误语义；
5. 独立验证器和 S0–S4 验收方案；
6. 不影响 Codex 外部认证和用户工作区的回归测试。

Agent host-config hook 安装还必须完成 [0149](../decisions/0149-agent-hook-ownership-and-removal.md) 规定的版本合同、用户 opt-in、共享配置增量、intent/receipt、部分清理和每个平台的安装/卸载验收。Session-local callback 必须完成版本合同、scope/释放和崩溃/停止测试；native hook event consumer 必须验证 wire schema、事实来源和终态投影。通用 Hook 开关或虚构 Agent 夹具不能替代具体 adapter 的真实运行时验证。

Phase 0 的 `codex exec --json` 和 `codex app-server --listen stdio://` 探针默认只能运行在 isolated probe 模式。它们在项目专属临时目录内运行，不写全局配置、不注册启动项、不安装插件、不创建长期凭据。任何需要突破此边界的探针，必须先扩展 manifest、卸载计划和用户确认流程。

## 13. 本地工作台增量（0177）

工作区现有 History SQLite 的版本化工作台记录属于 `user_data`，按项目、组、对象键分隔；附件、待发队列、分支来源、补充回执、审阅快照和 Git 修订沿用该库的登记、备份和用户明确清理流程。不得写入 Web 存储或项目下的 .corax。文件仅由用户主动选择；拒绝敏感文件、链接越界、无界读入和秘密正文。队列清空删除对应数据，重启恢复只能暂停。模型服务商仍为全局配置。

按 [0187](../decisions/0187-change-review-delivery.md)，用户打开审阅、选择工作树或在已选项目发起回合时允许有界本地 Git 查询；回合仅在开始与终态观察，不自动联网或传给模型。Git 子进程使用固定执行器和参数、无 shell、显式 cwd、限制环境、输出和时长。副作用由 [0177](../decisions/0177-local-workbench.md) 的不可变修订与批准回执授权；撤销仅对已核实且有恢复点的指定文件。网络操作必须明确确认，不自动发布、强推或清理工作树。Git 工作树、分支、提交、远端和 PR 均为 external，卸载不回滚。应用不持有 Git 凭据。

按 [0179](../decisions/0179-conversation-library.md)，置顶、收藏和归档是用户目录下现有项目 History 库内的对话显示元数据，沿用该库备份、保留及明确清理合同。归档不删除历史，不影响原生线程。

按 [0180](../decisions/0180-conversation-resume.md)，每组纯文本草稿和阅读状态为独立本地用户数据。列表不带草稿正文，未读须有可核对的新公开回复。恢复输入不代表发送或授权。

[0181](../decisions/0181-global-search.md) 的全局面板仅对已打开项目进行有界、本地、按来源标注的查询。⌘K / Ctrl+K 打开面板，⌘N / Ctrl+N 新建。搜索结果本身不构成上下文或授权。

按 [0182](../decisions/0182-workbench-inbox.md)，待处理中心只聚合已打开项目的可响应请求、当前待审计划及失败和未读结果。只提供导航，操作仍由目标请求原有的身份和权限规则控制。

按 [0183](../decisions/0183-desktop-notifications.md)，桌面提醒须用户开启，只处理后台实时事件，遵守分类开关及本地勿扰时段；系统通知不含业务内容，点击只导航。

按 [0184](../decisions/0184-branch-navigation.md)，对话分支以项目、对话组、线程、消息 ID 和序号定位本地来源；分支与来源之间的往返只导航，继承的公开历史有裁剪时须明确提示。

按 [0185](../decisions/0185-message-actions.md)，消息收藏按项目保存并定位原文；编辑分支只回填，不自动发送；回答仅通过用户主动选址另存为外部 Markdown 文档。

按 [0186](../decisions/0186-conversation-worktrees.md)，新对话切换工作树需系统目录确认，并由目标 Runner 核对工作目录、仓库、分支及提交；绑定空白上下文后才可在目标发送，失败不自动回退或重发。

按 [0188](../decisions/0188-project-tools.md)，用户直接操作的本地行式终端须绑定当前目录、执行器和不可变请求，先持久化批准，登记并清理子进程；禁止把待批编排变成终端任务。终端输出不持久化。成果和定时检查沿用项目 History 数据生命周期；只读扩展发现不得导入凭据或改变宿主。定时执行仅限明确选择的内建只读检查，其他任务等待主动批准。

按 [0189](../decisions/0189-studio-preferences.md)，0.6.2 的显示偏好允许额外保存固定编辑器枚举与最多各 12 个模型列表显示指纹；不允许存储命令行、模型原名或服务商身份，也不得参与路由或授权。

按 [0208](../decisions/0208-extension-settings.md)，0.6.2 中的既有桌面偏好键允许保存关闭本机扩展发现的类别（skill、mcp、hook、computer，至多各一个）。仅控制 Corax 列表与按类发现请求，沿用原 user_data 归属、字节上限和精确清理合同。名称、路径、配置和权限不得进入该偏好。内置 review 两项启停仍归项目注册表，项目卸载预览和确认共同覆盖其技能与只读 MCP。

按 [0209](../decisions/0209-p0-agent-workbench-controls.md)，同一偏好键内可保存至多 128 个单项隐藏指纹，每个为 16 位小写十六进制。仅用于扩展列表显示，沿用上述资产归属、总字节上限及清理合同。运行快照和检查失败提示仅在内存中保留。

按 [0210](../decisions/0210-managed-agent-profiles.md)，受管配置、辅助模型引用和 MCP 输出策略随既有 Provider settings.sqlite 登记及清理。配置只可收紧已验证权限。计划绑定受管配置修订及内容摘要，派发和写入前重验。只读发现包含当前项目，禁止执行发现内容。备用仅允许用户显式改选，跨站交接沿用原确认边界。

按 [0211](../decisions/0211-desktop-version-checks.md)，桌面壳可只读检查本机安装元数据和固定官方 HTTPS 版本源。安装文件属用户或外部应用，禁止修改。请求、检查结果与过期计时仅归当前桌面进程，退出取消和释放，卸载无新增文件或远程资产。仅用户主动点击可打开固定官方说明链接。不得上传本地路径、项目内容、凭据或配置。

## 14. 需求完成与本地提交

本节适用于 Corax 仓库的开发工作。每项产生仓库变更的需求完成后，开发者或开发 Agent MUST 在向用户报告完成前执行以下步骤。

1. 按需求验收条件和适用的质量门禁验证结果，核对暂存差异，仅纳入该需求的代码、测试、配置和文档等相关变更。
2. 在当前分支创建本地 Git 提交，提交标题和正文使用英文。每项需求独立提交，无需等待用户再次提醒。
3. 使用 `git status` 和 `git log -1` 核实提交结果，向用户报告提交号、验证结果及该需求仍未提交的变更。如提交失败，必须说明阻塞原因。

纯咨询或检查未产生文件变更时无需创建空提交。推送到远程仓库须经用户明确授权。
