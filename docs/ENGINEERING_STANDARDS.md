# Corax 工程规范

**状态：Normative / 强制规范**

**适用范围：** Corax 全部源代码、脚本、桌面壳、协议、探针和文档。

**规范修订版本：** 0.3（见 [0015](decisions/0015-desktop-release-gates.md)）

本文规定后续开发的工程边界和质量门禁。目的在于让每个模块有明确所有者，让状态、协议、资源和错误都能被验证，避免继续把业务逻辑堆进巨型文件或通过隐式约定连接模块。

规范中的 `MUST`、`MUST NOT`、`SHOULD`、`SHOULD NOT` 和 `MAY` 具有强制含义。与 [spec/SPEC.md](./spec/SPEC.md) 冲突时，以 `SPEC.md` 的安全和资产约束为准。

## 1. 规范优先级

发生冲突时按以下顺序解释：

1. 用户明确的产品边界和安全要求；
2. [spec/SPEC.md](./spec/SPEC.md) 的资产、探针、卸载和 fail-closed 规则；
3. [PHASE_PLAN.md](./PHASE_PLAN.md) 的总体路线和版本前置条件；
4. [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) 的产品内核、目标架构和跨阶段门禁；
5. 本文的工程结构和质量门禁；
6. 当前版本计划，例如 [PLAN_0.1.md](./PLAN_0.1.md) 和 [PLAN_0.2.md](./PLAN_0.2.md)；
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

- UI 可见文案、按钮文案、错误提示、aria label、title 和空状态 MUST 通过 i18n 字典。
- 开发环境默认 `zh-CN`，英文使用 `en-US`。Codex 回复、用户输入和外部错误详情保持原文，除非明确提供翻译策略。
- 事件处理必须保持纯粹的状态转换。复杂状态使用 reducer 或 feature state machine，不能让一个组件 callback 维护所有业务状态。
- `busy`、`turnId`、`sessionId` 等相关字段必须由同一状态所有者更新，不能在多个组件各自推断。
- 列表渲染必须有稳定 ID。事件按 `eventId` 或 `seq` 去重，不能只依赖网络到达顺序。
- 乐观 UI 必须有失败态。命令失败后，消息或活动项必须标成失败、回滚或明确等待重试，不能只留下一个全局红 banner。
- 语言切换不能重建 Runner 连接、丢失当前会话或打断 active turn。

## 6. Corax 协议规则

- command、event、error 和 bootstrap response 都必须有版本字段和边界解码器。
- `requestId` 必须支持幂等判断。重复请求不能重复创建 session、approval 或副作用。
- 每个 session 的命令必须串行化。跨 session 的并发必须有明确上限和背压策略。
- 所有字段都要有长度、数量或时间上限。JSON body、WebSocket message、session、client、activity 和 pending request 不能无界增长。
- 错误使用稳定 `code`，可读 `message` 只用于展示和诊断。前端不能用错误文案判断分支。
- 未知事件字段必须被忽略并记录受控诊断。未知事件类型不能直接成为 UI 稳定契约。
- 版本不兼容必须 fail closed，并向用户说明需要升级哪一端。
- token 不得出现在 URL、日志、shell 输出、manifest 明文或错误消息。需要认证时使用短期内存 token，并定义失效与轮换。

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

## 10. 变更和审查流程

每次开发按以下顺序进行：

1. 先写目标、范围、不做项和验收条件；
2. 确认受影响的模块所有者和依赖方向；
3. 对外部协议、数据模型、权限和清理行为写决策记录；
4. 先实现边界类型、错误码和状态机，再实现 UI 或适配器；
5. 为正常路径和失败路径补测试；
6. 运行质量门禁并保存脱敏证据；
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

当前 0.1 的 `app/App.tsx` 和 `server/index.ts` 仍包含待拆分的业务逻辑，现有工具链也尚不完整。目录归位不代表完成领域拆分。后续开发必须优先补齐 feature/domain 模块、协议解码、资源上限、per-session 串行化、测试工具链和平台退出测试。新功能不得继续扩大这些遗留点。

本规范的后续修改必须通过一个新的 `docs/decisions/` 决策记录，并在本文件顶部更新版本号。
