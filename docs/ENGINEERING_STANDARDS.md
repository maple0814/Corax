# Corax 工程规范

**状态：Normative / 强制规范**

**适用范围：** Corax 全部源代码、脚本、桌面壳、协议、探针和文档。

**规范修订版本：** 0.6（见 [0149](decisions/0149-agent-hook-ownership-and-removal.md)、[0148](decisions/0148-engineering-standards-1.0.md)、[0024](decisions/0024-native-agent-workbench.md)、[0146](decisions/0146-native-chat-flow-and-transcript-pages.md)、[0138](decisions/0138-global-corax-provider-configuration.md)、[0035](decisions/0035-base-ui.md)）

本文规定后续开发的工程边界和质量门禁。目的在于让每个模块有明确所有者，让状态、协议、资源和错误都能被验证，避免继续把业务逻辑堆进巨型文件或通过隐式约定连接模块。

规范中的 `MUST`、`MUST NOT`、`SHOULD`、`SHOULD NOT` 和 `MAY` 具有强制含义。与 [spec/SPEC.md](./spec/SPEC.md) 冲突时，以 `SPEC.md` 的安全和资产约束为准。

## 1. 规范优先级

发生冲突时按以下顺序解释：

1. 用户明确的产品边界和安全要求；
2. [spec/SPEC.md](./spec/SPEC.md) 的资产、探针、卸载和 fail-closed 规则；
3. [PHASE_PLAN.md](./PHASE_PLAN.md) 的总体路线和版本前置条件；
4. [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) 的产品内核、目标架构和跨阶段门禁；
5. 本文的工程结构和质量门禁；
6. 当前版本计划、验收矩阵和证据状态，例如 [PLAN_1.0.md](./PLAN_1.0.md) 与 [1.0 验收](./acceptance/1.0/README.md)；
7. `docs/decisions/` 中已批准的决策记录；
8. 代码中的局部实现。

无法确认的行为必须停止并形成决策记录，不能用猜测填补协议、权限或资源归属。

## 2. 产品和平台边界

- Corax 独立于 OMO。代码、依赖、配置、状态、协议和运行时都不得调用或复用 OMO。
- Corax 只发布 macOS 和 Windows 桌面版本。Linux 不是发布目标。
- Corax 不提供独立 Web 产品、浏览器部署或 Web 发布入口。React/Vite 仅用于 Tauri WebView 的桌面界面和开发服务器。
- 移动端不在当前或已排期范围内。未来若重新立项，只能作为远程调用入口，不承担本地执行。
- 0.1 是 macOS 开发态桌面 GUI。不能把开发态 binary 描述成自包含发行包。
- 0.1 只接管本机 Codex app-server。没有审批 UI 时固定使用 `read-only` sandbox 与 `on-request` approval policy。
- 只有在 0.2 的 approval contract、审批 UI、人工确认闭环和安全测试全部通过，并完成对应 `docs/decisions/` 记录后，才能把默认 sandbox 从 0.1 的 `read-only` 切换为 `workspace-write`。切换失败时必须 fail closed，不能回退为隐式绕过审批的配置。
- 任何新功能都必须写入对应版本计划的“范围”和“明确不做”，避免隐式扩大版本目标。

### 2.1 1.0 原生工作台边界

- 原生 Agent、原生 Plan/权限和 Corax 编排 MUST 保持独立。用户选择当前主 Agent；编排是可选策略，允许自动委派不等于允许写入。
- Corax 发起的任何工作区副作用，包括编排中主 Agent 自行实现，dispatch 前 MUST 绑定不可变修订、批准范围、workspace、执行身份、能力和版本，并在发送前重新核验。编排拒绝的步骤 MUST NOT 改走原生路径。
- Provider 连接、模型目录、主 Agent、Planner/Executor 角色和编排策略属于 Corax 应用级配置。workspace 切换 MUST NOT 替换 Provider 配置、凭据身份或模型目录；History、Context、Memory 和工作区副作用仍按 workspace 隔离。
- Corax 对 Codex 原生对话继续使用 app-server 持久载体，不得通过 hook 补写 Codex History。按 [0149](decisions/0149-agent-hook-ownership-and-removal.md)，adapter 可在固定版本 API 支持下使用受限 session-local callback，或消费已核实的 native hook 事实；只有 host-config hook 需要明确安装授权、intent/receipt、共享配置合并及卸载清理验证。不能把未经验证的原生能力当作通用能力。原生权限和审批继续由固定版本的适配器合同决定。

## 3. 目录和模块所有权

新代码必须按职责放置。当前目录结构如下，生成产物和本地运行状态不计入源码结构。

```text
Corax/
├── AGENTS.md                     # 自动发现的开发入口，指向 docs 中的规范
├── apps/
│   ├── desktop-ui/
│   │   └── src/
│   │       ├── app/              # 桌面页面组装
│   │       ├── i18n/             # 语言字典、语言状态和格式化
│   │       ├── runner/           # Runner client、重连和命令调用
│   │       ├── styles/           # token、全局样式和主题
│   │       └── main.tsx          # 唯一挂载入口
│   └── runner/
│       └── src/
│           ├── main.ts           # 进程入口和退出编排
│           ├── config/           # 配置解析和默认值
│           ├── server/           # HTTP/WebSocket 生命周期
│           ├── protocol/         # command/event envelope 和边界解码
│           ├── codex/            # Codex app-server adapter
│           └── isolation/        # manifest、intent 和 cleanup
├── packages/
│   └── protocol/                 # UI 与 Runner 共用的 Corax command/event 契约
├── scripts/                      # 可重复运行的开发、探针和质量脚本
├── docs/
│   ├── README.md                 # 文档索引、目录说明和启动方式
│   ├── ENGINEERING_STANDARDS.md  # 工程规范
│   ├── PHASE_PLAN.md             # 总体路线
│   ├── PLAN_0.1.md               # 0.1 实施计划
│   ├── PLAN_0.2.md               # 第二阶段开发计划
│   ├── spec/                     # 安全、资产和卸载规范
│   ├── decisions/                # 架构和外部协议决策
│   └── assets/                   # 文档图片和设计参考
└── src-tauri/                    # 只负责窗口、进程生命周期和平台适配
```

后续按实际功能引入目录，不提交空占位。UI 的 `components/` 放无业务副作用的复用视图，`features/` 放 conversation、activity、approval 等业务切片，`hooks/` 放生命周期适配。Runner 的 `domain/` 放领域状态机，`transport/` 放连接管理，`observability/` 放脱敏诊断。UI 与 Runner 共同使用的命令和事件契约只能定义在 `packages/protocol/`，应用内路径只允许保留兼容 re-export，不得复制一套类型。

产品说明、规范、阶段计划、决策和文档图片 MUST 统一位于 `docs/`。根目录仅保留自动发现所需的 `AGENTS.md` 开发入口和工程文件，不再创建独立 `doc/`、`spec/` 或 Web 应用目录。本次目录决策见 [0002-desktop-project-structure.md](./decisions/0002-desktop-project-structure.md)。

### 3.1 依赖方向

依赖只能从上层指向下层，不能形成循环：

```text
Desktop UI feature → application hook → runner client → Corax protocol
Runner server → domain service → Codex adapter / isolation
Tauri shell → Runner process lifecycle
```

- UI 组件 MUST NOT 直接创建 WebSocket、调用 `fetch` 或读取 Runner 原始事件。
- Runner transport MUST NOT 解释 UI 文案、组件状态或 React 生命周期。
- Codex adapter MUST NOT 直接向前端广播原始 JSON。必须先转换成版本化 Corax envelope。
- `src-tauri` MUST NOT 承载业务状态、Codex 协议或 UI 规则。
- `scripts/` 只能调用公开入口，不能复制一份业务实现。
- 共享类型只能放到共享协议模块，不能通过相互 import 应用内部文件解决类型复用。

### 3.2 文件和函数边界

- 一个文件只服务一个清晰职责。跨领域逻辑必须拆成模块。
- React 页面组件只负责组装和事件绑定。状态机、协议转换和副作用必须放在 hook、feature service 或 runner client。
- 新文件超过 300 行必须在 PR 说明拆分理由，超过 500 行必须有决策记录。
- 单个函数超过 50 行、分支超过 4 层或需要同时操作三个以上领域对象时，应拆分为命名清晰的函数。
- 禁止为了“方便”新增全局可变 Map、单例 EventEmitter 或隐式模块状态。生命周期必须由所有者管理。
- 禁止把多个职责压缩成一行。可读性优先于短代码。

## 4. TypeScript 和命名

- 所有 TypeScript MUST 通过 `strict` 检查。`any`、`as unknown as T` 和无说明的宽泛 `Record<string, unknown>` 禁止出现在业务边界。
- 外部输入只能先解码为 `unknown`，再通过 schema 或显式 type guard 得到领域类型。
- `skipLibCheck` 仅用于第三方声明文件，不能用来隐藏本项目类型错误。
- 类型名使用 PascalCase，变量和函数使用 camelCase，常量使用 camelCase 或全大写环境变量名。
- 布尔值使用 `is`、`has`、`can`、`should` 前缀。事件、命令和错误码使用稳定的点分命名。
- 不使用 `utils.ts`、`helpers.ts` 作为无边界垃圾桶。工具必须按领域命名并放在领域目录。
- 动态数据不得用 `string` 代替有限状态。状态必须使用 discriminated union 或状态机。

## 5. React、状态和 i18n

- 桌面交互组件 MUST 使用 [Base UI](https://base-ui.com/)，复用 `components/ui/` 中的组合控件。下拉选择 MUST 使用 Base UI Select 或 Combobox，禁止原生 `select`（含隐藏控件）。详见 [0035](decisions/0035-base-ui.md)。
- UI 可见文案、按钮文案、错误提示、aria label、title 和空状态 MUST 通过 i18n 字典。
- 开发环境默认 `zh-CN`，英文使用 `en-US`。Codex 回复、用户输入和外部错误详情保持原文，除非明确提供翻译策略。
- 事件处理必须保持纯粹的状态转换。复杂状态使用 reducer 或 feature state machine，不能让一个组件 callback 维护所有业务状态。
- `busy`、`turnId`、`sessionId` 等相关字段必须由同一状态所有者更新，不能在多个组件各自推断。
- 列表渲染必须有稳定 ID。事件按 `eventId` 或 `seq` 去重，不能只依赖网络到达顺序。
- 乐观 UI 必须有失败态。命令失败后，消息或活动项必须标成失败、回滚或明确等待重试，不能只留下一个全局红 banner。
- 语言切换不能重建 Runner 连接、丢失当前会话或打断 active turn。

### 5.1 对话投影和 Agent 工作台

- Corax conversation ID 是续聊和 workspace 隔离主键。native carrier MUST 以 provider instance、generation、native ID 和保存方式绑定；主 carrier 创建 MUST 显式传 `threadSource: "user"` 并要求持久载体。
- 运行中的回合可以显示已持久化、可关联的命令、文件活动和明确公开的 commentary。回合完成、失败或中断后，主对话投影 MUST 只保留用户输入和最终公开 Agent message；原始事件必须保留且不得被终态投影改写。
- Agent 实例只能来自 `run.fact`、已批准 dispatch 或经过验证的原生父子通知。必须保存稳定 thread/turn 身份、已核实父实例、来源和生命周期状态；缺字段显示 unknown/未报告，禁止从 Agent 文本、工具文本或模型总结推断。
- `user_input`、`approval.*` 和 Plan/Revision review MUST 使用独立状态、卡片、命令和回执。跨类响应、重复响应和终态响应必须拒绝；回答 `user_input` 不得授权权限、批准修订或触发工作区副作用。
- 所有 Agent 侧栏、流程图、总结和实现图 MUST 说明事实来源。图表不得用临时网络事件、到达顺序或模型最终文字替代持久化事件、工具回执或版本化源码证据。

## 6. Corax 协议规则

- command、event、error 和 bootstrap response 都必须有版本字段和边界解码器。
- `requestId` 必须支持幂等判断。重复请求不能重复创建 session、approval 或副作用。
- 每个 session 的命令必须串行化。跨 session 的并发必须有明确上限和背压策略。
- 所有字段都要有长度、数量或时间上限。JSON body、WebSocket message、session、client、activity 和 pending request 不能无界增长。
- 错误使用稳定 `code`，可读 `message` 只用于展示和诊断。前端不能用错误文案判断分支。
- 未知事件字段必须被忽略并记录受控诊断。未知事件类型不能直接成为 UI 稳定契约。
- 版本不兼容必须 fail closed，并向用户说明需要升级哪一端。
- token 不得出现在 URL、日志、shell 输出、manifest 明文或错误消息。需要认证时使用短期内存 token，并定义失效与轮换。

### 6.1 Corax History 和正文分页

- 普通 Corax 打开、冷续聊和正文分页 MUST 只读取 Corax 本地 History，不调用原生 `thread/list`、`thread/read` 或 `thread/resume`。原生 History 只能由显式兼容入口或独立验收操作调用。
- 正文初次加载 MUST 有界；更早消息使用 Corax 专用的稳定序号游标，按稳定消息 ID 合并并保持首个可见消息锚点和相对偏移。不得复用 workspace 会话列表 cursor，也不得用 `session.replay(lastSeq)` 模拟向旧方向分页。
- 分页游标 MUST 绑定 workspace、conversation 和 thread。无效、跨组、损坏或无进展的游标必须明确失败，禁止静默跳页、借用其他会话或自动重发副作用。

### 6.2 Context、History 和 Memory

- Context、History 和 Memory MUST 使用不同的数据模型、写入策略和生命周期。History 是可追溯事实记录；Memory 是经过筛选和验证的长期事实；Context 是受 scope、trust、provenance 和预算限制的动态快照。
- 每个进入模型 Context 的规则、skill、记忆、历史摘要和工具结果 MUST 带 `source`、`scope`、`provenance` 和 trust level。Context 组装失败、预算溢出或来源损坏必须产生可诊断状态，不得静默丢弃关键约束。
- Memory 写入 MUST 有明确来源、验证或用户确认、脱敏、适用范围以及过期/替代/撤销/删除策略。模型猜测、未验证输出、认证环境和临时 Step 状态不得自动成为长期 Memory。

## 7. Runner、Codex 和资源生命周期

- 所有进程、listener、临时目录、token 和 socket 必须在副作用发生前登记 manifest intent。
- spawn 必须使用参数数组、`shell: false`、明确 cwd 和受限环境。
- 只能终止本次 manifest 登记且 identity 匹配的进程。不能按进程名、端口或模糊路径清理。
- stdout、stderr 和协议诊断必须脱敏，长度有上限，不能打印完整环境变量。
- 子进程 stdin 写入必须处理 backpressure、断管和 pending request 清理。
- HTTP readiness 必须区分 liveness、Codex initialized 和 draining。`/health` 不能永远返回成功。
- shutdown 必须是幂等的、有界等待的，并在强杀后保留 manifest 以便恢复验证。
- session close 必须释放或回收对应的 Codex thread、活动、timer 和客户端引用。
- 所有资源都有上限、空闲回收策略和慢客户端策略。达到上限时返回稳定错误码。

### 7.1 Native carrier 和执行资源

- 每个 native carrier MUST 记录 Corax conversation、provider instance、generation、native ID、保存方式、执行身份和当前状态。carrier 与产品会话的绑定不能只依赖模型名、裸线程 ID 或 workspace 文本。
- carrier 创建、换代、恢复和失效都必须有可审计回执。涉及不确定副作用时 MUST fail closed；不得自动重建、自动重发或借用其他 conversation 的 carrier。
- Corax 只能停止本次 manifest 登记且 identity 匹配的 Codex 子进程、listener、socket 和临时目录。用户独立启动的 Codex 进程、Codex daemon、全局配置、凭据和原生 History 属于 external。

## 8. 安全和数据边界

- 默认拒绝。Origin、token、sandbox、approval、workspace 和平台权限必须显式校验。
- 不允许任何 bypass sandbox、bypass approval 或等价的隐式开关。
- workspace 源码、Git 工作树、Codex 输出和用户数据默认是外部或用户资产，不得由 Corax 清理。
- 日志、诊断包、活动文本、文件路径和命令输出都要做敏感信息过滤。
- CSP、loopback listener、动态端口、窗口权限和平台进程树必须有平台测试。
- 新增系统写入、插件、启动项、凭据、远程资源或工作区修改前，必须先更新 [spec/SPEC.md](./spec/SPEC.md) 并补充资产和卸载方案。

## 9. 测试和质量门禁

允许在 macOS 连续开发至 0.9，每完成 0.1 单独提交。Windows 兼容实现随版交付；原生构建、安装、升级、卸载及进程清理为正式发布前强制门禁，未实测不得标为通过。

任何功能 PR 必须说明测试范围。最终质量门禁至少包括：

```text
npm run typecheck
npm run build
npm run codex:smoke -- --workspace .
cargo check --offline --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

在进入 0.2 开发前，必须补齐并固定以下工具门禁：

- TypeScript lint 和格式检查；
- Runner domain/protocol 单元测试；
- Desktop UI reducer、i18n 和协议解码单元测试；
- Runner ↔ Codex adapter 集成测试；
- 本地 HTTP/WebSocket 安全测试；
- Tauri 冷启动、重启、退出和进程清理 smoke；
- 320、768、1440px 桌面窗口回归检查；
- 敏感信息扫描和依赖审计。

测试不得只重复实现细节，必须覆盖状态转换、失败路径、并发、超时、断线、重复请求、未知事件和清理失败。没有测试证据的功能不能标记完成。

### 9.1 证据状态和 1.0 发行门禁

- 每个验收证据 MUST 记录平台、构建、CLI/模型版本、夹具和前置条件、具体命令或操作、预期/实际结果、状态原因、证据路径及 SHA-256。状态只能使用 `pass`、`fail`、`blocked`、`not_run` 或计划明确排除的 `not_in_scope`。
- `pass` 必须同时有操作、实测结果和可复查证据。协议替身、合成回放、静态检查、截图或开发态 UI 只能证明对应的局部合同，不能替代固定 Provider 真实运行、真实 Tauri 窗口、至少两种真实运行时或双平台发行验收。
- 每次复验必须新增记录，不得覆盖失败证据。未执行或被前置条件阻塞的门禁 MUST 保持 `not_run`/`blocked`，不得用开发完成、类型检查、构建或单平台冒烟标记 CP10 或正式发行通过。
- 1.0 正式发行前，CP10-0 至 CP10-8、贯穿走查、至少两种真实运行时以及 macOS/Windows 的安装、升级、回退、卸载、签名和资产保留门禁必须全部通过。越权写入、重复副作用、跨会话泄露、伪造 Agent、把推断当实测或误删外部资产均阻断发行。

## 10. 变更和审查流程

每次开发按以下顺序进行：

1. 先阅读当前工程规范、SPEC、阶段计划、当前版本计划、验收矩阵和受影响的决策记录；再写目标、范围、不做项和验收条件，并列出证据状态；
2. 确认受影响的模块所有者和依赖方向；
3. 对外部协议、数据模型、权限和清理行为写决策记录；
4. 先实现边界类型、错误码和状态机，再实现 UI 或适配器；
5. 为正常路径和失败路径补测试；
6. 运行质量门禁并保存脱敏证据；合成/替身证据与真实 Provider、Tauri、跨平台发行证据必须分开记录；
7. 更新 README、版本计划、协议版本和决策记录；
8. 复核是否新增了全局状态、隐式副作用、未登记资产或未翻译文案。

以下变更必须单独审查，不能混在普通 UI 改动中：

- 协议字段、事件语义或错误码变化；
- sandbox、approval、workspace 或凭据边界变化；
- 进程、socket、listener、端口、manifest 或清理逻辑变化；
- Tauri 权限、CSP、平台进程树和发布配置变化；
- 新增 provider、插件、远程执行或持久化存储；
- 任何跨层 import 或目录结构例外。

## 11. 当前遗留项

当前 0.1 的 `app/App.tsx` 和 `server/index.ts` 仍包含待拆分的业务逻辑，现有工具链也尚不完整。目录归位不代表完成领域拆分。后续开发必须优先补齐 feature/domain 模块、协议解码、资源上限、per-session 串行化、测试工具链和平台退出测试。1.0 的真实 Provider、真实 Tauri、第二真实运行时以及 macOS/Windows 发行证据仍必须按验收矩阵逐项取得，不能以本地定向测试替代。新功能不得继续扩大这些遗留点。

本规范的后续修改必须通过一个新的 `docs/decisions/` 决策记录，并在本文件顶部更新版本号。本次 0.6 修订见 [0149](decisions/0149-agent-hook-ownership-and-removal.md)；0.5 修订见 [0148](decisions/0148-engineering-standards-1.0.md)。
