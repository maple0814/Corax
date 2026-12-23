# Corax 0.3 开发计划：本地持久化、恢复和多会话

**状态：开发态历史与恢复已实现，跨平台验收 blocked**

**版本：Corax 0.3（仍属于 0.x）**

本计划只在 [0.2 验收](./acceptance/0.2/README.md) 的安全、审批、清理和可用性门禁全部关闭后才能标记发布通过。Windows 原生构建、退出清理以及两平台安装和升级配置仍缺验证。0.3 代码只推进不改变执行权限的本地历史基础设施，不能宣称 0.3 已发布。SQLite 运行时选择见 [决策 0011](./decisions/0011-local-sqlite-runtime.md)。

## 1. 目标

让 Corax 的本地对话成为可恢复的事实记录：Runner 重启后可以看到已完成的会话、消息、活动、审批和终态；运行中断的 turn 明确标记为 `interrupted` 或 `recovering`，不能因为重启而自动重复执行；同一个工作区可以有至少三个可切换的会话；断线后 UI 可以按 `lastSeq` 补齐事件。

0.3 的持久化真相由 Runner 管理。UI 不读数据库，Codex 原始 JSON 不进入公共协议，Tauri 不承载会话状态。

## 2. 范围

### 必须完成

- Runner-owned SQLite adapter，开启 WAL，并通过 migration version 管理 schema；
- `workspace`、`conversation/session`、`thread`、`turn`、`event`、`approval`、`runner_process`、`snapshot` 表及索引；
- 事件先追加到持久化层，再广播给 WebSocket 客户端；`eventId` 唯一，per-stream `seq` 单调；
- 已完成 conversation/thread/turn 的恢复和快照；
- 启动时把 `starting`、`running`、`interrupt_requested` 等未确认状态标为 `interrupted`/`recovering`，禁止自动 dispatch；
- `session.list`、`session.open` 或等价的只读恢复命令，以及按 `lastSeq` 的事件补齐命令；
- 同一 Runner 内至少三个会话的创建、切换、关闭和 workspace/thread 归属校验；
- `thread/list` 映射校验，不能把不属于当前 workspace 的 Codex thread 恢复为 Corax session；
- 诊断包和历史导出默认脱敏；
- Context v1：按工作区读取 AGENTS.md、工程规范、工作区元数据和当前会话消息，在每轮开始前按优先级、来源、信任度和字节预算组装；只把可审计的来源、大小、脱敏/截断状态写进事件和活动抽屉，不持久化规则正文；
- 历史列表提供本地筛选；活动抽屉提供当前会话运行明细和默认去正文、去路径的 JSON 诊断/历史摘要，供用户选择复制，不创建额外磁盘资产；
- 磁盘满、数据库损坏、migration 失败、事件写入失败和补齐序号缺口的 fail-closed 行为。

### 明确不做

- PlanDraft、PlanRevision、ApprovalGate、DAG、子 agent 和 WorkflowGraph；
- 第二个 Harness、Claude/Grok/DeepSeek 或远程 Runner；
- MemoryStore、长期记忆写入和跨设备同步；
- 自动重试未确认的 turn 或 approval；
- 复杂全文搜索、IDE diff、插件/MCP 和系统级安装器；
- 改变 0.2 已验证的审批权限边界或将默认 sandbox 改成更宽权限。

## 3. 数据和模块边界

新增代码归属：

```text
apps/runner/src/
├── persistence/
│   ├── store-port.ts             # domain 可注入的持久化端口
│   ├── sqlite-store.ts           # SQLite/WAL 实现
│   ├── migrations.ts / database-assets.ts / sqlite-values.ts
│   ├── session-repository.ts / event-projection.ts
│   └── recovery.ts
├── context/                     # 输入来源、预算和审计
└── server/                      # 只编排 transport、service 和 store
```

domain、SessionService 和 TurnService 只能依赖 store port，不能直接 import SQLite 驱动。SQLite adapter 不能解释 UI 文案或 Codex 原始协议。所有写入都必须在 Runner 关闭 drain 前完成，写入失败必须阻止继续 dispatch。

## 4. 最小 schema

每张表都有 migration version、创建时间和必要的 workspace/session 归属。建议最小字段如下：

| 表               | 关键字段                                                                                |
| ---------------- | --------------------------------------------------------------------------------------- |
| `workspace`      | canonical path、identity、display name、created/last opened                             |
| `conversation`   | session id、workspace id、status、created/updated                                       |
| `thread`         | conversation id、Codex thread id、workspace identity、status                            |
| `turn`           | thread id、turn id、status、start/end、result confidence                                |
| `event`          | event id、stream key、seq、session/thread/turn/item、type、redacted payload、occurredAt |
| `approval`       | approval id、RPC id fingerprint、session/thread/turn/item、status、decision、expiry     |
| `runner_process` | process identity、instance id、start/exit state、manifest reference                     |
| `snapshot`       | conversation/thread id、last seq、version、bounded state JSON、createdAt                |

`event` 的 payload 必须经过现有 redaction 和字段上限校验；认证材料、token、完整环境和未脱敏 stderr 不得写入 SQLite。大输出只能使用脱敏、有限长度的外部引用。

## 5. 事件和恢复语义

1. 生成 Corax event 后，Runner 在同一个有界写入路径中先执行 `appendEvent`，成功后才广播；广播失败不能撤销已持久化事实。
2. 同一 `eventId` 重放必须返回原结果；同一 stream 的新事件必须拥有严格递增 `seq`。
3. 客户端连接时发送 `lastSeq`，Runner 返回缺口事件；缺口不可重建或持久化序号不连续时返回稳定 `event_replay_incomplete`，UI 显示未知状态并要求重新加载。
4. Runner 启动时读取未完成 turn。没有外部 Codex 终态证据的 turn 标记为 `interrupted`/`recovering`，不自动调用 `turn/start` 或重放 approval。
5. 只恢复 workspace identity 匹配的本地历史；Codex 使用临时 thread，不从外部历史导入会话。`thread/list` 命中同 ID 但目录不符时拒绝打开；缺失不赋予执行能力。旧历史只能只读打开，未确认任务需用户新建对话后显式发起。
6. 关闭、磁盘满或 DB 锁定时先停止新 command，再 drain 当前写入；无法 flush 的实例保留恢复凭据和脱敏失败记录。

## 6. 实施检查点

| 检查点      | 唯一目标                     | 门禁                                                         |
| ----------- | ---------------------------- | ------------------------------------------------------------ |
| `CP-0.3-00` | schema、端口、migration 设计 | 决策记录、字段上限、失败码和测试 fixture 通过审阅            |
| `CP-0.3-01` | SQLite/WAL 和 migration      | fresh DB、重复 migration、失败回滚、磁盘/权限失败测试通过    |
| `CP-0.3-02` | event append/snapshot        | eventId 幂等、seq 单调、广播晚于写入、snapshot 恢复测试通过  |
| `CP-0.3-03` | session history/list/switch  | 三个会话可创建、切换、关闭，workspace/thread 归属不串线      |
| `CP-0.3-04` | crash/断线恢复               | active turn 不自动重放，lastSeq 缺口可补齐，缺口 fail closed |
| `CP-0.3-05` | 诊断和发布门禁               | 脱敏导出、质量门禁、冷重启人工证据和清理证据完成             |
| `CP-0.3-04A` | 消除桌面冷恢复与新建竞争 | 自动选择只在新实例首次连接触发；回放与实时流隔离，重开同一会话恢复完整，真实 Tauri 三会话冷启动核验 |
| `CP-0.3-04B` | Context v1 与来源检查 | 规则不可越界，历史仅限本会话，截断/不可读/脱敏均有证据；UI 可查看来源，导出不含正文和路径 |

### 当前检查点记录

- `CP-0.3-00`：`done`。已建立 Runner-owned store port、SQLite WAL/migration schema、user-data manifest 资产登记和失败关闭决策。
- `CP-0.3-01`：`done`。schema v1/v2 新建与重开、迁移回滚、WAL、页数耗尽、数据库损坏、链接和并发占用测试通过。
- `CP-0.3-02`：`done`。事件、投影与快照原子写入，追加失败不广播；重复 ID、全局序号和分页测试通过。
- `CP-0.3-03`、`04`、`04A`：`done`。实测三会话重启、只读打开、筛选和往返切换；覆盖归属不符、未确认 turn 中断、重放缺口与恢复隔离。
- `CP-0.3-04B`、`04C`、`04D`：`done`。来源预算、脱敏、审批发送意图、未知与过期分流、流式过滤和关闭故障均有测试，真实窗口核验来源及运行详情。
- `CP-0.3-04E`：`done`。迟到响应不覆盖退出或写入失败；已发送但未落库的审批重启后只恢复一次未知。正常关窗收尾期仍能中断已确认的回合。新增 12 项回归，合计 130 项通过，[证据与复现](./acceptance/0.3/README.md#cp-03-04e)。
- `CP-0.3-04F`：`done`。流式分项按轮聚合，按实际编码预算和消息边界脱敏；桌面逐轮查看历史位置和来源。144 项通过，真实 macOS 冷启动与重启通过，[证据与复现](./acceptance/0.3/README.md#cp-03-04f)。
- `CP-0.3-05`：`blocked`。macOS 原生构建、真实五分钟过期和退出清理通过；Windows 构建/清理未运行。按 [0015](decisions/0015-desktop-release-gates.md) 移到正式发布前复测，详见 [0.3 验收证据](./acceptance/0.3/README.md)。
- `CP-0.3-05A`：`done`。第三会话实际断开 WebSocket，离线期间的完整回复重连后只出现一次；冷重启前后复制按钮生成的诊断摘要均通过白名单核验，未触及系统剪贴板。

## 7. 0.3 验收条件

- 至少三个会话可切换，消息、workspace、Codex thread 和终态不串线；
- 应用冷重启后已完成会话、事件、活动、审批终态和工作目录一致；
- active/unknown turn 不会因为重启或断线自动执行第二次；
- 客户端按 `lastSeq` 补齐事件，重复 `eventId` 不重复渲染；
- migration、WAL、磁盘满、数据库损坏和写入失败均 fail closed；
- 诊断包和历史导出不包含 token、cookie、私钥、完整认证环境或未脱敏路径/命令输出；
- macOS/Windows 对应桌面构建、退出和进程清理证据作为正式发布前置条件；
- `npm run typecheck`、`npm run build`、`npm test`、`npm run codex:smoke -- --workspace .`、`npm run rust:check` 和适用的 Tauri smoke 全部通过。

### CP-0.3-04C：恢复时区分未发送和结果未知

范围仅为 Runner 审批发送意图、持久化失败和同实例补齐。已有审批权限、动作、过期策略和 Codex sandbox 均不扩展。发送前先把已存在且绑定一致的 `requested` 原子置为 `sending`；写入意图失败不得发送允许。若发送后未能落终态，下次恢复把 `sending` 记为 `unknown`，界面不允许再次操作。未发送的 `requested` 仍为 `expired`。只有实际提交 `turn.started` 后才能返回启动成功。重连需复核会话只读状态，冷启动中断须能重新加载，实时退出不被历史恢复覆盖。以故障注入、状态机、真实三会话重启为验收依据。

### CP-0.3-04D：流式内容与落盘边界

只处理当前回合的输出、本地历史和清理；不引入原文日志、外部存储或新权限。按 session、turn 和 item 隔离未完成的文本，在广播与落库共用的事件入口前过滤，正常文本可逐段输出，疑似凭据延迟至结束后过滤，超限输出明确截断。写入故障停止接单、关闭数据库并保留失败证据。验收覆盖逐字符拆分的敏感字段、交错流、超限、符号链接、回放一致性、摘要白名单、Context 来源与预算及真实桌面断线恢复。

### CP-0.3-05：原生构建与证据

仅补齐本阶段可复现的构建检查、真实五分钟审批过期、重连和关闭证据。测试程序使用独立空目录，等待真实 `expiresAt`，核对同一审批仅产生一次 `expired`、无写入、无残留进程；不能缩短产品 TTL 或增加 IPC。仅在 debug smoke 中扩展相应场景的 watchdog。原生门禁应拒绝非目标系统、交叉编译和陈旧产物，记录目标、工具链、修订和新二进制摘要。开发态 Runner 只允许直接启动原生可执行文件，不能经 shell 拼接用户目录。暂不做安装器、签名、升级、自动发布或 0.4 的进程监管。验收依据为本地质量检查、真实 CLI 和 Tauri、两平台各自在原生环境的构建结果；缺少目标系统的部分记为 `blocked`。

### CP-0.3-05A：桌面回放和诊断证据

只改 debug 验收程序和原生构建核验。第三个会话启动后断开 UI 的真实 WebSocket，由独立只读观察连接确认回复在离线期间完成；点击重连，缺失回复必须完整恢复一次。检查重启前后同一会话的诊断摘要、运行和来源，复制操作仅在测试窗口中写入内存替身，不读取或覆盖用户剪贴板。不增加产品 IPC、网络权限或存储。Windows 构建核验使用文件规范路径比对，不能将交叉编译记为原生验证。

### CP-0.3-04E：启动响应、进程退出和历史提交的先后顺序

范围仅为 0.3 已有 Runner 命令与持久化、进程退出及启动回滚的交界处。沿用原有协议、实例清理策略、只读 sandbox 和单次审批；不引入新权限、重发、跨进程幂等、安装器或 0.4 进程监管。见[决策 0012](./decisions/0012-runner-late-results.md)。

验收：受控延迟 thread/turn 的启动响应，分别模拟进程退出、通知先到且写入失败，断言迟到结果不能创建活跃会话、覆盖退出终态或报告未落库的启动成功。已提交的启动通知仍可补偿丢失的响应。审批 RPC 已发而终态写入失败，重开真实 SQLite 仅恢复一次 `unknown`，不发送第二次决定。启动或绑定失败且停止进程抛错时，数据库仍关闭，原错和 `startup/PARTIAL` 清单均保留。运行本地质量门禁、真实 Codex 与 macOS 桌面验证；Windows 仍须同修订实测。

正常关窗的收尾期另验：不接收新任务，但已发出的回合若获确认必须尝试中断，明确拒绝则落库为空闲。两者在有终态证据时重启均不应追加异常中断事件。

### CP-0.3-04F：长回复和逐轮来源

范围：只修复当前会话、当前线程历史的有界读取，按 JSON 编码后的真实 UTF-8 字节分配 Context v1 预算，允许在桌面回看每轮来源。见[决策 0014](./decisions/0014-context-budget.md)。不改数据库结构、授权、审批或 Memory，不持久化规则正文，不把工具活动混入历史。

验收：真实 SQLite 中 65 条以上的流片段仍与问题配对，多个输出项、不同回合及不同会话互不拼接，超长中英文和 emoji 在完整码点处裁剪。64 KiB 请求和高转义规则下提示不超过 96 KiB，能区分未纳入、空白、缺失及不可读来源。回放与重启后逐轮核对来源和历史位置；旧记录不冒用其他轮的来源，诊断仍只导出白名单字段。执行仓库质量门禁、真实 Codex 和 macOS 桌面验证；Windows 原生验证独立记账。
