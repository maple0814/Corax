# Corax 0.2 开发计划

## 1. 目标

Corax 0.2 的目标是把 0.1 的“只显示对话文本”升级为“可理解、可控制、可审计的本地执行反馈”。用户必须能看到 Codex 正在执行什么、正在请求什么权限，并能对每个审批请求明确允许、拒绝或取消。

0.2 对应 [PHASE_PLAN.md 的 Phase 2](./PHASE_PLAN.md)，并且必须在 [PLAN_0.1.md](./PLAN_0.1.md) 的验收完成后进入功能实现。0.1 验收前只允许准备不改变产品边界的质量工具链和协议契约。

0.2 仍是单用户、本机、Codex-only 的桌面版本。它不引入计划审阅、子 agent、DAG、多 provider、远程 Runner、移动端、持久化历史或自动审批。计划审阅和流程编排属于后续 0.5 范围。

实现必须遵守 [ENGINEERING_STANDARDS.md](./ENGINEERING_STANDARDS.md) 和 [spec/SPEC.md](./spec/SPEC.md)。如果活动或审批功能需要新的系统写入、凭据、插件或工作区修改，必须先扩展安全规范和资产清单。

## 2. 交付结果

完成 0.2 后，用户应该能：

- 看到命令、文件变化、工具调用、输出摘要和最终结果；
- 看到 Codex 请求的 approval 类型、目标、工作目录、风险说明和有效期；
- 对单个审批请求执行允许、拒绝或取消；
- 在审批完成后继续同一个 turn，并看到审批结果事件；
- 识别运行中、等待审批、已拒绝、已取消、失败和完成等不同状态；
- 在重复点击、旧卡片、断线和 app-server 异常时得到明确结果；
- 确认默认配置为 `workspace-write` + 人工审批，且不存在 bypass 开关。

### 2.1 安全配置迁移条件

0.1 的默认配置固定为 `read-only` + `on-request`。只有以下条件全部满足，0.2 才能切换到 `workspace-write` + 人工审批：

- 真实 Codex approval request 的 method、payload、id 和响应方法已经由 isolated probe 确认；
- Corax approval contract、状态机和错误码已经写入决策记录并通过协议测试；
- UI 已能显示、允许、拒绝、取消和过期审批，并且人工确认结果能关联回同一个 session、thread、turn 和 item；
- bypass 参数、伪造 approval id、错误 workspace 和过期 response 都会被拒绝；
- 清理、manifest、日志脱敏和平台进程测试通过。

任何条件失败都必须 fail closed，继续使用 `read-only` 或阻止 turn，不能静默切换到更宽权限。

## 3. 明确不做

- PlanDraft、PlanRevision、用户审阅后 dispatch、子 agent、DAG 和流程图；
- Claude、Grok、Gemini 或其他 provider；
- 多会话历史、SQLite、跨重启恢复和事件补齐；
- 自动审批、按路径信任、按命令白名单自动放行；
- 远程 Runner、云端账号、移动端和远程控制；
- IDE、Shell 或第三方宿主插件；
- 修改用户全局配置、PATH、凭据库、启动项或系统服务；
- 直接把 Codex 原始 JSON 暴露给 UI；
- 以“活动面板”名义扩大工作区删除、回滚或清理范围。

## 4. 目标结构

新代码按以下边界实现。旧文件只允许做薄适配，不继续堆积领域逻辑。

```text
apps/runner/src/
├── domain/
│   ├── activity/
│   ├── approval/
│   ├── session/
│   └── turn/
├── protocol/
│   ├── corax-events.ts
│   ├── corax-commands.ts
│   ├── approval-schemas.ts
│   └── decode.ts
├── codex/
│   ├── app-server.ts
│   ├── adapter.ts
│   └── fixtures/
├── server/
│   └── websocket.ts
└── isolation/

apps/desktop-ui/src/
├── features/activity/
├── features/approval/
├── features/conversation/
├── protocol/decode.ts
├── runner/client.ts
└── i18n/
```

当前文件已归位到 `apps/runner/src/server/index.ts`、`apps/desktop-ui/src/app/App.tsx` 和 `apps/desktop-ui/src/runner/client.ts`。0.2 的第一项结构任务是把 `server/index.ts` 中的 session、turn、Codex notification 和 WebSocket command 分发拆成独立模块。迁移过程中必须保持协议兼容，不能同时重写 transport、domain 和 UI。

## 5. 工作分解

### 5.1 P0：质量工具链和边界契约

- 固定 TypeScript lint、格式检查和测试命令；
- 引入 schema 解码方案，并为 command、event、bootstrap、approval response 定义边界类型；
- 为每个审批和活动事件建立脱敏 fixture；
- 固定协议版本、错误码、字段长度和数量上限；
- 加入 per-session command serialization、requestId 幂等表和客户端资源上限；
- 将 readiness 区分为 liveness、Codex initialized 和 draining。
- 在任何 approval probe 或 `workspace-write` 运行前，先登记 probe/process/listener/temp-dir 的 manifest intent，定义 identity、drain、清理和恢复验证；没有成功写入 manifest 时不得执行侵入性动作。

**门禁**：没有协议契约和测试工具链，不进入 UI 审批卡片开发。

### 5.2 P1：Codex 事件和审批适配器

- 以 isolated probe 探测真实 Codex approval request 的 method、payload、id 和响应方法。每个 probe 必须声明 `probe_id`、版本、作用域、工作目录、环境变量、网络需求、预期输出和资产清单，并保存脱敏证据、清理结果和 Codex 版本；
- probe 只允许在项目临时目录或用户明确选择的测试目录运行，不得安装全局组件、修改用户配置、创建长期凭据或打开非 loopback 监听；
- 如果真实 payload、响应方法或安全归属无法确认，立即停止 adapter 和 UI 实现，先写入 `docs/decisions/` 的 approval contract 决策记录；
- 将命令执行、输出、文件变化、权限请求和终态转换成 Corax 稳定 envelope；
- 为每个活动记录 `eventId`、`seq`、`sessionId`、`threadId`、`turnId`、`itemId`、`approvalId`、时间和脱敏 payload；
- 未知 Codex 事件只进入受控诊断，不成为前端稳定类型；
- 对过期 thread、turn 或 approval 返回稳定错误码，不转发原始异常。

**门禁**：所有允许、拒绝、取消、重复和过期路径都有 adapter fixture 测试。

### 5.3 P2：审批状态机

审批必须是显式状态机：

```text
requested → presented → approving
requested → presented → rejecting
requested → expired
requested → cancelled
approving/rejecting → resolved | failed
```

规则如下：

- 一个 `approvalId` 只能有一个终态；
- response 必须绑定 session、thread、turn、item 和 approval id；
- 重复响应必须幂等返回原结果或 `approval_already_resolved`；
- 过期、断线、关闭窗口和 turn 终态会让未决审批进入明确状态；
- UI 不能伪造 approval id、sandbox、workspace 或 capability；
- 取消只表示已发送取消请求，收到 Codex 终态前不能显示为已取消完成。

### 5.4 P3：活动模型和 Runner 事件流

- 建立 `ActivityItem` 领域模型，区分 command、file、permission、output、diagnostic 和 summary；
- 活动内容支持摘要、状态、时间、来源和关联 ID，不把无限 stdout 直接塞进内存；
- 对单项输出设置字节上限，超限后提供“已截断”状态和诊断引用；
- 客户端慢消费时启用背压或丢弃可重建的诊断事件，不能丢失审批和终态事件；
- session close、turn complete、runner exit 和 shutdown 都要清理活动 timer、pending request 和客户端引用。

### 5.5 P4：桌面 UI

- 新增 activity feature 和 approval feature，避免继续扩大 `App.tsx`；
- activity feed 显示命令、文件、输出、审批和终态，默认显示摘要，详情可展开；
- approval card 显示类型、目标、工作目录、风险说明和剩余时间；
- 明确提供允许、拒绝、取消和过期状态；
- 所有文案通过中英文 i18n，开发默认中文；
- UI 只消费 Corax envelope，不读取 Codex 原始字段；
- 断线时保留未决审批的安全状态，禁止自动重复提交；
- 0.2 仍只支持桌面窗口，不添加移动端布局或移动端执行入口。

### 5.6 P5：安全、清理和诊断

- 维持 loopback、Origin 和短期内存 token 保护；
- 不把 token 放入 URL、日志、manifest 明文或错误消息；
- 对命令、路径、输出、环境变量和审批 payload 统一脱敏；
- 审批活动和新 listener/process 资产先写 manifest intent；
- 退出时先 drain command，再关闭 UI/Runner/Codex，失败保留 manifest；
- 增加 Codex app-server 崩溃、Runner 强杀、重复启动和残留恢复验证。

P5 的 manifest、intent、drain 和 cleanup 规则是 P0/P1 的前置门禁。P5 阶段负责把这些规则扩展到完整活动流、桌面退出和异常恢复，不能把安全和清理推迟到审批 UI 完成后才首次实现。

### 5.7 P6：证据和发布门禁

必须保存脱敏证据：

- 真实 command approval allow/deny；
- 真实 file approval allow/deny；
- 重复、过期、取消和断线审批；
- command/event schema 拒绝非法输入；
- per-session 并发和 requestId 幂等；
- 未知 Codex 事件兼容；
- 输出截断、慢客户端和资源上限；
- 窗口关闭后的进程树、manifest 和 listener 清理；
- 中文/英文 UI 与 320、768、1440px 桌面窗口回归。
- 在对应原生构建环境验证 macOS 和 Windows 的 Tauri 构建、安装后启动、退出清理和升级配置。未完成平台构建或签名/发布配置验证时，不得把 0.2 标记为可发布版本；0.2 仍可以是开发态交付。
- 运行工程规范要求的最低命令：`npm run typecheck`、`npm run build`、`npm run codex:smoke -- --workspace .`、`cargo check --offline --manifest-path src-tauri/Cargo.toml` 和 `npm run tauri:build`。

## 6. 验收标准

只有以下条件全部满足，才能称为 Corax 0.2：

1. Codex 的命令和文件活动都能在 UI 中关联到正确的 session、turn、item；
2. 每个 approval request 都能可靠显示并完成允许、拒绝、取消或过期闭环；
3. 旧卡片、重复点击、伪造 ID 和错误 session 都被拒绝或幂等处理；
4. UI 不会因为未知 Codex 事件、异常 payload、断线或 app-server 崩溃而崩溃；
5. `workspace-write` 只在人工审批确认后生效，任何 bypass 参数都会被拒绝；
6. token、cookie、私钥、凭据环境和完整认证信息不会进入 UI、日志、manifest 或证据；
7. 进程、listener、临时目录和审批资源都能按 manifest identity 清理；
8. 质量门禁、单元测试、集成测试、桌面 smoke 和脱敏证据全部通过；
9. 文档、协议版本、错误码和 i18n 字典与实现一致；
10. 代码结构符合 [ENGINEERING_STANDARDS.md](./ENGINEERING_STANDARDS.md)，没有新增巨型组件、全局可变状态或跨层 import。

## 7. 依赖和顺序

```text
P0 质量工具链和契约
 ↓
P1 Codex adapter ──┐
 ↓                 │
P2 审批状态机       │
 ↓                 │
P3 活动事件流 ──────┤
 ↓                 │
P4 桌面 UI ─────────┤
 ↓                 │
P5 安全和清理 ──────┘
 ↓
P6 证据和发布门禁
```

P1 未确认真实 Codex approval payload 前，不写 UI 假数据作为协议。P2 和 P3 未通过单元与集成测试前，不把审批卡片标成可用。P6 未完成前，不进入 0.3 持久化或多会话。

## 8. 0.2 之后

0.3 进入本地 SQLite 事件、会话历史、快照和断线补齐。0.4 进入 macOS/Windows 桌面交付稳定化。计划审阅、子 agent、DAG 和流程图进入 0.5，必须先建立 `PlanDraft → PlanRevision → approved dispatch` 的独立状态机。

## CP-0.2-03A：补齐命令和文件活动详情

范围：把真实 Codex 命令、增量输出和文件变更关联到本会话的活动回合与任务项。抽屉按项合并并展示可展开的状态、退出码、受限输出、文件摘要和截断提示。审批、诊断与回合终态沿用现有事件。不调整执行权限、审批策略、工作区写入、数据库 schema 或导出字段，不保存补丁或完整终端日志。

验收：核对本机协议；验证错回合、迟到、交错、重复、跨块凭据、非法字段、字节与数量上限、异常中断、旧记录及 SQLite 回放。真实只读桌面场景检查活动详情、双语、断线、重启和退出清理，另跑质量门禁和原生构建。Windows 未实测时保持发布门禁未通过。

协议核对使用 isolated probe `activity-schema-v1`（版本 1，Codex 0.177.4），在项目 `.corax` 下独占临时目录执行 `codex app-server generate-ts`。仅使用本机可执行搜索路径和隔离的 Codex 配置目录，无网络需求。产物为临时 TypeScript schema，读取活动字段后清理本次目录，不写用户配置。
