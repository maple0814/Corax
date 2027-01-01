# Corax 1.0 开发计划 · 原生 Agent 工作台

## Windows 打开与切换项目（01-C、08-A）

- 范围：修复原生目录选择后 Runner 启动失败、再次选择时报告旧工作区仍在关闭的问题。覆盖开发版、便携版、无项目对话与同窗添加项目，核对目录和进程身份。
- 排除项：历史迁移、权限调整、自动重发、放宽旧进程退出与 Job 核验、修改用户全局环境。
- 验收：带 Windows 扩展前缀的中文及空格目录与普通路径定位同一份历史；首次打开、A → B → A、添加 B、退出均核实就绪与清理。无效目标或无法核实退出时阻止替换。按 [0008](decisions/0008-workspace-selection-and-runner-restart.md)、[0168](decisions/0168-open-projects-and-task-strip.md) 和 [0194](decisions/0194-unassociated-conversations.md) 验证隔离。

## F3 · 运行中定向追问

范围：在 Agent 列表为可追加的活跃尝试提供「追问」，选中并聚焦该尝试的独立输入框，受理回执与「停止后重试」相邻。整次运行终态后恢复主对话。

不做：不向已停止的尝试补发，不把追问转发给主 Agent 或兄弟，不扩大批准范围或重试额度，不改 Runner 协议。

验收：从 notify 直接定位 guard，追加一次、核对回执，重连后显式停止后重试；notify 不重启，旧回执不漂移。断线、回放、终态无可用追问入口。单步结束不解锁普通发送。

## 计划审阅与对话输入修复

范围：普通文本继续由当前主 Agent 直接处理。只有编排提案等待审阅、批准后等待启动或工作流尚未终态时，锁定普通对话输入；拒绝计划或请求修订后恢复编辑。用户请求修订时，把最近一次已提交的原始需求预填为新的 `/corax orchestrate` 草稿，允许编辑后重新规划。计划生成的结构化 JSON 只进入计划卡片，不作为普通 Assistant 消息显示；原始用户请求仍保留在对话中。运行中每个可控的编排步骤在 Agent 列表项上提供直接停止入口；Composer 的停止按钮用于停止整次编排，目标与回执继续由 Runner 的原有命令合同校验。

不做：不增加 Plan/模式选择器，不把普通发送自动转成编排，不修改 Runner 的批准和 dispatch 门禁，不改变历史或事件协议，不隐藏执行后普通续聊，不允许普通输入覆盖待审阅的批准计划；不把停止单个步骤误作取消整次工作流，也不显示原生 Agent 未报告的内部子任务控制。

验收：直接发送普通文本仍可正常对话；待审阅与运行中用输入框、快捷键和发送按钮都无法新增普通 turn；要求修改后原始需求预填且可以改写并重新提案；原生计划 JSON 在生成、终态及历史重放中均不显示为普通消息；拒绝后和工作流终态后恢复普通对话，不必等待最终图投影；运行中步骤可从 Agent 列表项停止且命令绑定到准确的 run、revision、step 和 attempt，Composer 停止仍针对整次编排。运行 reducer、composer 与实际桌面计划窗口回归。

CP10-2 / 4 · [兼容 API 增量答复](decisions/0163-api-chat-stream.md)：主对话与交接终答逐段显示，验收首段在结束前可见、单条消息、断流与取消、回执和回放一致。不开放新工具、不自动重发、不估算速度。

2026-12-29 UTC · [0162 F3 运行与恢复复验](acceptance/1.0/CP10-5/f3-runtime-0162.md)：受控桌面 400/400（各组 P95 ≤ 48.081 ms）、定向干预、两次重连、同模型委派、写锁冷恢复均通过；单次真实 Codex → api1/model1 只读工具 → Codex 回放 58/58，非同窗实机委派。普通桌面测试一（编排、拒绝与多实例展示）用户已确认通过；完整 F3 仍待真实原生子任务和无上报录制、正常桌面干预及跨项目来源复核，阶段 0/9。证据 SHA-256：`345d13ad81eb83b974079cffa564fc642c9f129876234644291816f879911fe4`。

F3 · [运行与故障复验](decisions/0162-f3-runtime-acceptance.md)：修复桌面观测夹具与持久主线程合同，验证四组各 100 次、实例干预、持久化故障与真实 Codex ↔ 只读工具服务往返。不开放新权限，不以合成计时替代真实运行时。

[Claude Code 2.1.335 → api2 DeepSeek 支付专项](acceptance/1.0/CP10-7/claude-code-f2.txt)：经 Chat Completions 适配单次候选复验通过，原生 Messages 直连 403。完整 F2 仍 blocked。证据 SHA-256：`dd1c67a87cb4656765cdee8beddd74c0b3d1cb1ec194b46cc55dc98b3803efd8`。

CP10-2/7 · [Claude Code 调用 api2 的 F2 专项](decisions/0161-claude-code-f2.md)：仅显式隔离验收使用 `model2`。核对真实 CLI、一次 Messages 请求、受审候选及两版支付测试；不开放生产原生权限，不替代单窗口贯穿。

2026-12-29 · 本机 Codex CLI `0.177.4` 的 Codex History 可见性已由用户在当前候选中重复人工确认并标记为 pass；独立 reporter 真实低频复验也已完成（见 `acceptance/1.0/CP10-7/independent-reporter.txt`）。这些只关闭对应子项，完整 CP10 阶段、第二真实运行时、F2/F3 和发行门禁仍未关闭。

2026-12-29 · [CP10-8 原生指令边界后的全仓开发门禁](acceptance/1.0/CP10-8/quality-native-command-followup.txt)：修正 `/review`、`/permissions` 的过时拒绝预期，并保留远程 API `/skill` 的专用拒绝码；定向 **16/16**、`quality:check` **1,412/1,412**、Rust check、差异检查、类型/格式/lint/build、安全扫描和依赖审计通过。桌面完整 smoke 因开发进程占用 4173/4310 未运行。该批只更新 CP10-8 开发质量证据，CP10-0 至 CP10-8 仍 **0/9**，未正式发行。

2026-12-29 · [CP10-8 全仓开发门禁和 F1 持久载体纠正复验](acceptance/1.0/CP10-8/quality-f1-blockers-followup.txt)：清除上一轮完整质量门禁的测试失败，`quality:check` **1,359/1,359**、定向 **68/68**、`rust:check`、synthetic F1 和修正 wrapper 后的真实桌面 F1 均通过。复核发现此前 F1 wrapper 丢弃了 `threadSource: "user"`，原真实桌面运行未证明持久载体；纠正运行实测 `ephemeral=false` 与用户来源请求，5 轮、3 个持久载体、`nativeHistory=0`、两个窗口和清理均通过。该结论见新的 [CP10-1 纠正证据](acceptance/1.0/CP10-1/desktop-f1-real-persistent-carrier-corrected.txt)，旧证据保留为历史，不再承载持久载体通过判定。本机 Codex CLI `0.177.4` 的客户端历史可见性另有用户人工观察记录；完整 CP10 阶段和发行门禁仍未关闭。

2026-12-29 · [0149 Agent Hook 生命周期边界](decisions/0149-agent-hook-ownership-and-removal.md)：T3 按 adapter 区分进程内 callback、native hook event 与持久 host-config hook。Corax 后续可为固定版本 adapter 实现受限 session-local callback；Codex History 继续走持久 app-server 线程，native hook event 需要先核实 wire schema。当前全局 root manifest 与卸载器不支持逐项 host-config hook receipt 和共享配置增量，1.0 不写入 Agent 配置；具体 adapter、hook 事件和生命周期另行立项。

2026-12-29 · CP10-1 [真实桌面 F1 完整复验](acceptance/1.0/CP10-1/desktop-f1-real-persistent-carrier-rerun.txt)：在 macOS arm64、Corax 0.9.0、Codex 0.177.4 和本机第三方 Provider 配置下，`npm run desktop:smoke -- --f1-window --real` 退出 0。首窗口完成 A/B/A 同组续聊、主动停止后追问、模型切换、Runner 重启和 workspace 隔离，并发出 `CORAX_F1_RPC first 3`、`second 1`、`return 0`；reopen 窗口完成 Corax History 冷恢复、只读 `sleep 2` 工具 start/complete、重启和 `CORAX_F1_RPC reopen 1`。最终 `events=128`、`eventCount=133`、`turns=5`、`carriers=3`、`nativeHistory=0`、`realCodex=true`，两个窗口均 `exit=0, gone=true, portsClosed=true, removed=true`。本次关闭 CP10-1 的真实 F1 子项；此前真实失败记录仍保留，CP10-0 至 CP10-8 完整阶段继续 **0/9**，未正式发行。

2026-12-29 · CP10-8 [F1 修复后全仓质量门禁复验](acceptance/1.0/CP10-8/quality-f1-rerun.txt)：F1 定向 15/15、lint、格式、类型、Vite build、Rust check、敏感扫描和 npm audit 通过；完整 `npm run quality:check` 在全仓测试阶段因 `dispatch-recovery.test.ts` 超时及多项既有集成/生命周期测试失败而阻塞，中止前未进入后续完整门禁。该失败证据不覆盖、不改写既有记录；CP10-0 至 CP10-8 仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [F1 低频诊断复验](acceptance/1.0/CP10-1/desktop-f1-diagnostic-followup.txt)：一次真实复验未到达第一窗口 `ready`，以 `timeout_before_ready` 失败；Runner observer 为 `requests=3, threads=0, turns=0`，工具未开始，整场 exit 1。事后 PID/端口检查显示进程最终退出，但 harness 的 `gone=false` 仍是失败回执。此前走到 reopen 的批次仍因缺少 `CORAX_F1_RPC reopen 1` 失败；两种运行时证据分别保留，均不能记为真实 F1 通过。先查本地 WebView/Runner readiness 与关闭回执，不再频繁调用真实模型；无需用户登录 Codex。

2026-12-28 · 同一代码状态下随后执行的 [synthetic F1](acceptance/1.0/CP10-1/desktop-f1-diagnostic-followup.txt) 退出 0，两个窗口、工具回放、`CORAX_F1_RPC reopen 1` 和资源清理均通过。这确认合成启动/回执通路可运行，但不能解释真实模式的 ready 超时或替代真实验收。

2026-12-28 · [最新完整质量门禁](acceptance/1.0/CP10-8/quality-current.txt)：`quality:check` **1,306/1,306**，敏感扫描 **1,609** 个文件无发现，`npm audit` 0 vulnerabilities，lint、格式、Runner/Desktop UI 类型检查与生产构建通过。Vite 主 chunk 仍超过 500 kB。本批未运行 Rust 检查、打包或模型调用。该门禁不关闭真实 F1，CP10-0 至 CP10-8 仍 **0/9**。

2026-12-28 · CP10-1 [本机第三方 Provider 真实 F1](acceptance/1.0/CP10-1/desktop-f1-local-provider-current.txt)：`safeEnvironment()` 下本地 Codex app-server 的模型目录包含 F1 所需的 6.2/6.3 两个模型，真实请求成功运行 A 三轮、B 一轮及 A 重开工具轮；两个 UI 窗口和资源清理均报告通过，History 前缀和隔离的只读复核通过。外层因缺少 `CORAX_F1_RPC reopen 1` 退出 1，完整真实 F1 仍 blocked。Codex 默认登录态不是此 Provider 的前置门禁，无需用户登录；下一步先查 Runner observer/tool 终态或关闭回执。

2026-12-28 · [F1 修复后的完整开发门禁](acceptance/1.0/CP10-8/quality-current.txt)：`quality:check` **1,300/1,300**、敏感扫描 **1,603** 个文件无发现、npm audit 0 vulnerabilities，Runner/Desktop UI 类型检查和生产构建通过；`rust:check` 与 desktop-smoke feature Rust 测试 **18/18** 通过。`tauri:build` 成功并核对 macOS 包 11 项资产。该质量门禁本身没有调用模型；后续第三方 Provider 真实 F1 已运行但缺少最终 Runner 回执，完整阶段仍 **0/9**。

2026-12-28 · CP10-0 [全局 Corax Provider 配置边界](acceptance/1.0/CP10-0/global-provider-scope.txt)：Provider、模型目录、主 Agent、Planner/Executor 角色和 Agent 策略统一保存在 Corax root 的 `data/providers/settings.sqlite`，不随 workspace 切换而重建或清空。workspace History、Context、Memory 和工作区副作用继续隔离。Runner、设置页、凭据身份和冷进程清理边界已通过本地定向测试与完整质量门禁核对。该记录只证明开发工作树合同，CP10-0 至 CP10-8 仍为 **0/9**，未正式发行。

2026-12-28 · CP10-8 [Corax 全局根目录与卸载生命周期](acceptance/1.0/CP10-8/uninstall-lifecycle-build.txt)：发行 Runner 使用用户 Home 下的 `~/.corax`，root manifest 登记受管数据，旧 app-local 数据迁移时展平嵌套目录，设置页提供保留或清理数据的卸载入口，Runner 未确认停止或资产所有权无法证明时 fail closed。质量门禁 **1297/1297**、Rust root 定向 **7/7**、Runner 路径定向 **12/12**，`rust:check` 和 `git diff --check` 通过。真实 macOS/Windows 安装器、升级、回退、卸载、正式签名和公证仍未实测，CP10-0 至 CP10-8 保持 **0/9**，未正式发行。

2026-12-28 · CP10-8 [最新开发门禁复跑](acceptance/1.0/CP10-8/quality-current.txt)：在不读取 `.env`、不调用 Provider 或模型的前提下，`npm run quality:check` 退出 0，**1,294/1,294** 测试通过，敏感扫描 **1,590** 个文件无发现，`npm audit` 0 vulnerabilities；`npm run rust:check` 和 `git diff --check` 通过。F1 定向回归 **11/11**，合成 F1 退出 0。该结果只更新当前 macOS 开发证据，CP10-0 至 CP10-8 仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [真实桌面 F1 当前状态](acceptance/1.0/CP10-1/desktop-f1-real-current.txt)：之前 `timeout_stream`、`gone=false` 的失败保留为历史记录。最新真实运行使用本机第三方 Provider，实际模型调用与两窗口 UI 路径完成；外层因缺少 reopen 的 `CORAX_F1_RPC reopen 1` 退出 1。现有证据未区分 Runner 内部 observer/tool 断言与关闭时序，不能记为真实整场通过；登录 Codex 不是解除条件。CP10-0 至 CP10-8 仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [当前桌面 F1 synthetic 复验](acceptance/1.0/CP10-1/desktop-f1-synthetic-current.txt)在纯空白助手前导修复后重新通过。`npm run desktop:smoke -- --f1-window --synthetic` 退出 0，覆盖首窗口三轮、第二 workspace、Runner 重启、历史恢复、换模续聊、`sleep 2` 工具、UI 断线后台完成和重连回放，最终为 44 条事件、49 条全局事件、5 轮、3 个原生载体、`nativeHistory=0`、`realCodex=false`。两个 workspace History 保留，进程和端口清理通过。本批未读取 `.env`，未调用 Provider 或模型。该结果只推进合成 F1 开发证据，真实 F1 与完整阶段仍待验，CP10-0 至 CP10-8 仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [真实文件与持久发送回执](acceptance/1.0/CP10-1/native-write-receipt-live.txt)新增一次真实 Codex 文件创建，审批中、完成后及 Runner 实例重开后共六次补查均返回原轮次。第一代一个原生 turn/start，第二代零原生建组、发送与历史请求，78 条事件和回执、文件快照保持一致。定向 **4/4**，[完整开发门禁](acceptance/1.0/CP10-8/quality-current.txt) **1,286/1,286**。本次同进程重建 Runner 与 SQLite store、启动独立原生子进程，不替代操作系统进程崩溃或桌面人工审批。未读取 `.env`，真实模型只调用一轮，无重试。完整阶段仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [页外原组与桌面 F1](acceptance/1.0/CP10-1/desktop-f1-history-overflow.txt)新增同场最近五条、展开第六条和冷开找回原组。修正版合成命令退出 0，定向 **3/3**，全仓 `quality:check` **1,282/1,282**。真实批次只运行一次、五次原生调用，窗口与调用观察器均通过，最终审计因关闭检查点边界错误退出 1。固定长度算法已修复并用保留库只读诊断，缺少独立原关闭摘要，尚未重发真实批次，不能记为修正版真实端到端通过。本批未读取 `.env`、未调用三个 Provider 测试模型、未重建 Tauri 包。[当前差距](acceptance/1.0/gap-current.md)保留真实贯穿、运行时支持和发行条件，完整阶段仍 **0/9**。

2026-12-28 · CP10-8 清单消费边界复验与规划差距检索已完成。[运行时分项](acceptance/1.0/CP10-8/runtime-manifest-consumption.txt)补齐 POSIX 逻辑路径、目录别名、清单文件边界与错误分类，校验后复制真实源目录。定向 **19/19**，现有 macOS 开发包通过别名执行零业务轮生命周期退出 0，全仓 `quality:check` **1,281/1,281**，Rust 检查通过。本批没有读取 `.env`、调用模型或重建 Tauri 包。[差距快照](acceptance/1.0/gap-current.md)按 36 项列出实现边界、真实贯穿与发行缺口，完整阶段仍 **0/9**，未正式发行。

2026-12-27 · CP10-8 运行时消费 macOS 包清单：[验收记录](acceptance/1.0/CP10-8/runtime-manifest-consumption.txt)把 `asset-manifest.json` 校验接入 `desktop-runtime` 的 runtime 复制前路径。macOS bundle 在启动前复核 11 项固定资产、`runtime.json` 元数据、字节数和 SHA-256，缺失清单或普通 runtime 资产篡改会 fail closed；portable runtime 保持兼容。离线定向 **12/12**，`desktop:runtime -- --lifecycle` 退出 0；没有 Provider 或模型调用。该分项不代表 Windows、正式签名/公证、安装生命周期或 CP10-8 整阶段通过，完整阶段仍 **0/9**。
2026-12-27 · CP10-4 SessionStream gap 回放与上下文观测组合：[验收记录](acceptance/1.0/CP10-4/session-stream-observation-gap.txt)新增桌面 `SessionStream → conversationReducer → agent-projection` 组合回归。缺口恢复按 seq=4 `compacted`、seq=5 最新 `usage` 交付，旧百分比不在回放期间复活，最终 60% 读数恢复；定向 `session-stream` 10/10。随后 `npm run quality:check` 通过 **1,271/1,271**，`npm run rust:check` 和 `git diff --check` 通过。该分项使用离线协议夹具，不代表真实 Codex 事件时序、跨运行时 F3、Windows 或 CP10-4 整阶段通过，完整阶段仍 **0/9**。
2026-12-27 · CP10-1 换模后重开同组续聊：[验收记录](acceptance/1.0/CP10-1/model-switch-reconnect-followup.txt)在受控 Desktop smoke 中新增 `completed-switch` 三轮场景。第一轮完成后切换模型并完成第二轮，重开后仍保留两轮 Corax 本地公开历史，第三轮只发送一次、沿用新模型和原 session；`npm run desktop:smoke -- --local-history` 退出 0，三种窗口宽度和双语检查通过，Runner/端口/临时目录清理通过。该分项使用离线 fixture，不代表真实 Provider、真实 Codex 重连、Windows 或 CP10-1 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · CP10-5 断线待核对实例侧栏：[验收记录](acceptance/1.0/CP10-5/sidebar-reconciliation.txt)补齐 `session.status` 异常后运行 Agent 侧栏的状态边界。活动实例在 `interrupted`、`failed` 或 `closed` 时进入本地 `reconciliationRequired` 标记并显示 `unknown`；连接不可用时保留该行，重连后隐藏，普通终态未知实例不被保留。Desktop UI 定向 **27/27**，`quality:check` **1,270/1,270**，敏感扫描 1,559 个文件无发现，`npm audit` 0 漏洞，Rust 检查和差异检查通过。没有 Provider 或模型调用，没有重建 Tauri 包。该分项不代表真实 Codex 断线时序、跨运行时恢复、Windows 或正式发行，完整阶段仍 **0/9**。

2026-12-27 · CP10-1 初始回放缺口后的同组重连：[验收记录](acceptance/1.0/CP10-1/replay-incomplete-reconnect.txt)补齐客户端在 `event_replay_incomplete` 后重新连接同一组的合同。首次不完整页面关闭旧 socket，下一次连接只接受完整回放，旧 socket 迟到事件不进入桌面状态；`runner-wire` 定向 **16/16**，Desktop UI 类型检查、Prettier 和 Rust 检查通过。该分项使用受控 WebSocket fixture，不代表真实 Codex 回放、跨进程恢复、Windows 或 CP10-1 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · CP10-8 pre-sign 资产边界回归：[验收记录](acceptance/1.0/CP10-8/pre-sign-asset-boundary.txt)将签名前豁免限定为 macOS `Contents/MacOS/corax-desktop`，Windows、runtime 资产和伪造的 manifest 标记均被拒绝，并交叉核对 `runtime.json` 元数据。定向 **9/9**，新增场景 **3/3**；随后 `quality:check` **1,266/1,266**，敏感扫描 1,557 个文件无发现，`npm audit` 0 漏洞，`rust:check` 通过，没有 Provider 或模型调用。该本机包清单合同不代表正式签名、公证、Windows 或 CP10-8 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · CP10-7 `changes` 无文件变更回归：[验收记录](acceptance/1.0/CP10-7/changes-no-files.txt)验证整个只读运行没有文件变更时，自动 `changesOnly` 路径不创建图和实现报告，仍保留空 artifact 的工作流图。定向 **13/13**，其中新增场景 1/1；没有 Provider 或模型调用。该分项不代表真实 F2、人工核图、Windows 或 CP10-7 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · CP10-4 F1 冷重开后再次读取当前 workspace：[验收记录](acceptance/1.0/CP10-4/cold-reopen-current-read.txt)在 `native`、`corax` 两种来源合同中验证冷重开后的新批准读取重新解析当前 workspace 文件，旧回放前缀保持不变，同名文件不跨 workspace 回退。定向 **8/8**，随后 `quality:check` **1,263/1,263**，敏感扫描 1,556 个文件无发现，`npm audit` 0 漏洞，`rust:check` 通过。该分项是 Runner/SQLite 受控夹具证据，不代表真实桌面 F1、第二真实工具运行时、Windows 或 CP10-4 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · CP10-2 Provider 分块响应边界：[验收记录](acceptance/1.0/CP10-2/provider-response-body.txt)新增合法 JSON 的 1 MiB 字节边界、UTF-8 跨块解码和超限 reader 清理回归。定向 **20/20**，其中新增用例 3/3；随后 `quality:check` **1,263/1,263**，敏感扫描 1,556 个文件无发现，npm audit 0 漏洞，Rust 检查通过。该分项只证明本地响应解码合同，不代表真实 Provider、第二 Harness、Windows 或 CP10-2 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · 0144 CP10-1 客户端不完整回放闭环：[验收记录](acceptance/1.0/CP10-1/replay-incomplete-client.txt)补齐 `RunnerClient.restoreSession()` 在初始 `session.replay` 不完整时的断开、稳定错误和迟到事件丢弃合同。`runner-wire` 定向 **14/14**，Desktop UI 类型检查、Prettier 和 Rust 检查通过；随后 `quality:check` **1,259/1,259**，敏感扫描 1,551 个文件无发现，npm audit 0 漏洞。该分项是受控桌面客户端证据，不代表真实 Codex 回放、跨进程恢复、Windows 或 CP10-1 整阶段通过，完整阶段仍 **0/9**。

2026-12-27 · 0143 CP10-1 受控本机文件副作用去重：[验收记录](acceptance/1.0/CP10-1/native-write-repeat-send-local.txt)把审批接受后的隔离 sentinel 和副作用日志纳入相同请求重放回归。定向 `approval-wire` **12/12**，Runner 全套 **937/937**，`quality:check` **1,258/1,258**，敏感扫描 1,551 个文件无发现，Rust 检查通过。该分项只证明受控 stdio fixture 的实际本机副作用去重，不代表真实 Codex 工具、跨进程重启、Windows 或 1.0 正式发行；完整阶段仍 **0/9**。

2026-12-27 · 0142 CP10-6 同场多修订恢复回归：[验收记录](acceptance/1.0/CP10-6/same-scene-recovery.txt)把多个 revision、依赖、失败、跳过、`workflow.unavailable`、Runner 重开、桌面投影和两次备份恢复放入同一受控场景。Desktop 定向 4/4，Runner overlap/context 定向 5/5。随后 `quality:check` 通过 **1,257/1,257**，敏感扫描 1,550 个文件无发现，npm audit 0 漏洞，Rust 检查通过。没有读取 Provider `.env` 或调用模型。该本机合同补齐 CP10-6 的恢复分项，仍不代表真实 F2、人工核图、Windows 或 1.0 正式发行。

2026-12-27 · 0141 CP10-1 受控原生发送重放分项：[验收记录](acceptance/1.0/CP10-1/native-write-repeat-send-local.txt)在待处理文件审批期间重放相同 `turn.send`，Runner/SQLite/stdio fixture 定向 **11/11**，Runner 全套 **936/936**。随后 `quality:check` **1,256/1,256**、敏感扫描 1,550 个文件无发现、npm audit 0 漏洞，Rust 检查通过。没有读取 Provider `.env` 或调用模型。该分项未证明真实工具操作系统副作用去重；CP10-1 和完整阶段仍 **0/9**。

2026-12-27 · CP10-7 静态流程分析边界补测：[不支持的控制流证据](acceptance/1.0/CP10-7/unsupported-flow.txt)新增 `do/while`、标签块和动态作用域样例；每种均保持 `source_partial` 并整体丢弃动作，联合定向回归 **11/11**。当前全仓 `quality:check` 通过 **1,254/1,254**，敏感扫描 1,548 个文件无发现，npm audit 0 漏洞。没有 Provider 或模型调用。该本机静态分析分项不代表真实 F2、人工核图、双端离线导出或 CP10-7 完整通过。

2026-12-27 · CP10-0 00-A 本地能力契约补测：[能力矩阵证据](acceptance/1.0/CP10-0/capability-contract-matrix.txt)覆盖 21 种能力的协议依赖、桌面投影与 Runner 伪造能力拒绝，定向 **8/8**。全仓 `quality:check` 通过 **1,254/1,254**，敏感扫描 1,548 个文件无发现；真实运行时完整能力组合、Windows 与 CP10-0 阶段门禁仍未通过，没有 Provider 或模型调用。

2026-12-27 · CP10-6 恢复拒绝投影分项与开发门禁：`workflow-projection-recovery.test.ts` 继续覆盖原库/备份冷恢复，并把 5 类 `workflow.unavailable` 事件接入桌面 reducer、修订证据投影和工作流状态组件；定向 **3/3**。`quality:check` 通过 **1,252/1,252**，敏感扫描 **1,546** 个文件无发现，`npm audit` 0 漏洞。完整 CP10-6 同场 F2、多运行时与发行门禁仍未通过，CP10-0 至 CP10-8 完整验收保持 **0/9**；本轮没有调用模型。

2026-12-27 · CP10-1 受控工具重连分项扩展：同一原始 `turn.send` envelope 和 request ID 重发一次，Runner 返回两次结果回执但只执行一个 turn；重连后丢弃一个工具完成 live 帧，`session.replay` 按缺口序号补齐。`npm run desktop:smoke -- --runner-tool-reconnect` 退出 0，SQLite 仍为 15 条事件、单组、单线程、单轮、单次工具开始/完成/输出和最终回复。该分项仍使用固定原生协议替身，不关闭 CP10-1 01-B、完整 F1 或 1.0 阶段门禁。

2026-12-27 · CP10-1 增加[受控桌面工具重连分项](acceptance/1.0/CP10-1/desktop-tool-reconnect.txt)：真实 Corax Runner/WebSocket/SQLite 与固定原生协议替身验证 UI 断线期间工具完成及同组回放，15 条事件与唯一 dispatch 核对通过，Provider/模型调用为 0。`quality:check` **1,250/1,250**、敏感扫描 1,537 个文件无发现、`npm audit` 0 漏洞，Rust 检查通过。该证据只覆盖合成只读工具，不关闭 01-B、完整 F1 或阶段门禁；CP10-0 至 CP10-8 仍为 **0/9**。

2026-12-27 · CP10-3 在收到用户提供的本地 `.env` 后完成一次低频 Provider 实测，并独立复验真实 Codex `auto/selfFirst` 单格。Provider 探针中两个目录 GET、规划和两个实现 POST 均为 200，无重试，Runner 核对 22 个事件、2 个步骤和 2 个产物后正常关闭；真实 Codex 单格完成三轮、55 条事件回放一致，Runner 与受管实例清理通过。详见 [paired API](acceptance/1.0/CP10-3/paired-api.txt) 和 [受审新建矩阵](acceptance/1.0/CP10-3/create-matrix.txt)。两个结果都只是独立分项，完整 CP10-3 仍缺九组普通/编排共 18 场景和第二真实工具 Harness，CP10-0 至 CP10-8 整阶段仍 **0/9**。

2026-12-27 · CP10-4 F1 工作区来源组合已加入 [受控 Runner/SQLite 验收记录](acceptance/1.0/CP10-4/f1-workspace-sources.txt)：同名文件、规则、Memory、Skill/MCP、工具回执、交接和冷重开按 workspace 隔离；Memory 撤销后不再注入，另一 workspace 的 Memory 保持独立。随后 `npm run quality:check` 通过 **1,250/1,250**，敏感扫描检查 1,530 个文件无发现，npm audit 0 vulnerabilities。没有调用 Provider/Codex 模型。此分项不代表完整桌面 F1 或第二真实工具运行时通过，CP10-0 至 CP10-8 完整验收仍为 **0/9**，1.0 尚未发行。

2026-12-27 · CP10-4 F1 history 审计补充已并入同一 [Runner/SQLite 来源组合](acceptance/1.0/CP10-4/f1-workspace-sources.txt)：定向 **2/2** 核对 `session.events` provenance、`run` scope、native 零游标、Corax 游标单调推进及冷重开后的旧审计不变。当前全仓门禁仍为 **1,250/1,250**，敏感扫描更新为 1,535 个文件无发现；未调用 Provider/Codex 模型。完整桌面 F1 与阶段验收仍未通过。

2026-12-27 · 0140 历史全仓门禁记录。`npm run quality:check` 为 **1,248/1,248**，敏感扫描 1,527 个文件无发现、依赖审计 0 漏洞；`cargo check --offline --manifest-path src-tauri/Cargo.toml` 通过。本批另有下方工具分项的两次真实模型请求，没有重建 Tauri 包。CP10-0 至 CP10-8 整阶段仍 0/9，真实异构运行时、F1/F2/F3 贯穿、Windows、冻结候选及正式签名安装门禁未齐。

2026-12-27 · [0140 单次真实 Provider 工具交接](acceptance/1.0/CP10-2/provider-tool-live.txt)通过本机分项。只新增 `api1` 的 `model1` 一次目录 GET 和两次 POST，均为 200，无重试；严格函数调用、首包和终包回执、幂等重查、Corax 原组回程及 16 条事件回放通过。原生端与回程为替身，完整真实双运行时和双平台验收仍缺。没有重新调用编排模型或 model2，也没有重建 Tauri 包。

2026-12-27 · [CP10-3 当前 `.env` Provider 低频复验](acceptance/1.0/CP10-3/paired-api.txt)：独立隔离 Runner 中，两个模型目录 GET 与 `api1 · gpt-6.3-astra` 规划、`model1` 和 `model2` 执行 POST 各一次，均为 200；无自动重试。探针核对 22 个事件、2 个步骤、2 个产物、4 个实现动作，Runner 正常关闭。此分项不关闭 CP10-3 18 场景、第二真实工具 Harness 或 1.0 阶段门禁，完整阶段仍 0/9。

2026-12-27 · [CP10-3 `suggest/adaptive` 单格复验](acceptance/1.0/CP10-3/create-matrix.txt)：零轮次模型目录预检通过，随后选定 Codex 0.177.4 模型以 `low` effort 完成普通输入、计划、`local_user` 审阅和固定标记新建，68 条事件回放逐条一致、Runner 和受管资源清理通过。该独立单格通过不能合并成完整九格验收；整体验收仍 0/9。

2026-12-27 · [CP10-7 两版支付修订窗口复验](acceptance/1.0/CP10-7/payment-resume-current.txt)：本机隔离窗口完成 V1/V2 图、失败和成功测试回执、同组换模上下文、导出及原库/备份冷恢复。Agent 使用固定替身，没有 Provider 或真实模型请求；随后敏感扫描检查 1,516 个文件无发现，3,168 个 `docs/` 本地 Markdown 链接目标存在。真实 F2、独立人工核图与 Windows 发行验收仍未通过。

2026-12-27 · [CP10-1 最近五条窗口复验](acceptance/1.0/CP10-1/recent-five-current.txt)：`desktop:smoke -- --local-history` 在 320/768/1440 宽度通过，清理与 workspace history 保留确认。数据来自模拟历史客户端，没有调用 Provider 或模型；该结果不改变真实 F1 和阶段 0/9 状态。

2026-12-27 · [0134 开发门禁与 CP10-7 Mermaid 窗口回归](acceptance/1.0/CP10-8/quality-current.txt)：当前未冻结工作树 `quality:check` 通过，**1,248/1,248**，敏感扫描 1,510 个文件无发现，npm audit 0 vulnerabilities，`rust:check` 通过；Vite 主块仍有 >500 kB 提醒。隔离窗口验证 Mermaid 成功、失败回退及回包不确定三种结果。另一次低频 Provider 探针见 [paired API](acceptance/1.0/CP10-3/paired-api.txt)，两个目录 GET 和三种模型各一次 POST 均为 200。CP10-3 仍缺 18 场景与第二 Harness，CP10-7 仍缺贯穿和人工核图，CP10-8 仍缺冻结候选、Windows、正式签名公证和真实安装器验收；完整阶段仍 0/9，未发行。本轮未重建 Tauri 包。

2026-12-27 · CP10-8 macOS 当前开发包以 ad-hoc 签名重建并通过 11 项资产 preflight、签名完整性及包内四次启动生命周期检查，证据见[当前 package 复验](acceptance/1.0/CP10-8/macos-package-current.txt)。本机无正式签名/公证；Windows、冻结候选与安装器生命周期仍未通过，完整阶段仍 0/9。

2026-12-27 · CP10-4 history 窗口复验后的完整开发门禁：[CP10-8 当前门禁](acceptance/1.0/CP10-8/quality-current.txt) `npm run quality:check` 最终退出 0，**1,245/1,245** 测试通过，敏感扫描 **1,507** 个文件无发现，npm audit 0 vulnerabilities；lint、格式、类型检查和 Vite 构建通过。history smoke 退出 0，Runner/子进程和端口清理通过，隔离历史保留。真实 Provider 配置结构预检通过但零网络调用；完整阶段仍 0/9，未发行。

2026-12-27 · [CP10-4 来源状态双语显示](acceptance/1.0/CP10-4/context-source-states.txt)：隔离桌面窗口验证 missing、unavailable、omitted、included 与 empty 来源状态；included 同时 redacted/truncated 时保留两种标记，omitted 不显示重复截断提示。Desktop UI 类型检查及历史窗口 smoke 通过；这是本地可见性合同，不代表实时观测计时、真实多运行时 F3 或阶段验收通过。

2026-12-27 · [CP10-4 压缩后中断读数](acceptance/1.0/CP10-4/compact-interrupted-reading.txt)：同一已选实例依次经历高用量提醒、压缩与 `session.status: interrupted`；双语 Agent 与 Context 面板均显示 unknown、无旧百分比和活动提醒，并保留压缩时间。Desktop UI 类型检查及 history smoke 通过；本地投影组合证据不代表 F3 实时计时或 CP10-4 阶段通过。

2026-12-27 · 当前 `.env` Provider 映射低频复验：[paired-api](acceptance/1.0/CP10-3/paired-api.txt) 中的独立隔离 Runner 使用 `api1 · gpt-6.3-astra` 规划，并把 `model1`、`model2` 分别派发一次；两个目录请求及三个 POST 均返回 200，22 个事件、2 个步骤、2 个产物、4 个实现动作，无 retry。只增加真实 HTTPS Provider 的受控分项证据，未关闭 03-A 18 场景、第二真实工具 Harness、原生权限、完整 F2/F3 或发行门禁。

2026-12-27 · CP10-3 绑定边界与低频真实 Provider 复验：[paired-api](acceptance/1.0/CP10-3/paired-api.txt) 新增批准后 Provider identity 轮换的 fail-closed 合同，旧 revision 启动被拒且无 worker 派发，定向 **17/17**。同批仅一次 `--live` 隔离探针完成 `api1 · gpt-6.3-astra` 规划及 `model1`、`model2` 各一次受控执行，22 个事件、2 个步骤、2 个产物、4 个实现图动作。仍不计完整 CP10-3 九格、第二真实工具 Harness、原生审批或发行门禁。

2026-12-27 · [CP10-7 通知失败与实现报告关联](acceptance/1.0/CP10-7/notification-failure-report.txt)：固定 F2 V2 夹具在真实本机 Node 子进程中触发通知异常、入队和重复回调，四项 TAP 均通过；Runner 将该命令回执关联到含 catch、queue 与通知异常源码定位的实现报告，流程图文本导出和 SQLite 双次隔离恢复通过。定向 **7/7**。该证据不代表用户项目源码覆盖、完整 F2 桌面走查或图表离线渲染。

2026-12-27 · [CP10-3 API 在途请求冷恢复与桌面待核对](acceptance/1.0/CP10-3/provider-unknown-restart.txt)：合成 Provider 覆盖 shutdown 中止请求和 worker POST 已进入时的 Runner 子进程 SIGKILL，两次冷启动保留唯一 `bound(callId)`，不重发，旧批准修订再次启动被拒；桌面回放把该 API 尝试标为结果待核对并保留请求 ID。Provider 定向 16/16、Runner crash 10/10、工作流回放 7/7；完整质量门禁 **1,243/1,243**，敏感扫描 1,503 文件无发现，npm audit 0。`.env` 未加载到 Provider，未调用真实 Provider 或 Codex 模型。该本地恢复与显示合同不替代真实服务端未知结果、第二 Harness、完整 CP10-3 或发行门禁。

2026-12-27 · [CP10-0 工作区迁移回执恢复](acceptance/1.0/CP10-0/workspace-migration-receipt.txt)：`planned` 回执在目标已发布后只有通过旧源及目标快照边界核对才补写完成状态；目标不符保留原文件，无回执的非空冲突拒绝，无旧源时现有目标保持不变且链接目标拒绝。迁移专项 11/11、迁移/备份/Runner owner 组合 26/26，固定源码升级回退退出 0。当批完整质量门禁 **1,240/1,240**、敏感扫描 1,501 文件无发现、npm audit 0、Rust check 通过；未调用模型，完整阶段 0/9、未发行。

2026-12-27 · [CP10-1 外部增量导入后原组续聊](acceptance/1.0/CP10-1/external-incremental-import.txt)：补齐受控 01-E 合同，覆盖外部新增轮次的显式增量导入、重复导入幂等、导入后沿原 native thread `resume` 发送，以及 Runner 重开后的同组续聊；定向 current-history/native-continuation/native-history **31/31**，完整质量门禁 **1,235/1,235**。该证据使用固定原生协议替身，不替代真实外部 runtime 或完整 F1。

2026-12-27 · [CP10-8 外部用户资产保留](acceptance/1.0/CP10-8/external-user-data-retention.txt)：隔离生命周期脚本在四轮 Runner 启停之间按字节核对 user_data receipt、SQLite、WAL/SHM 和 sentinel，`externalUserDataRetained=true`；只证明本地清理路径不误删外部资产，不替代真实安装器、Windows 或正式发行门禁。

2026-12-27 · 委派输入快照边界后的完整开发门禁：[CP10-8 当前门禁](acceptance/1.0/CP10-8/quality-current.txt) `npm run quality:check` 退出 0，**1,235/1,235**；敏感扫描 1,500 个文件无发现，`npm audit` 0 vulnerabilities，`git diff --check` 通过。新增 0025 边界定向 9/9、执行回归 9/9；未调用真实 Provider 或 Codex 模型。完整阶段仍为 **0/9**，未发行。

2026-12-27 · 工具回执持久化去重后的开发门禁复验：[CP10-8 当前门禁](acceptance/1.0/CP10-8/quality-current.txt) `npm run quality:check` 退出 0，**1,231/1,231**；首次并行时序失败经定向 10/10 后完整复验通过，敏感扫描 1,497 个文件无发现，`npm audit` 0 vulnerabilities，`git diff --check` 通过。未再次调用真实 Provider 或 Codex 模型。该门禁仍不改变完整阶段 **0/9** 与未发行状态。

2026-12-27 · [CP10-4 委派输入快照边界](acceptance/1.0/CP10-4/dispatch-input-boundary.txt)：补齐 0025 的 32 项/32 KiB/64 KiB 约束，按预期产物排除后在计划准入和实际 UTF-8 读取两层校验；定向 9/9、执行回归 9/9、Runner 类型检查通过。该本地合同不替代真实工具运行时、F3 或正式发行门禁。

2026-12-27 · [0132 真实桌面异常重连与换模](acceptance/1.0/CP10-1/desktop-native-reconnect.txt)：同一窗口真实 Codex 两次发送、两代异常退出、第三代只回放；gpt-6.2-astra 的 BLUE 残片经重连恢复，gpt-6.3-astra 从 Corax 历史找回 marker。`events=321`、一组、两轮、一中断一完成、原生历史 RPC 为 0；旧进程组、端口和临时资产均核对。该项独立于 Provider `.env`，不关闭完整 F1 或发行门禁。

2026-12-27 · [0131 同窗重连](acceptance/1.0/CP10-1/desktop-runner-reconnect.txt)：Runner 异常退出后，用户点击重连可回到原组；原组缺失时不会切到最新对话。macOS 调试窗口两次异常退出，三代 Runner、一组、两次发送、一次中断、一次完成，草稿恢复。原生端用离线替身；[开发门禁](acceptance/1.0/CP10-8/quality-current.txt) **1,231/1,231**，独立真实 Codex 双轮、macOS 临时签名构建与生命周期通过。完整阶段 0/9。 [实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-27 · [0130 临时线程与断线重查](acceptance/1.0/CP10-1/local-carrier-tool.txt)：修复原生线程回执编号冲突。受控 10 种异常及明确拒绝重试通过。真实只读工具仅执行一轮，原探针未通过；停机只读复算从第 36 条补齐 8 条，44 条事件一致，未重发。[开发门禁](acceptance/1.0/CP10-8/quality-current.txt) **1,227/1,227**，Codex 双轮、macOS 开发包与生命周期通过；9 阶段仍无整阶段验收通过。 [实现与验收差距](acceptance/1.0/implementation-status.md)。

CP10-1 · [0130 临时载体与断线重查](decisions/0130-local-carrier-receipts.md)：用受控原生协议对端验证明确拒绝可手动重试，未知、错配和冲突回执不得派发或重建；验证同一组断线后的工具回放和消息去重。不扩权、不重发真实模型请求，分列受控验证与实机缺口。

2026-12-27 · [侧栏按实例定位与两批三模型回放](acceptance/1.0/CP10-5/sidebar-instance-focus.txt)：同名执行者定向查看、断线与补放、双语窄栏及重试归属已在受控窗口验证。两批停机记录各 22 个事件，分别核对侧栏、用量和实现图，无新增模型请求。[当批开发门禁](acceptance/1.0/CP10-8/quality-current.txt) **1,214/1,214**，[桌面壳启动校验与开发包](acceptance/1.0/CP10-8/runtime-validation.txt) Rust 7/7、macOS 临时签名构建和包内生命周期通过。正式退出仍为 0/9。 [实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-27 · CP10-5 侧栏定位范围：左侧点击某一行须定位右侧同一对话、同一实例和首次事件的详情；保留显式选择、窄窗收导航、断线及补放显示未确认，按设置隐藏原生子任务。用同名双执行者、重试、重连及中英文窗口验证；不增加派发、权限、存储或额外模型调用。沿用 0062、0067、0072、0080。

2026-12-27 · 本轮范围与验收（CP10-3～7、08-A）：用已有的受管 Provider 停机库验证单次启动及冷续办两种记录，核对每个派发、绑定、终态与侧栏、用量和实现图的归属；覆盖部分报告的来源冲突。CP10-8 在桌面壳验证受管运行文件与 Runner 就绪回执，版本格式和非负安全整数与现有 v1 bootstrap 一致。以只读回放、错配拒绝、Rust 单测及开发门禁为准。不新发模型请求、不读个人历史、不改权限、数据库或包清单职责，不把静态回放当作实时、人工或双平台验收。

2026-12-27 · [CP10-8 post-sign 普通资产回归与 CP10-2 composer 上下文边界](acceptance/1.0/CP10-8/quality-current.txt)：post-sign 阶段继续复核普通 runtime/license 资产，定向 package-preflight **6/6**；composer 查询绑定 Runner 实例、workspace 和 refresh generation，定向 **20/20**。全仓质量门禁 **1,212/1,212**，敏感扫描 1,475 文件，npm audit 0 vulnerabilities；该项不提升第二真实运行时或正式退出，仍为 0/9。

2026-12-27 · [CP10-5 运行 Agent 侧栏与 CP10-8 历史质量门禁](acceptance/1.0/CP10-5/sidebar-running-agents.txt)：侧栏显示所有未结束执行实例、unknown 断线实例和角色/步骤/模型/实时状态，定向 Sidebar/AgentMonitor **9/9**，Desktop UI TypeScript 通过；`npm run quality:check` 退出 0，**1,209/1,209** 测试通过，敏感扫描 1,471 文件，npm audit 0 vulnerabilities。签名 identity 参数也已覆盖 ad-hoc fallback 和单 argv 传递，但未使用真实证书，正式退出仍为 0/9。

2026-12-27 · [CP10-8 历史质量门禁](acceptance/1.0/CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，**1,206/1,206** 测试通过，lint、格式、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,467 文件）和 npm audit（0 vulnerabilities）通过；Vite 主块仅有既有体积提示。未读取或调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-7 workflow graph hash 绑定](acceptance/1.0/CP10-7/workflow-graph-hash.txt)：实现报告只有在 WorkflowGraph.hash 与 PlanRevision.hash 一致时才可绑定；hash 被替换时 fail closed，定向 5/5。该项只补强本地来源完整性，不替代真实 F2、人工核图或发行门禁。

2026-12-27 · [CP10-8 历史质量门禁](acceptance/1.0/CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，**1,205/1,205** 测试通过，lint、格式、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,466 文件）和 npm audit（0 vulnerabilities）通过；Vite 主块仅有既有体积提示。未读取或调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-2 compact 能力握手边界](acceptance/1.0/CP10-2/compact-capability.txt)：模式能力未被 Codex 握手确认时，profile 不宣称 `compact`，调用在 `thread/compact/start` 前 fail closed；定向 45/45。该项只补强本地原生能力事实，不改变第二运行时、Windows 或正式发行门禁。

2026-12-27 · [当前 `.env` 真实 Provider 复验](acceptance/1.0/CP10-3/paired-api.txt)：隔离 `--live` 批次中 `api1 · gpt-6.3-astra` 完成一次规划，`model1` 与 `model2` 各完成一次受控执行，22 个事件、2 个步骤、2 个产物、4 个实现图动作，Runner 正常关闭。该结果只推进 CP10-3 的 Provider 分项，不关闭真实 Codex、第二 Harness、完整九格或 1.0 发行门禁。

2026-12-26 · [CP10-5 child lineage 缺失 root 回归](acceptance/1.0/CP10-5/child-lineage-missing-root.txt)：已登记 child 在父轮次切换后缺少 `rootTurnId` 仍按绑定父轮次记录，未登记 child 保持 detached；Runner 定向 6/6，相关组合 33/33。保持旧 Codex 兼容语义，不新增协议字段，不提升真实上游时序、完整 F3、第二 Harness、Windows 或正式退出 0/9。

2026-12-26 · [CP10-8 质量门禁批次（历史）](acceptance/1.0/CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,203/1,203 测试通过，lint、格式、类型检查、构建、敏感扫描（1,465 文件）和 npm audit 0 vulnerabilities；Vite 主块仅有既有体积提示，`git diff --check` 通过。未调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-7 导出回执状态](acceptance/1.0/CP10-7/diagram-export-receipt-status.txt)：导出回执区分 `saved`、确定的 `failed` 和丢失/错配回包的 `unknown`；定向回归 2/2，Desktop diagram smoke 退出 0，unknown 不显示失败 alert。该项不提升 Windows、正式签名/安装生命周期、人工核图或正式退出 0/9。

2026-12-27 · [CP10-3 重复执行者协议边界](acceptance/1.0/CP10-3/duplicate-executor-boundary.txt)：协议和 Runner WebSocket 定向 **11/11**；相同 `executor` / `secondExecutor` 在 decode 前返回 `invalid_command_envelope`，不进入 admission、模型调用或工作区副作用。未调用 `.env` 三模型，不改变真实矩阵、第二 Harness 或正式发行门禁。

2026-12-27 · [CP10-7 实现报告来源完整性](acceptance/1.0/CP10-7/report-provenance-completeness.txt)：报告生成与 Desktop 证据绑定现在区分完整源码集合和显式 partial 子集；混合非源码 artifact 不会把完整源码集合误标为 partial，已确认源码回执不能在无 `source_partial` 时被静默遗漏。定向 9/9；对应全仓质量门禁 1,200/1,200、敏感扫描 1,461 文件、npm audit 0 vulnerabilities；未调用真实模型，不改变真实 F2、人工核图和发行门禁。

2026-12-27 · [CP10-1 历史列表存储失败边界](acceptance/1.0/CP10-1/history-list-failure.txt)：`session.list` 的持久化读取异常现在 fail closed 为稳定 `history_unavailable`；定向 6/6，未调用真实模型。不改变真实异常退出、外部 runtime、第二 Harness 或发行门禁。

2026-12-27 · [Provider 配置边界复核](acceptance/1.0/implementation-status.md)：本地 `.env` 只作为显式 `paired-provider-smoke.ts --live` 的受控探针输入；桌面 Runner 仍通过 `provider.manage`、项目设置和系统凭据库管理 Provider。未新增模型调用，不把探针配置或真实 provider 分项误记为桌面生产配置或第二真实 Harness 验收。

2026-12-27 · [CP10-6/CP10-7 证据术语复核](acceptance/1.0/implementation-status.md)：工作流和总结证据统一区分本机真实执行与模型/原生活动替身；F2 本地测试名称已明确为 `local Node test`，定向 2/2。该项不改变真实 F2、人工核图或正式发行状态。

2026-12-27 · [Provider 探针权限边界](acceptance/1.0/implementation-status.md)：`--live` 读取 `.env` 前拒绝 group/other 权限，当前文件为 `0600`；生产 Runner 仍通过 Keychain 管理凭据。Runner TypeScript 检查通过，未调用模型。

2026-12-27 · [CP10-4 观测序号与累计量重置合同](acceptance/1.0/CP10-4/observation-seq-reset.txt)：桌面投影定向 19/19；普通 Agent 与 reporter 在更高 Corax seq 下接受相同或更低累计量的新用量，低序号压缩不能复活或清除读数。该项只证明本地排序合同，不改变上游 freshness、真实 F3 或 0/9 发行状态。

2026-12-27 · [CP10-8 包清单闭集回归](acceptance/1.0/CP10-8/package-preflight.txt)：preflight 定向 4/4；manifest 额外资产现在 fail closed，缺失、重复、路径、摘要和 post-sign 校验保持通过。该项只强化离线资产合同，不改变 Windows、安装器或正式发行状态。

2026-12-27 · [CP10-8 质量门禁批次（历史）](acceptance/1.0/CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,201/1,201 测试通过，lint、格式、类型检查、构建、敏感扫描（1,461 文件）和 npm audit 均通过；未调用 `.env` 三模型。该门禁仍属于未冻结开发工作树，正式退出保持 0/9。

2026-12-27 · [CP10-8 macOS bundle 生命周期分项](acceptance/1.0/CP10-8/macos-bundle-lifecycle.txt)：隔离 `.app` 复制、替换、回退、删除和包内 runtime 生命周期通过；用户数据保留、进程和 4310 端口清理通过。两次为同一 0.9.0 开发包副本，不计版本安装器、Windows、正式签名/公证或正式发行，完整退出仍为 0/9。

2026-12-27 · [CP10-1 工具活动重放去重](acceptance/1.0/CP10-1/tool-stream-replay.txt)：SessionStream 定向 9/9；新增工具活动开始/完成与 `agent.observed` 相邻帧的 replay/live 重叠回归。只证明桌面事件合同，不改变真实工具断线、外部 runtime、第二 Harness 或正式发行门禁，完整退出仍为 0/9。

2026-12-27 · [CP10-1/CP10-2/CP10-8 本地合同补强](acceptance/1.0/implementation-status.md)：并发 `history.import` 5/5、未登记远程 runtime/model admission 4/4、包 preflight 4/4；全仓 `quality:check` 1,196/1,196。没有调用 `.env` 三模型。该批只补强本地串行化、fail-closed 和资产清单边界，完整退出仍为 0/9。

2026-12-27 · [CP10-3 低频真实 provider 复验](acceptance/1.0/CP10-3/paired-api.txt)：`api1 · gpt-6.3-astra` 规划请求和两个目录请求均返回 200，但固定提案等值检查在执行前停止；`model1`、`model2` 未调用。该独立失败批次不计真实执行矩阵通过，完整退出仍为 0/9。

2026-12-27 · [CP10-3 修正风险边界后的真实 provider 复验](acceptance/1.0/CP10-3/paired-api.txt)：规划与两个执行模型各一次 HTTP 200，隔离 Runner 完成 22 个事件、2 个创建产物和 4 个实现图动作。该结果是受限真实 HTTPS Provider 分项，`nativeTurns=0`，不改变原生 Harness、九格矩阵和正式发行退出 0/9。

2026-12-27 · [CP10-0 receipt 硬链接和缺失错误码回归](acceptance/1.0/CP10-0/backup-verify.txt)：只读备份/迁移专项 20/20；备份文件和 receipt 的链接资产均 fail closed，缺失 receipt 固定为 `backup_not_found`；同批全仓质量门禁 1,194/1,194。仍为未冻结开发工作树证据，不改变真实安装包、Windows 或发行门禁。

2026-12-27 · [CP10-3/CP10-7 选模、编排和三种报告策略组合回归](acceptance/1.0/CP10-3/local-selected-matrix-report.txt)：同一 Corax session 在 `manual/workflow/changes` 三种报告策略下完成显式选模、审阅批准、执行事实、workflow graph、实现报告和冷回放 24/24；全仓质量门禁 1,193/1,193。仅为合成 Codex/隔离 Runner 证据，不改变真实 18 场景、第二 Harness 或发行退出 0/9。

2026-12-27 · [CP10-8 包级 asset manifest/preflight](acceptance/1.0/CP10-8/package-preflight.txt)：macOS arm64 `tauri:build` 退出 0，11 项入口/runtime 资产清单写入 `Contents/Resources`，签名后只读复核与 `codesign --verify --deep --strict` 通过；全仓质量门禁 1,190/1,190。仍为未冻结开发包证据，不改变 Windows、正式签名和安装生命周期门禁。

2026-12-27 · [CP10-0/CP10-8 备份错误边界补强与质量复验](acceptance/1.0/CP10-8/quality-current.txt)：全仓 1,186/1,186 测试通过；[只读备份专项](acceptance/1.0/CP10-0/backup-verify.txt) 19/19，覆盖损坏 SQLite、workspace 错配及链接资产拒绝。该结果仍是未冻结开发工作树证据，不改变真实安装包、Windows 或发行门禁。

2026-12-27 · [0124 已登记备份的只读验证](decisions/0124-readonly-backup-verification.md) · [CP10-0 证据](acceptance/1.0/CP10-0/backup-verify.txt)：persistence 层新增 `SqliteStore.verifyBackup(name)`，只读核对 receipt、摘要、SQLite 完整性、schema 链和事件边界；专项 19/19 通过，并覆盖损坏 SQLite、workspace 错配和链接资产拒绝。没有开放 restore、覆盖或公开 RPC，不改变真实安装包/Windows/发行门禁。

2026-12-27 · [CP10-4 Runner shutdown 首包回放复验](acceptance/1.0/CP10-4/handoff-shutdown-replay.txt)：测试现在走真实 Runner `stopRunner()` drain/Abort/清理路径；重开后首包事实唯一、失败状态持久化，同组下一轮可重新授权，定向 17/17。全仓质量门禁 1,179/1,179 通过；未调用 `.env` 三模型，正式阶段仍 0/9。

2026-12-26 · [最终开发门禁复验](acceptance/1.0/CP10-8/quality-current.txt)：全仓 1,175/1,175，`rust:check`、Codex 临时双轮、桌面生命周期、macOS arm64 打包和 adhoc 签名完整性通过；包内 `.env*` 为 0。本轮未调用 `.env` 三模型。仍为未冻结 macOS 开发证据，Windows、第二真实 Harness、完整 F2/F3、人工核图和正式发行未完成。

2026-12-27 · [0120 真实同组停止、切项目和 Runner 崩溃恢复](acceptance/1.0/CP10-1/local-stop-project-crash.txt)：两个同名项目、五个进程、六轮 Codex，未访问原生历史。正文区分已停止、生成失败和重启前未确认完成。[0121 第 145 条恢复与模型下架](acceptance/1.0/CP10-1/oldest-model-recovery.txt)双语受控窗口通过。见[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)与[实现差距](acceptance/1.0/implementation-status.md)。

**状态：开发中，未发行。** 当前开发版为 `0.9.0`。本版决策见 [0024](decisions/0024-native-agent-workbench.md) 和 [0025](decisions/0025-workbench-boundaries.md)，逐项检查、证据和发布条件见 [1.0 验收计划](acceptance/1.0/README.md)。0.9 的[兼容矩阵](COMPATIBILITY.md)及[已有实测](acceptance/0.9/README.md)仅作回归基线。

2026-12-27 · [0119 独立只读执行者追加指令](acceptance/1.0/CP10-5/worker-steering.txt)：真实 Codex 一次目标轮次受理，45 条事件回放一致。受控窗口追加、重连、定向重试和兄弟隔离通过；等待回执时仍能停止。当前前台计时因焦点丢失受阻。[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)与正式发行分开。

2026-12-27 · [0118 支付并发与测试顺序](acceptance/1.0/CP10-7/payment-race-and-test-order.txt)：同组七次桌面启动，固定样例每版 7 项，复现 V1 并发记账和通知两次、V2 各一次；8 份图导出、原库和隔离备份重开通过。实现图提示测试结束后记录的变更。模型为替身，独立测试不计作图覆盖。见[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)。

2026-12-27 · [0117 只读交接的首份回执](acceptance/1.0/CP10-4/handoff-first-receipt.txt)：第二次响应返回前已有首包模型和用量；停止、失败、重开仍可查，完整成功时两份各显示一次。专项 43/43、两个 macOS 受控窗口及[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)通过。接口为替身，未替代真实跨运行时验收。

2026-12-27 · [0116 按本地提问查找旧组](acceptance/1.0/CP10-1/message-search.txt)：侧栏可主动查找当前项目中自己问过的话，结果不受已加载列表限制。145 组隔离库、双语三宽受控窗口、两项目三代 Runner 分别通过。v1 新增只读 `session.search`，SQLite v3 不变。见[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)。

2026-12-27 · [0115 重试后换模、修订和恢复](acceptance/1.0/CP10-7/paired-retry-recovery.txt)：同一项目与对话七次启动，guard 在写入意图前定向重试，notify 仅执行一次。两次重连，交接引用第 2 次尝试，原库、备份和恢复库 42 条事件一致。离线替身，未新增真实模型请求。见[当前差距](acceptance/1.0/implementation-status.md)和[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)。

2026-12-27 · [0114 最近五条与跨项目续聊](acceptance/1.0/CP10-1/recent-five.txt)：旧的选中组或活动组不占前五，展开保留选择，换模续聊后原组回到首位。双语三宽列表和跨项目为独立受控窗口。[开发门禁](acceptance/1.0/CP10-8/quality-current.txt)全仓 1,147/1,147，真实 Codex 标准双轮、macOS 临时签名打包及生命周期通过。[实现与验收差距](acceptance/1.0/implementation-status.md)按 36 项和五步走查分列，尚未发行。

2026-12-27 · [0113 API 实例回执与文件追溯](acceptance/1.0/CP10-4/paired-history-replay.txt)：0112 真实历史在桌面组件静态回放通过；三种 callId 错配拒收。另用合成数据在 macOS 窗口核实同名跨运行切换，无新增三模型请求。

2026-12-26 · [0112 真实 API 规划与同组冷续办](acceptance/1.0/CP10-3/paired-api.txt)：api1 / `gpt-6.3-astra` 一次规划请求返回 200；因固定样本仅在三项新增风险上未匹配，首次严格复核停止。随后不重发规划，复用原 workspace、session 和 hash，由测试客户端以 `local_user` 提交审批后由 `model1`、`model2` 各一次完成两份固定单文件创建，图与 12 条运行事实核对通过。它仍不计入真实矩阵、第二工具 Harness 或桌面贯穿；完整差距见[实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0111 macOS 开发门禁与生命周期](acceptance/1.0/CP10-8/quality-current.txt)：全仓 1,147/1,147，Rust 检查、adhoc 签名包及两项目四次启动通过。开发包哈希归档；未冻结候选、未测 Windows 与正式发行。本批没有读取 `.env` 或发起真实模型请求。阶段和五步贯穿差距见[实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0110 同组 API 执行者定向重试与断线回放](acceptance/1.0/CP10-3/paired-intervention.txt) · macOS 受控桌面窗口核对两个不同连接的只读 API 执行者、用户单次定向重试、兄弟隔离和两次断线回放；12 条运行事实投影为 completed graph。使用固定离线 API 适配器，不计真实写入、完整 F3 或发行通过。当前差距见[实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0109 编排与原生两版图](acceptance/1.0/CP10-7/paired-recovery.txt) · 版本列表和相邻比较注明来源。原组修订后隔离恢复，原库、备份、恢复库各 38 条事件，回看零重发。离线受控分项，见[五步走查的剩余差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0108 同组换模追问](acceptance/1.0/CP10-7/paired-followup.txt) · 从编排图回填修订草稿时带上已核实的运行、步骤、尝试及文件回执。五次受控桌面启动通过，交接内容与实际请求核对一致。原生和 API 均为离线替身，详见[实现与验收差距](acceptance/1.0/implementation-status.md)。

2026-12-26 · [0107 实现与验收差距](acceptance/1.0/implementation-status.md) · [实现图测试回执](acceptance/1.0/CP10-7/native-test-trace.txt)可展开该次命令与已保留的输出，轮次中断与测试退出码分别显示。原组重开与备份恢复使用离线替身，真实超时记录只读复算，未补记通过。协议 v1 和 SQLite v3 不变。

2026-12-26 · [0106 实现与验收差距](acceptance/1.0/implementation-status.md) · [三次桌面启动](acceptance/1.0/CP10-5/paired-desktop.txt)：同名执行者可按连接和调用号区分；[API 执行回执](acceptance/1.0/CP10-4/api-attempt-receipts.txt)按成功尝试展示服务返回模型与用量，不推算窗口或费用。离线替身通过，真实服务另验。v1 新增可选成功事实字段，SQLite v3，需前后端配套，回退用升级前备份。

2026-12-26 · [0104 实现与验收差距](acceptance/1.0/implementation-status.md) · [双 API 执行与原组冷审](acceptance/1.0/CP10-3/paired-api.txt)：发送旁选主模型，明确编排并勾选已配置的 API 执行者后，可再指定一个不同的 API 引用；重启后可在原组审阅最近完成的未审 API 提案，启动仍需单独授权。[0103 实现图](acceptance/1.0/CP10-7/nested-sources.txt)允许手动选定子目录源码。现为 0.9.0 开发工作树，真实工具交接、完整走查和双平台发行仍未验齐。

2026-12-26 · [0102 实现差距与未过项](acceptance/1.0/implementation-status.md) · [真实 Codex 只读委派窗口](acceptance/1.0/CP10-5/desktop-delegation.txt)：同组并行两步，指定一步重试，逐实例用量与终图核对通过，模型意见为需复核。[macOS 开发门禁](acceptance/1.0/CP10-8/quality-current.txt) 1,129/1,129，临时签名包两项目四次启动通过。第二运行时、完整走查和双平台发行门禁未齐，未发行。

2026-12-26 · [0101 macOS 开发门禁](acceptance/1.0/CP10-8/quality-current.txt)：全仓 1,129/1,129，敏感扫描 1,353 个文件无发现，依赖审计零漏洞。arm64 开发包临时签名完整性及两项目四次启动通过。本次真实 Codex 临时只读双轮通过，0099 首轮超时另列。此前默认实机窗口第三轮及独立原生报告窗口均超时，失败现场保留。未冻结候选，Windows、正式签名公证和安装生命周期未验，未发行。

2026-12-26 · [0093 发送旁选模](acceptance/1.0/CP10-2/composer-recipient-state.txt)：未绑定草稿明确提示选择模型；有组恢复当前对话模型，无组恢复项目默认。真实桌面窗口、合成客户端核对默认值双向变化后的首次发送。另见 [02-B 真实 F2 同组四轮](acceptance/1.0/CP10-2/native-payment-window.txt)：macOS 隔离开发路径通过；专用账户与双平台同候选仍未验。

2026-12-25 用户修正的 [0027](decisions/0027-corax-conversation-and-model-selection.md) 为当前实施依据。模型统一在发送旁选择，所选连接和模型确定主 Agent。resume 从 workspace 中的 Corax 历史继续，不回到原生 Agent 恢复线程。侧栏每个 workspace 默认展示最近五条对话，可展开更早记录。本文下方的原生冷恢复与外部历史证据保留为旧实现记录，不能作为这三项新要求的验收通过证据。

2026-12-26 · [0087 同组 A → B → A](acceptance/1.0/CP10-1/model-roundtrip-0087.txt)真实 Codex 只读验证通过，四次进程启动、三个临时载体、三轮对话，原生历史接口调用为零。两个模型同属 Codex。见[本次开发验证](acceptance/1.0/CP10-8/native-test-evidence-build.txt)。

2026-12-26 · [0087 原生测试回执](decisions/0087-native-test-evidence.md)修复五类未标出的证据缺口。[报告与冷重开](acceptance/1.0/CP10-7/test-receipt-boundaries.txt)和[工作流投影](acceptance/1.0/CP10-6/workflow-projection-recovery.txt)联合 22/22。[0086、0087 开发验证](acceptance/1.0/CP10-8/native-test-evidence-build.txt)全仓 1082/1082。真实 Codex 临时只读双轮通过。macOS 调试窗口以替身复验最近五条、展开第六条和支付回调重启换模，原库与备份重放各 19 条，零新增。开发包为临时签名，尚未发行。

2026-12-26 · [0088 Runner 原生审批透传](acceptance/1.0/CP10-2/runner-approval-probes.txt)：修复 Runner 在 native `turn/start` 尚未确认时拒绝早到审批的问题。真实 Codex 0.177.4 经 Runner WebSocket 的文件允许与拒绝复验通过，Runner/资产清理完成，审批专项 21/21。首次实测失败仍保留在证据中。后续确认重复回复、错会话与同一请求幂等。CP10-3 [本地九格](acceptance/1.0/CP10-3/local-selected-matrix.txt)回归通过；[实机首格失败](acceptance/1.0/CP10-3/create-matrix.txt)后停止该批。

2026-12-26 · [0084](decisions/0084-retire-handoff-preview.md) 和 [0085](decisions/0085-off-page-import.md) 已完成本批开发验证。[换模后立即作废旧交接预览](acceptance/1.0/CP10-2/retire-handoff-preview.txt)，新提交独立确认，迟到回包不能补发。[主动重复导入页外已有组](acceptance/1.0/CP10-1/off-page-import.txt)，回到原本地组并保留分页、编号和草稿。[前台合成观测](acceptance/1.0/CP10-4/selection-observation.txt) 400/400，四组各 100 次，最高 P95 41.38 ms。见[0084、0085 开发包 1068 项](acceptance/1.0/CP10-8/selection-import-build.txt)。临时签名包两项目四次启动，零业务轮；真实运行、Windows 与正式发行门禁未齐。
2026-12-26 · [0086](decisions/0086-workflow-projection-recovery.md) 已补齐 06-C 的仓内自动化子项。[持久化快照、冷重开与 UI 可访问投影一致性](acceptance/1.0/CP10-6/workflow-projection-recovery.txt) 3/3 通过，覆盖原库两次冷重开、独立备份恢复、恢复前快照生成 graph、稳定节点/边/状态/模型/证据标记以及多类冲突和 malformed fact 的 fail-closed 行为。完整 06-C、多运行时、Windows 与正式发行门禁仍未齐。

2026-12-26 · [0083](decisions/0083-payment-model-resume.md)：[0083 支付修订中换模续聊](acceptance/1.0/CP10-1/payment-model-resume.txt)。从发送旁切换同连接的两个替身模型，活线程不补送历史，退出后从侧栏打开旧组再发送，只带首轮已确认问答。原库与备份均恢复第二个模型，零新增事件和业务请求。见[0083 开发包 1065 项](acceptance/1.0/CP10-8/payment-model-build.txt)，未正式发行。

2026-12-26 · [0081](decisions/0081-diagram-feedback-followup.md)：[0081 节点意见与换模追问](acceptance/1.0/CP10-7/diagram-feedback-followup.txt)，带入最后保存的节点意见，由用户编辑发送，未发送的意见不进入换模历史。[0082](decisions/0082-reporter-navigation.md)：[0082 从意见定位独立总结者](acceptance/1.0/CP10-7/reporter-navigation.txt)，可从上下文返回原图、节点和意见入口。合并验证见[0081、0082 开发包 1063 项](acceptance/1.0/CP10-8/diagram-feedback-build.txt)，未正式发行。

2026-12-26 · [0078](decisions/0078-current-turn-delegation.md)：[0078 本轮不委派](acceptance/1.0/CP10-3/current-turn-delegation.txt)，仅限制当轮，下一轮沿用原设置。[0079](decisions/0079-plan-connection-identity.md)：[0079 审阅前核对连接](acceptance/1.0/CP10-6/plan-connection-identity.txt)，同名模型只换连接也列出前后编号。[0080](decisions/0080-running-instance-default.md)：[0080 默认显示运行中的实例](acceptance/1.0/CP10-5/running-instance-default.txt)，手选后保持原尝试。合并验证见[0078～0080 开发包 1058 项](acceptance/1.0/CP10-8/plan-monitor-build.txt)，未正式发行。

2026-12-26 · [0076](decisions/0076-live-native-handoff.md)：[0076 在线交接去重](acceptance/1.0/CP10-1/live-native-handoff.txt)，已受理后失败仍需重新确认，同一在线线程只补送未收到的工作流结果。[0077](decisions/0077-recent-run-recipients.md)：[0077 逐轮请求记录](acceptance/1.0/CP10-4/recent-run-recipients.txt)，按首次事件号核对最近 32 轮的原生模型和推理档位或 API 连接。合并验证见[0076、0077 开发包 1054 项](acceptance/1.0/CP10-8/live-native-build.txt)，未正式发行。

2026-12-26 · [0074](decisions/0074-native-handoff-recipient.md)：[0074 换模失败与重新选择](acceptance/1.0/CP10-2/native-recipient-return.txt)，取消或失败后可恢复相同原生模型和推理档位，再次手动发送需重新确认。[0075](decisions/0075-recorded-api-connections.md)：[0075 同名实例与连接编号](acceptance/1.0/CP10-5/api-connections.txt)，主轮次和执行步骤分别标明请求与计划指定的连接。合并验证见[0074、0075 开发包 1049 项](acceptance/1.0/CP10-8/recipient-connections-build.txt)。

2026-12-26 · [0072](decisions/0072-payment-restart-and-instance-focus.md)：[0072 原库重开与备份恢复](acceptance/1.0/CP10-7/payment-original-restart.txt)、[0072 长列表实例定位](acceptance/1.0/CP10-5/instance-focus.txt)。[0073](decisions/0073-attempt-time-and-native-report.md)：[0073 本地校验计时](acceptance/1.0/CP10-5/attempt-clock.txt)、[0073 原生报告按轮定位](acceptance/1.0/CP10-7/native-turn-record.txt)。合并验证见[0072、0073 开发包 1045 项](acceptance/1.0/CP10-8/payment-restart-build.txt)。

2026-12-26 · [0071](decisions/0071-model-identity-and-return.md)：[0071 重开后切回原模型](acceptance/1.0/CP10-1/return-model-window.txt)、[0071 同名连接与搜索](acceptance/1.0/CP10-2/connection-labels.txt)、[0071 开发包 1044 项](acceptance/1.0/CP10-8/model-identity-build.txt)。隔离窗口、真实只读双轮与开发包分列。

2026-12-26 · [0070](decisions/0070-visible-status-and-branches.md)：[0070 按可见状态筛选](acceptance/1.0/CP10-1/visible-status.txt)、[0070 重选临时显示的父实例](acceptance/1.0/CP10-5/reselect-parent.txt)、[0070 同终点分支与箭头](acceptance/1.0/CP10-7/joined-branches.txt)、[0070 开发包 1043 项](acceptance/1.0/CP10-8/visible-status-build.txt)。开发验证与正式发行分列。

2026-12-26 · [0069 主窗口走查](decisions/0069-project-history-walkthrough.md)：[0069 第六条对话换模续聊](acceptance/1.0/CP10-1/six-project-conversations.txt)和[F2 两版逐例核验](acceptance/1.0/CP10-7/payment-case-results.txt)已完成隔离验证。

2026-12-26 · [0068 原执行者回选](decisions/0068-workflow-return-executor.md)补充 03-A/B、06-A。当前主 Agent 仍由发送旁所选模型决定，调整只改变指定步骤。

2026-12-26 · [0067 工作台切页和补放](decisions/0067-workbench-view-continuity.md)补充 01-F、04-B、05-B/C、06-A/B、07-B/C 的桌面展示与验收边界。

## 1. 交付目标

用户只装一个 Codex 就能在同一对话中正常开发：直接提问、按原生权限改代码、停止、重开、继续。需要协作时，由用户选择的主 Agent 使用 Corax 调度其他 Agent；用户随时能看到谁在做什么、每个 Agent 掌握了哪些信息，以及最终实现能否满足需求。只使用原生 Agent 的用户也能查看过程、总结和实现图。

**贯穿验收的场景：** 用户在「支付回调」对话里分析代码，停止生成，补充“重复回调不得重复记账”，次日重开续聊。主 Agent 委派后端修改和独立核验，用户从右侧查看两个实例的上下文、调整一项任务。结束后用户对照最初的依赖图、真实的重试记录和最终的回调时序图，点开幂等判断的源码和测试，确认遗漏或提出下一轮修改。左侧始终只有原对话。

### 交付边界

- macOS / Windows，沿用 Tauri、桌面 UI、本地 Runner、共享协议和按工作区隔离的 SQLite。一个窗口同一时间只控制一个工作区。支持一个主对话入口和多个受控执行实例。
- 优先打通 Codex 原生闭环；发布基线还需至少一条不同运行时的真实交接路径（优先 Claude Code，或具备所需工具能力的兼容 API）。按 [0026](decisions/0026-1.0-harness-release-boundary.md) 分项取证；纯文本接口、同 Codex 换模都不计入。OpenCode、Claude Code、其他 CLI 和 API 按版本实测能力开放，不承诺全量支持。
- 不新增独立 Web、移动端、远程控制中心、云端同步、OMO/T3 依赖或未经授权的 Agent 互相派单。暂不交付类图、ER 图、任意插件市场或通用 IDE。工作区冲突保护必做；完整 Git 工作树管理和通用回滚另立项。
- 不承诺任意 Agent 的全部内部上下文可见，也不承诺两个客户端同时写同一原生线程。Corax 发起的 Codex 载体按 [0141](decisions/0141-codex-history-visible-local-carriers.md) 使用持久用户线程；具体 Codex 版本的客户端可见性必须实测，未验的版本不宣称支持。

## 2. 产品交互与策略

### 2.1 对话和设置

左侧是项目与用户对话；中间保留原生对话、原生审批及必要的委派建议；右侧为可折叠、可调宽的「Agent / 上下文 / 工作流」面板，可打开实现图大视图。执行实例、重试、辅助总结均不占用左侧新对话。切换面板保留草稿、阅读位置和选中实例；中英文、键盘操作和无障碍名称与功能一起交付。

| 用户选择                                | 位置                            | 行为                                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型及推理强度，模型关联主 Agent 和连接 | 发送按钮旁统一选择 / 设置默认值 | 展示全部已配置模型及来源，选中目标确定本轮主 Agent，也可任顶层编排者。不经 `/model` 或独立主 Agent 下拉；不可用时保留选择并说明原因。Codex 档位来自本机目录，兼容 API 档位按连接和模型显式配置，Runner 按所选模型重新校验。见 [0166](decisions/0166-model-specific-reasoning-selection.md)。 |
| 原生工作模式、原生权限                  | 输入框 / 设置                   | 原生 Default / Plan 等选项与权限分开。原生 Plan、只读或更严的组织限制不能被委派绕过。                                                                                                                                                                                                        |
| 编排策略                                | 输入框 / 设置                   | 手动：仅用户明确要求；建议：主 Agent 提议，确认后才派发，可调整或改为自己做；自动：在用户设置的资源范围内决定是否委派。                                                                                                                                                                      |
| **编排后主 Agent 是否自己实现**         | **设置 → Agent 编排**           | 仅编排：读、拆分、调度、验收，所有实现由独立会话完成；自主决定：可认领部分任务；优先自行实现：主 Agent 承担主要实现，按需委派。未进入编排时均不干预原生工作。                                                                                                                                |
| 执行资源                                | 设置 → Agent 编排               | 默认执行者、可用实例、职责与能力、费用偏好、只读/写入范围、最大并行数；同一模型可分任不同角色。可选独立验收者。                                                                                                                                                                              |
| 面板与总结                              | 设置 → 运行监控 / 总结与可视化  | 自动展开、已完成与原生子 Agent 可见性、上下文提醒、用量/费用、总结者、图类型和触发时机。                                                                                                                                                                                                     |

配置按当前对话显式选择 → 项目 → 全局默认解析，仍受能力和权限上限约束。修改默认值不改写已有绑定或在途任务；下一轮变更展示生效范围。角色、授权和调度策略由 Runner 管理，不写入 WebView 外观偏好。**建议初值**：建议编排、自主决定、并行上限 3、提醒阈值 80%、编排结束自动总结和生成实现图；这些是开发验证起点，不是用户已有授权。

### 2.2 触发和权限

1. 原生指令原样交给支持它的 Agent，尤其 `/plan`、`/review`、`/compact`。1.0 不用 Plan 命名 Corax 模式。0.9 的 `/plan` 工作流迁至 `/corax orchestrate`，升级提示解释差异；只回放历史命令，不重新解释执行。原生不支持的指令不转作编排。
2. 用户可用自然语言、`@` 指定可用实例或 `/corax` 菜单（`orchestrate`、`delegate`、`parallel`、`agents`、`status`、`stop`、`summary`、`workflow`）。命名冲突先选目标；普通文本、引用和工具输出不能冒充委派或授权。“这次自己做”优先于自动策略；明确要求不可用的实例时给出原因。
3. 主 Agent 通过会话限定的工具请求列举、委派、查询、等待、取消、复核与总结。原生侧优先验证 MCP，兼容 API 按实际工具调用能力接入。Corax 不为每次聊天额外调用规划模型；委派实例默认没有再委派权。原生内部子 Agent 仍由原生运行时管理。
4. **允许调度、允许写入、回应原生审批是三个不同决定。** 原生工作沿用可验证的本机权限和原生审批。Corax 工作流只在授权范围内调度；凡由 Corax 派发的工作区副作用，须冻结修订、批准范围并复核，含主 Agent 认领的实现。已批准范围内不重复要求同一 Corax 批准，不能据此代答原生请求。扩大范围、更换执行身份或改变写入能力需新修订。
5. 仅编排时若无法隔离主 Agent 写权限，禁用该组合并说明原因；没有可用执行者时等待调整。原生运行中不静默切换身份或权限；排队至安全边界或明确停止后再切。两个任务写同一目标时串行、隔离或阻止，禁止静默覆盖。

## 3. 架构与状态契约

```text
Workspace → Conversation → Turn（用户的一轮）
                  ├─ AgentBinding → ProviderInstance + NativeThreadRef / API 上下文
                  ├─ ContextSnapshot / Handoff（按实例、轮次和可见范围）
                  ├─ WorkflowRevision → Run → Task → Attempt（可选）
                  └─ Activity / Evidence → WorkflowGraph、Summary、ImplementationDiagram
```

- `packages/protocol` 先定义版本、命令、事件、能力、错误和旧版解码。`conversationId` 长期稳定；`turnId` 每轮唯一。工作区、Provider 实例、会话代次和原生 ID 共同确定绑定，禁止按模型名或裸线程 ID 全局匹配。`agentInstanceId` 标识实际参与者，另记父实例、来源、角色、任务、尝试和时间。无原生 ID 的 API 明示使用 Corax 上下文。
- Runner 会话服务负责绑定与恢复；适配器负责原生进程、协议、审批和能力探测；编排领域负责策略、依赖与授权；持久层提交事件、状态、命令回执和待执行动作；后台执行器提交后再派发，结果写回同一事件流。UI 只读已解码的快照与增量。Tauri 仅负责窗口、平台能力及受管生命周期。
- 事件有版本、`eventId`、单调 `seq`、时间、来源、工作区和对话关联；按事件类型要求轮次、实例及任务标识。原生事实不伪造工作流字段。按请求 ID 去重，乱序补缺，游标无效取快照。收到回执只代表意图已保存。停止请求、原生终态、文件核验和报告完成分别记账。
- 原生绑定区分未绑定、活跃、已分离、恢复中、占用、失效和结果未知。任务区分等待依赖、等待授权、运行、请求停止、已停止、成功、失败、中断、未知；重试有新的尝试 ID。协议需覆盖工作区不符、原生线程占用、恢复结果未知、能力不可用、审批过期、事件缺口、证据过期等稳定错误；CP10-0 冻结具体字段和错误码。
- Corax 数据保存为用户资产，新增表、快照、导出、临时目录与进程先登记归属和清理策略。原生历史、配置、凭据及用户独立启动的进程归外部；仅通过受支持接口操作，不清理外部状态。所有跨服务交接先确认允许发送的来源和范围，限制大小、脱敏、保留来源；History、Context、Memory 各自管理，交接和总结不自动成为长期记忆。

## 4. 实施顺序与退出条件

`CP10-0 → 1 → 2 → 3` 先打通工作台和编排。`4` 在 `2` 后可与 `3` 并行；`5` 联合 `3、4`；`6 → 7 → 8` 完成可视化、核验和发布。每个检查点在[验收矩阵](acceptance/1.0/README.md)有同号用例。缺少必要能力必须明确报告，不能用静态界面或单一模型模拟替代实机验收。

### CP10-0 · 协议、版本与权限基线

[本地续聊的重启进程门禁及旧程序升级回退](acceptance/1.0/CP10-0/restart-process.txt)已完成隔离开发验证。原生 PID 或进程组存活、身份损坏和未完成 spawn 均拒绝恢复；独立原版 Runner 的六次故障拒启、六次显式重试和四次回退启动通过，原生端只模拟握手。真实原生异常退出与 Windows 另验。

按 [0033](decisions/0033-native-restart-probe.md) 补充[真实原生残留的重启门禁](acceptance/1.0/CP10-0/native-restart-real.txt)。受控暂停 Codex 0.177.4，再使 Runner 崩溃，新候选 Agent 零启动且原库不变；确认旧原生 PID 与组消失后新 Runner 才能握手成功。单次真实通过，零模型请求。该故障注入不代替进行中的模型任务异常恢复、自然 EOF 或 Windows 验证。

[连接回执及回放](acceptance/1.0/CP10-0/connection-receipts.txt)：损坏回执或错组绑定立即断开，未决操作保持结果未知；重连不会重发，旧连接不能结算新请求。定向 72/72，原生端使用替身。

[旧版主动备份与 Runner 进程恢复](acceptance/1.0/CP10-0/upgrade-recovery.txt)：先检查历史版本链和备份读回，再在原日志模式下迁移，提交后才启用 WAL。两组故障副本均可重开，原版 Runner 拒绝新库并能从独立旧备份恢复。安装器、真实外部资产及 Windows 另验。

先核对开发入口、规范和 [0024](decisions/0024-native-agent-workbench.md) 的版本边界，补齐原生能力与权限、持久化迁移、数据外发、图形渲染的专项决策。为每个实例记录真实版本和能力：原生历史读/续/分支、模式、权限、流式消息、队列/追加指令、中断、工具、用量、压缩、子 Agent 与审批。冻结能力缺失时的 UI、错误码和读写边界。建立 0.9 备份、迁移、恢复与故障夹具；旧客户端拒读不兼容新库，回退用旧包与升级前备份。

**退出：** 新旧协议有正反例；迁移可复验；未支持功能在 UI 与 Runner 同时不可用；新权限未经专项核验不得打开。

### CP10-1 · Corax 本地对话、恢复与历史列表

按 [0146](decisions/0146-native-chat-flow-and-transcript-pages.md) 完成五项原生对话流契约：产品对话与 native carrier 身份/来源分离；主对话只在运行中显示已核实活动，终态后只显示 Agent 答复；Agent 用户决策、原生权限和 Corax 修订批准互不混用；Agent 侧栏只用带来源和父子身份的类型化运行事实；旧消息使用 Corax History 专用游标按需读取并保留滚动锚点。分项验收记录在 [五点对话流与正文分页](acceptance/1.0/CP10-1/chat-flow-five-points.txt)。

本轮继续补强[受控桌面工具重连](acceptance/1.0/CP10-1/desktop-tool-reconnect.txt)：重复 `turn.send` 的两份回执必须完整相同；缺口 `session.replay` 的成功响应必须实际包含被丢弃的工具完成事件，并且绑定原组、工具 turn/item 与重连 socket；活动面板只显示一个完成项。该补强是合成工具的桌面分项，仍不关闭真实写入副作用去重或完整 F1。

01-B/C/D · [0132 真实桌面异常重连](decisions/0132-desktop-native-reconnect.md)：固定两轮、跨代换模，核对公开残片、原生回显、历史与回执，第三代不得派发。离线先行，真实模式单独显式选择。

01-B/C/D · [0131 桌面同窗重连](decisions/0131-desktop-runner-reconnect.md)：用户点击重连时复用存活进程或在确认退出后尝试一次原目录启动；校验实例、目录和在途状态，恢复原组及草稿，不能自动重发。

01-A、01-C、02-C · [0122 桌面同组停止、切项目与完全退出后换模](decisions/0122-desktop-f1-restart.md)：真实批次已取证；后续以合成窗口复跑严格校验和清理，不重复消耗模型。

01-C、02-C、04-B/C · [0123 历史裁剪与中断](decisions/0123-history-truncation.md)：停止/失败只在实际省略内容时标记截断。

01-F、02-C · [0121 第 145 条对话恢复后原模型下架](decisions/0121-oldest-model-recovery.md)：同一窗口手动逐页找回最老组，原模型失效不自动改投；手选后单次发送、保留旧片段、切组重开核对。

01-A/B/C/D · [0120 同组停止、切项目、活跃轮崩溃和恢复](decisions/0120-local-stop-project-crash.md)：新建两个同名隔离项目，核验主动中断、进程异常退出、重回原组、未完成轮的上下文及旧消息回执。不得用原生历史恢复或自动重发。正文按轮区分已停止、生成失败与重启前未确认完成；搜索、切组和继续对话后保留提示，原文及复制内容不变。

[0116 主动搜索我的消息](decisions/0116-local-message-lookup.md)：用本项目已保存的原问题查找尚未加载的对话。输入只筛列表，显式查找才读本地消息。验收独立翻页、重开、作用域、脱敏与迟到拒收；不查原生历史、不派发模型、不改变五条首页。

[0101 历史筛选和键盘翻页](decisions/0101-local-history-keyboard.md)：输入 `#编号` 精确筛选已加载的本地组，支持从无结果继续手动翻页。[第 145 条及两项目换模续聊](acceptance/1.0/CP10-1/local-history-keyboard.txt)已在隔离窗口验证。

[0098 本地交接中的无回答轮次](decisions/0098-local-handoff-outcomes.md)：区分已确认启动后的失败、停止和未记录终态，按完整码点裁剪回答。[同组换模型、API 确认与来源核对](acceptance/1.0/CP10-1/local-handoff-outcomes.txt)以隔离替身验证。

[0097 编排中断与步骤回执](decisions/0097-interrupted-workflow-steps.md)：按最后观察和独立终态分别展示，重开后换模延续同一组的已核实事实。[三个并行重试故障点和桌面核对](acceptance/1.0/CP10-6/interrupted-workflow-steps.txt)通过；运行时为内联替身。

[0095](decisions/0095-restart-without-native-ack.md) 以[独立进程故障注入](acceptance/1.0/CP10-1/unconfirmed-process.txt)确认替身读到首个请求后尚未回复时，重开不补发，换模只把新问题交给 B。[0096](decisions/0096-unconfirmed-run-history.md) 将未确认的启动与已启动后中断分开，[活动详情](acceptance/1.0/CP10-4/unconfirmed-run-history.txt)保留装配记录，不把未确认的一条计入脱敏运行摘要。

[0094 启动确认前中断](decisions/0094-restart-before-start-confirmation.md)：Corax 在重开时只给已记录发送意图、未确认启动的本地消息标出待确认。用户可手选新模型继续，原问题保留在历史，不自动重发或注入新请求。[SQLite、窗口与换模回归](acceptance/1.0/CP10-1/restart-before-confirmation.txt)通过，不替代真实运行时异常退出验收。

[0071 重开后切回原模型](acceptance/1.0/CP10-1/return-model-window.txt)：展开第六组、跨项目返回、第四轮换模，查看旁组再回原组。第五轮切回原模型，仅携带原组前四轮公开内容各一次。三代 Runner，原生替身，零原生历史调用。

[0070 按可见状态筛选](acceptance/1.0/CP10-1/visible-status.txt)：运行中和待确认均可按行内文字查找，保留底层状态搜索。中英文三宽通过，筛选零新增请求。

01-A/C/F、02-C · [0069 主窗口第六条续聊](decisions/0069-project-history-walkthrough.md)：通过实际新建和发消息产生六组，验证跨项目返回、分页、草稿、换模置顶、原组回放与本地库，禁止读写原生历史。见[0069 第六条对话换模续聊](acceptance/1.0/CP10-1/six-project-conversations.txt)：A 六组，切 B 后返回 A，首屏以外的原组和草稿恢复。手动追问后原组置顶，三代 Runner 零原生历史调用。

[0067 已加载范围筛选](acceptance/1.0/CP10-1/filtered-history.txt)：保留搜索词展开，前五条无匹配时说明范围；双语三宽找到第六条，打开仍为 Corax 原组。

按 [0066](decisions/0066-local-restart-model.md) 处理无轮号的 Runner 中断。只沿用本组本线程已确认启动的主模型和档位，保留部分回答，不补造原生终态。见[分页回放](acceptance/1.0/CP10-2/restart-model.txt)。

按 [0065](decisions/0065-active-local-restart.md) 补验[流式中断后同组换模型](acceptance/1.0/CP10-1/active-local-restart.txt)。进程归属核实前拒启，接管后只补一条中断记录；两次打开与回执查询不发业务请求，新模型只在明确发送后收到原问题和标为未完成的部分回答。独立 Runner 和 SQLite、固定离线原生替身，定向 39/39。

01-F 按 [0058](decisions/0058-history-page-coverage.md) 补齐列表刷新跨过整页的情况。已翻到底或旧页仍在途时连续新增六组及以上，展开应能按时间和编号找回中间组，已有标题、选中与旧页保留。只在本地按需分页，不自动扫描历史或调用原生端。[故障复现、双语窗口与 21 项联合回归](acceptance/1.0/CP10-1/history-page-coverage.txt)通过。

按 [0051](decisions/0051-follow-conversation-model.md) 补齐旧对话在回合启动、运行和停止请求时的首页刷新。[第六条旧组重开验证](acceptance/1.0/CP10-2/follow-model.txt)保留已展开记录、原组和编号。

01-A/C/F、02-C、08-B/C：按 [0038](decisions/0038-local-projects-window.md) 补验真实窗口 A → B → A 三代 Runner，本地打开、实际新建与重开、草稿、发送旁换模型与同组第四轮。仅限受管夹具和合成原生端，禁止原生历史调用，数据保留和退出按清单核对。[macOS 调试窗口通过](acceptance/1.0/CP10-1/local-projects-window.txt)：A 一组四轮、B 一组一轮，原生历史调用零。[919 项与开发包](acceptance/1.0/CP10-8/local-projects-build.txt)：首次包内启动失败，同包复验通过，根因待查；正式门禁仍未齐。

[本地历史专项证据](acceptance/1.0/CP10-1/local-close.txt)已归档。按 [0036](decisions/0036-local-conversation-close.md) 修复冷开历史后直接新建对话。确认本地组、线程和终态后允许退出无实例的选择，在线组仍释放资源；不删除旧历史或预建空组。验收覆盖误投回执、重复请求、未知状态拒绝及返回旧组的草稿。

0114 · 01-F 按[最近五条决策](decisions/0114-recent-five-conversations.md)修正：收起只取按更新时间和稳定 ID 倒序排列的前五条；更早的当前组和有动态的组在展开入口提示，不占用五行。不改分页、精确恢复与发送。双语三宽及跨项目回归核对展开选中、更新置顶、草稿与请求次数。

旧版 01-F 补验：每个项目收起时最多五条，已载入的当前组优先占一席，其次是最近有活动或待确认的组，剩余位置按最近更新补齐，展示顺序仍按时间。更多活动以「展开更多」旁的数量提示，展开可看全已载入记录。不改变列表协议、历史来源或分页游标，不推断未载入记录的状态。验收覆盖六组同时有活动、最旧组被选中、双语提示、展开不重复请求及普通列表排序。

窗口前置验证随 [0035](decisions/0035-base-ui.md) 切换至真实的项目默认模型菜单，操作触发器和选项并核对失效项禁用、草稿与在途选择不改投，不变更模型授权或发送逻辑。

01-C/F 补验：按 [0037](decisions/0037-off-page-local-selection.md)，从另一项目回到已选第 145 条的项目后，正文与侧栏指向同一条，收起仍至多五条。打开只补一条经校验的本地摘要，不扫描中间页，分页不能覆盖更新或重复列出当前组。

调试窗口若在 `ready` 前停滞，记录脚本未启动、等待页面或 URL 不可用等受限状态。仅扩展 `desktop-smoke` 的诊断，不打印地址、会话或原始异常，不重放已执行的脚本，不放宽断言或扩展生产权限。

按 [0032](decisions/0032-local-cold-model-probe.md) 补充[真实模型跨进程本地续聊](acceptance/1.0/CP10-1/local-cold-model.txt)，并按 [0049](decisions/0049-local-model-roundtrip.md) 补验[真实 A → B → A 往返](acceptance/1.0/CP10-1/local-model-roundtrip.txt)。后者在四个独立 Runner 中三次显式选择 A、B、A，各使用不同临时载体；切回 A 后准确召回 B 轮新信息，第四阶段只回放三条 Corax 回执。所有普通续聊仍从本地公开历史携带，原生 list/read/resume 尝试均为零。两项源码验证不代替完整 F1、桌面操作、第二真实工具运行时、跨运行时和双平台门禁。

按 [0030](decisions/0030-local-workflow-context.md) 补齐编排后的普通冷续聊。最近窗口内最后一份已核实工作流结果作为独立事实摘要进入本地上下文及交接预览，与问答共用预算。保留真实终态和证据号，不自动转发模型意见、源码或执行诊断，不重放任务。

按 [0039](decisions/0039-live-workflow-continuation.md) 补齐在线主线程的编排回执：待交付的事实随下一次用户发送进入上下文；核对同一载体、重启换模型及交接三条路径，拒绝和单独压缩不丢回执。[在线续聊 57 项定向通过](acceptance/1.0/CP10-1/live-workflow-continuation.txt)，含九次连续运行、缺失和错配回执、拒绝后重新核验、压缩及 API 往返；合成原生端不计真实模型门禁。

按 [0040](decisions/0040-workflow-cold-probe.md) 单独验证编排结果跨进程召回。[离线通过，真实首轮写出前停止](acceptance/1.0/CP10-1/workflow-cold-probe.txt)。修正脚本对所选模型与载体默认模型的混淆后，[独立真实批次换模召回通过](acceptance/1.0/CP10-1/workflow-cold-selected.txt)，旧失败项目未重发。

按 [0041](decisions/0041-local-unconfirmed-turns.md) 验证未确认发送与已启动中断的区别。保留 workspace 原始记录，未确认的问题不进入重启后的模型输入或交接预览，原组仍可发新消息。[57 项定向通过](acceptance/1.0/CP10-1/local-unconfirmed-history.txt)，含拒绝、启动未知、迟到确认及已记录的部分回答。

[窗口开发验证通过](acceptance/1.0/CP10-2/local-model-recovery.txt)。按 [0042](decisions/0042-local-model-recovery.md) 核对本地续聊时的选模与实际投递。模型下架或推理档位被移除时保留原组和草稿，明确提示用户重选；不静默降档或改投。覆盖发送按钮、直接发送、交接、在线读数与回放值不一致及单独压缩。

[编排结果本地续聊开发验证](acceptance/1.0/CP10-1/local-workflow-context.txt)已覆盖完成、失败、结果未知、缺失最新回执、完整性拒绝和交接失效。真实 SQLite 与 SessionService 重开后同组续聊通过，原生历史 RPC 为零。该轮原生端为隔离替身，真实模型的单步校验召回见上方 0040 独立批次。

长会话增量按 [0029](decisions/0029-bounded-public-history-window.md) 修复公开上下文读取上限。范围为有界的最近消息窗口和中断、失败后的原生模型沿用，完整历史、交接授权、权限和事件回放保持原合同。验收覆盖超过 32,768 条事件的冷续聊及窗口中的实际发送参数，真实模型和发行门禁另验。

[长历史与终态模型开发验证](acceptance/1.0/CP10-1/public-history-window.txt)已通过 33,000 条增量、旧扫描失败对照、同组重开和交接预览、零原生历史接口调用，以及中断后模型 B、失败后模型 C 的实际桌面发送参数检查。原生端与终态事件为合成夹具。

[本地历史开发证据](acceptance/1.0/CP10-1/local-history.txt)已归档。四次独立 Runner 进程的同组冷续、零原生历史 RPC、145 条分页与精确打开、迁移快照故障及 macOS 双语三宽窗口通过。该轮原生端和窗口客户端为替身，普通对话的真实模型跨进程证据见上文，完整真实场景仍待验。

按 [0027](decisions/0027-corax-conversation-and-model-selection.md)、[0141](decisions/0141-codex-history-visible-local-carriers.md) 与 [0154](decisions/0154-user-root-for-development-data.md) 实施。Corax 逻辑对话和完整事件保存在用户目录下 `.corax/data/workspace-<hash>/`。选用 Codex 时，Corax 经 app-server 创建 `ephemeral: false`、`threadSource: "user"` 的持久原生载体，使 Codex 可将其列入自己的会话历史；API-only 回合不创建 Codex 项。打开、重开与普通续聊不调用原生 `thread/list`、`thread/read` 或 `thread/resume`。停止、重连、重启和换模型均保留同一 Corax 对话组，旧任务、工具及审批不自动重放。Runner 重启或换模后可以新建 Codex 历史项，不把多个原生项误当成多个 Corax 对话组。开发模式不迁移项目目录中的旧 `.corax`。

[0055](decisions/0055-message-created-history-order.md) 补齐用户消息持久化后的最近列表顺序：`message.created` 即刻更新本地会话时间并触发桌面列表刷新，不等待原生回合启动，不改变当前回合状态。

异常退出的恢复按 [0028](decisions/0028-restart-native-process-boundary.md) 核验旧原生 PID 与进程组。未确认停止或 spawn 结果未知时不恢复为可派发状态，不自动清理或重发。开发验收使用合成进程分别覆盖 PID 存活、组成员存活、消失后重试与事务回滚，真实模型和 Windows 另验。

- 首次选择 Codex 发送时才创建受管持久用户线程；API 首轮无需原生线程。可核实的在线载体可复用，重启或跨模型后从本地公开历史装配有预算的上下文，记录来源、游标和裁剪。执行线程 ID 只是引用，不能决定本地对话能否继续。不得改写 Codex 配置、安装 hooks、直接读写 Codex 历史索引或自动清理原生记录。
- 创建载体前持久登记意图，完成后核对项目、实例、代次及原绑定，再原子结算。结果未知不重建或重发，明确拒绝可由用户重试。旧消息编号返回既有回执。
- 每个 workspace 默认展示更新时间倒序的最近五条，时间相同时以稳定 ID 排序。展开更多、分页、失败重试和收起均不改变对话。超过 128 条的旧组仍可精确打开，项目切换不应用旧页结果。
- 旧库用一致快照迁移到 workspace，保留原库及资产登记。先在独立文件完成并校验，再发布为正式库。中断后可重试，源内容变化和目标遗失须明确报告，不能静默采用空库。提供方设置与全局 Memory 保持原有位置及生命周期。
- 如保留外部历史导入，必须由用户单独触发，仍核对作用域和来源，不参与普通 resume。普通恢复仍不依赖原生历史；但 [0141](decisions/0141-codex-history-visible-local-carriers.md) 要求对受支持 Codex 版本实测 Codex 客户端是否列出 Corax 创建的持久用户线程，协议夹具不能替代此项。

**退出条件为本地连续性、零原生历史恢复调用、旧库保留和五条列表全部有证据。** 隔离 Runner、真实桌面窗口、真实模型与平台门禁分别记录，替身通过不能代表真实服务通过。

<details>
<summary>0027 之前的原生历史设计与既有证据，保留供兼容入口审查</summary>

[原组恢复后的状态](acceptance/1.0/CP10-1/resume-window.txt)：实时恢复仅确认绑定；历史回放不会激活，重连按打开回执纠正。保持当前消息、停止请求和已确认终态。[发送回执归属](acceptance/1.0/CP10-0/send-binding.txt)在客户端按发出时的组和逻辑线程核对，错组或不完整的成功回执不能作为派发证据。

补验 01-E：项目列表有后页时最多扫描五页，每页至多 100 条；剔除冲突后再取前 100 条。只有确有更多合格条目或五页后仍有游标才标截断。游标循环即使在满页后也按 `native_unknown` 拒绝；第 101 条若已有绑定，仍可从原组精确核对。保留原审批、账户及资产边界。

同一次项目扫描中，同一原生编号只有在所有已返回的记录都属于当前项目、可用且可见预览一致时才可选择。完全重复只保留一次；改名、时间变化、忙碌、子任务或归属冲突均排除该编号，保留其他可用对话。逐页处理，检查第 100 条边界，重新导入须重新核对。只约束本次已扫描的页，不声称锁定外部客户端或核实未扫描的记录。不改变原生权限、数据库、单组精确查询或扫描上限。 见[冲突扫描与重选](acceptance/1.0/CP10-1/discovery-conflicts.txt)。

[对话保存方式](acceptance/1.0/CP10-1/native-persistence.txt)：在对话顶部展开说明，区分临时、持久、旧版与未核实的绑定。切组、重连和确认重建时重新核对，展开不发请求。定向 33/33；尚未验证官方客户端可见性。

[未决重建的原组回放](acceptance/1.0/CP10-1/rebuild-pending.txt)：重建结果未确认时，打开原组直接说明暂停原因，可回看旧消息。重连保留草稿和游标，明确拒绝后仍可重新确认。

[摘要重建的迟到回执](acceptance/1.0/CP10-1/rebuild-ownership.txt)：收到成功或拒绝时都复核持久能力、实例、旧绑定及原确认。无法确认归属时保留待核对状态，阻止重复创建和消息派发。

[真实临时线程断线补帧](acceptance/1.0/CP10-1/live-reconnect.txt)：原生端在无客户端连接时完成；重连拒绝无效游标、恢复缺失事件、重复请求只返回既有回执。第二轮仍在原线程，省略一条直播消息可从持久化页补齐。双项目切换另验，均不代替持久原生冷续。

[同组回放](acceptance/1.0/CP10-1/imported-messages.txt)须能区分本地发送与从 Codex 历史导入的问答。核对同文且回执未知、增量与重复回放、仅压缩、切组和后续新消息。来源只作界面说明，搜索、复制和编辑均以原正文为准，不触发重试、交接或压缩操作。

启动回执丢失后的增量核对：[两次重开验证](acceptance/1.0/CP10-1/uncertain-import.txt)。以隔离替身模拟原生端已保存一轮、Runner 未收到启动通知。重开两次，确认同组只导入一次，旧消息 ID 不再派发，只有用户的新请求才续聊。原生公开片段没有原消息 ID，不按正文相同认领回执，不自动发送或改写原生记录。

[原组导入与重建回执](acceptance/1.0/CP10-1/history-receipts.txt)：定向 89/89；错组、错线程或刷新失败时保留原组，关闭确认弹窗不会重复创建，切组后迟到结果不切回。真实原生持久恢复与官方客户端另验。

- 用户主线程持久化；辅助标题、一次性总结和普通探针使用临时线程。首次发送才创建或恢复绑定；同一活跃线程直接复用。停止只结束本轮，断线补齐事件；重启先显示本地历史，下次使用原生线程前核对实例、工作区、原生头部和占用，优先 `thread/resume`。队列、追加和停止按能力开放。
- 用户选择项目后按范围扫描、预览、去重并导入可识别的 Codex 本地历史，保留原生引用与截断说明。排除无归属、错误目录、子任务、重复和损坏记录。明确外部新增消息、改名、归档和本地分歧的处理；仅在可证明一致时合并新增内容。官方客户端可见性单列实测，不直接写外部数据库。
- 原生占用或请求结果未知：等待、重新核对，不暗中另开或重复提交。已确认失效、0.9 临时历史：保留原对话和事件，经用户确认后，以可预览的历史摘要在原组内新建绑定，标明上下文可能不完整。打开历史、恢复或重建均不重放旧任务与审批。
- 01-D 在隔离 Runner 通过 WebSocket 对旧轮次发起一次模拟审批并拒绝，重启模拟占用、恢复响应丢失、线程或目录错配，再分别验证明确失效与旧库临时绑定。只读打开、拒绝恢复和过期确认均不得重发。确认换代后逐条核对旧事件、两个绑定和原审批记录，只有用户的新问题能启动下一轮。此项不调用真实账户，不写模拟工作区。
- 单条历史明确拒绝时保留其他入口；切换被拒不改变原选择或草稿。当前组发送对象不存在时保留组、暂停发送，用户可重新打开核验。不能确认回放完整性时断开并说明原因。见[恢复复验](acceptance/1.0/CP10-1/selection-recovery.txt)。
- 同一窗口内，切项目再返回时优先重开上次已核实的组；切组、新建和重连不能把未发正文带给另一组。仅在内存保留有界草稿和选择，不跨窗口恢复，不保存待提交的模型、交接决定或批准，不替代原生冷续验证。
- 导入前在重新列举和读取时核对已选预览。可见信息变化须刷新重选，不推进原游标。见[预览一致性](acceptance/1.0/CP10-1/preview-consistency.txt)。
- 导入成功后在当前窗口按脱敏题名检索，重名由编号区分。刷新列表保留同组编号，换 Runner 后不保留。见[题名与搜索](acceptance/1.0/CP10-1/session-labels.txt)。
- 启动后固定原生数据域。冷恢复先确认原项目下仍能发现该未归档主线程，再读取和恢复。未命中索引不等于失效；保留原组，不自动创建。见[原生可见性和归属](acceptance/1.0/CP10-1/native-scope.txt)，专用账户实测另列。
- 有导入回执时，核对从第一轮到上次导入位置的编号、终态和脱敏公开内容。冷恢复另核对读取与恢复两次响应，不能只看最后一个编号。见[历史前缀核对](acceptance/1.0/CP10-1/native-prefix.txt)。
- 冷恢复和增量导入还须核对当前绑定在 Corax 内已确认的主线程轮次。直建和导入后续聊都要覆盖：保留末轮时删改、重排、插入或更改已知终态，均须在恢复和派发前拒绝；只在末尾追加则允许用户显式同步一次。不得用重启时的本地中断标记推断原生终态。见[直建和导入后的续聊核对](acceptance/1.0/CP10-1/native-continuation.txt)。
- 有完整公开完成项的持久主线程普通轮次，按本代次回执核对脱敏内容。编号相同也须拦截可见改写；无基线的旧轮次保留原校验。模型目录超时不能阻止已核实的摘要预览。见[五次进程启动与目录异常](acceptance/1.0/CP10-1/public-receipt.txt)。
- 已有对话在原生端只新增压缩轮时，经显式导入核对原绑定和增量，只推进可确认的原生头并提示缺口。不将外部压缩伪装成本地操作，不能借空响应新建或覆盖对话。

- 对待续接的对话可[精确核对原生增量](acceptance/1.0/CP10-1/current-history.txt)，由用户确认同步；项目列表截断不影响按绑定查询。原生端新增一轮时先核对，不自动重建或发送。

**退出：** 停止、切组、断线、冷启动后仍能在同组发送；原生续接、摘要重建和只读回放在证据中可区分。

</details>

### CP10-2 · 用户选主 Agent 与原生工作

Agent 发起的 A/B/其他输入仍按 [0142](decisions/0142-native-user-input-requests.md) 作为 `user_input` runtime request；该卡片不授予原生工具权限，也不批准 Corax 工作流修订。五点对话流的跨卡片负向验收见 [0146 分项记录](acceptance/1.0/CP10-1/chat-flow-five-points.txt)。

[0117 首包回执](decisions/0117-handoff-first-receipt.md)：工具交接在第二次请求前保留首包核对结果；停止、失败、重启仍可查，不改变授权、路由和重试规则。

02-B · [0090 原生动作集合](decisions/0090-native-approval-decision-set.md)按提供选项与当前可验证范围取交集。用[独立 F2 项目及同组四轮](acceptance/1.0/CP10-2/native-payment-window.txt)核对单轮修改、测试、Diff 和分别拒绝、取消、到期；[0091 测试回执](decisions/0091-native-test-shell.md)仅在活动脱敏前识别固定单命令包装，与 07-B/D 联验。无新执行能力，不从旧脱敏记录推断证明。[0092](decisions/0092-native-turn-approval-scope.md)仅对具备能力的普通原生轮提供单次允许，发卡和答复时均核对范围。

[0088 Runner 审批透传](decisions/0088-native-approval-forwarding.md)已在隔离 fixture 与真实 Codex/Runner WebSocket 路径复验。启动中的请求先暂存，只有与确认后的 native thread 和 turn 一致时才交给审批服务。[实测记录](acceptance/1.0/CP10-2/runner-approval-probes.txt)保留首次超时及修复后的允许/拒绝结果；[文件与命令审批窗口](acceptance/1.0/CP10-2/command-approval-ui.txt)两次请求分属两轮。

02-C · [0093](decisions/0093-composer-recipient-state.md)按实际接收方显示当前模型和可恢复目标。未选模型的草稿不显示 Codex 权限，不建组或发送；恢复默认后不因设置变化改投。

[0071 同名连接与搜索](acceptance/1.0/CP10-2/connection-labels.txt)：在发送菜单、按钮、设置和交接确认核对短编号。按可见名称可搜到两个连接，预览与发送仍按完整连接标识；受控客户端验证。

[0069 第六条对话换模续聊](acceptance/1.0/CP10-1/six-project-conversations.txt)：发送旁换模未派发，追问时只交接原组三轮公开上下文。退出后查库仍为四轮两载体，旁组、其他项目和草稿均未交接。

[0066 发送旁选模恢复](acceptance/1.0/CP10-2/restart-model.txt)：A 完成后 B 中断，重开仍为 B/high；B 下架需重选，原组发送不自动重试。定向 61/61，两次隔离窗口通过。

[0060 冷启动选模与同名目标](decisions/0060-cold-selection-and-model-labels.md)：从本地历史直接选模型续聊，发送前按需核实选择，失败不改投，拒绝的请求不占用新会话名额。发送旁、设置与交接确认标明 API 来源，原生同名项附模型标识。[隔离进程及桌面复验](acceptance/1.0/CP10-2/cold-selection-labels.txt)通过，不计第二真实运行时。

02-C / 08-B 补验：快捷提示关闭后立即撤下可交互内容，重新打开及 Escape 关闭均保留草稿和接收方，不额外发送；核对轨迹内有归属和无归属的失败审批各自所在位置与动作。仅修复桌面弹层和调试断言，失败只记录有限状态，不改变请求、超时、审批或原生历史权限。[弹层、审批归属与图焦点复验](acceptance/1.0/CP10-8/covered-window-recheck.txt)通过，前台延迟仍未取到有效样本。

[0051 模型恢复](decisions/0051-follow-conversation-model.md)按已有组的连接身份撤销手选，新对话在用户明确恢复时使用项目默认值。[0052 原生审批反馈](decisions/0052-native-approval-feedback.md)分清单次拒绝、取消请求和实际回合终态。[0056 审批响应失败与终态失败卡片语义](decisions/0056-approval-response-rendering.md)固定响应失败的可重试显示与终态失败的闭合显示。[隔离验证](acceptance/1.0/CP10-2/approval-feedback.txt)和[回执渲染回归](acceptance/1.0/CP10-2/approval-response-rendering.txt)不替代 02-B 或第二真实工具运行时。

[本地交接及三进程同名模型往返通过（隔离替身）](acceptance/1.0/CP10-2/local-handoff-source.txt)。按 [0043](decisions/0043-local-handoff-source.md) 核实本地组的交接来源和同名 API 连接往返。检查省略来源时切回原生的上下文，以及三次启动同名连接 A → B → A 的实际投递、错目标拒绝和旧消息回执。

[统一模型菜单开发证据](acceptance/1.0/CP10-2/unified-model.txt)已归档。发送旁统一选择、同名跨连接身份、原生/API 同组往返、默认值和在途草稿、恢复后的模型回显与单独 /compact 回归通过，使用合成客户端及原生替身。[真实 A → B → A 往返](acceptance/1.0/CP10-1/local-model-roundtrip.txt)已通过；原生写入与第二工具运行时仍待验。

指令和点名的发送前检查（01-B、02-A/C/D、03-B）：Corax 保留命名空间、`/model` 和本地 History 的 `/resume` 由 Corax 处理；其他首条斜杠指令只在选择原生 Agent 时透传，由该 Agent 接受或拒绝，不转为编排。重开后先核对同一消息的旧回执，再拒绝保留指令、无效 Corax 指令、缺失或冲突的执行者，不能因此唤醒原生线程、发送交接材料或新增事件。用双语窗口和隔离的冷启动对照引用、文件路径、原生指令及正常追问。不增加工具、历史、写入或审批权限。详见 [0159](decisions/0159-native-and-corax-command-menu.md)。

[指令与执行者对照结果](acceptance/1.0/CP10-2/command-preflight.txt)共 103 项测试及两类 macOS 调试窗口通过。修前未知指令会恢复并启动原生轮次；修后在恢复前拒绝，保留旧回执查询、草稿和引用后的同组续聊。真实原生权限及第二运行时另验。

[冷启动后的接收方](acceptance/1.0/CP10-2/cold-handoff.txt)（01-B、02-C/D，联合 96/96）：原组只发送普通文本给已选 API 时，仅核对当前项目、持久绑定及交接，不为这条消息唤醒 Codex。明确切回原生时才按 CP10-1 准备临时载体和本地上下文。未确认、失效预览和重复回执不能触发恢复。验收覆盖仅文本历史、原生与文本往返、停止、失败、重连和拒绝路径；不改变创建、编排、重建、审批、原生历史同步和权限边界。

[单次只读交接验证](acceptance/1.0/CP10-2/handoff-tool.txt)：38/38 与 macOS 调试窗口通过。普通发送与工具授权分开，错模型、换代、取消和终答异常不重发或切换主 Agent。侧栏按同轮回执区分已授权与已核对；模拟服务不计入真实运行时。

02-C/D 单次工具交接：在有公开节选的普通 API 交接预览中，用户可选择先核对无参只读工具调用，再交付已确认的摘要和本次问题。最多两次请求，拒绝或中断不降级重发。不增加文件、审批、委派或远端持久会话权限。验收逐包检查同组往返、身份变化、越界、停止、回放与重复请求；替身和真实服务按 [0026](decisions/0026-1.0-harness-release-boundary.md) 分列。

同一条消息的启动和终态先于发送命令回执时，以已核实终态为准。验收覆盖已完成、中断、失败之后返回明确拒绝，以及未观察到终态的普通拒绝。按发送编号检查同组消息、接收方、草稿和命令数；不新增协议、权限、持久化、外部请求或重试。

发送与草稿（01-B、02-C/D）：发送前记录该窗口的编辑状态。创建或首发被拒、启动未知、异步失败、迟到成功与中断，只处理该次发送仍归属的草稿。用户编辑后主动清空也算编辑。验证每种时序的正文、接收方、组与命令数，保留未编辑时的正常回填。仅调整桌面状态，不新增持久化、权限、自动重试或跨组交接。

项目的新对话默认主 Agent：在设置 → 模型分配中独立选择 Codex 或已配置的文本连接及模型。仅预选新对话接收方；输入框显式选择、已写草稿、已有组和在途交接不能被设置改投。旧设置不继承 Plan/Exec，不新增工具、原生写入或跨项目授权。验收包括旧库重开、项目隔离、失效模型、加载与保存失败以及首轮真实命令归属（02-C/D）。

[主对话失败与回放](acceptance/1.0/CP10-2/native-turn-failure.txt)：主对话原生失败按八类已核实原因提示，重开只读历史时在活动中可查。未知类别保留通用提示，错误原文不入库。

[Corax 命令菜单](acceptance/1.0/CP10-2/command-menu.txt)的旧按钮已由输入 `/` 即时建议替代。按 [0159](decisions/0159-native-and-corax-command-menu.md) 验收 Codex `/goal` 草稿与 `/compact` 压缩入口、前缀过滤和 API 仅展示限制。查看实例、状态、总结、工作流保留未发正文。运行时可从菜单停止当前任务，遵守停止确认设置并等待终态。此项不含原生持续目标调度。

[等待交接时修改发送选项](acceptance/1.0/CP10-2/handoff-options.txt)：模型、推理档位、执行者勾选、项目编排策略或提供方改变后，旧预览不得发送。保留草稿与新选择，用户重提后重新确认；改回原值也不复用旧决定。

交接重试必须重新确认。即使摘要、公开历史游标和缺口标记均未变化，第二次失败、中断、明确拒绝或线程换代后，也不能用旧预览发送另一条消息。重复查询同一条已提交消息仍返回原回执。打开对话、核对同一绑定、其他组的活动不作新尝试。见[交接重试验收](acceptance/1.0/CP10-2/handoff-retry.txt)。

按第 2 节交付选项与命令路由。原生会话可直接使用支持的读写、命令、Skills、MCP、原生子 Agent 和审批。最小闭环包括获准修改已有文件、运行测试、拒绝另一次修改、查看真实 Diff，全程不生成 Corax 委派。在发送旁统一菜单切换 `A → B → A`，由模型和连接确定接收方。首次向 B 交接目标、约束、摘要及证据，回 A 从 Corax 历史补齐所需上下文；交接失败保留草稿和旧绑定，不静默降级。API 只具有经验证的工具能力，纯文本接口不标为原生执行器。

[主 Agent 交接未完成](acceptance/1.0/CP10-2/handoff-recipient.txt)时显示草稿当前接收方，可重新选择原目标。重选不代表授权，重新发送前须核对新预览。[迟到确认](acceptance/1.0/CP10-2/delivery-reconcile.txt)只可收回同一消息的自动回填，保留用户后续编辑。[此前源码冒烟](acceptance/1.0/CP10-1/temporary-transport.txt)在第一轮连接失败；[本次复验](acceptance/1.0/CP10-8/dispatch-conflict-build.txt)同一临时线程两轮均通过，持久恢复另验。

原生会话沿用受支持的本机权限和逐请求审批。审批卡按当前连接、会话、轮次、工作区和请求项核对原生允许的单次动作；Runner 不自动回答。文件或命令超出已验证范围时关闭允许动作，同号冲突撤销原卡且只发送一次错误；全局停止不能用未提供的取消决定代替原生中断，未知结果不重发。按 [0088](decisions/0088-native-approval-forwarding.md) 验证 Runner 的明确回执透传。Corax 派发的工作流仍须经过不可变修订审批。既有隔离绑定回归见[审批绑定复验](acceptance/1.0/CP10-2/approval-binding.txt)和[实际传输帧及回放](acceptance/1.0/CP10-2/approval-wire.txt)。[真实 F2 修改与测试、拒绝/取消/过期/重复](acceptance/1.0/CP10-2/02-macos.md)已在 macOS 隔离开发窗口验证。完整贯穿和发行门禁另验。

主动压缩只针对当前已激活、空闲且上一轮普通聊天成功的 Codex 主线程。仅接受单独的 `/compact`，不以此恢复历史、切换主 Agent、选模、发起编排或生成实现图。按[主动压缩决策](decisions/0025-workbench-boundaries.md#主动压缩的协议取证02-ad04-b)区分提交、压缩项与终态；旧读数失效与恢复见 [02-A/D、04-B 联合验证](acceptance/1.0/CP10-2/02-macos.md)。

02-E · [0142 原生 Agent 用户输入请求](decisions/0142-native-user-input-requests.md)：在固定支持的 Codex 0.177.4 Default turn 中，按 T3 的 runtime request 生命周期呈现输入区问题卡；每次显示一道题，单选自动推进且最后一题自动提交，Other/自由文本明确继续；Runner 把答案按 question ID 回送到同一原生请求。它和权限审批、Plan 与 Corax 编排修订审批分离；未知版本、Plan turn、重启后的失活请求不恢复、不重发。协议、回放、卡片、错配及送达失败验收见 [native-user-input.txt](acceptance/1.0/CP10-2/native-user-input.txt)。

**退出：** 单一 Agent 即可完成工作；至少两种运行时能在同组交接，原生指令和原生拒绝语义保留。

### CP10-3 · 可选编排与任务可靠性

[0115 同组干预和两版恢复](decisions/0115-retry-through-recovery.md)：仅离线 macOS 调试走查，在原双执行冷审、换模追问与备份场景内，加入审批范围内的单次 guard 重试及两次断线恢复。验收三个调用编号、两份独占创建、真实尝试号、图和交接、原生单次审批与隔离恢复。生产权限、真实请求和发行门禁不变。

2026-12-26 · [CP10-3 仓内复核索引](acceptance/1.0/README.md)：策略诊断 5/5、0044 委派模型身份隔离 20/20 通过。基础原生 app-server 默认模型两轮只读 smoke 通过；新临时线程显式选择矩阵模型 `sunhub/gpt-6.2-sol` / `low` 的固定只读轮次以 `httpConnectionFailed` 结束。旧输入实机失败原文未留档，无法重现。单格真实文件和独立 Codex 委派 smoke 仍分别保留失败现场；[证据](acceptance/1.0/CP10-3/real-single-dispatch.txt)未并入九格结果，根因未证实。

[0068 原连接回选与重新审阅](acceptance/1.0/CP10-3/return-executor.txt)：隔离 Runner 与两个受控同名模型连接核对实际去向。未提供来源、重新规划、模型下架和超出 16 版均拒绝。

03-A/B、06-A · [0068 手动交还执行者](decisions/0068-workflow-return-executor.md)：最后一个独立步骤改给主 Agent 后，可在同一规划内改回原模型并重新审阅。验证来源、目录与完整绑定，以及过期、缺失和跨规划拒绝；不推定旧记录、不增加授权、不中途改用默认模型。

03-A/B · [0063 本轮取消策略委派](decisions/0063-implicit-delegation-opt-out.md)：用户在策略提示末尾独立说明“这次自己做”或“不要委派”时，按普通消息交给所选主 Agent，不为这一轮生成提案。显式指令与点名沿用原入口。验证中英文草稿、未加载策略和同组下一轮策略恢复，见[窗口与 Runner 对照](acceptance/1.0/CP10-3/local-opt-out.txt)。

03-A [本地选模九格隔离验证 9/9](acceptance/1.0/CP10-3/local-selected-matrix.txt)。以隔离 Runner 和 SQLite、合成原生适配器验证普通轮和规划轮分别显式选两个非默认模型，后者决定提案作者及未另选的执行模型；比较同一组内主线程与独立执行线程、未审拒绝、文件回执、终图、回放和重复启动。所有原生历史接口禁止调用，只在登记测试目录使用固定样本。沿用 [0027](decisions/0027-corax-conversation-and-model-selection.md) 和旧样本的严格断言，不重发已停止的真实矩阵，不改变权限、产品策略或实机门禁结论。

按 [0044](decisions/0044-delegated-planner-model.md) 核验全部委派的修订：原生主模型变更或读数丢失时，审阅、调整、启动及接收结果均须复核；拒绝的换模不改变当前身份。检查真实派发和文件结果，保留项目范围、原生审批与旧记录。[真实只读委派和 workspace 历史恢复](acceptance/1.0/CP10-3/delegation-workspace-restore.txt)已通过 03-B / 06-C 子项，零文件，不能替代 0044 文件结果。

执行候选只取本次绑定轮次中可核对的终答；显式进度、部分回答或互相矛盾的回执均不能作为文件内容。主线程、独立执行和独立总结共用此边界。按 [03-B 终答核对条件](acceptance/1.0/CP10-3/03-macos.md) 验证失败时零写入、无额外派发和回放一致；不改变原生聊天、审批与重试策略。

[执行失败与回放](acceptance/1.0/CP10-3/execution-failure.txt)：仅当次已绑定的 Codex 候选明确失败时，从八类已知原因中选择。工作流和侧栏指向同一条回执，历史通用错误不追认；不触发额外重试，追问和报告不带诊断正文。

[大请求编排与故障取证](acceptance/1.0/CP10-3/planning-budget.txt)：Runner 按本轮路由给规划留出空间，示例与主 Agent 参与策略一致。自然语言、点名和显式入口用模拟端验证；超时分类只适用于新版探针，不能追认旧调用原因。

[受审新建实机九格](acceptance/1.0/CP10-3/create-matrix.txt)仍未整体通过。既往不同样本覆盖六个组合，建议 / 自主决定的修订不符，建议和自动的优先自行实现首轮未完成。已将固定模型与用户本轮选模分开核对：预检确认目标模型在目录中，matrix 在 `turn.send` 明确传入模型及目录默认 effort。2026-12-27 的 `suggest/adaptive` 独立复验按 `low` effort 完成三轮、`local_user` 审阅、受审新建和 68 条事件回放，是新增单格成功；它不撤销此前的 `httpConnectionFailed` 记录，也不与其他批次拼成完整九格通过。[真实只读委派与 workspace 恢复](acceptance/1.0/CP10-3/delegation-workspace-restore.txt)是独立通过的委派/备份子项，零文件，不计入本矩阵或 0044 真实文件结果。[零轮次预检](acceptance/1.0/CP10-3/create-preflight.txt)的载体默认模型仅供诊断。审批、生成候选和独占新建仍须在完整同批九格中分别核对。

[同一目标竞争](acceptance/1.0/CP10-3/dispatch-conflict.txt)：需要新建多个文件的步骤，在派发前和首次写入前均先核实所有目标。已知冲突不发送输入，迟到冲突不开始写入，工作流显示失败原因。实际创建仍逐文件独占，不承诺多文件原子回滚。

实现三种编排策略 × 三种主 Agent 执行策略。任务提议含目标、依赖、执行者、输入/范围与验收条件。建议卡可调整、确认、拒绝或交回主 Agent；不允许以换路径规避限制。Runner 校验依赖无环、权限、并发、成本上限（如可计量）和工作区冲突，记录审批、调度、取消、失败、重试及结果。外部进程丢失时核对实际副作用，不能确认则停止自动重试。主 Agent 收到执行证据并负责反馈，独立验收意见不自动改变实测结论。

[主线程只读工具实验](acceptance/1.0/CP10-3/analysis-tool.txt)已验证单步提案经审阅后由独立线程执行。固定工具回执只表示收到提案；用户停止后迟到的完成消息不能提交新修订。当前仅限隔离临时适配器。[独立分析后显式追问](acceptance/1.0/CP10-3/analysis-followup-recheck.txt)已在一次真实临时实验中完成三轮、同消息回执和 56 条事件回放；持久主线程注册、自动结果回送与其他工具操作仍须单独验证。

**退出：** 单一 Codex 的独立会话和跨实例委派均可用；未委派普通聊天没有额外编排调用；拒绝、重发、越权和异常恢复均无意外执行。

### CP10-4 · 实时上下文（Context Inspector）

[0117 逐包展示](decisions/0117-handoff-first-receipt.md)：区分只收到一份与完整两份；核对同轮归属、缺报、迟到、重复和旧历史，不推算费用。

0113 范围（04-A、05-A、06-C、07-A）：用 0112 已停机的隔离项目验证桌面回放。先核对原库和产物摘要，再将原事件经协议解码送入桌面现有投影，核对主轮、两个步骤、调用标识、三份独立用量、终图和实现图的文件证据。错配回执不得显示；重放不重复计量。只读、不加载凭据、不启动原库恢复、不执行源码、不补发请求；组件回放与真实窗口分别标明，不能抵扣完整 F3 或发行验收。

2026-12-26 · [04-A、05-A 前台合成流复验](acceptance/1.0/CP10-4/delegation-foreground.txt)本次复测 400/400 个样本通过，主实例、两个执行实例与状态各 100 个，最高 P95 为 42.244 ms。完整真实 F3 仍待验。

[0068 前台合成流 400/400](acceptance/1.0/CP10-4/workbench-observation.txt)：主实例与两个同模型执行实例各 100 次更新，最高 P95 41.15 ms。

[0067 补放中的实例和上下文](acceptance/1.0/CP10-4/replay-view.txt)：正文与侧栏依据同一补齐状态显示实例；旧占用和提醒不冒充当前读数。

04-C 补验：同名不同目录隔离项目使用不同来源标记，核对实际装配、旧轮回放、撤销记忆后重开与本地续聊。只用隔离数据和受控原生替身；回看零派发，不将历史记录当作当前可注入记忆，不增加对外发送范围。[同名项目 18 项联合验证](acceptance/1.0/CP10-4/local-sources.txt)通过，原生端为替身。

按 [0050](decisions/0050-context-reading-basis.md) 区分实测零、缺报、无上限和矛盾上限，展示装配估算依据与压缩时间。仅在可确认仍在运行或停止中时提示等待。[双语窗口与隔离回放](acceptance/1.0/CP10-4/context-reading-basis.txt)通过；补齐提示修正后前台计时因失焦、隐藏 blocked。

按 [0048](decisions/0048-observation-freshness.md) 保留活动观测位置，在事件补齐完成前隐藏尚不能核实的活动占比和提醒。核对容量、回放、废弃选择与双语实时读数，不增加模型调用、权限或存储。[开发验证](acceptance/1.0/CP10-4/observation-freshness.txt)通过 520 个短子线程、在线补齐及双语桌面检查；本版前台合成流 400/400，最高 P95 43.42 ms。

2026-12-25 · [前台合成流](acceptance/1.0/CP10-4/monitor-foreground.txt)同轮 400/400，四组 P95 最高 42.56 ms。真实 F3 待验。

按 [0031](decisions/0031-api-response-observation.md) 补齐 API 对话的服务响应回执。请求模型与服务返回模型分开，每次响应的输入、输出和总 token 数单独展示并持久化，不据此推断线程累计、上下文窗口或费用。缺失值保留不可用，输入估算单独说明来源。

[API 回执开发验证](acceptance/1.0/CP10-4/api-response.txt)已覆盖单包和两包、缺失与非法元数据、持久化回放、取消及连接和绑定变化，macOS 双语三种宽度的逐包展示通过。服务端与窗口数据为替身，不提升前台 P95 或真实服务门禁。

04-A、05-A：前台采样失败时要能区分失焦、不可见、节点已替换、遮挡和数值不再匹配。只补充隔离调试窗口的失败诊断，不改变绘制核对、样本数量、时延上限、产品焦点行为或模型权限。

[当前源码前台合成流复验](acceptance/1.0/CP10-4/workflow-api-foreground.txt)已取得同轮 400 项，main、alpha、beta 与 status 各 100 项，P95 分别为 41.911、40.948、40.714、41.094 ms。首次未取得完整样本，诊断复测只附加原始日志，未改源码和门槛。真实多运行时及完整 F3 仍待验。

长任务中，用量去重与压缩项去重按当前运行实例保留。超过 512 轮历史后仍应丢弃活动实例的旧读数和已见压缩项，回放与实时显示相同。仅调整 Runner 内存保留，不扩大原生观测或持久化范围。见 [04-B/05-C 复验条件](acceptance/1.0/CP10-4/04-macos.md)。

[跨会话记忆装配](acceptance/1.0/CP10-4/memory-assembly.txt)：项目规则读取完成后，按当时的有效记录装配。预算不足只发送完整记录，区分部分装入与完全省略；历史回看保留当时的来源和裁剪状态。六项隔离复现修复通过，真实模型结果另验。

[原生工具与委派输入](acceptance/1.0/CP10-5/attempt-detail.txt)按所选主轮或实际尝试核对。两次读取同名文件不合并版本；没有派发、旧记录缺清单、明确零输入分别说明。原生工具超出轮次或被裁剪时不能借用其他轮次的回执。macOS 合成流已取得 400 个前台样本，真实多运行时仍待验证。

每个运行实例独立展示上下文窗口、已用/剩余、用量来源和更新时间、压缩与裁剪、项目规则、对话摘要、读取文件、工具结果、Skills、MCP、Memory 与交接来源。区分本轮输入、累计计费量与当前窗口占用；上限未知不画百分比。每项标注原生实测、Corax 已记录、估算或不可用。已读取不意味着仍驻留；压缩后不沿用无效旧值。历史回看只取当时快照，不重新载入当前文件。缺少原生数据时明确可见范围，不采集私有推理内容。

**退出：** 用户能在执行过程中切换实例核对各自上下文；估算有依据，断线与压缩后能识别陈旧数据。

### CP10-5 · 右侧 Agent 运行面板（Agent Monitor）

原生 child 的来源和公开进度/结果只接受 [0146](decisions/0146-native-chat-flow-and-transcript-pages.md) 所定义的类型化事件；未知来源或未报告字段不从回复文字推断。其生命周期、重放和隔离验收见 [五点对话流与正文分页](acceptance/1.0/CP10-1/chat-flow-five-points.txt)。

0113 窗口补验：同组两次受控运行复用模型、步骤名和尝试号，两个连接前缀相同、调用编号尾部相同。以不同用量、返回模型和调用编号核对 A → B → A；旧版错配身份对照继续保留。中英文三宽只用本地夹具，不增加模型请求、权限或持久化，不代替真实 API 的窗口操作。

[0073 本地校验计时](acceptance/1.0/CP10-5/attempt-clock.txt)：等待依赖期间不累计执行耗时。[0073 原生报告按轮定位](acceptance/1.0/CP10-7/native-turn-record.txt)：从旧版报告打开对应主实例，返回后保留版本、展开状态和按钮焦点。

[0072 从工作流和实现图定位实例](acceptance/1.0/CP10-5/instance-focus.txt)：长列表中直接显示目标详情并聚焦。手动返回列表后，更新与普通切页不抢焦点。中英文受控窗口通过。

[0070 重选临时显示的父实例](acceptance/1.0/CP10-5/reselect-parent.txt)：同线程两个子轮，重选已结束的父轮仍显示对应详情。定位到根轮后按原过滤规则收起。

[0069 第六条对话换模续聊](acceptance/1.0/CP10-1/six-project-conversations.txt)：跨项目返回后核对同名子实例的父轮、读数及侧栏过滤。六个观测事件只在 A，B 无子实例。

[0068 前台合成流 400/400](acceptance/1.0/CP10-4/workbench-observation.txt)：100 次状态变化 P95 41.22 ms，前台焦点、可见性和顺序有效。未计作完整 F3。

[0067 断线时的正文与侧栏](acceptance/1.0/CP10-4/replay-view.txt)：逐实例区分未确认与已结束；活动和证据面板同步展示未完成工具的待确认状态。

[0062 干预即选中](decisions/0062-monitor-intervention-selection.md)：对默认展示的尝试操作后，断线、重放和重试不把详情自动移到兄弟实例或新尝试。[双语操作及独立窗口](acceptance/1.0/CP10-5/intervention-window.txt)核对了从选模、审批到同模型并发和唯一重试的终图与总结；真实 Runner，原生端使用替身。

05-C 补验：[0038](decisions/0038-local-projects-window.md) 的 A → B → A 三代真实 Runner 中，在 A 的第三、四轮分别注入同名子线程、不同子轮和用量，并夹入旧根迟到通知。核对切换前、B、A 原库恢复、重选模型续聊后的实际侧栏、父轮定位、已结束过滤、事件和 SQLite；不启动新工具、不改变审批、存储、超时或进程权限。此项是单窗口切换进程，不代表桌面完整退出或真实子模型调用。[两次窗口走查及双库核对](acceptance/1.0/CP10-5/project-monitor.txt)通过。

按 [0047](decisions/0047-child-turn-lineage.md) 核对原生子任务的父线程、直接父轮与通知给出的根轮。旧轮首次通知、委派重试及延迟结束不能污染当前实例；不扩大控制或原生历史访问能力。[复验](acceptance/1.0/CP10-5/child-lineage.txt)定向 28/28，含错误根轮的前台合成流 400/400，最高 P95 42.79 ms。未携带根轮编号的迟到首报仍需另验。

2026-12-25 · [观测范围与重开复验](acceptance/1.0/CP10-5/monitor-reload.txt)通过双语切组、重挂载和隔离 Runner 两次重开，未覆盖真实应用进程重启后的新一轮归属。

05-C · 在实例列表说明观测范围。没有子任务记录时不推断适配器能力或任务数量。用双语窗口核对相同轮次号跨组切换、已结束项筛选、失联和重挂载后回放，选中行与详情必须一致；沿用现有持久事件和偏好，不添加控制权限，不用组件重挂载替代进程重启验收。

05-C 补验：在独立临时项目中记录父轮及其子轮的观测，重开同一 SQLite 并重复恢复，核对旧事件、唯一中断及迟到观测，不把合成通知算作真实原生子任务。

按 [0045](decisions/0045-unbound-conversation-event-boundary.md) 复核未绑定对话的事件归属：空状态只接受 `session.started` 创建回执，其他 session 的消息、实例和工作流事件不得抢先绑定。

[05-B、07-B/C 从实例定位文件节点](acceptance/1.0/CP10-5/instance-diagram.txt)：从执行者或独立校验器的文件回执打开对应实现图，定位该文件首个静态节点，沿用现有源码与 Diff 核验。只读历史也可定位。按运行、尝试、回执和文件摘要核实，不能因同名、重试或新图到达而指向别的运行。无匹配时保留原记录；不自动读文件、生成图、发指令或扩大权限。

05-B · [0119 独立只读执行者追加澄清](decisions/0119-readonly-worker-steering.md)：一次尝试最多一次，只向核实的当前轮次发送。留存受理状态，恢复时不重发。按决策核验错目标、并发、停止重试、回放和主 Agent 反馈。

[单步干预回执](acceptance/1.0/CP10-5/attempt-feedback.txt)：单步停止和重试共享同一次尝试的请求状态。关掉侧栏或断线后，不重复提交已受理或结果未知的请求；明确拒绝后只能从当前尝试重新操作，兄弟实例独立。

[整次运行停止](acceptance/1.0/CP10-5/run-stop.txt)：主停止与 /corax stop 共享请求状态。明确拒绝才允许重新确认，回执丢失保留待核实提示。等待整次运行终态时禁止重复停止和单步重试；运行与备份以真实事件为准。

[单次尝试详情](acceptance/1.0/CP10-5/attempt-detail.txt)：仅成功步骤展示公开输出；运行面板、上下文和审阅卡区分错误、请求与实际结果。请求后才收到执行实例绑定时分别列出两条记录号，保留请求状态，不重复开放操作。

子任务溯源：[父轮定位与裁剪复验](acceptance/1.0/CP10-5/parent-instance.txt)。在实例和上下文中可沿首次记录核实的父轮次回看。祖先记录被裁剪时，仅缺少直接父轮的节点单列，保留仍有证据的下级关系。核对同线程前后两轮、同模型兄弟、父轮已结束或被过滤、缺失和冲突、离线回放；仅切换选择，不追加权限、模型调用、持久化或任务操作。

在任务登记时显示等待项，拿到真实运行绑定再标为已启动。展示主 Agent、Corax 委派实例、原生协议可观测的子 Agent 和 API 调用实例。按父子关系和实际身份去重；未知父项单列，不根据助手文字生成节点。卡片包括任务、来源、模型、状态、当前活动、耗时、上下文占用和可用的费用。详情可看任务输入、公开输出、工具、文件与 Diff；支持时可追加指令、定向停止和显式重试。干预进入历史并反馈主 Agent；不支持的操作说明原因。终态可折叠，重开不复活任务。

桌面投影保留至多 256 个实例；达到上限提示范围，优先移除已结束项。长期运行的根与等待步骤仍须收到对应的用量和终态，实时投影与回放一致。见[长任务检查](acceptance/1.0/CP10-5/instance-capacity.txt)。

编排实例与工作流共用已批准修订和连续的步骤日志。停止与重试只指向当前可核实的运行和尝试；错号、缺序、越范围或过期的回执保留供核对，不得转移控制或补成成功。见[运行归属复验](acceptance/1.0/CP10-5/run-ownership.txt)。

在同一窗口切换对话时，分别保留明确选择的实例。工作流定位后往返上下文仍指向同一尝试。见[同窗选择与定位](acceptance/1.0/CP10-5/monitor-selection.txt)。

已在真实临时 Codex 上验证两个同模型任务并行时，只中断指定尝试，确认退出后在新线程重试。备份恢复后，旧尝试和新尝试仍可分别定位。见[原生中断与实例恢复](acceptance/1.0/CP10-5/delegation-restore.txt)。[0102 真实窗口干预](acceptance/1.0/CP10-5/desktop-delegation.txt)已核对只读定向重试、实例身份和用量；该批次未开放追加。[0119](acceptance/1.0/CP10-5/worker-steering.txt) 已核验独立只读 Codex 单次追加；原生嵌套与完整 F3 另验。

**退出：** 同模型多实例、嵌套子任务、等待、失败、取消和重启均可逐个追溯，指令只影响目标实例。

### CP10-6 · 编排前、执行中、结束后的工作流

[0073 本地校验计时](acceptance/1.0/CP10-5/attempt-clock.txt)：固定事件回放中，前置步骤和重试占 60 秒，本地校验执行 1 秒。直播与回放保留同一首次事件号。

[0072 从工作流和实现图定位实例](acceptance/1.0/CP10-5/instance-focus.txt)：同模型列表按执行尝试定位。[0072 支付回调原库重开与备份恢复](acceptance/1.0/CP10-7/payment-original-restart.txt)：三次桌面启动，后两次只读核对原组事件，未重新执行。

[0068 节点回选与失效只读](acceptance/1.0/CP10-6/return-executor-window.txt)：原模型仅出现在对应步骤的编辑菜单，失效后仍可查阅原图。

[0067 改派和工作流切页](acceptance/1.0/CP10-6/workflow-position.txt)：默认跟随新修订，手选旧版则核对编号及摘要；新依赖与待审状态在图和审阅卡中一致。

06-C、07-B 按 [0059](decisions/0059-workflow-binding-identity.md) 统一重试和不同步骤的调用归属：同一运行重复绑定相同原生线程与轮次或同一 API 调用时，恢复不得生成有效终图，导出拒绝，桌面不展示可核验的尝试。不同身份、不同运行和旧版无绑定日志按原合同核对。不改审批、调度或存储格式。[两项反例与 40 项联合复验](acceptance/1.0/CP10-6/workflow-binding.txt)已归档。

[追问中的步骤与操作编号](acceptance/1.0/CP10-6/followup-provenance.txt)：批准清单与终图顺序不同时同时列出两个序号。整组中断不把最后一次绑定写成步骤终态。产物动作列出对应尝试，缺少匹配不提供回填。已核对两步运行的批准、实际文件、导出和只读备份中的双语草稿，原生端为替身。

[文件操作记录](acceptance/1.0/CP10-6/file-receipts.txt)：计划标注提供内容的执行者和 Corax 新建边界。终图区分新建、独立校验、写入未确认；工作流中从同一文件的不同操作回到对应尝试。仅有写入意图时标明预期摘要，不能推断文件已存在。

[未派发与未绑定](acceptance/1.0/CP10-5/attempt-detail.txt)：终图的单次失败、取消或中断步骤在追问中保留可核实的派发、绑定编号。只依据日志，不因侧栏实例已被移除就认定未派发；不附带文件名、线程号或错误原文。

[并发验收](acceptance/1.0/CP10-6/workflow-overlap.txt)：同一 Runner 的 A 组保持两个已批准的只读执行实例，B 组在此期间完成普通原生轮次。A 组内额外发送仍拒绝。按真实事件顺序检查两组的实例、工具、干预、终图及备份重开；不开放忙碌时切组，不用多组并发替代完整 F2 单窗走查。

| 时间     | 展示与操作                                                       | 唯一可依赖的依据                                                          |
| -------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 编排前   | 任务依赖、并行分支、分工、预计文件和验收条件；可改节点后重新审阅 | 保存的工作流修订。尚未执行的内容必须标为预计。                            |
| 执行中   | 运行、等待、审批、停止、重试、失败、跳过；点击节点定位侧栏和证据 | Runner 已落库的事件与对应修订。无计划的原生工作仅展示已知活动及明确关系。 |
| 执行结束 | 固定最终图，比较原计划与实际分工、增删步骤、耗时、文件和未完成项 | 终态事件、文件/命令/测试证据和已版本化快照。缺序或范围冲突标为不完整。    |

**退出：** 重启、分页和备份恢复后图与原记录一致；节点状态不用模型猜测。原生任务无编排也可追溯。

比较上次运行时，只展示与本次启动前最后一份同组终图相符的已保存差异。前图或日志被裁剪、身份冲突、差异内容不符时提示比较不可核实，保留独立成立的当前终图及意见。不重写历史，不从当前源码或模型回答推导旧结果。

[按终态记录追问](acceptance/1.0/CP10-6/workflow-followup.txt)：在工作流面板选择已核实的运行，预览步骤、干预、重试及产物动作，填入本组空草稿。由用户编辑、选择主 Agent 并发送；不自动请求执行或回传文件内容。按[同窗发送和切组恢复](acceptance/1.0/CP10-6/followup-window-recheck.txt)核验消息编号、原线程、草稿隔离及终图一致性。

有干预或重试的步骤按尝试列出已发生的派发、绑定、请求、重试和结果。没有新派发时，只记录已知事实。已用[真实临时线程五轮追问](acceptance/1.0/CP10-6/retry-followup.txt)核对原主 Agent 收到的记录和返回的证据号；[重试追问包](acceptance/1.0/CP10-8/retry-followup-build.txt)单独验证构建与生命周期。

[未确认的执行结果](acceptance/1.0/CP10-6/unconfirmed-executor.txt)在侧栏、工作流和追问中显示为未知；保留编排失败、依赖阻断及证据号。该记录含合成流前台 400 项复验。[对应开发包](acceptance/1.0/CP10-8/unconfirmed-executor-build.txt)已完成 macOS 临时签名和四次启动检查。

### CP10-7 · 总结、实现图与用户核验

[0118 同组支付并发对照与测试顺序](decisions/0118-payment-race-and-test-order.md)：核对两份产物在相同支付流程中的入账、通知和失败入队；实现图标注测试结束后记录的文件变更，核对两版导出和备份。外部独立用例不冒充原生测试回执。

[0099 指定原生轮次](decisions/0099-native-report-basis.md)：在多轮追问后仍能给早期实现生成报告。按起止回执核对该轮变更和测试，区分生成时的源码。重复请求可定位原版。[跨页重开与双语、支付窗口](acceptance/1.0/CP10-7/native-report-basis.txt)通过；使用隔离夹具和原生替身。

[0073 原生报告按轮定位](acceptance/1.0/CP10-7/native-turn-record.txt)：工具明细已移出列表或该轮未调用工具时，仍可核对该版的请求模型、起止事件和独立测试回执。主实例缺失或归属冲突时不提供跳转。

[0072 支付回调原库重开与备份恢复](acceptance/1.0/CP10-7/payment-original-restart.txt)：两版各自保留测试回执和意见。原库重开核对八份报告及八份回执，隔离恢复后原库摘要不变。独立 Git 夹具另验源码仍在和旧版过期。

[0070 同终点分支与箭头](acceptance/1.0/CP10-7/joined-branches.txt)：保留两条分支，桌面实际文字边界互不相交，SVG 端点和 Mermaid 关系核对通过。未代替人工审图。

07-A/B · 隔离 F2 复核：两版分别核对每一项本机 Node 测试结果和 V1 重复回调失败原因。通知失败在单独固定 V2 夹具中实跑，命令回执与失败分支图关联，不能把该夹具结果记为用户项目源码覆盖；不改变验收项目代码、图或执行权限。见[F2 两版逐例核验](acceptance/1.0/CP10-7/payment-case-results.txt)和[通知失败报告关联](acceptance/1.0/CP10-7/notification-failure-report.txt)。

[0067 生成期间手动切版](acceptance/1.0/CP10-7/generation-selection.txt)：同组成功且没有新选择才自动切到最新，回执迟到不撤销手选的快照与节点。

[0061 相邻版本分析范围](decisions/0061-diagram-comparison-coverage.md)：缺少文件记录或无法核实解析结果时明确说明，不误报节点增删；有共同证据的文件继续比较。[相邻版本、窗口及支付回放](acceptance/1.0/CP10-7/comparison-coverage.txt)通过，保留人工核验门禁。

[0145 聊天中的 Mermaid 图表渲染](decisions/0145-chat-mermaid-rendering.md)：助手消息的显式 Mermaid 围栏在本地按需渲染。源码与 SVG 有界，严格模式禁用 HTML、脚本、外链和点击行为；流式消息暂时显示源码，渲染失败继续保留源码。验收覆盖 Mermaid 13.0.0 常见图类型、消息权限边界、失败回退和真实浏览器渲染。

[0147 聊天 Mermaid 图表的内联展示与操作](decisions/0147-chat-mermaid-presentation.md)：图表按正文宽度居中、不再嵌套纵向滚动，提供单图源码切换、源码复制和只读放大预览。继续沿用 0145 的本地安全渲染与源码回退。

2026-12-25 · [导出异常与文本替代复验](acceptance/1.0/CP10-7/export-recovery.txt)通过 20 项定向测试、双语图表窗口、两版支付夹具和备份重开。独立人工核图另验。

2026-12-27 · [导出失败后的备份恢复与重试](acceptance/1.0/CP10-7/export-retry-after-restore.txt)：同一图的失败回执后，隔离恢复两次并逐次完成四种导出，核对文件、用户资产回执、摘要、脱敏及事件不变；Runner 专项 29/29。仅补强本地导出恢复证据，不代表完整 CP10-7 或双平台门禁通过。

07-E · [导出失败与文本替代](decisions/0046-diagram-export-recovery.md)：渲染或写入失败时，在原版本下显示可核对的脱敏节点、分支或时序关系。按原会话、版本、视图和格式隔离；切换语言、筛选或手动重试后仍能核对。验证失败回执、文件归属和源码重验；不自动重试、不新建文本资产、不引入任意文本或额外模型请求。

07-C · 放大实现图期间，背景版本选择器不得抢走焦点。保持 Base UI 弹窗、输入法选词和快捷键约束，关闭或卸载后还原背景交互。验收包括主动抢焦点、组合键、Esc 回焦及原版本保持，不改其他弹窗的打开或提交行为。

07-B/C · [从文件回执打开实现图](acceptance/1.0/CP10-5/instance-diagram.txt)：双语窗口核对版本、节点、焦点和断线只读定位。隔离 Runner 两文件、四条回执、相邻快照与过期读取另验通过，浏览未新增事件。完整支付回调场景与独立人工核图另验。

07-D · [总结超时与三种策略](acceptance/1.0/CP10-7/reporter-deadline.txt)：总结模型或目录不响应时，45 秒到期或正常关闭即结束本地等待，保留原工作流与实现图。联合 88/88，覆盖迟到的成功与失败、两次重开、在途上限，以及校验、新建和中断时的调用次数。仅用隔离夹具验证，不推断远端已停止或未计费，不改权限、协议或重试策略。

[异步判重与批量通知](acceptance/1.0/CP10-7/async-guards.txt)：工作流、总结与实现图联合 98/98。异步判重可短路和早退，批量通知按求值顺序标注，保留 8 条可能的异常出口。支付回调调试窗口 V1 复现重复入账，V2 三项通过；八份导出与备份重开通过。新增语法样例和窗口夹具分开验证；原生端为替身，人工核图待验。

固定支付回调覆盖异步幂等判断和批量通知：核对短路、早退、数组与对象求值顺序、异常出口、源码行及两种视图的脱敏导出。只遍历已授权的 JS / TS 语法；不运行被分析代码，不推断并行完成顺序、方法体执行或测试覆盖。不能确定的分支保留缺口。

[总结中断和回执缺口](acceptance/1.0/CP10-7/assessment-close.txt)：正常关闭后保存未取得意见的结果；异常退出只有缺口时不推断是否调用或计费。核对两次重开无重复请求、本地报告与终图不变，手动策略不接受自动模型意见。

07-B/D · [0087 测试回执边界](acceptance/1.0/CP10-7/test-receipt-boundaries.txt)以独立轮次验证 32、33 条和两种矛盾退出码。空退出码、负数、截断和未结束均标明证据缺口。跨页配对、拒绝、冷重开、自动与手动重算通过。完整实机矩阵和人工核图仍待验。

[导出对照](acceptance/1.0/CP10-7/payment-exports.txt)：在 F2 两版窗口中逐项核实时序参与者、调用与返回方向、业务流程节点及分支，按每次界面选择核对实际落盘格式和视图。对照使用预写答案，文件保留脱敏编号，不导出用户符号或绝对路径。

Reporter 是只读职责，默认跟随主 Agent，可独立指定；强制隔离写入、再委派及原生审批。支持手动、编排结束自动、所有代码变更结束自动，原生任务可手动触发。纯事件工作流不消耗总结模型调用。失败或中断仍可生成部分报告，标清缺口；重启不重复计费。

1. 固定本次工作区版本、未提交差异摘要和测试结果，按允许范围读取最终源码。总结目标、实际修改、失败与重试、计划差异、已验证/未验证、遗留项。未经允许不把源码发送给其他服务。
2. 可选 **UML 时序图**（参与者、调用方向、返回、异步、异常分支）或 **业务流程图**（条件、状态、失败和终止）；支持自动选择和手动切换。计划阶段可展示标明“预期”的设计，结束后基于实际代码重新生成，不能把任务依赖图改名交付。
3. 每个关键节点和边关联版本、相对路径、符号、行号、Diff、关联任务和可用的测试/事件。分别标注运行证据、静态代码证据、模型推断；缺失、陈旧和冲突可见。用户能点开来源、对照版本、记录认可或指出遗漏，在原对话要求修订。认可图表不授予执行权。
4. 图支持放大、缩放、平移、搜索定位、文本替代、脱敏 Mermaid / SVG 导出。只渲染有界且校验过的数据，禁脚本、外链加载和任意文件跳转；语法错误或模型不可用时保留已核实的活动、文件和测试清单。固定导出的[外部离线重开验证](acceptance/1.0/CP10-7/mermaid-offline.txt)与双端人工审图分别计证。

开发范围：当前受限 JS / TS 静态流程图覆盖简单变量、成员、调用及直接否定组成的布尔短路，区分继续求值和跳到分支出口。提供文本出口和版本差异，不尝试求值任意表达式，不把顺序图当作真实调用轨迹；无法表达的条件和嵌套函数体显示分析缺口。关联工作流需核对批准修订、实际事件与终态快照，冲突时保留静态快照、标明运行证据不完整。参见 [0025](decisions/0025-workbench-boundaries.md)。

[0053](decisions/0053-report-followup-and-receipts.md)：修订只填原组空草稿，未派发和缺失重试数据分别说明，不自动发送。[0054](decisions/0054-finally-paths.md)：单层 `finally` 的提前返回、异常和正常出口进入静态分析；不展开跨层清理控制流，不推断实际执行。

[从实例与上下文返回原图](acceptance/1.0/CP10-7/diagram-return.txt)：同一窗口保留本次跳转前的版本、视图和选中节点；从运行记录打开时返回原尝试。快照更换、切组或关闭后失效。

[从实现图定位实例](acceptance/1.0/CP10-7/artifact-attempts.txt)：按文件回执分别定位实际创建和独立校验的尝试，运行记录保留早期尝试。无绑定时说明缺口。已验证双语调试窗口和合成事件，真实 F2 另验。

当前[源码行对照](acceptance/1.0/CP10-7/source-diff.txt)只取本进程内同组相邻两版已核验的根文件。过期、超限或重启后保留节点比较，不从当前磁盘推测旧源码。Git 基线、实际写入者与真实执行覆盖仍需独立证据。

[键盘定位与平移](acceptance/1.0/CP10-7/diagram-navigation.txt)支持只浏览结果、显式选中节点和跨视图保持定位；[键盘定位开发包](acceptance/1.0/CP10-8/diagram-navigation-build.txt)已做 macOS 临时签名与生命周期复验。[同包真实临时 Codex 五轮](acceptance/1.0/CP10-8/diagram-navigation-runtime.txt)通过受批新建、摘要校验和重启回放；持久原生冷续仍需专用账户验证。

[多文件 F2 桌面验收](acceptance/1.0/CP10-7/payment-window.txt)覆盖原组反馈、显式发送、版本对比、八份导出和设置页备份后的隔离重开。第二个进程回放全部 19 条事件且没有新增。原生端为替身，完整实机走查另验。

顶层变量绑定的函数、箭头表达式和局部初始化进入静态图。对照[多文件支付回调的两版预期](acceptance/1.0/CP10-7/payment-paths.txt)核对每个入口、返回、异常、局部路径与导出；不推断跨文件调用。独立人工审图另验。

[总结首屏](acceptance/1.0/CP10-7/summary-outcome.txt)对已核实的工作流分别展示运行失败和结果未知的步骤。见[组内同步与总结开发包](acceptance/1.0/CP10-8/current-history-build.txt)。

**退出：** 用户可从图定位真实代码并辨认一处计划未落实的分支。缺失测试不得标成通过，失败的总结不覆盖真实终态。

### CP10-8 · 迁移、平台与发行

2026-12-26 · [0072、0073 开发包 1045 项](acceptance/1.0/CP10-8/payment-restart-build.txt)：macOS 受控窗口通过[0072 原库重开与备份恢复](acceptance/1.0/CP10-7/payment-original-restart.txt)、[0072 长列表实例定位](acceptance/1.0/CP10-5/instance-focus.txt)与[0073 原生报告按轮定位](acceptance/1.0/CP10-7/native-turn-record.txt)。临时签名包两项目四次启动，零业务轮。真实只读双轮沿用 0071 源码结果，未正式发行。

2026-12-26 · [0071 开发包 1044 项](acceptance/1.0/CP10-8/model-identity-build.txt)：macOS 调试窗口通过五轮换模往返与同名连接核对（受控数据）。源码真实 Codex 临时只读双轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0070 开发包 1043 项](acceptance/1.0/CP10-8/visible-status-build.txt)：macOS arm64 受控窗口、六份既有 SVG 离线渲染、源码真实 Codex 临时只读双轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0069 第六条对话换模续聊](acceptance/1.0/CP10-1/six-project-conversations.txt)和[F2 两版逐例核验](acceptance/1.0/CP10-7/payment-case-results.txt)通过，定向 13/13，全仓 1042/1042。macOS 调试窗口使用原生替身；本次只改探针、测试和文档，未重新打包。

2026-12-26 · [0068 工作流开发包 1042 项](acceptance/1.0/CP10-8/return-executor-build.txt)：macOS arm64 调试窗口复验改派与前台合成流（400/400，最高 P95 41.22 ms）。源码真实 Codex 临时只读双轮通过，临时签名包两项目四次启动、零业务轮。未正式发行。

2026-12-26 · [0067 工作台开发包 1033 项](acceptance/1.0/CP10-8/view-continuity-build.txt)：macOS 隔离窗口通过历史筛选、补放状态、工作流改派和实现图切版。源码真实只读双轮，临时签名包零业务轮，前台计时与正式发行待验。

2026-12-26 · [0066 开发包 1033 项](acceptance/1.0/CP10-8/restart-model-build.txt)，源码只读双轮与包内零业务轮生命周期分列，非发行候选。

2026-12-26 · [0065 活动轮恢复验收](acceptance/1.0/CP10-1/active-local-restart.txt)全仓 1030/1030。只增加离线测试，不计真实活动轮崩溃、包内业务或发行通过。

2026-12-26 · [0064 开发包 1027 项](acceptance/1.0/CP10-8/routing-replay-build.txt)；[0063 开发包 1025 项](acceptance/1.0/CP10-8/opt-out-build.txt)。按 [0064](decisions/0064-routing-and-replay-evidence.md) 核对[选模错误与引用判定](acceptance/1.0/CP10-2/selection-policy.txt)、[两次重连及漏收补放](acceptance/1.0/CP10-5/intervention-replay.txt)。真实 Codex 只读双轮及包内零业务轮启动通过，锁屏未采样前台 P95。

2026-12-26 · [0060～0062 开发包](acceptance/1.0/CP10-8/intervention-build.txt)：1023/1023、离线 Rust、真实 Codex 临时双轮、macOS 临时签名和两个项目四次零业务轮启动通过。未冻结，跨平台实测及发行门禁仍分列。

2026-12-26 · [历史分页、侧栏恢复与工作流重试开发包](acceptance/1.0/CP10-8/project-monitor-build.txt)：1009/1009、离线 Rust、真实临时双轮、固定支付样例两版和备份回放、macOS 临时签名与包内两项目四次启动通过。前台计时、真实新建九格与双平台发行门禁未验齐。

2026-12-26 · [选模恢复与审批开发包](acceptance/1.0/CP10-8/follow-approval-build.txt)：全仓 988/988、临时签名及两项目四次无业务轮启动通过。[前台环境及失败](acceptance/1.0/CP10-8/covered-window.txt)另列，08-A/B 未整体通过。

2026-12-26 · [0050 实例用量开发包](acceptance/1.0/CP10-8/context-reading-build.txt)：984/984、离线 Rust、真实 Codex 源码双轮、macOS 临时签名和两项目四次无业务轮启动通过。前台计时、真实完整矩阵与双平台发行门禁未通过。

2026-12-25 · [0047 子轮归属开发包](acceptance/1.0/CP10-8/child-lineage-build.txt)：全仓 970/970、Rust、macOS 临时签名与两项目四次无业务轮启动通过。08-A 未整体通过。

2026-12-25 · [侧栏与导出恢复开发包](acceptance/1.0/CP10-8/export-recovery-build.txt)：全仓 967/967、Rust、真实 Codex 标准双轮、macOS 临时签名和包内两项目四次无业务轮启动通过。08-A 未整体通过。

2026-12-25 · [0045 未绑定事件边界开发包](acceptance/1.0/CP10-8/unbound-event-build.txt)：958/958、离线 Rust、macOS 临时签名和包内零模型生命周期通过；真实运行时矩阵、Windows 和正式发行仍待验。

2026-12-25 · [0044 全部委派模型复核开发包](acceptance/1.0/CP10-8/delegated-planner-build.txt)：957/957、离线 Rust、macOS 临时签名和包内零模型生命周期通过。真实多运行时、权限、Windows、正式签名及既有实机失败仍保留，08-A 未通过。

2026-12-25 · [0042 / 0043 选模与交接开发包](acceptance/1.0/CP10-8/local-model-build.txt)：943/943、离线 Rust、临时签名、两项目四次无模型启动通过。真实场景缺口保留，08-A 未通过。

2026-12-25 · [0041 未确认启动开发包](acceptance/1.0/CP10-8/local-unconfirmed-build.txt)：全仓 940/940、离线 Rust、macOS 临时签名及两项目四次无模型启动通过。两项真实失败仍保留，08-A 未通过。

2026-12-25 · [0039 在线编排续聊开发包](acceptance/1.0/CP10-8/live-workflow-build.txt)：全仓 933/933、离线 Rust、macOS 临时签名与两个项目四次启动通过，保留两个未知项。后续 0040 仅更新脚本和测试，全仓 937/937，真实编排冷续未通过。非冻结候选，08-A 未通过。

2026-12-25 · [本地退出、五条上限与旧组定位开发验证](acceptance/1.0/CP10-8/local-close-build.txt)。全仓 913/913、Rust 3/3、双语三宽窗口、macOS 临时签名和包内四次无模型启动通过。质量检查与打包之间有并行界面变更，未冻结候选；此前标准 Codex 冒烟失败仍保留，08-A 未通过。

2026-12-25 · [真实模型本地冷续与开发包](acceptance/1.0/CP10-8/local-cold-model-build.txt)通过全仓 891/891、离线 Rust、macOS 临时签名、双语三宽窗口和两项目四次无模型启动。一次源码三进程本地冷续真实召回通过，独立标准 Codex 冒烟首轮 httpConnectionFailed，未重发。完整门禁未齐，08-A 未通过，版本仍为 0.9.0，目标保持 active。

2026-12-25 · [编排续聊与 API 回执开发包](acceptance/1.0/CP10-8/workflow-api-build.txt)通过最终全仓 883/883、离线 Rust、macOS 临时签名及两项目四次无模型启动。双语三宽窗口通过，首次夹具失败和两项 Runner 超时及复验结果保留。真实模型、第二工具运行时、完整贯穿走查和双平台正式发行仍待验，08-A 未通过，目标保持 active。

2026-12-25 · [长历史与模型沿用开发包](acceptance/1.0/CP10-8/public-history-window-build.txt)通过全仓 861/861、离线 Rust、macOS 临时签名及两项目四次无模型启动。双语三宽窗口与长历史使用合成客户端或原生替身，真实模型、第二工具运行时和双平台正式发行待验，08-A 未通过。目标控制状态已恢复 active。

2026-12-25 · [统一模型、本地历史和恢复保护开发包](acceptance/1.0/CP10-8/local-history-build.txt)通过最终全仓 855/855、离线 Rust、macOS 临时签名及两项目四次无模型启动。旧进程升级回退、独立 SVG 渲染和双语三宽本地历史窗口分别通过，原生端及业务客户端为替身。真实模型往返、原生权限、第二工具运行时、完整 F1/F2/F3 与人工核图、Windows 和正式发行待验，08-A 未通过。

2026-12-25 的[指令与执行者开发包](acceptance/1.0/CP10-8/command-preflight-build.txt)通过全仓 837/837、离线 Rust、macOS 临时签名及两项目四次无模型启动。双语调试窗口使用模拟原生端。真实原生权限、专用账户、第二工具运行时、完整 F2/F3 和双平台发行待验，08-A 未通过。

2026-12-25 · [运行实例与实现图开发包](acceptance/1.0/CP10-8/instance-diagram-build.txt)：全仓 827/827、离线 Rust、macOS 临时签名及两项目四次无模型启动通过。前台计时未完成；实机模型、专用账户、第二工具服务、完整 F2/F3 和双平台发行待验，08-A 未通过。

2026-12-25 · [总结超时与部分运行开发包](acceptance/1.0/CP10-8/reporter-deadline-build.txt)：全仓 822/822。首次审计 HTTP 400，单独复查及全量重跑通过。离线 Rust、macOS 临时签名构建和两项目四次无模型启动通过。总结使用隔离替身，完整实机矩阵、专用账户、第二工具服务、F2/F3 与双平台发行待验，08-A 未通过。

2026-12-25 · [按接收方恢复的开发包](acceptance/1.0/CP10-8/cold-handoff-build.txt)：全仓 805/805，依赖审计异常退出后单独复查及全量重跑均通过。离线 Rust、两类调试窗口、macOS 临时签名构建和两项目四次无模型启动通过。文本冷续使用隔离替身；真实持久续接、原生写入、第二工具服务、完整 F2/F3 和双平台发行待验，08-A 未通过。

2026-12-25 · [终答、长任务观测与异步实现图开发包](acceptance/1.0/CP10-8/async-guards-build.txt)：全仓 792/792、Rust、macOS 临时签名构建与两项目四次无模型启动通过。支付回调和图调试窗口使用替身。前台隐藏失焦，0 个有效样本；本轮未重发真实模型请求。专用账户、原生写入、第二工具服务、完整 F2 和双平台发行待验，08-A 未通过。

2026-12-25 · [单次只读交接开发包](acceptance/1.0/CP10-8/handoff-tool-build.txt)：全仓 769/769、Rust、macOS 临时签名构建和两项目四次无模型启动通过。历史窗口使用替身；真实工具服务、专用账户、原生权限和双平台发行仍待验。08-A 未通过。

2026-12-25 · [同组恢复与发送回执开发包](acceptance/1.0/CP10-8/resume-binding-build.txt)：全仓 751/751、Rust、macOS 构建、临时签名及两项目四次无模型启动通过。调试窗口的历史、续聊和项目切换均通过，原生端为替身。此前真实双轮首轮连接失败，未重发；前台采样、真实权限及双平台发行仍待验，08-A 未通过。

2026-12-25 · [满页后历史核对与开发包](acceptance/1.0/CP10-8/discovery-pages-build.txt)：定向 67/67，全仓先 742/744，修正两处循环游标夹具并加满页回归后 745/745。离线 Rust、macOS 临时签名开发包和两项目四次无模型启动通过。[窗口与双轮复验](acceptance/1.0/CP10-8/discovery-pages-smoke.txt)：历史调试窗口（模拟原生端）未通过；源码真实临时 Codex 双轮未通过。本次未执行包内业务轮；此前失败保留。专用账户冷续、第二工具运行时和双平台发行仍待验。08-A 未通过。

2026-12-25 · [原生历史冲突与开发门禁](acceptance/1.0/CP10-8/discovery-build.txt)：定向 66/66，全仓 744/744；Rust通过；macOS 开发包构建通过；包内无模型生命周期通过；源码临时双轮未通过；临时签名完整性通过。本次历史用例使用原生替身和隔离 SQLite；专用账户冷续、第二工具运行时、Windows 与正式发行待验。

2026-12-25 · [项目切换与迟到回执复验](acceptance/1.0/CP10-8/late-projects-recheck.txt)：此前项目窗口首次超时，同一入口复验三代 Runner 与两个项目通过。该次项目复验未重跑全仓测试。[此前门禁](acceptance/1.0/CP10-8/late-command-build.txt)为 727/727，[后续停止回执修复](acceptance/1.0/CP10-8/send-stop-final-build.txt)为 733/733；Rust、macOS 构建、临时签名完整性与包内四次无模型启动通过。真实原生能力、前台计时及双平台发行待验。

2026-12-25 · [迟到回执开发验证](acceptance/1.0/CP10-8/late-command-build.txt)：本地门禁尚未通过，详见退出码。此前源码实机失败、前台计时、第二运行时与双平台发行仍待验。

2026-12-25 · [在途草稿开发验证](acceptance/1.0/CP10-8/draft-clear-build.txt)：全仓质量门禁通过（727 项通过），Rust 通过，macOS 开发包构建通过，包内无模型生命周期通过。包内真实模型、Windows 与正式发行另验，08-A 未通过。

[原组导入与重建回执开发包](acceptance/1.0/CP10-8/history-receipts-build.txt)：全仓 723/723，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。

[连接回执开发包](acceptance/1.0/CP10-8/connection-receipts-build.txt)：全仓 721/721，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。

[对话保存方式开发包](acceptance/1.0/CP10-8/native-persistence-build.txt)：全仓 715/715，历史与续聊调试窗口、临时签名完整性及两项目四次启动通过。本次未重发真实模型请求，08-A 仍未通过。

[单步干预开发包](acceptance/1.0/CP10-8/attempt-feedback-build.txt)：全仓首次 711/712，进程组退出检查失败；单测 4/4，原命令复验 712/712。历史、续聊窗口及两项目四次启动通过。未重发真实模型请求，08-A 仍未通过。

[停止运行开发包](acceptance/1.0/CP10-8/run-stop-build.txt)：708 项测试、双语续聊窗口与两项目四次启动通过。本次未重发真实模型请求；上次源码首轮连接失败，08-A 仍未通过。

[主对话失败分类开发包](acceptance/1.0/CP10-8/native-turn-failure-build.txt)：705 项测试、历史窗口与包内四次启动通过，源码临时双轮未通过。包内本次仅验生命周期，上包首轮失败后未重发，跨会话记忆待验。

[命令菜单开发包](acceptance/1.0/CP10-8/command-menu-build.txt)：687 项测试、续聊窗口、源码真实临时两轮和两项目四次启动通过。[同包五轮首轮失败](acceptance/1.0/CP10-8/command-menu-runtime.txt)，未进入记忆轮。

[待核对提示开发包](acceptance/1.0/CP10-8/rebuild-pending-build.txt)：685 项测试、历史窗口、源码真实临时两轮和两项目四次启动通过。包内仅验生命周期，实机任务与跨会话记忆仍待复验。

[重建回执开发包](acceptance/1.0/CP10-8/rebuild-ownership-build.txt)：683 项测试、macOS 历史窗口及四次启动通过，源码实机冒烟未通过。包内只验生命周期，未复验上一包实机失败。

[记忆装配开发包](acceptance/1.0/CP10-8/memory-assembly-build.txt)：679 项测试、macOS 续聊窗口与包内四次启动通过。源码临时首轮连接失败，包内首轮明确失败；第五轮及后续断言未执行。

[执行失败分类开发包](acceptance/1.0/CP10-8/execution-failure-build.txt)：构建前 666 项，通过源码临时双轮、macOS 两套窗口与四次启动。包内完成受审创建、校验、评估和导出，跨会话记忆轮等待完成超时。改进验收脚本后 673 项通过，实机缺口保留。

[升级保护与工作流追问开发包](acceptance/1.0/CP10-8/upgrade-recovery-build.txt)：645 项测试、macOS 两套调试窗口和四次包内启动通过。源码临时双轮首轮超时，同包受审新建在执行者绑定后失败。两项实机门禁未通过，不能以旧包成功或模拟端结果替代。

[规划预算开发包](acceptance/1.0/CP10-8/planning-budget-build.txt)：629 项测试、源码临时双轮、两组三档宽度、macOS 四次启动及同包真实临时五轮通过。单项目受审创建和校验不替代 03-A 九格、原生工具写入或完整 F2。

[同组恢复和审批开发包](acceptance/1.0/CP10-8/continuity-approval-build.txt)：620 项测试、两组三档宽度、源码临时双轮和 macOS 包内四次启动通过。公开内容冷恢复和审批使用隔离替身，真实账户与正式发行条件另验。

[文件操作记录开发包](acceptance/1.0/CP10-8/file-receipts-build.txt)：605 项测试、双语核对窗口、源码临时双轮与本包四次启动通过。macOS 仍使用临时签名，未完成正式发行验收。

[603 项检查与 macOS 开发包](acceptance/1.0/CP10-8/attempt-detail-build.txt)：双语大字号窗口、前台合成流、临时签名和四次启动已复验。同包真实临时 Codex 五轮通过受审新建、校验、模型意见、隔离备份与回放。版本仍为 0.9.0，双平台发行门禁未完成。

#### 08-B · 桌面工作台布局增量

- 字体职责补验：按 [0137](decisions/0137-ui-font-role-spacing.md) 将等宽字体限制在代码角色，检查中英文界面、输入框、中英数字混排和已保存的不兼容字体回退；不改偏好 schema、模型或执行行为。

- 弹层补验：输入框权限说明关闭时同步移除；放大实现图挂载时让键盘可直接操作关闭按钮，退出回到原图。核对输入法 Escape、背景隔离、缩放与返回，不改系统窗口焦点、图数据和导出权限，不增加等待、重试或后台轮询。

- 目标与范围：缩短从项目定位对话、从对话查看工作进展的路径。左栏并排提供过滤与新建，项目内分组；中栏精简标题与主 Agent 控件，保留输入停靠；右栏直接进入运行 Agent，常驻切换六种视图，左右分栏线均支持拖动和键盘调整。
- 边界：只调整 Desktop UI 的窗口内导航与布局；不增加持久化、IPC、模型调用、权限或外部宿主，不调整审批、交接、历史及证据来源。沿用 0022、0024、0025；不增加 Web 或移动产品。
- 验收：320 / 768 / 1440px 双语、明暗与大字号下检查长标题、搜索清空与焦点、折叠分组、新建、活动状态、六视图切换和关闭；宽窗验证两侧拖动、方向键、双击恢复及中栏空间，窄窗验证返回和系统按钮留白。长对话、审批、输入法和草稿不因布局操作被覆盖、提交或丢失；实现图返回节点仍正确。字体角色按 0137 单独核对英文、中文混排和历史字体回退。开发态证据按平台与夹具分列，不能替代 08-B 整行验收。

完成历史、设置、工作流及图快照的升级/备份恢复演练，复跑隔离探针、原生窗口、长任务与并发、进程树清理和脱敏检查。按 [0015](decisions/0015-desktop-release-gates.md) 核实同一修订的 macOS / Windows 原生包、签名、安装、升级、回退、卸载和用户资产保留。更新版本、操作说明、兼容矩阵与证据索引。未验证的能力不出现在支持列表。

**退出：** [发布判定](acceptance/1.0/README.md#发布判定)全部满足才可标记 1.0 发布；单平台开发态通过不能替代发行验收。
