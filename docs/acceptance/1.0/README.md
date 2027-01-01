# Corax 1.0 验收计划与证据索引

2026-12-31 · [0195 Windows 项目选择与切换](CP10-8/windows-workspace-0195.md)（01-C、08-A 分项）。修复前 `fail`，开发窗口和新便携包的甲 → 乙 → 甲、同窗添加乙及退出复验 `pass`。全仓门禁 `fail`，Windows 基线与工作树各有 290 项测试失败，位置一致。证据 SHA-256 为 `808e3acd45288c8f74567cb923418e7b804f5e1b36eed9a9134d91b671dce3cc`。

[0163 兼容 API 对话流](CP10-2/api-chat-stream-0163.md)：本机 SSE 替身、原生 Codex 两轮、合成桌面回归与 macOS 构建通过；未验证真实第三方 API。证据 SHA-256：`b5eecb0abcb1bf4d721470517b33cb9c8d4bb8470a62eba2355fc1a17a80fea6`。

2026-12-29 UTC · [0162 F3 运行与恢复复验](CP10-5/f3-runtime-0162.md)：受控桌面 400/400（各组 P95 ≤ 48.081 ms）、定向干预、两次重连、同模型委派、写锁冷恢复均通过；单次真实 Codex → api1/model1 只读工具 → Codex 回放 58/58，非同窗实机委派。普通桌面测试一（编排、拒绝与多实例展示）用户已确认通过；完整 F3 仍待真实原生子任务和无上报录制、正常桌面干预及跨项目来源复核，阶段 0/9。证据 SHA-256：`228208c8e4ac597a9fb950c680b912eb9074e77eebba3420b68477dd310773b6`。

[Claude Code 2.1.335 → api2 DeepSeek 支付专项](CP10-7/claude-code-f2.txt)：经 Chat Completions 适配单次候选复验通过，原生 Messages 直连 403。完整 F2 仍 blocked。证据 SHA-256：`dd1c67a87cb4656765cdee8beddd74c0b3d1cb1ec194b46cc55dc98b3803efd8`。

当前开发与发行数据根统一为用户目录下的 `.corax`。workspace 仍是对话、Context、Memory 和工作区副作用的隔离身份，History 按 workspace hash 写入 `.corax/data/workspace-<hash>/history.sqlite`。开发模式不读取、迁移或删除旧项目目录中的 `.corax`。以下历史证据中的旧路径只按其产生时的夹具和版本解释，不能替代当前路径合同的真实 `tauri:dev` 复验。

2026-12-29 · CP10-8 [原生指令边界后的全仓开发门禁](CP10-8/quality-native-command-followup.txt)：Runner 定向 **16/16**，`quality:check` **1,412/1,412**、Rust check、差异检查、lint、格式、类型、build、敏感扫描和依赖审计通过；完整桌面 smoke 因 4173/4310 被当前开发进程占用而未运行。该证据仅关闭当前开发质量门禁，不改变 CP10-0 至 CP10-8 **0/9** 状态。

2026-12-29 · CP10-1 [原生用户消息与参考上下文分离](CP10-1/native-context-separation.txt)：CLI 0.177.4 的 input/additionalContext 分离、空 map 清除、UTF-8 分片、续聊和隔离定向测试通过。用户已在 Codex 桌面 App 中确认新消息只显示当前请求，人工可见性复核通过。真实 Provider 回执未形成可复查完整证据，保持 blocked。按用户确认不要求记录桌面 App 版本。

2026-12-29 · CP10-1 [Codex 桌面 App 人工可见性观察](CP10-1/native-history-visible-local-carriers.txt)：用户确认本机 CLI 为 0.177.4，Corax 发送的唯一标记在 Codex 桌面 App 对应会话中可见。按用户确认，仅记录 CLI 0.177.4，不要求另记桌面 App 版本，不扩展为其它 CLI 版本或平台通过。该次历史观察曾发现原生用户消息包含 Corax 上下文 JSON 包装，后续已由 input/additionalContext 分离修复并完成人工复核；本次没有新模型请求或原生历史修改。

2026-12-29 · CP10-1 [Codex History 当前候选复核通过](CP10-1/native-history-visible-local-carriers.txt)：用户再次确认当前候选已在本机 Codex 桌面 App 中重复验证，唯一标记 `CORAX_HISTORY_CHECK_20261229` 出现在对应会话，当前用户消息按 input/additionalContext 分离结果显示。关闭本机 CLI 0.177.4 的 History 可见性子项；不扩展到其它版本、平台、API-only 会话或 CP10-1/1.0 整阶段。

2026-12-29 · CP10-7 [独立 reporter 真实低频复验](CP10-7/independent-reporter.txt)：使用本地 `.env` 执行一次 `node --env-file=.env --import tsx scripts/codex-delegation-smoke.ts --reporter`，固定双步骤只读提案完成 planner/main/worker 各 1 次真实用量和独立 reporter 1 次用量；独立临时线程、47 条事件、3 个线程、4 轮、1 组、0 文件，Runner shutdown 和 workspace History 保留均通过。该子项标记 pass，但不扩展为第二真实运行时、完整 F2/F3、人工核图或正式发行通过。

2026-12-29 · CP10-2 [当前真实 Provider 只读工具交接](CP10-2/provider-tool-live-current.txt)：同一隔离组完成真实服务目录、单次只读函数调用与终答，2 次 POST 均 200，16 条事件回放一致，Runner 清理通过。原生 Codex 侧为替身；该分项不代表跨平台第二运行时或 F2/F3 贯穿。

2026-12-29 · CP10-3 [当前零轮 Codex 预检](CP10-3/current-zero-turn-preflight.txt)：本机 app-server 0.177.4 启动、模型目录检查和临时载体清理通过，turn 与原生 History RPC 均为 0；目标模型已列出，但默认 carrier 与目标不同。对应本地合同组 165/165，均使用 fixture。

2026-12-29 · CP10-1 [最近五条 History UI 复验](CP10-1/local-history-ui-followup.txt)：独立隔离桌面 smoke 覆盖 0/5/6/145 条历史、分页、旧组打开、双语和多宽度，清理通过。当时的完整 `--local-history` 仍在前置 follow-model 夹具 `follow_ready` 超时；该历史失败由后续完整复验记录覆盖，不与本条独立 smoke 混合。

2026-12-29 · CP10-1 [完整 local-history 桌面 smoke 复验](CP10-1/local-history-full-followup.txt)：修正模型标签选择器、API/Codex 夹具身份、Transcript 回执与分页请求计数后，完整 `npm run desktop:smoke -- --local-history` 退出 0；多语言/三种宽度、最近五条到 145 条、旧组打开与恢复、进程/端口/实例清理通过。该合成窗口不证明原生 Codex History UI、真实 Provider 回执或 CP10-1 整阶段；总阶段仍 **0/9**。

2026-12-29 · CP10-8 [local-history 复验后的开发质量门禁](CP10-8/quality-local-history-followup.txt)：完整质量门禁 **1,412/1,412**、Rust check 和差异检查通过；构建仅保留主 chunk 约 1.3 MB 的 warning。该证据只关闭当前开发质量门禁，不改变 CP10-0 至 CP10-8 **0/9** 状态。

2026-12-29 · CP10-8 [测试 UI 语义定位更新](CP10-8/test-ui-semantic-selectors.txt)：命令面板、模型选择、路由状态、活动侧栏、对话框关闭和交接动作均增加稳定语义标记，window fixture 移除旧结构选择器；desktop smoke、全仓测试、类型、构建、Rust 和差异检查通过。该证据只覆盖开发测试 UI，不改变 CP10-0 至 CP10-8 **0/9** 状态。

2026-12-29 · CP10-7 [报告结果状态降级回归](CP10-7/assessment-status-local.txt)：同一合法 `evidence_only` 报告仅在 completed 工作流中保留；failed、cancelled 和 interrupted 工作流均降级为 `needs_review`。`workflow-assessment.test.ts` 定向 **8/8**，Runner 类型检查、lint 与该测试文件格式检查通过。此本地合同不替代真实 F2 同场、报告策略全矩阵、人工核图、双平台离线导出或 CP10-7 整阶段，完整阶段仍 **0/9**。

2026-12-29 · [F1 持久用户载体纠正复验](CP10-1/desktop-f1-real-persistent-carrier-corrected.txt)：发现并修正上一轮 F1 window wrapper 没有向 `CodexAppServer.startThread` 转传 `threadSource`，因此那次虽完成桌面流程，却没有证明请求为持久用户线程。修正版真实桌面 F1 退出 0，两个窗口、5 轮、3 个持久载体、工具 start/complete、Corax History 本地恢复和清理通过。Codex 客户端历史 UI 可见性仍需人工确认。

2026-12-29 · [全仓质量门禁失败项复验](CP10-8/quality-f1-blockers-followup.txt)：修复持久/子线程夹具契约、执行清理阻塞、启动帧未知字段校验和子线程压缩观测问题后，`quality:check` **1,359/1,359**、定向 **68/68**、Rust check、合成桌面 F1 与纠正后的真实 F1 均通过。本次只关闭对应开发门禁，不改变其余 CP10-0 至 CP10-8 发布门禁。

2026-12-29 · CP10-1 [真实桌面 F1 完整复验](CP10-1/desktop-f1-real-persistent-carrier-rerun.txt)：真实 Codex 0.177.4 / 本机第三方 Provider 下命令退出 0。首窗口完成 A/B/A 同组续聊、停止后追问、换模、Runner 重启和 workspace 隔离，发出 `CORAX_F1_RPC first 3`、`second 1`、`return 0`；reopen 窗口完成 Corax History 冷恢复、唯一只读 `sleep 2` 工具轮和 `CORAX_F1_RPC reopen 1`。最终 `events=128`、`eventCount=133`、`turns=5`、`carriers=3`、`nativeHistory=0`、`realCodex=true`，两个窗口和资源清理均通过。该项关闭 CP10-1 的真实 F1 子项，但不关闭 CP10-1 整行或发行门禁。

2026-12-29 · CP10-8 [F1 修复后全仓质量门禁复验](CP10-8/quality-f1-rerun.txt)：F1 定向 15/15、lint、格式、类型、Vite build、Rust check、敏感扫描和 npm audit 通过；完整 `quality:check` 在 `dispatch-recovery.test.ts` 超时及多项既有集成/生命周期测试失败后阻塞，中止前未进入后续阶段。CP10-0 至 CP10-8 继续 **0/9**，未正式发行。

2026-12-28 · CP10-1 [F1 低频诊断复验](CP10-1/desktop-f1-diagnostic-followup.txt)：最新真实命令在第一窗口 `timeout_before_ready`，Runner observer 计数 `threads=0, turns=0`，工具阶段未开始；外层 exit 1，`gone=false, portsClosed=true, removed=true`。命令退出后的只读检查看到进程最终退出、端口已关闭，但这不把缺失的 shutdown 回执改成通过。此前走到 reopen 的批次仍因没有 `CORAX_F1_RPC reopen 1` 失败。真实整场继续 blocked，下一步先查 readiness 和 Runner 关闭回执；无需用户登录 Codex。

随后执行的 [synthetic F1](CP10-1/desktop-f1-diagnostic-followup.txt) 退出 0，两个窗口及 reopen RPC/工具清理标记完整。此对照仅证明合成启动通路正常，不改变真实 F1 状态。

2026-12-28 · [最新完整质量门禁](CP10-8/quality-current.txt)：`quality:check` **1,306/1,306**，敏感扫描 1,609 个文件无发现，`npm audit` 0 vulnerabilities；lint、格式、两端 TypeScript 和生产构建通过。该门禁不替代真实 F1；本批未运行 Rust 检查、打包或模型调用。

2026-12-28 · CP10-1 [本机第三方 Provider 真实 F1](CP10-1/desktop-f1-local-provider-current.txt)：F1 使用本机 Codex 配置中的 `magpie` Provider，app-server 的 `model/list` 返回 30 个模型，所需模型均可见，真实 F1 执行了五轮、停止、换模、重开和 `sleep 2` 工具断线回放。两个窗口均通过且 cleanup 标记全部为 true，持久 History 只读审计通过；外层缺少最后 `CORAX_F1_RPC reopen 1`，退出 1，真实整场仍 blocked。默认 Codex 登录状态不是该配置的前置条件。

2026-12-28 · CP10-1 [F1 启动连接修复和 synthetic 全贯穿](CP10-1/desktop-f1-synthetic-current.txt)：识别 smoke 预启动 Runner、桌面 UI 等用户选 workspace 两者不匹配；仅在专用 smoke 环境自动连接后，synthetic F1 两窗口完整通过，History 隔离、停止、换模、Runner 重启、工具断线完成与重连回放、退出清理均核对通过。此前一次真实运行的 `timeout_stream` 失败记录保留，最新 Provider 实测见上项。

2026-12-28 · [F1 修复后的开发质量门禁](CP10-8/quality-current.txt)：`quality:check` **1,300/1,300**、敏感扫描 1,603 个文件无发现、npm audit 0 漏洞，Runner/Desktop UI 类型检查和 Vite 构建通过；Rust check 与 smoke feature Rust 测试 **18/18** 通过。未读取 `.env` 或调用模型。该开发门禁不关闭真实 Codex F1 或 1.0 发布门禁。

2026-12-28 · [CP10-0 全局 Corax Provider 配置边界](CP10-0/global-provider-scope.txt)：Provider、模型目录、主 Agent、Planner/Executor 角色和 Agent 策略属于 Corax 应用范围，两个 workspace 读取同一应用 Provider 库和凭据身份，History、Context、Memory 与工作区副作用保持隔离。Provider/storage 定向 21/21，冷进程续聊定向 7/7，完整 `npm test` 1300/1300，`quality:check`、`rust:check` 和 `git diff --check` 通过。本批没有读取 `.env` 或调用模型。该项只推进开发合同，CP10-0 至 CP10-8 仍为 **0/9**，未正式发行。

2026-12-28 · CP10-8 [Corax 全局根目录与卸载生命周期](CP10-8/uninstall-lifecycle-build.txt)：发行 Runner 使用用户 Home 下的 `~/.corax`，root manifest 登记受管数据，旧 app-local 数据迁移时展平嵌套目录，设置页提供保留或清理数据的卸载入口，Runner 未确认停止或资产所有权无法证明时 fail closed。质量门禁 **1297/1297**、Rust root 定向 **7/7**、Runner 路径定向 **12/12**，`rust:check` 和 `git diff --check` 通过。真实 macOS/Windows 安装器、升级、回退、卸载、正式签名和公证仍未实测，完整阶段保持 **0/9**，未正式发行。

2026-12-28 · CP10-8 [最新开发门禁复跑](CP10-8/quality-current.txt)：在不读取 `.env`、不调用 Provider 或模型的前提下，`npm run quality:check` 退出 0，**1,294/1,294** 测试通过，敏感扫描 **1,590** 个文件无发现，`npm audit` 0 vulnerabilities；`npm run rust:check` 和 `git diff --check` 通过。F1 定向回归 **11/11**，合成 F1 退出 0。该结果只更新当前 macOS 开发证据，完整阶段仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [真实桌面 F1 历史状态](CP10-1/desktop-f1-real-current.txt)：较早修复后的命令首窗口达到 `ready`，首轮流式响应以 `timeout_stream` 结束，退出 1，清理门禁报告 `gone=false`。随后通过本机第三方 Provider 做了新的真实 F1 尝试，结果和当前阻塞见上方 Provider 实测；默认账号登录状态不是原因。

2026-12-28 · CP10-1 [当前桌面 F1 synthetic 复验](CP10-1/desktop-f1-synthetic-current.txt)：修复纯空白助手前导导致的重开上下文摘要偏差后，`npm run desktop:smoke -- --f1-window --synthetic` 退出 0。首窗口、第二 workspace、Runner 重启、历史恢复、换模续聊、`sleep 2` 工具、UI 断线后台完成与重连回放均通过，最终为 44 条事件、49 条全局事件、5 轮、3 个原生载体、`nativeHistory=0`、`realCodex=false`。两个 workspace History 保留，进程和端口清理通过。该证据不替代真实 Codex F1、真实写入故障矩阵、Windows 或正式发行，完整阶段仍 **0/9**。

2026-12-28 · CP10-1 [受控文件副作用后的 Runner SIGKILL 恢复](CP10-1/approval-side-effect-crash.txt)：Runner 子进程在固定原生 stdio fixture 已写入 sentinel 后被 `SIGKILL`。同一 workspace/SQLite 冷重开后审批恢复为 `unknown` 且无 decision，没有 `turn.completed`，原生 `turn/start`、accept 和文件副作用各一次。定向 Runner 测试 **14/14**。这补充一个受控本机崩溃窗口，不证明真实 Codex/system-tool 任意写入故障矩阵、完整 F1 或 Windows，完整阶段仍 **0/9**。

2026-12-28 · [CP10-3 当前 `.env` Provider 低频复验](CP10-3/paired-api.txt)：一次 `--live` 隔离探针由 `api1 · gpt-6.3-astra` 规划，`model1` 和 `model2` 各实现一次；两个模型目录 GET 与三个 POST 均为 HTTP 200，无重试。Runner 核对 22 条事件、2 个步骤、2 个产物和 4 个实现图动作后正常关闭。审批由测试客户端 `local_user` 提交，不是桌面人工审批；不代表完整 03-A 18 场景、第二真实工具 Harness、F2/F3 或发行门禁，完整阶段仍 **0/9**。

2026-12-28 · [CP10-7 报告调度并发正常完成回归](CP10-7/assessment-concurrency-local.txt)：两个报告请求占用容量时，第三个请求得到 `workflow.assessed = unavailable`；首个请求正常完成后释放 slot，后续请求重新进入且每个运行只产生一次结果。`workflow-assessment.test.ts` 定向 **7/7**。该本地合同不替代真实 F2 同场、真实报告策略全矩阵、人工核图、Windows 或 CP10-7 整阶段，完整阶段仍 **0/9**。

2026-12-28 · [CP10-2 失败/停止后的交接重复提交幂等回归](CP10-2/handoff-failure-resend-local.txt)：固定 Provider 夹具覆盖 15 种成功、失败和取消分支。终态后重复提交同一 `messageId` 均返回原 `turnId`，Provider 请求数和持久化事件不增加，定向 **15/15**。本分项没有读取 `.env` 或调用模型，只关闭 Runner 本地幂等合同，不代表第二真实工具运行时、真实取消语义或 CP10-2 整阶段，完整阶段仍 **0/9**。

2026-12-28 · [0135 F1 只读工具断线与重连](CP10-1/desktop-f1-tool-reconnect.txt)新增离线桌面组合证据。
工具运行、UI 断线、后台完成、回放、重复请求去重和重连后的回执查询已通过。真实批次只运行首轮，
因原生独立空白助手消息触发旧窗口消息数量假设而在 `timeout_reply` 失败，未自动重试，不能关闭
真实 F1 整场。窗口已改为忽略纯空白消息泡，并由离线夹具复现后通过。完整阶段仍 **0/9**，未正式发行。

2026-12-28 · [CP10-1 崩溃窗口回归时的历史开发门禁](CP10-8/quality-current.txt)重新执行 `npm run quality:check`，
测试 **1,293/1,293**，敏感扫描 1,588 个文件无发现，`npm audit` 为 0 vulnerabilities；
`rust:check` 和 `git diff --check` 通过。该门禁不关闭真实 F1 整场、第二真实工具运行时、同一候选
F2/F3、Windows 或正式发行，完整阶段仍 **0/9**。

2026-12-28 · [CP10-5 session.status 异常状态矩阵](CP10-5/session-status-reconciliation-matrix.txt)
补齐 `interrupted`、`failed`、`closed` 三种异常终态的待核对投影回归，定向 **18/18**，其中矩阵
场景 **3/3**。随后全仓 `quality:check` **1,291/1,291**，敏感扫描 1,582 个文件无发现，
`npm audit` 为 0 vulnerabilities，`rust:check` 和 `git diff --check` 通过。该证据是离线 Desktop UI
合同，不代表真实异构运行时、原生嵌套、Windows 或 CP10-5 整阶段，完整阶段仍 **0/9**。

2026-12-28 · CP10-1 [真实文件与持久发送回执](CP10-1/native-write-receipt-live.txt)通过一次真实 Codex 轮，三个阶段六次补查均回原轮。第一代一次原生发送，第二代仅初始化与模式查询，零原生建组、发送、历史请求；78 条事件与回执、文件快照核对通过。定向 **4/4**，[全仓门禁](CP10-8/quality-current.txt) **1,286/1,286**。本次同进程重建 Runner/store 并启动新原生子进程，审批由探针提交，不能代替 Runner 进程崩溃、桌面人工审批或完整 F1。未读取 `.env`，无真实模型重试。完整阶段仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [页外原组与桌面 F1](CP10-1/desktop-f1-history-overflow.txt)覆盖最近五条、展开第六条、冷开找回原组和换模召回。修正版合成退出 0，定向 **3/3**，[全仓门禁](CP10-8/quality-current.txt) **1,282/1,282**。一次真实批次中两个窗口和四代原生观察器通过，最终审计因关闭检查点算法退出 1。修复后只读复核保留库，未重发模型请求，原失败保留，修正版真实整命令仍待验。本批未读取 `.env`、未请求三个 Provider 测试模型。完整阶段仍 **0/9**，尚未正式发行。

2026-12-28 · [当前实现差距](gap-current.md)已对照全部 36 项与阶段记录，区分功能支持边界、真实贯穿和发行条件。CP10-8 [运行时清单消费复验](CP10-8/runtime-manifest-consumption.txt)覆盖目录别名、清单文件边界、错误分类及复制真实目录，定向 **19/19**，现有 macOS 包零业务轮生命周期退出 0；[全仓门禁](CP10-8/quality-current.txt) **1,281/1,281**，Rust 检查通过。本批无 Provider 或模型调用、无 Tauri 重建。完整阶段仍 **0/9**，尚未正式发行。

2026-12-27 · CP10-1 [初始回放缺口后的同组重连](CP10-1/replay-incomplete-reconnect.txt)：首次 `session.replay` 不完整时关闭旧连接并报告 `event_replay_incomplete`，下一次连接重新绑定同一组并只接受完整历史，旧 socket 迟到事件被丢弃。`runner-wire` 定向 **16/16**，Desktop UI 类型检查、Prettier 和 Rust 检查通过。该分项使用受控 WebSocket fixture，不代表真实 Codex 回放、跨进程恢复、Windows 或 CP10-1 整阶段通过；完整阶段仍 **0/9**，未正式发行。

2026-12-27 · CP10-8 [pre-sign 资产边界回归](CP10-8/pre-sign-asset-boundary.txt)：只有 macOS 主程序允许使用 `pre-sign`，Windows、runtime 资产和伪造清单均 fail closed；`runtime.json` 的版本、协议、平台和架构也必须匹配包元数据。定向 **9/9**，新增场景 **3/3**；随后 `quality:check` **1,266/1,266**，敏感扫描 1,557 个文件无发现，`npm audit` 0 漏洞，`rust:check` 通过，没有 Provider 或模型调用。该证据只覆盖离线包清单校验，不代表正式签名、公证、Windows 或 CP10-8 整阶段，完整阶段仍 **0/9**。

2026-12-27 · CP10-7 [`changes` 无文件变更](CP10-7/changes-no-files.txt)：只读运行没有任何文件变更时，自动 `changesOnly` 报告路径不生成 `diagram.created` 或 `Implementation` 报告，工作流图保留空 artifact。定向 **13/13**，新增场景 1/1，没有 Provider 或模型调用。该证据是本机 Runner/SQLite 分项，不代表真实 F2、人工核图、Windows 或 CP10-7 整阶段，完整阶段仍 **0/9**。

2026-12-27 · CP10-4 [F1 冷重开后当前 workspace 读取](CP10-4/cold-reopen-current-read.txt)：同一会话冷重开后再次批准读取，`native`、`corax` 两种合同均重新解析当前 workspace 文件，旧回放前缀和另一 workspace 的事实保持不变。定向 **8/8**，随后 `quality:check` **1,263/1,263**，敏感扫描 1,556 个文件无发现，`npm audit` 0 漏洞，`rust:check` 通过。该证据是 Runner/SQLite 受控夹具分项，不代表真实桌面 F1、第二真实工具运行时、Windows 或完整 CP10-4，整阶段仍 **0/9**。

2026-12-27 · CP10-2 [Provider 分块响应边界](CP10-2/provider-response-body.txt)：固定 `ReadableStream` 覆盖合法 JSON 在 1 MiB 边界成功、UTF-8 跨块恢复，以及超限一字节时返回 `provider_response` 并取消 reader。定向 **20/20**，新增用例 3/3；随后 `quality:check` **1,263/1,263**，敏感扫描 1,556 个文件无发现，npm audit 0 漏洞，Rust 检查通过。该证据不代表真实 Provider、第二 Harness、Windows 或 CP10-2 整阶段通过；完整阶段仍 **0/9**，未正式发行。

2026-12-27 · 0144 CP10-1 [客户端不完整回放闭环](CP10-1/replay-incomplete-client.txt)：桌面 `RunnerClient` 收到空且未完成的初始回放页时关闭连接，报告 `event_replay_incomplete`，并丢弃旧 socket 的迟到事件。`runner-wire` 定向 **14/14**，Desktop UI 类型检查、Prettier、Rust 检查通过；随后 `quality:check` **1,259/1,259**，敏感扫描 1,551 个文件无发现，npm audit 0 漏洞。该分项使用受控 WebSocket fixture，不代表真实 Codex 回放、跨进程恢复、Windows 或 CP10-1 整阶段通过；完整阶段仍 **0/9**，未正式发行。

2026-12-27 · CP10-1 [受控本机文件副作用去重](CP10-1/native-write-repeat-send-local.txt)：0143 在固定 Codex stdio fixture 中加入审批接受后的 sentinel 文件和独立副作用日志。相同 `turn.send` 在审批前、审批后及重复审批均只产生一次 sentinel 写入和一条 `accepted` 日志；定向 `approval-wire` **12/12**，Runner 全套 **937/937**，`npm run quality:check` **1,258/1,258**，敏感扫描 1,551 个文件无发现，`npm run rust:check` 通过。该证据仅证明受控 fixture 的实际本机副作用去重，不代表真实 Codex/操作系统工具链、跨进程重启、Windows 或 CP10-1 整阶段通过；完整阶段仍 **0/9**，未正式发行。

2026-12-27 · CP10-6 [同场多修订恢复回归](CP10-6/same-scene-recovery.txt)：同一 Corax 对话中的多个 revision 保持步骤依赖、失败、跳过和 `workflow.unavailable` 的证据隔离。Runner 重开、桌面 reducer、修订证据、工作流投影和两次备份恢复保持一致，Desktop 定向 4/4，Runner overlap/context 定向 5/5。随后 `npm run quality:check` 通过 **1,257/1,257**，敏感扫描 1,550 个文件无发现，`npm audit` 0 漏洞，`npm run rust:check` 通过。没有读取 Provider `.env` 或调用模型。本机合同仍不能替代真实 F2、人工核图、Windows 或完整阶段验收，完整阶段仍 **0/9**。

2026-12-27 · CP10-3 批准后能力撤销合同回归及全仓门禁：[分项证据](CP10-3/post-review-capability-revocation.txt) **32/32**，覆盖已批准能力被撤销或降级后拒绝准入和执行；随后[当前开发门禁](CP10-8/quality-current.txt) `npm run quality:check` 通过 **1,255/1,255**，敏感扫描 1,549 个文件无发现，`npm audit` 0 漏洞。没有 Provider 请求、`cargo check` 或 Tauri 重建。该测试模拟配置变化，不能替代实机权限变化、完整 03-C 或整阶段通过；完整验收仍 **0/9**。

2026-12-27 · CP10-7 [静态流程分析边界补测](CP10-7/unsupported-flow.txt)：新增 `do/while`、标签块与动态作用域样例，三者都标记部分分析并丢弃整份文件动作；联合定向回归 **11/11**。最新 `quality:check` **1,254/1,254**，敏感扫描 1,548 个文件无发现，npm audit 0 漏洞；没有调用 Provider 或模型，完整 CP10-7 与 1.0 阶段仍未通过。

2026-12-27 · CP10-0 00-A [能力契约组合补测](CP10-0/capability-contract-matrix.txt)：21 种能力的依赖解码、桌面 profile 投影与 Runner 伪造能力拒绝通过，定向 8/8；随后 `quality:check` **1,254/1,254**，敏感扫描 1,548 个文件无发现。合成分项不代表真实运行时全部组合、Windows 或 CP10-0 整行通过。

2026-12-27 · CP10-2 02-B [Runner 审批终态组合复验](CP10-2/approval-terminal-matrix.txt)：Runner/SQLite 与固定 Codex 替身专项 30/30，Runner 类型检查通过。覆盖取消、重复答复、错会话、错 turn、turn 完成过期及冷重开回放；过期由 turn 完成触发，未实测定时 TTL 或真实原生写入。随后[全仓开发门禁](CP10-8/quality-approval-terminal-matrix.txt)通过，1252/1252，门禁内敏感扫描 1541 文件无发现；补齐文档后复扫 1542 文件无发现，npm audit 0。没有 Provider 或模型调用。该补充分项不关闭完整 02-B 或发行门禁。

2026-12-27 · CP10-7 [不支持的条件与控制流缺口](CP10-7/unsupported-flow.txt) · SHA-256 `6743d098225e2d6393b930799886d816f647829254d73995ca3b1dfc21da9b5c`：比较条件保留 `unknown` 与 `source_partial`，循环、`switch`、标签和动态作用域不输出伪连续动作。专项 11/11，全仓质量门禁 1,254/1,254。未调用 Provider 或模型；本地静态分析证据不关闭真实 F2、独立人工核图、双端离线打开或 1.0 阶段门禁。

2026-12-27 · CP10-8 [Runner 变更打包与 macOS 开发包生命周期](CP10-8/runner-build-current.txt) · SHA-256 `e4debb14f47ca252b6fa335b81f434982ad4244c3059d3180b38271ba433c350`：Tauri 包 130.10 MiB，11 项资产 preflight 与 ad-hoc 签名校验通过；包内生命周期四次启动、两个项目、零业务轮，用户数据保留。正式签名/公证、Windows、冻结候选和安装器门禁仍待验。

2026-12-27 · CP10-1 01-B [受控工具重连去重与缺口回放](CP10-1/desktop-tool-reconnect.txt)补强通过：同一原始 `turn.send` envelope 和 request ID 的两份回执完整相同；缺口回放成功结果实际包含被丢弃的 `eventId/seq`，绑定同组、工具 turn/item 和重连 socket；活动面板只显示一个完成项。桌面 smoke、SQLite 单轮核对、进程/端口清理和全仓 **1,250/1,250** 门禁通过。范围仍是合成只读工具和固定原生协议替身，不关闭完整 01-B、F1 或阶段门禁。

2026-12-27 · CP10-1 01-B [受控桌面工具运行中的 UI WebSocket 重连](CP10-1/desktop-tool-reconnect.txt)通过：`npm run desktop:smoke -- --runner-tool-reconnect` 退出 0；15 条 SQLite 事件核对为单组、单线程、单轮，工具开始/完成/输出及最终回复各一次，原生历史调用为 0，Runner 和监听端口清理通过。随后 `quality:check` **1,250/1,250**、敏感扫描 1,537 个文件无发现、`npm audit` 0 漏洞、Rust 检查通过。该分项使用合成只读工具与原生协议替身，不关闭完整 01-B、F1 或 1.0 阶段门禁。

2026-12-27 · CP10-4 F1 的 history 审计断言已加入 [工作区来源组合证据](CP10-4/f1-workspace-sources.txt)：Runner/SQLite 定向 **2/2**，核对来源 provenance、run scope、native 零游标、Corax 游标顺序与冷重开审计不变。全仓质量门禁为 **1,250/1,250**，敏感扫描 1,535 个文件无发现。证据范围限于 Runner/SQLite 受控场景，完整桌面 F1 与 1.0 阶段仍未通过。

2026-12-27 · [CP10-3 当前 `.env` Provider 低频复验](CP10-3/paired-api.txt) 和真实 Codex `auto/selfFirst` 单格复验已完成。Provider 探针中两个目录 GET 与规划、两个实现 POST 均为 200，无重试；真实 Codex 单格以 `local_user` 审阅后创建固定标记文件，55 条事件回放一致，实例清理通过。两项分别取证，不能合并为完整 03-A 九格，阶段仍为 **0/9**。

2026-12-27 · [0140 真实 Provider 单次只读工具交接](CP10-2/provider-tool-live.txt)已通过本机分项。`api1` 的 `model1` 只收到一次目录 GET 和两次 POST，均为 200，无重试；16 条事件回放一致，两份响应回执与唯一工具项核对通过。原生 A 和回程仍为替身，完整双运行时、专用账户、停止/拒绝、重开及双平台门禁仍未通过。

2026-12-27 · 0140 当前工作树开发门禁与本地验收补充：[CP10-8 当前门禁](CP10-8/quality-current.txt) `npm run quality:check` 退出 0，**1,248/1,248** 测试通过，敏感扫描 **1,527** 个版本控制或非忽略文件无发现，`npm audit` 0 vulnerabilities，并且 lint、格式、Runner/Desktop UI 类型检查及 Vite 构建通过。随后 `cargo check --offline --manifest-path src-tauri/Cargo.toml` 退出 0。Vite 主块 958.27 kB，保留既有 >500 kB 提醒。本批另有上方工具分项的两次真实模型请求，没有重建 Tauri 包；工作树未冻结，完整阶段仍 **0/9**。

2026-12-27 · [CP10-3 当前 `.env` Provider 低频复验](CP10-3/paired-api.txt)：独立隔离 Runner 中，两个模型目录 GET 与规划、两个实现模型 POST 各一次，均为 200；无自动重试。探针核对 22 个事件、2 个步骤、2 个产物、4 个实现动作，Runner 正常关闭。审批由测试客户端提交，不是桌面人工审批；未重新运行全仓门禁，完整阶段仍 **0/9**。

2026-12-27 · [CP10-3 受审新建独立单格复验](CP10-3/create-matrix.txt)：`suggest/adaptive` 与 `auto/selfFirst` 分别完成三轮普通/编排/执行，68、55 条事件回放一致，测试客户端 `local_user` 审阅通过，固定标记新建和隔离资源清理通过。两个独立结果不替代同一候选的完整九格，03-A 和整阶段仍未通过。

2026-12-27 · [CP10-7 当前支付修订窗口复验](CP10-7/payment-resume-current.txt)：`npm run desktop:smoke -- --payment-resume` 退出 0。固定替身窗口完成 V1 预期失败、V2 3/3 通过、模型切换后的同组公开上下文、两版图、8 份导出回执，以及原库和备份各 19 条事件的冷恢复。进程、端口和受管目录清理成功，workspace history 保留。随后敏感扫描检查 1,516 个文件无发现，`docs/` 下 3,168 个本地 Markdown 链接目标全部存在，`git diff --check` 通过。未调用 Provider 或真实模型，该证据不证明真实 F2、人工核图、双端离线导出或发行门禁通过。

2026-12-27 · [本轮 CP10-1 最近五条窗口复验](CP10-1/recent-five-current.txt)：`npm run desktop:smoke -- --local-history` 退出 0，受管窗口在 320/768/1440 三种宽度完成两轮检查；Runner、子进程和端口清理通过，隔离 workspace history 保留。窗口使用模拟历史数据，没有 Provider 或模型请求；该分项不代表真实 F1 贯穿，阶段仍 0/9。

2026-12-27 · [CP10-0 迁移链接资产拒绝](CP10-0/workspace-migration-linked-assets.txt)：迁移专项 14/14、迁移/备份/Runner owner 组合 22/22。已完成回执与无旧源目标的符号链接/硬链接拒绝，并核对外部字节与零资产登记。

2026-12-27 · [CP10-4 当前前台合成观测](CP10-4/foreground-current.txt)：400/400 可见回执通过，main、alpha、beta、status 的 P95 为 42.867、41.861、42.743、42.180 ms。只证明当前 macOS 工作树的合成流分项。

2026-12-27 · [CP10-7 Mermaid 导出窗口回归](CP10-7/diagram-mermaid-window.txt)：成功回执、明确失败回退和丢失回包的 `unknown` 状态通过隔离桌面窗口 smoke。该窗口使用固定报告与模拟 API，不证明真实工作区写入、第三方 Mermaid 渲染或人工核图。

2026-12-27 · [CP10-8 当前 macOS 包内生命周期复验](CP10-8/macos-package-current.txt)：ad-hoc arm64 开发包 130.02 MiB，11 项资产 preflight、签名后复核及 `codesign --verify --deep --strict` 通过；包内 `.env` / `.env.*` 为 0。包内 Runner 四次启动、两个项目、零业务轮，策略恢复、崩溃回收、未知资产保留及正常关闭通过。本结果没有模型请求，不替代 Windows、冻结候选、正式签名/公证或安装升级回退卸载验收，整体验收仍 0/9。

2026-12-27 · 08-D 当前包与说明复核：[package-guide-current.txt](CP10-8/package-guide-current.txt) 对照当前 macOS 开发包、兼容矩阵及文档摘要。包内生命周期见 [macos-package-current.txt](CP10-8/macos-package-current.txt)，工作树质量见 [quality-current.txt](CP10-8/quality-current.txt)。旧 [package-guide.txt](CP10-8/package-guide.txt) 保留为 2026-12-25 历史快照。正式候选与 Windows 仍为 `not_run`，08-D 整行未通过。

2026-12-27 · [当前 `.env` Provider 映射低频复验](CP10-3/paired-api.txt)：隔离 Runner 用 `api1 · gpt-6.3-astra` 规划，`model1`、`model2` 各执行一次；目录 GET 两次及规划/执行 POST 三次均为 200，无 retry。22 个事件、2 个步骤、2 个产物、4 个实现动作，原生 Codex 轮次为 0。批准由测试客户端提交，非桌面人工审批；真实 Provider 分项不关闭 CP10-3 18 场景、第二 Harness、F2/F3 或发行门禁。

2026-12-27 · [CP10-4 压缩后中断读数](CP10-4/compact-interrupted-reading.txt)：同一实例在高用量提醒后压缩并收到 session interrupted；双语 Agent 与 Context 面板显示 unknown、清除百分比和活动提醒、保留压缩时间。Desktop UI 类型检查及 history smoke 通过，没有模型请求。该本地投影合同不代表实时 F3 计时或阶段验收通过。

2026-12-27 · [CP10-3 API 在途请求冷恢复](CP10-3/provider-unknown-restart.txt)：合成 Provider 覆盖有序 shutdown 和 worker POST 回调进入后的 Runner SIGKILL。SIGKILL 场景重启两次，保留唯一 `bound(callId)`，无第二次 POST，旧批准修订无法自动重跑。Provider 回归 **16/16**、Runner crash **10/10**；完整质量门禁 **1,242/1,242**，敏感扫描 1,503 文件无发现，npm audit 0。未读 `.env` 或调用模型。远端服务是否已接收未知结果与第二运行时仍待验。

2026-12-27 · [CP10-0 工作区迁移回执恢复](CP10-0/workspace-migration-receipt.txt)保留此前 11/11 批次记录；新增[链接资产拒绝](CP10-0/workspace-migration-linked-assets.txt)专项 14/14、迁移/备份/Runner owner 组合 22/22。没有读取 `.env` 或调用模型，完整阶段仍 **0/9**。

2026-12-27 · [CP10-1 外部增量导入后原组续聊](CP10-1/external-incremental-import.txt)：补齐受控 01-E 合同，覆盖外部新增轮次的显式增量导入、重复导入幂等、导入后沿原 native thread `resume` 发送，以及 Runner 重开后的同组续聊；定向 current-history/native-continuation/native-history **31/31**，完整质量门禁 **1,235/1,235**。该证据使用固定原生协议替身，不替代真实外部 runtime 或完整 F1。

2026-12-27 · [CP10-8 外部用户资产保留](CP10-8/external-user-data-retention.txt)：隔离生命周期脚本在四轮 Runner 启停之间按字节核对 user_data receipt、SQLite、WAL/SHM 和 sentinel，`externalUserDataRetained=true`；只证明本地清理路径不误删外部资产，不替代真实安装器、Windows 或正式发行门禁。

2026-12-27 · 委派输入快照边界后的完整开发门禁：[CP10-8 当前门禁](CP10-8/quality-current.txt) `npm run quality:check` 退出 0，**1,235/1,235**；敏感扫描 1,500 个文件无发现，`npm audit` 0 vulnerabilities，`git diff --check` 通过。新增 0025 边界定向 9/9、执行回归 9/9；完整阶段仍为 **0/9**，不能作为正式发行声明。

2026-12-27 · 工具回执持久化去重后的开发门禁复验：[CP10-8 当前门禁](CP10-8/quality-current.txt) `npm run quality:check` 退出 0，**1,231/1,231**；首次并行时序失败经定向 10/10 后完整复验通过，敏感扫描 1,497 个文件无发现，`npm audit` 0 vulnerabilities，`git diff --check` 通过。该结果仍为未冻结开发工作树，完整阶段 **0/9**，不能作为正式发行声明。

2026-12-27 · [CP10-4 委派输入快照边界](CP10-4/dispatch-input-boundary.txt)：按 0025 验证 32 项、单项 32 KiB、合计 64 KiB，预期产物排除后计数，实际 UTF-8 内容字节在派发前二次校验；定向 9/9、执行回归 9/9。该项只关闭本地边界合同，不提升真实工具运行时、完整 F3 或正式发行。

2026-12-27 · [0132 真实桌面异常重连与换模](CP10-1/desktop-native-reconnect.txt)：同一窗口真实 Codex 两次发送、两代异常退出、第三代只回放；gpt-6.2-astra 的 BLUE 残片经重连恢复，gpt-6.3-astra 从 Corax 历史找回 marker。`events=321`、一组、两轮、一中断一完成、原生历史 RPC 为 0；旧进程组、端口和临时资产均核对。该项独立于 Provider `.env`，不关闭完整 F1 或发行门禁。

2026-12-27 · [0133 真实只读工具断线重连](CP10-1/local-tool-reconnect-live.txt)：一次隔离 Codex 工具轮在 WebSocket 断开期间完成，重连补放 8 条事件，检查原请求回执去重、异文拒绝和零原生历史 RPC；Runner 正常关闭。另有定向 Runner 回归 1/1、开发包四次零业务轮生命周期和 `.env` 零请求结构检查。本次只关闭真实只读工具重连分项，不代表完整 F1、真实写入去重或整行 01-B 通过。

2026-12-27 · [0131 同窗重连](CP10-1/desktop-runner-reconnect.txt)：Runner 异常退出后，用户点击重连可回到原组；原组缺失时不会切到最新对话。macOS 调试窗口两次异常退出，三代 Runner、一组、两次发送、一次中断、一次完成，草稿恢复。原生端用离线替身；[开发门禁](CP10-8/quality-current.txt) **1,231/1,231**，独立真实 Codex 双轮、macOS 临时签名构建与生命周期通过。完整阶段 0/9。 [实现与验收差距](implementation-status.md)。

2026-12-27 · [0130 临时线程与断线重查](CP10-1/local-carrier-tool.txt)：修复原生线程回执编号冲突。受控 10 种异常及明确拒绝重试通过。真实只读工具仅执行一轮，原探针未通过；停机只读复算从第 36 条补齐 8 条，44 条事件一致，未重发。[开发门禁](CP10-8/quality-current.txt) **1,227/1,227**，Codex 双轮、macOS 开发包与生命周期通过；9 阶段仍无整阶段验收通过。 [实现与验收差距](implementation-status.md)。

2026-12-27 · [侧栏按实例定位与两批三模型回放](CP10-5/sidebar-instance-focus.txt)：同名执行者定向查看、断线与补放、双语窄栏及重试归属已在受控窗口验证。两批停机记录各 22 个事件，分别核对侧栏、用量和实现图，无新增模型请求。[当批开发门禁](CP10-8/quality-current.txt) **1,214/1,214**，[桌面壳启动校验与开发包](CP10-8/runtime-validation.txt) Rust 7/7、macOS 临时签名构建和包内生命周期通过。正式退出仍为 0/9。 [实现与验收差距](implementation-status.md)。

2026-12-27 · [CP10-8 post-sign 普通资产回归与 CP10-2 composer 上下文边界](CP10-8/quality-current.txt)：post-sign 阶段继续复核普通 runtime/license 资产，定向 package-preflight **6/6**；composer 查询绑定 Runner 实例、workspace 和 refresh generation，定向 **20/20**。全仓质量门禁 **1,212/1,212**，敏感扫描 1,475 文件，npm audit 0 vulnerabilities；该项不提升第二真实运行时或正式退出，仍为 0/9。

2026-12-27 · [CP10-5 运行 Agent 侧栏与 CP10-8 历史质量门禁](CP10-5/sidebar-running-agents.txt)：workspace 侧栏显示所有未结束执行实例、unknown 断线实例以及角色/步骤/模型/实时状态，定向 Sidebar/AgentMonitor **9/9**，Desktop UI TypeScript 通过；`npm run quality:check` 退出 0，**1,209/1,209** 测试通过，敏感扫描 1,471 文件，npm audit 0 vulnerabilities。签名 identity 参数已覆盖 ad-hoc fallback 和单 argv 传递，但未使用真实证书，正式退出仍为 0/9。

2026-12-27 · [CP10-8 历史质量门禁](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，**1,206/1,206** 测试通过，lint、格式、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,467 文件）和 npm audit（0 vulnerabilities）通过；Vite 主块仅有既有体积提示。未读取或调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-7 workflow graph hash 绑定](CP10-7/workflow-graph-hash.txt)：报告绑定现在要求 WorkflowGraph.hash 与 PlanRevision.hash 一致；伪造 graph hash 时 report/revision evidence 均 fail closed，定向 5/5、Desktop TypeScript 和 Prettier 通过。该项只补强本地 provenance，不提升真实 F2、人工核图或 0/9 发行门禁。

2026-12-27 · [CP10-8 历史质量门禁](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，**1,205/1,205** 测试通过，lint、格式、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,466 文件）和 npm audit（0 vulnerabilities）通过；Vite 主块仅有既有体积提示。未读取或调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-2 compact 能力握手 fail-closed](CP10-2/compact-capability.txt)：模式查询错误或重复时不宣称 `compact`，也不发送 `thread/compact/start`；定向 45/45、Runner TypeScript 和 Prettier 通过。该项只收紧本地能力边界，不提升真实第二运行时、Windows 或 0/9 发行门禁。

2026-12-27 · [当前 `.env` 真实 Provider 复验](CP10-3/paired-api.txt)：一次隔离 `--live` 批次完成 `api1 · gpt-6.3-astra` 规划与 `model1`/`model2` 各一次执行，22 个事件、2 个步骤、2 个产物、4 个实现图动作，`nativeTurns=0`；仅计 CP10-3 Provider 分项，不提升真实 Codex、第二 Harness、九格矩阵或 0/9 发行门禁。

2026-12-26 · [CP10-5 child lineage 缺失 root 回归](CP10-5/child-lineage-missing-root.txt)：已登记 child 在父轮次切换后缺失 `rootTurnId` 仍正确归属，未登记 child 保持 detached；Runner 定向 6/6，相关组合 33/33。该项不提升真实上游时序、完整 F3、第二 Harness、Windows 或正式退出 0/9。

2026-12-26 · [CP10-8 质量门禁批次（历史）](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,203/1,203 测试通过，lint、格式、类型检查、构建、敏感扫描（1,465 文件）和 npm audit（0 vulnerabilities）通过；Vite 主块仅有既有体积提示。未调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-7 导出回执状态](CP10-7/diagram-export-receipt-status.txt)：导出回执区分 `saved`、确定的 `failed` 和丢失/错配回包的 `unknown`；定向回归 2/2，Desktop diagram smoke 退出 0，unknown 使用状态提示且不显示失败 alert。该项不提升 Windows、正式签名/安装生命周期、人工核图或正式退出 0/9。

2026-12-27 · [CP10-3 重复执行者协议边界](CP10-3/duplicate-executor-boundary.txt)：协议与 Runner WebSocket 定向 **11/11**；相同 `executor` / `secondExecutor` 在 decode 前返回 `invalid_command_envelope`，thread/turn 均为 0。该项只固定本地 fail-closed 边界，不提升真实 18 场景、第二 Harness 或正式退出 **0/9**；未调用 `.env` 三模型。

2026-12-27 · [CP10-7 实现报告来源完整性](CP10-7/report-provenance-completeness.txt)：Runner/Desktop 定向 9/9，显式源码子集带 `source_partial`，混合非源码 artifact 时完整源码集合不误报 partial，无 partial gap 时遗漏已确认源码回执会被拒绝；类型检查和 `git diff --check` 通过，对应全仓质量门禁 1,200/1,200、敏感扫描 1,461 文件、npm audit 0 vulnerabilities。该项是本地 provenance 合同，不证明真实 F2、人工核图或正式发行。

2026-12-27 · [CP10-1 历史列表存储失败边界](CP10-1/history-list-failure.txt)：`session.list` 注入持久化异常时返回稳定 `history_unavailable`，定向 6/6，Runner TypeScript 通过；该项是本地 fail-closed 合同，不证明真实异常退出、外部 runtime 或正式发行。

2026-12-27 · [Provider 配置边界复核](implementation-status.md)：`.env` 的 `api1`、`model1`、`model2` 仅供显式 `paired-provider-smoke.ts --live` 探针；桌面 Runner 的 Provider 必须走 `provider.manage`、项目设置和系统凭据库。该项不调用模型、不提升 CP10-3 或第二 Harness 的验收状态。

2026-12-27 · [CP10-6/CP10-7 证据术语复核](implementation-status.md)：`local/real` 与 `synthetic/stub` 的含义已在工作流和总结验收文件统一说明；本地 F2 定向 2/2，通过但不计为真实 F2 或人工核图。

2026-12-27 · [Provider 探针权限边界](implementation-status.md)：`--live` 仅接受 owner-only `.env`（当前 `0600`），生产 Runner 不从 `.env` 读取凭据；未调用模型。

2026-12-27 · [CP10-4 Corax 观测序号与累计量重置](CP10-4/observation-seq-reset.txt)：桌面投影定向 19/19，普通 Agent 与独立总结者均按更高 Corax seq 接受相同或更低累计量的新用量，旧序号事件不能清除最新读数。该证据只验证本地事件排序，不证明上游采样新鲜度、真实多运行时或模型调用。

2026-12-27 · [CP10-8 包清单闭集回归](CP10-8/package-preflight.txt)：包 preflight 定向 4/4；manifest 现在拒绝 required assets 之外的额外条目，同时保留缺失、重复、路径、摘要和签名阶段校验。该项只强化离线资产合同，不证明安装器、Windows 或正式签名发行。

2026-12-27 · [CP10-8 质量门禁批次（历史）](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,201/1,201 测试通过，lint、格式、类型检查、构建、敏感扫描（1,461 文件）和 npm audit（0 vulnerabilities）通过；Vite 主块仅有既有体积提示。未调用 `.env` 三模型，正式退出仍为 0/9。

2026-12-27 · [CP10-8 macOS bundle 生命周期分项](CP10-8/macos-bundle-lifecycle.txt)：在隔离临时 `Applications` 目录完成开发 `.app` 复制、替换、回退、删除和包内 runtime 生命周期；用户数据保留、进程与 4310 端口清理通过。两次为同一 0.9.0 开发包副本，不计安装器、Windows、正式签名/公证或正式发行。

2026-12-27 · [CP10-1 工具活动重放去重](CP10-1/tool-stream-replay.txt)：`session-stream.test.ts` 定向 9/9，覆盖工具活动、`agent.observed`、持久页 replay 与 live 重复。该证据只关闭桌面事件合同缺口，不计真实工具执行、真实断线时序或外部 runtime 增量导入。

2026-12-27 · [CP10-0 receipt 硬链接和缺失错误码回归](CP10-0/backup-verify.txt)：只读备份/迁移专项 20/20；备份文件和 receipt 的符号链接/硬链接均拒绝，缺失 receipt 固定为 `backup_not_found`。同批完整质量门禁 1,194/1,194，仍不改变 0/9 正式发行门禁。

2026-12-27 · [CP10-3/CP10-7 选模、编排和三种报告策略组合回归](CP10-3/local-selected-matrix-report.txt)：`manual/workflow/changes` 三种报告策略下，显式选模、同组提案审阅、批准执行、workflow graph、实现报告和冷回放 24/24；完整质量门禁 1,193/1,193。仅为合成 Codex/隔离 Runner 证据，不计真实 18 场景、第二 Harness 或发行退出，正式门禁仍 0/9。

2026-12-27 · [CP10-1 并发外部导入](CP10-1/concurrent-import.txt)、[CP10-2 未登记运行时 admission](CP10-2/runtime-admission.txt)及[CP10-8 包 preflight 合同回归](CP10-8/package-preflight.txt)：新增本地 fail-closed/串行化回归，分别为 5/5、4/4、4/4；没有调用 `.env` 三模型。它们补强的是 Runner 与包资产合同，不提升真实第二 Harness、真实外部 runtime、Windows 或 0/9 正式发行状态。

2026-12-27 · [CP10-3 低频真实 provider 复验](CP10-3/paired-api.txt)：独立批次的两个目录请求和 `api1 · gpt-6.3-astra` 规划请求均为 HTTP 200，但固定提案校验再次停止；`model1`/`model2` 未调用，无审批、dispatch 或文件写入。该结果只记录真实规划可达性和模型输出差异，不计真实执行或策略矩阵通过。

2026-12-27 · [CP10-3 修正风险边界后的真实 provider 复验](CP10-3/paired-api.txt)：`api1 · gpt-6.3-astra`、`model1`、`model2` 各完成一次 HTTP 200 请求，隔离 Runner 产生 22 个事件、2 个步骤、2 个产物和 4 个实现图动作。该批次只推进真实 HTTPS Provider 分项，不替代原生 Codex、第二 Harness、九格矩阵或正式发行门禁。

2026-12-27 · [CP10-8 包级 asset manifest/preflight](CP10-8/package-preflight.txt)：macOS arm64 `tauri:build` 退出 0，11 项资产清单写入 Resources，签名后只读复核和 `codesign --verify --deep --strict` 通过；主程序 pre-sign 摘要范围已记录。该证据仍是未冻结开发包，不改变 0/9 正式发行门禁。

2026-12-27 · [CP10-0/CP10-8 备份错误边界补强与质量复验](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,186/1,186 测试通过；[只读备份专项](CP10-0/backup-verify.txt) 19/19，覆盖损坏 SQLite、workspace 错配及备份/receipt 链接资产拒绝。没有开放 restore、覆盖或公开 RPC，不改变 0/9 正式发行门禁。

2026-12-27 · [CP10-0 persistence 只读备份验证](CP10-0/backup-verify.txt)：`SqliteStore.verifyBackup(name)` 只读核对已登记 backup receipt、SHA-256、SQLite 完整性、schema 链和事件边界；定向 16/16。没有开放 restore、覆盖或公开 RPC，不改变正式发行门禁。

2026-12-27 · [CP10-8 Runner shutdown 回归后的全仓门禁](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,179/1,179 测试通过，敏感扫描 1,443 个文件无发现，npm audit 0 vulnerabilities；本轮未调用 `.env` 三模型。仍是未冻结 macOS 开发证据，不改变 0/9。

2026-12-27 · [CP10-8 新增回归后的全仓门禁](CP10-8/quality-current.txt)：`npm run quality:check` 退出 0，1,176/1,176 测试通过，敏感扫描 1,441 个文件无发现，npm audit 0 vulnerabilities；本轮未调用 `.env` 三模型。仍是未冻结 macOS 开发证据，不改变 0/9。

2026-12-27 · [CP10-4 Runner 停机首包回放](CP10-4/handoff-shutdown-replay.txt)：第二包 pending 时走真实 `stopRunner()` shutdown drain，重开只恢复首包事实并收敛为单个 `turn.failed`，无自动重试、完整回答或重复事件；17/17 通过。仅为本地 Abort/SQLite 合同，不替代真实第二运行时。

2026-12-27 · [CP10-0 迁移完成回执与恢复](CP10-0/workspace-migration-receipt.txt)：`planned` 发布后可按回执与快照边界恢复，目标不符和无回执冲突均 fail closed；完成状态摘要格式、无源目标与链接保护也有回归，专项 11/11。该证据不把后续正常追加事件误判为篡改，也不替代真实安装包升级/回退或 Windows。

2026-12-27 · [CP10-5 terminal-first child 回放](CP10-5/terminal-child-replay.txt)：首个保留 child 事件为终态时，侧栏仍保留 child、终态和父子位置；定向 26/26 通过。仅增强 UI 投影合同，不提升真实嵌套或跨运行时门禁。

2026-12-27 · [CP10-3 本机显式选模九格复验](CP10-3/local-selected-matrix.txt)：`local-selected-matrix.test.ts` 退出 0，9/9；没有调用 `.env` 模型。该结果只补强受控 Runner/SQLite/文件代理合同，不改变真实 CP10-3 18 场景和总体 0/9 发行结论。

2026-12-26 · [watchdog 清理复验](CP10-8/quality-current.txt)：按 manifest 已核验身份收紧桌面 smoke 超时强杀，定向 F1/生命周期 34/34、完整质量门禁 1,175/1,175 通过；不改变 0/9、双平台和正式发行缺口。

2026-12-26 · [CP10-3 真实规划探针复验](CP10-3/paired-api.txt)：`api1 · gpt-6.3-astra` 的目录和规划请求均返回 200；固定提案等值检查发现模型补充风险后停止，未调用 `model1`/`model2`，因此不计真实执行或策略矩阵通过。

2026-12-26 · [最终开发门禁复验](CP10-8/quality-current.txt)：全仓 1,175/1,175，`rust:check`、Codex 临时双轮、桌面生命周期、macOS arm64 打包和 adhoc 签名完整性通过；包内 `.env*` 为 0。本轮未调用 `.env` 三模型。该结果仍是未冻结 macOS 开发证据，Windows、第二真实 Harness、完整 F2、人工核图、正式签名公证和安装生命周期未齐，未发行。
2026-12-27 · [CP10-1 受控外部增量导入后原组续聊](CP10-1/external-incremental-import.txt)：新增一轮后显式导入只追加新增消息，重复导入保持幂等；导入后发送沿原 native thread `resume`，Runner 重开后仍保持同一 Corax session 和 native ID，定向 current-history/native-continuation/native-history **31/31**；不调用模型。该证据关闭 Runner/SQLite binding/import anchor、重复导入和导入后续聊的受控合同，真实外部 runtime 的新增消息和桌面互通仍为 `not_run`。
2026-12-26 · [CP10-0 升级/回退夹具复验](CP10-0/settings-upgrade.txt)：`verify-upgrade.mjs` exit 0，固定旧源码两次升级打开、两次回退打开、旧版拒读新库和合成设置隔离通过；仍不计真实安装器、Keychain、外部账户或 Windows。
2026-12-26 · [CP10-3 受控双执行者冷审复验](CP10-3/paired-api.txt)：`--offline-restart` exit 0，重开后不重复规划，两个受控执行者各执行一次，15 条事件、2 个产物、4 个实现节点，原生轮次为 0；不访问 `.env`，不替代真实 provider 验收。

2026-12-27 · [0120 真实同组停止、切项目和 Runner 崩溃恢复](CP10-1/local-stop-project-crash.txt)：两个同名项目、五个进程、六轮 Codex，未访问原生历史。正文区分已停止、生成失败和重启前未确认完成。[0121 第 145 条恢复与模型下架](CP10-1/oldest-model-recovery.txt)双语受控窗口通过。见[开发门禁](CP10-8/quality-current.txt)与[实现差距](implementation-status.md)。
2026-12-27 · [0122 桌面同组停止、切项目与完全退出后换模](CP10-1/desktop-f1-restart.txt)：真实 Codex 批次已通过一次，严格模型调用限制下本轮以合成窗口复跑清理和历史校验；两个窗口、四代 Runner、A/B/A、停止、重开和换模证据分列。
2026-12-27 · [0123 中断事实与历史裁剪](CP10-1/history-truncation.txt)：完整公开回复不再因单纯停止或失败产生截断，超额、窗口和未确认内容仍会标记；真实 A 库只读复算不变。

2026-12-27 · [0119 独立只读执行者追加指令](CP10-5/worker-steering.txt)：真实 Codex 一次目标轮次受理，45 条事件回放一致。受控窗口追加、重连、定向重试和兄弟隔离通过；等待回执时仍能停止。当前前台计时因焦点丢失受阻。[开发门禁](CP10-8/quality-current.txt)与正式发行分开。

2026-12-27 · [0118 支付并发与测试顺序](CP10-7/payment-race-and-test-order.txt)：同组七次桌面启动，固定样例每版 7 项，复现 V1 并发记账和通知两次、V2 各一次；8 份图导出、原库和隔离备份重开通过。实现图提示测试结束后记录的变更。模型为替身，独立测试不计作图覆盖。见[开发门禁](CP10-8/quality-current.txt)。

2026-12-27 · [0117 只读交接的首份回执](CP10-4/handoff-first-receipt.txt)：第二次响应返回前已有首包模型和用量；停止、失败、重开仍可查，完整成功时两份各显示一次。专项 43/43、两个 macOS 受控窗口及[开发门禁](CP10-8/quality-current.txt)通过。接口为替身，未替代真实跨运行时验收。

2026-12-27 · [0116 按本地提问查找旧组](CP10-1/message-search.txt)：侧栏可主动查找当前项目中自己问过的话，结果不受已加载列表限制。145 组隔离库、双语三宽受控窗口、两项目三代 Runner 分别通过。v1 新增只读 `session.search`，SQLite v3 不变。见[开发门禁](CP10-8/quality-current.txt)。

2026-12-27 · [0115 重试后换模、修订和恢复](CP10-7/paired-retry-recovery.txt)：同一项目与对话七次启动，guard 在写入意图前定向重试，notify 仅执行一次。两次重连，交接引用第 2 次尝试，原库、备份和恢复库 42 条事件一致。离线替身，未新增真实模型请求。见[当前差距](implementation-status.md)和[开发门禁](CP10-8/quality-current.txt)。

2026-12-27 · [0114 最近五条与跨项目续聊](CP10-1/recent-five.txt)：旧的选中组或活动组不占前五，展开保留选择，换模续聊后原组回到首位。双语三宽列表和跨项目为独立受控窗口。[开发门禁](CP10-8/quality-current.txt)全仓 1,147/1,147，真实 Codex 标准双轮、macOS 临时签名打包及生命周期通过。[实现与验收差距](implementation-status.md)按 36 项和五步走查分列，尚未发行。

2026-12-27 · [0113 API 实例回执与文件追溯](CP10-4/paired-history-replay.txt)：0112 真实历史在桌面组件静态回放通过；三种 callId 错配拒收。另用合成数据在 macOS 窗口核实同名跨运行切换，无新增三模型请求。

2026-12-26 · [0112 真实 API 规划与同组冷续办](CP10-3/paired-api.txt)：`api1 · gpt-6.3-astra` 一次规划请求返回 200，固定样本仅与三项新增风险不符，严格复核停止。原组重开不重发规划，由测试客户端以 `local_user` 提交审批后 `model1`、`model2` 各一次完成两份固定单文件创建。保留首次失败记录和续办记录，不能计作 03-A 矩阵、第二工具运行时或桌面贯穿通过。

2026-12-26 · [0111 macOS 开发门禁与生命周期](CP10-8/quality-current.txt)：全仓 1,147/1,147，Rust 检查、adhoc 签名包、生命周期回归通过。该结果确认本机开发包可构建和启动，不关闭真实运行时、Windows、冻结候选或发行检查；完整差距见[实现与验收差距](implementation-status.md)。

2026-12-26 · [0110 同组 API 执行者定向重试与断线回放](CP10-3/paired-intervention.txt) · macOS 真实桌面窗口、Runner、SQLite 与 WebSocket；固定离线 API 适配器。两个不同连接的执行者中只对 guard 做一次用户定向重试，notify 保持单次完成；三份 callId、12 条运行事实和两次断线回放得到 completed graph。仅关闭受控 API 子项，不扩大 CP10-3、CP10-5 或 CP10-6 整体状态。

2026-12-26 · [0109 编排与原生两版图](CP10-7/paired-recovery.txt) · 版本列表和相邻比较注明来源。原组修订后隔离恢复，原库、备份、恢复库各 38 条事件，回看零重发。离线受控分项，见[五步走查的剩余差距](implementation-status.md)。

2026-12-26 · [0108 同组换模追问](CP10-7/paired-followup.txt) · 从编排图回填修订草稿时带上已核实的运行、步骤、尝试及文件回执。五次受控桌面启动通过，交接内容与实际请求核对一致。原生和 API 均为离线替身，详见[实现与验收差距](implementation-status.md)。

2026-12-26 · [0107 实现与验收差距](implementation-status.md) · [实现图测试回执](CP10-7/native-test-trace.txt)可展开该次命令与已保留的输出，轮次中断与测试退出码分别显示。原组重开与备份恢复使用离线替身，真实超时记录只读复算，未补记通过。协议 v1 和 SQLite v3 不变。

2026-12-26 · [0106 实现与验收差距](implementation-status.md) · [三次桌面启动](CP10-5/paired-desktop.txt)：同名执行者可按连接和调用号区分；[API 执行回执](CP10-4/api-attempt-receipts.txt)按成功尝试展示服务返回模型与用量，不推算窗口或费用。离线替身通过，真实服务另验。v1 新增可选成功事实字段，SQLite v3，需前后端配套，回退用升级前备份。

2026-12-26 · [0104 实现与验收差距](implementation-status.md) · [双 API 执行与原组冷审](CP10-3/paired-api.txt)：发送旁选主模型，明确编排并勾选已配置的 API 执行者后，可再指定一个不同的 API 引用；重启后可在原组审阅最近完成的未审 API 提案，启动仍需单独授权。[0103 实现图](CP10-7/nested-sources.txt)允许手动选定子目录源码。现为 0.9.0 开发工作树，真实工具交接、完整走查和双平台发行仍未验齐。

2026-12-26 · [0102 实现差距与未过项](implementation-status.md) · [真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)：同组并行两步，指定一步重试，逐实例用量与终图核对通过，模型意见为需复核。[macOS 开发门禁](CP10-8/quality-current.txt) 1,129/1,129，临时签名包两项目四次启动通过。第二运行时、完整走查和双平台发行门禁未齐，未发行。

2026-12-26 · [0101 macOS 开发门禁](CP10-8/quality-current.txt)：全仓 1,129/1,129，敏感扫描 1,353 个文件无发现，依赖审计零漏洞。arm64 开发包临时签名完整性及两项目四次启动通过。本次真实 Codex 临时只读双轮通过，0099 首轮超时另列。此前默认实机窗口第三轮及独立原生报告窗口均超时，失败现场保留。未冻结候选，Windows、正式签名公证和安装生命周期未验，未发行。

2026-12-26 · [0093 发送旁选模与双向首发](CP10-2/composer-recipient-state.txt)受控窗口通过。[真实 F2 同组四轮](CP10-2/native-payment-window.txt)完成既有文件修改、Agent 同轮测试与 Diff、拒绝、重复答复、取消后原组继续和五分钟过期。[实机生成图窗口](CP10-7/test-receipt-boundaries.txt)另一次未等到正常终态，未生成图。四轮只读重算和替身支付重启窗口另列，不能补足实机失败。

2026-12-26 · [0087 同组 A → B → A](CP10-1/model-roundtrip-0087.txt)真实 Codex 只读验证通过，四次进程启动、三个临时载体、三轮对话，原生历史接口调用为零。两个模型同属 Codex。见[本次开发验证](CP10-8/native-test-evidence-build.txt)。

2026-12-26 · [CP10-3 发送旁选模首格复验](CP10-3/create-matrix.txt)：零轮次预检确认固定模型在目录中，载体默认值只作诊断。真实 `suggest/adaptive` 轮次使用 `sunhub/gpt-6.2-sol` 与默认 effort `low`，启动后以 `httpConnectionFailed` 结束，无完成、审阅、运行或产物。Runner 已停止，失败项目保留。完整同批九格未通过，按门禁停止本批。

2026-12-26 · [0087 原生测试回执](../../decisions/0087-native-test-evidence.md)修复五类未标出的证据缺口。[报告与冷重开](CP10-7/test-receipt-boundaries.txt)和[工作流投影](CP10-6/workflow-projection-recovery.txt)联合 22/22。[0086、0087 开发验证](CP10-8/native-test-evidence-build.txt)全仓 1082/1082。真实 Codex 临时只读双轮通过。macOS 调试窗口以替身复验最近五条、展开第六条和支付回调重启换模，原库与备份重放各 19 条，零新增。开发包为临时签名，尚未发行。

2026-12-26 · [0084](../../decisions/0084-retire-handoff-preview.md) 和 [0085](../../decisions/0085-off-page-import.md) 已完成本批开发验证。[换模后立即作废旧交接预览](CP10-2/retire-handoff-preview.txt)，新提交独立确认，迟到回包不能补发。[主动重复导入页外已有组](CP10-1/off-page-import.txt)，回到原本地组并保留分页、编号和草稿。[前台合成观测](CP10-4/selection-observation.txt) 400/400，四组各 100 次，最高 P95 41.38 ms。见[0084、0085 开发包 1068 项](CP10-8/selection-import-build.txt)。临时签名包两项目四次启动，零业务轮；真实运行、Windows 与正式发行门禁未齐。

2026-12-26 · [0083](../../decisions/0083-payment-model-resume.md)：[0083 支付修订中换模续聊](CP10-1/payment-model-resume.txt)。从发送旁切换同连接的两个替身模型，活线程不补送历史，退出后从侧栏打开旧组再发送，只带首轮已确认问答。原库与备份均恢复第二个模型，零新增事件和业务请求。见[0083 开发包 1065 项](CP10-8/payment-model-build.txt)，未正式发行。

2026-12-26 · [0081](../../decisions/0081-diagram-feedback-followup.md)：[0081 节点意见与换模追问](CP10-7/diagram-feedback-followup.txt)，带入最后保存的节点意见，由用户编辑发送，未发送的意见不进入换模历史。[0082](../../decisions/0082-reporter-navigation.md)：[0082 从意见定位独立总结者](CP10-7/reporter-navigation.txt)，可从上下文返回原图、节点和意见入口。合并验证见[0081、0082 开发包 1063 项](CP10-8/diagram-feedback-build.txt)，未正式发行。

2026-12-26 · [0078](../../decisions/0078-current-turn-delegation.md)：[0078 本轮不委派](CP10-3/current-turn-delegation.txt)，仅限制当轮，下一轮沿用原设置。[0079](../../decisions/0079-plan-connection-identity.md)：[0079 审阅前核对连接](CP10-6/plan-connection-identity.txt)，同名模型只换连接也列出前后编号。[0080](../../decisions/0080-running-instance-default.md)：[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)，手选后保持原尝试。合并验证见[0078～0080 开发包 1058 项](CP10-8/plan-monitor-build.txt)，未正式发行。

2026-12-26 · [0076](../../decisions/0076-live-native-handoff.md)：[0076 在线交接去重](CP10-1/live-native-handoff.txt)，已受理后失败仍需重新确认，同一在线线程只补送未收到的工作流结果。[0077](../../decisions/0077-recent-run-recipients.md)：[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)，按首次事件号核对最近 32 轮的原生模型和推理档位或 API 连接。合并验证见[0076、0077 开发包 1054 项](CP10-8/live-native-build.txt)，未正式发行。

2026-12-26 · [0074](../../decisions/0074-native-handoff-recipient.md)：[0074 换模失败与重新选择](CP10-2/native-recipient-return.txt)，取消或失败后可恢复相同原生模型和推理档位，再次手动发送需重新确认。[0075](../../decisions/0075-recorded-api-connections.md)：[0075 同名实例与连接编号](CP10-5/api-connections.txt)，主轮次和执行步骤分别标明请求与计划指定的连接。合并验证见[0074、0075 开发包 1049 项](CP10-8/recipient-connections-build.txt)。

2026-12-26 · [0072](../../decisions/0072-payment-restart-and-instance-focus.md)：[0072 原库重开与备份恢复](CP10-7/payment-original-restart.txt)、[0072 长列表实例定位](CP10-5/instance-focus.txt)。[0073](../../decisions/0073-attempt-time-and-native-report.md)：[0073 本地校验计时](CP10-5/attempt-clock.txt)、[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)。合并验证见[0072、0073 开发包 1045 项](CP10-8/payment-restart-build.txt)。

2026-12-26 · [0071](../../decisions/0071-model-identity-and-return.md)：[0071 重开后切回原模型](CP10-1/return-model-window.txt)、[0071 同名连接与搜索](CP10-2/connection-labels.txt)、[0071 开发包 1044 项](CP10-8/model-identity-build.txt)。隔离窗口、真实只读双轮与开发包分列。

2026-12-26 · [0070](../../decisions/0070-visible-status-and-branches.md)：[0070 按可见状态筛选](CP10-1/visible-status.txt)、[0070 重选临时显示的父实例](CP10-5/reselect-parent.txt)、[0070 同终点分支与箭头](CP10-7/joined-branches.txt)、[0070 开发包 1043 项](CP10-8/visible-status-build.txt)。开发验证与正式发行分列。

2026-12-26 · [0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)和[F2 两版逐例核验](CP10-7/payment-case-results.txt)通过，定向 13/13，全仓 1042/1042。macOS 调试窗口使用原生替身；本次只改探针、测试和文档，未重新打包。

2026-12-26 · [0068](../../decisions/0068-workflow-return-executor.md)：[0068 原连接回选与重新审阅](CP10-3/return-executor.txt)、[0068 节点回选与失效只读](CP10-6/return-executor-window.txt)、[0068 前台合成流 400/400](CP10-4/workbench-observation.txt)。实机运行时、受审新建和发行状态分列。

2026-12-26 · [0067](../../decisions/0067-workbench-view-continuity.md)：[最近五条与筛选](CP10-1/filtered-history.txt)、[正文与侧栏](CP10-4/replay-view.txt)、[离页与改派](CP10-6/workflow-position.txt)、[生成期间切版](CP10-7/generation-selection.txt)；[0067 工作台开发包 1033 项](CP10-8/view-continuity-build.txt)。受控桌面场景与实机门禁分列。

2026-12-26 · [0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)，定向 61/61；[0066 开发包 1033 项](CP10-8/restart-model-build.txt)。模型回放使用受控客户端，真实只读双轮不覆盖活动中断。

2026-12-26 · [0065 流式中断和换模型续聊](CP10-1/active-local-restart.txt)：离线原生端，三个独立 Runner，定向 39/39，全仓 1030/1030。真实 Codex 活动轮崩溃、包内业务和双平台发行另验。

2026-12-26 · [选模错误与引用判定](CP10-2/selection-policy.txt)、[两次重连及漏收补放](CP10-5/intervention-replay.txt)。[0064 开发包 1027 项](CP10-8/routing-replay-build.txt)；[0063 开发包 1025 项](CP10-8/opt-out-build.txt)。真实 Codex 临时双轮与 macOS 包内四次零轮启动分列。系统锁屏，缺最终前台样本；未冻结发行候选。

2026-12-26 · [冷启动选模](CP10-2/cold-selection-labels.txt)、[断线后定向重试](CP10-5/intervention-window.txt)、[实现图比较范围](CP10-7/comparison-coverage.txt)及[全仓 1023 项与 macOS 开发包](CP10-8/intervention-build.txt)。真实 Runner 的并发窗口使用隔离原生替身；实机受审九格、第二真实工具运行时和正式发行条件仍未满足。

2026-12-26 · [Corax 本地显式选模九格及全仓 1018 项](CP10-3/local-selected-matrix.txt)：同组从普通对话换模型进入编排，每格核对作者、候选执行者、审阅和唯一产物，主线程 5 格、独立线程 4 格。原生端为替身，真实 Runner 与文件代理。实机受审九格仍未通过。

2026-12-26 · [0058 连续新增时找回中间对话](CP10-1/history-page-coverage.txt)、[0059 工作流重试身份](CP10-6/workflow-binding.txt)：本地分页 21 项、工作流 40 项通过，包含失败复现与修复后复验。[全仓 1009 项及 macOS 开发包](CP10-8/project-monitor-build.txt)通过，含真实 Codex 临时双轮、支付夹具双窗口重开和包内四次零业务轮启动。受审新建[首格发送前停止](CP10-3/create-preflight.txt)，独立预检发现固定样本在目录中但与当前载体默认值不同；九格未通过。

2026-12-26 · [同名项目来源隔离](CP10-4/local-sources.txt)、[三代 Runner 的侧栏和本地换模续聊](CP10-5/project-monitor.txt)、[快捷提示、权限弹层、放大图和审批位置](CP10-8/covered-window-recheck.txt)通过隔离开发验证。前台计时仍为隐藏失焦、零有效样本，需独立复测。

2026-12-26 · [0057 CP10-3 真实矩阵失败诊断](CP10-3/matrix-diagnostics.txt)及[开发包](CP10-8/matrix-diagnostics-build.txt)：失败收尾日志只增加最后一条运行事实的安全状态和枚举细节，不改变固定断言、重试、等待门槛或产品运行时；定向 4/4，全仓质量门禁 996/996 通过。真实矩阵失败仍按外部模型稳定性与探针边界记录，不能提升为 CP10-3 通过。

2026-12-26 · [0056 审批响应失败与终态失败卡片语义](CP10-2/approval-response-rendering.txt)及 [Trajectory 回执语义](CP10-2/trajectory-approval-rendering.txt)：生产审批卡与轨迹面板双语验证通过；响应提交失败的待处理卡保留拒绝/取消动作，终态失败和取消回执均不显示错误的回合中断或重试动作。Runner 与 projection 定向 21/21，macOS 窗口 smoke 通过。真实原生写入、Windows 和发行门禁仍另列。

2026-12-26 · [0055 用户消息后的最近列表顺序](CP10-1/recent-message-order.txt)：持久化 `message.created` 立即更新 workspace 会话时间，桌面收到 live `message.created` 后立即刷新列表且不等待 `turn.started`；定向回归 11/11、macOS `--local-history` 窗口 smoke 通过。完整前台发送、Windows 和发行门禁仍另列。

2026-12-25 的[用户修正与验收范围](../../decisions/0027-corax-conversation-and-model-selection.md)新增统一模型选择、Corax 本地 resume 及 workspace 最近五条列表。00-B/C、01-A/B/C/D/F、02-C/D 与 08-B 按此定义补验，旧原生恢复记录保留当时范围。[本地历史](CP10-1/local-history.txt)、[统一菜单](CP10-2/unified-model.txt)及[重启进程门禁](CP10-0/restart-process.txt)已完成隔离 Runner、合成进程和 macOS 合成客户端窗口的开发验证。[真实模型跨进程本地续聊](CP10-1/local-cold-model.txt)已单独通过。完整双平台场景及发行验收待验。

> **当前门禁声明（2026-12-26）**：1.0 仍在开发中，当前包版本为 0.9.0 macOS 开发包，未发行。Codex-only 的开发证据与隔离替身证据已持续归档；第二真实 Harness、真实原生写入、完整 F2、Windows 以及正式签名发行仍未满足。`api` 文本 provider 不计为第二 Harness。跨运行时边界遵循 [0026](../../decisions/0026-1.0-harness-release-boundary.md)，在前置条件齐备前保持 `blocked`，不得以模拟或 UI 展示提升状态。

**状态：开发验证中，未通过发行验收。** 本页定义怎样证明 [开发计划](../../PLAN_1.0.md) 和 [决策 0024](../../decisions/0024-native-agent-workbench.md) 已落实，不是通过报告。0.9 的 182 项测试、T3 Code 的录制样本、模拟协议和界面原型均不能替代 1.0 的实际结果。

2026-12-26 · [0088 Runner 原生审批](CP10-2/runner-approval-probes.txt)：真实 Codex 0.177.4 经 Runner WebSocket 完成隔离文件允许与拒绝，修复启动确认前审批事件的暂存与绑定，专项 21/21。首次拒绝超时也保留在记录中。此项只增加 Runner 审批通路证据，02-B 的既有 F2 修改、测试、完整响应矩阵及桌面闭环仍待验。

2026-12-26 · [0051 恢复当前对话的模型和连接](CP10-2/follow-model.txt)及[0052 原生只读审批回执](CP10-2/approval-feedback.txt)通过隔离验证。展开第六条后发消息，启动即更新最近列表。[全仓 988 项与 macOS 开发包](CP10-8/follow-approval-build.txt)通过，包内业务轮为零。[三个窗口场景未完成](CP10-8/covered-window.txt)，须在已解锁桌面复验。02-B、第二真实 Harness、完整实机矩阵与双平台发行仍未通过。

2026-12-26 · [0050 实例用量依据](CP10-4/context-reading-basis.txt)：真实零与缺报分离，补齐、断线和压缩期间不误报占比。历史、续聊和选模调试窗口通过，最终版前台计时因失焦、隐藏 blocked。[开发包](CP10-8/context-reading-build.txt)全仓 984/984、离线 Rust、真实 Codex 源码双轮、macOS 临时签名和四次无业务轮启动通过。08-A 未整体通过。

2026-12-26 · [0053 草稿与派发证据](CP10-6/attempt-dispatch.txt)、[图节点修订草稿](CP10-7/report-draft.txt)：空草稿回填、未派发/未绑定详情和双语 320/768/1440 窗口通过；已有输入不被覆盖，不自动发送。

2026-12-26 · [0054 清理路径和独立导出](CP10-7/cleanup-paths.txt)、[开发包门禁](CP10-8/cleanup-paths-build.txt)：try/catch/finally 18 项回归、四份落盘导出、固定 Mermaid/SVG 离线重开通过。真实业务场景、人工核图和发行门禁仍另列。

2026-12-26 · [真实 Codex 同线程双轮通过](CP10-8/root-focus-codex.txt)，源码标记测试与包内零业务轮分列。完整实机矩阵待验。

2026-12-26 · [根轮与弹窗开发包](CP10-8/root-focus-build.txt)全仓 980/980，离线 Rust、macOS 临时签名和两项目四次无业务轮启动通过。[审批与委派回归](CP10-5/root-ownership.txt)、[观测事件顺序](CP10-4/observation-order.txt)、[弹窗与回焦](CP10-8/modal-focus.txt)分别记录隔离验证。400/400 为调试窗口合成样本。08-A 和正式发行仍未通过。

2026-12-25 · [真实模型 A → B → A 往返](CP10-1/local-model-roundtrip.txt)通过四个独立 Runner：同组公开上下文携带 B 轮新增信息，切回 A 后准确回答；第四进程仅重开、回放和核对三条 Corax 回执及编号冲突，原生历史 RPC 为零。全仓质量门禁 983/983、敏感扫描和依赖审计通过。两个模型同属 Codex，第二真实 Harness、桌面完整 F1/F2/F3、Windows 和正式发行仍未满足。

2026-12-25 · [0047/0048 此前开发包](CP10-8/child-lineage-build.txt)：全仓 974/974，Rust、严格 ad hoc 签名校验与包内四次无业务轮启动通过；新增顶层/嵌套轮次冲突回归，定向子轮/容量/压缩 15/15。08-A 未整体通过，真实原生写入、第二真实 Harness、完整 F2/F3、Windows、正式签名公证和安装生命周期仍待验。

[此前侧栏与导出恢复开发包](CP10-8/export-recovery-build.txt)全仓 967/967、Rust、真实 Codex 同线程双轮、macOS 临时签名及两项目四次无业务轮启动通过。[侧栏重开](CP10-5/monitor-reload.txt)和[导出异常与文本替代](CP10-7/export-recovery.txt)补充隔离故障与双语窗口验证；本地历史与统一模型通过两组 320、768、1440px 复验。08-A 未整体通过。

此前 `npm run quality:check` 全仓 960/960，lint、格式、Runner 与 Desktop UI 类型检查、构建、敏感信息扫描及依赖审计通过。[CP10-7 导出安全回归](CP10-7/export-safety.txt)覆盖脱敏与危险结构拒绝；[CP10-5 双语拒绝提示](CP10-5/steering-unsupported-ui.txt)在合成 `monitor` 子阶段通过，[导入后本地续聊及统一模型窗口](CP10-1/local-import-window.txt)已从 `import_storage` 失败复验至 `--history`、`--local-history` 全程通过，含全量合成干预和双语三宽分页。真实多实例 05-B 未关闭。[该轮开发包](CP10-8/local-import-build.txt)通过真实 Codex 标准双轮、临时签名及两项目四次无业务轮启动。此前另有[包内真实临时五轮](CP10-8/f2-unbound-build.txt)开发证据，核对审批后受限创建、checksum、实现图和总结、报告脱敏、记忆往返、备份/隔离恢复、回放一致性及重启恢复；checksum 为确定性执行器，不计第二真实模型 Harness。[未绑定事件边界](CP10-5/unbound-event-boundary.txt)与[通知失败回退](CP10-7/payment-paths.txt)已有专项证据。08-A 仍未通过；完整 F2 场景、更多真实原生写入、第二真实 Harness、完整 F3、Windows 与正式发行门禁仍缺。

[0047 子轮归属复验](CP10-5/child-lineage.txt)修复了错根通知被写入下一轮的问题，定向 28/28；该版前台合成流 400/400，四组 P95 均低于 43 ms。[此前侧栏重开](CP10-4/monitor-foreground.txt)和[本地导入](CP10-4/local-import-observation.txt)的两批样本分别保留。

[0040 编排结果跨进程召回复验](CP10-1/workflow-cold-selected.txt)通过：真实 Codex 先提案、审批后单步只读校验，重启换模型后回答与运行事实逐项吻合，第三次只回放并核对回执。一个本地组、两个临时载体、两次派发，原生历史 RPC 尝试为零。

此前 [0042 / 0043 macOS 开发包](CP10-8/local-model-build.txt)全仓 943/943，离线 Rust、临时签名和两项目四次无模型启动通过。[旧模型失效后重选](CP10-2/local-model-recovery.txt)与[同名连接跨进程往返](CP10-2/local-handoff-source.txt)已完成隔离开发验证。

此前 [0041 macOS 开发包](CP10-8/local-unconfirmed-build.txt)全仓 940/940，离线 Rust、临时签名和两项目四次无模型启动通过。未确认发送仍可回看，重启换模型只携带已确认的问答。

[0039 macOS 开发包](CP10-8/live-workflow-build.txt)通过全仓 933/933、离线 Rust、临时签名和两项目四次无模型启动。此前[普通标记跨进程真实召回](CP10-1/local-cold-model.txt)一次通过，原生历史 RPC 尝试为零。[0040 编排结果召回](CP10-1/workflow-cold-probe.txt)离线通过，真实验收在首轮写出前停止，当时未重发；新项目复验见上。独立标准 Codex 冒烟首轮 httpConnectionFailed，未发送第二轮且未重试。完整桌面贯穿、原生权限、第二工具运行时及双平台发行仍待验，08-A 未通过。

此前 macOS 开发包见[编排续聊与 API 回执](CP10-8/workflow-api-build.txt)。最终全仓 883/883、离线 Rust、双语三宽窗口、macOS 临时签名及两项目四次无模型启动通过。[编排结果续聊](CP10-1/local-workflow-context.txt)和[API 逐包回执](CP10-4/api-response.txt)使用真实 SQLite、生产组件及隔离替身。首次夹具失败与两项超时及复验均保留，该轮真实模型、第二工具运行时、完整贯穿走查和双平台发行待验，08-A 未通过。

此前编排续聊与 API 回执版本的[前台合成流复验](CP10-4/workflow-api-foreground.txt)已取得同轮 400 项，三实例和状态 P95 均小于 42 ms。首次原命令未取得完整样本，诊断复测仅附加原始日志，未改源码或门槛。该结果属于当次 macOS 调试窗口，不替代真实多运行时、包内前台计时或 Windows 验证。

此前 macOS 开发包见[长历史窗口与终态模型沿用](CP10-8/public-history-window-build.txt)。全仓 861/861、离线 Rust、macOS 临时签名与两项目四次无模型启动通过。[长历史与模型验证](CP10-1/public-history-window.txt)包括 33,000 条增量和中断、失败后的桌面发送参数，原生端与业务客户端为替身。真实模型、第二工具运行时、完整业务走查和双平台发行仍待验，08-A 未通过。

此前 macOS 开发包见[统一模型、本地历史及恢复保护](CP10-8/local-history-build.txt)。2026-12-25，全仓 855/855、离线 Rust、macOS 临时签名及两项目四次无模型启动通过。本地历史与菜单窗口采用合成客户端，旧进程升级回退和独立 SVG 渲染分别取证。真实模型往返、原生权限、第二工具运行时、完整 F1/F2/F3 与人工核图、Windows 和正式发行仍待验，08-A 未通过。

此前 macOS 开发包见[指令与执行者检查](CP10-8/command-preflight-build.txt)。全仓 837/837、离线 Rust、双语 macOS 调试窗口、临时签名及两项目四次无模型启动通过。证据保留当次范围。

此前 macOS 开发包：2026-12-25 · [运行实例与实现图开发包](CP10-8/instance-diagram-build.txt)：全仓 827/827、离线 Rust、macOS 临时签名及两项目四次无模型启动通过。前台计时未完成；实机业务轮、专用账户、第二工具服务、完整 F2/F3 和双平台发行待验，08-A 未通过。

此前 macOS 开发包：2026-12-25 · [总结超时与部分运行开发包](CP10-8/reporter-deadline-build.txt)：全仓 822/822。首次审计 HTTP 400，单独复查及全量重跑通过。离线 Rust、macOS 临时签名构建和两项目四次无模型启动通过。总结使用隔离替身，完整实机矩阵、专用账户、第二工具服务、F2/F3 与双平台发行待验，08-A 未通过。

此前 macOS 开发包：2026-12-25 · [按接收方恢复的开发包](CP10-8/cold-handoff-build.txt)：全仓 805/805，依赖审计异常退出后单独复查及全量重跑均通过。离线 Rust、两类调试窗口、macOS 临时签名构建和两项目四次无模型启动通过。文本冷续使用隔离替身；真实持久续接、原生写入、第二工具服务、完整 F2/F3 和双平台发行待验，08-A 未通过。

此前 macOS 开发包：2026-12-25 · [终答、长任务观测与异步实现图开发包](CP10-8/async-guards-build.txt)：全仓 792/792、Rust、macOS 临时签名构建与两项目四次无模型启动通过。支付回调和图调试窗口使用替身。前台隐藏失焦，0 个有效样本；本轮未重发真实模型请求。专用账户、原生写入、第二工具服务、完整 F2 和双平台发行待验，08-A 未通过。

此前 macOS 开发包：2026-12-25 · [单次只读交接开发包](CP10-8/handoff-tool-build.txt)：全仓 769/769、Rust、macOS 临时签名构建和两项目四次无模型启动通过。历史窗口使用替身；真实工具服务、专用账户、原生权限和双平台发行仍待验。08-A 未通过。

此前 macOS 开发包：2026-12-25 · [同组恢复与发送回执开发包](CP10-8/resume-binding-build.txt)：全仓 751/751、Rust、macOS 构建、临时签名及两项目四次无模型启动通过。调试窗口的历史、续聊和项目切换均通过，原生端为替身。此前真实双轮首轮连接失败，未重发；前台采样、真实权限及双平台发行仍待验，08-A 未通过。

此前 macOS 开发包：2026-12-25 · [满页后历史核对与开发包](CP10-8/discovery-pages-build.txt)：定向 67/67，全仓先 742/744，修正两处循环游标夹具并加满页回归后 745/745。离线 Rust、macOS 临时签名开发包和两项目四次无模型启动通过。[窗口与双轮复验](CP10-8/discovery-pages-smoke.txt)：历史调试窗口（模拟原生端）未通过；源码真实临时 Codex 双轮未通过。本次未执行包内业务轮；此前失败保留。专用账户冷续、第二工具运行时和双平台发行仍待验。08-A 未通过。

此前 macOS 开发包：2026-12-25 · [原生历史冲突与开发门禁](CP10-8/discovery-build.txt)：定向 66/66，全仓 744/744；Rust通过；macOS 开发包构建通过；包内无模型生命周期通过；源码临时双轮未通过；临时签名完整性通过。本次历史用例使用原生替身和隔离 SQLite；专用账户冷续、第二工具运行时、Windows 与正式发行待验。

此前 macOS 开发包：2026-12-25 · [停止期间迟到回执与开发包复验](CP10-8/send-stop-final-build.txt)：新增 6 项状态回归；项目切换三代 Runner、733 项全仓门禁、Rust、macOS 构建、临时签名完整性及包内四次无模型启动通过。真实原生能力、前台计时及双平台发行待验。

此前 macOS 开发包：2026-12-25 · [在途草稿开发验证](CP10-8/draft-clear-build.txt)：全仓质量门禁通过（727 项通过），Rust 通过，macOS 开发包构建通过，包内无模型生命周期通过。包内真实模型、Windows 与正式发行另验，08-A 未通过。

此前 macOS 开发包（2026-12-25）：[项目默认主 Agent开发包](CP10-8/main-default-build.txt)：全仓 727/727，Rust、历史/续聊/项目切换窗口、旧库升级回退、临时签名和包内四次无模型生命周期通过。真实原生写入、第二种真实运行时、Windows、正式签名公证与发行门禁仍未完成。

此前 macOS 开发包：[原组导入与重建回执开发包](CP10-8/history-receipts-build.txt)：全仓 723/723，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。

此前 macOS 开发包：[连接回执开发包](CP10-8/connection-receipts-build.txt)：全仓 721/721，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。

此前 macOS 开发包：[对话保存方式开发包](CP10-8/native-persistence-build.txt)：全仓 715/715，历史与续聊调试窗口、临时签名完整性及两项目四次启动通过。本次未重发真实模型请求，08-A 仍未通过。

此前 macOS 开发包：[单步干预开发包](CP10-8/attempt-feedback-build.txt)。全仓首次 711/712，进程组退出检查失败；单测 4/4，原命令复验 712/712。历史、续聊窗口及两项目四次启动通过。未重发真实模型请求，08-A 仍未通过。

此前 macOS 开发包：[整次运行停止与门禁](CP10-8/run-stop-build.txt)。708 项测试、双语续聊窗口与两项目四次启动通过。本次未重发真实模型请求；上次源码首轮连接失败，08-A 仍未通过。

此前 macOS 开发包：[主对话失败原因与门禁](CP10-8/native-turn-failure-build.txt)。705 项测试、历史窗口与包内四次启动通过，源码临时双轮未通过。包内本次仅验生命周期，上包首轮失败后未重发，跨会话记忆待验。

此前 macOS 开发包：[命令菜单与门禁](CP10-8/command-menu-build.txt)。687 项测试、续聊窗口、源码真实临时两轮和两项目四次启动通过。[同包五轮首轮失败](CP10-8/command-menu-runtime.txt)，未进入记忆轮。

此前 macOS 开发包：[待核对提示与门禁](CP10-8/rebuild-pending-build.txt)。685 项测试、历史窗口、源码真实临时两轮和两项目四次启动通过。包内仅验生命周期，实机任务与跨会话记忆仍待复验。

此前 macOS 开发包：[重建回执归属与门禁](CP10-8/rebuild-ownership-build.txt)。683 项测试、macOS 历史窗口及四次启动通过，源码实机冒烟未通过。包内只验生命周期，未复验上一包实机失败。

此前 macOS 开发包：[记忆装配、679 项测试和首轮实机失败](CP10-8/memory-assembly-build.txt)。[跨会话记忆](CP10-4/memory-assembly.txt)六项隔离复现均已修复。源码首轮连接失败，包内首轮收到失败回执，未走到记忆轮。08-A 未通过。

此前 macOS 开发包：[执行失败定位、临时双轮与包内记忆轮超时](CP10-8/execution-failure-build.txt)。构建前 666 项，追加验收器测试后 673 项通过。受审创建、独立校验、评估、导出通过；跨会话记忆轮等待完成超时。08-A 未通过，仍为 0.9.0 临时签名。

此前 macOS 开发包：[升级保护、工作流追问与实机失败](CP10-8/upgrade-recovery-build.txt)。645 项测试、两套调试窗口与四次启动通过。源码真实临时对话第一轮超时；包内受审任务在执行者绑定后失败，文件和回放检查未走到。仍为 0.9.0 临时签名，08-A 本次未通过。

此前开发包：[编排预算、629 项测试、四次启动及同包真实临时五轮](CP10-8/planning-budget-build.txt)。受审新建、独立校验、重启后工作流与评估回放通过。03-A 受审新建实机九格仍未通过。

此前开发包：[同组恢复、审批、620 项测试与四次启动](CP10-8/continuity-approval-build.txt)。源码实测真实临时双轮，包内核对生命周期；原生持久历史和审批使用隔离替身。

此前开发包：[文件操作记录、605 项测试与四次启动](CP10-8/file-receipts-build.txt)、[603 项测试、四次启动和包内真实临时五轮](CP10-8/attempt-detail-build.txt)。[实例详情与前台计时](CP10-5/attempt-detail.txt)、[总结取消后两次重开](CP10-7/assessment-close.txt)分别列证。

此前开发包：[交接选项、目标冲突、595 项测试和四次启动](CP10-8/dispatch-conflict-build.txt)、[交接重试、584 项测试及四次启动](CP10-8/handoff-retry-build.txt)、[同组续聊与重建预览、580 项测试和四次启动](CP10-8/recovery-matrix-build.txt)。[01-D 恢复与重建](CP10-1/recovery-matrix.txt)仅在 macOS 模拟原生端通过。

此前开发包：[历史来源、561 项测试及四次启动](CP10-8/imported-messages-build.txt)。此前开发包：[父实例定位、559 项测试和四次启动](CP10-8/parent-instance-build.txt)。[同组续聊与未知回执](CP10-1/uncertain-import.txt)、[子树裁剪与父轮定位](CP10-5/parent-instance.txt)使用隔离替身或合成事件。此前开发包：[工作台分栏与导航](CP10-8/workbench-layout.txt)。此前开发包：[返回原图、556 项测试和四次启动](CP10-8/diagram-return-build.txt)。[版本、节点和焦点往返](CP10-7/diagram-return.txt)使用调试窗口及合成事实。此前开发包：[实现图定位、556 项测试与四次启动](CP10-8/artifact-attempts-build.txt)。[创建与独立校验的实例定位](CP10-7/artifact-attempts.txt)为真实窗口及合成运行事实，完整 F2 另验。此前开发包：[迟到回执、554 项测试与四次启动](CP10-8/delivery-reconcile-build.txt)。[窗口交接与草稿](CP10-2/delivery-reconcile.txt)通过模拟时序验证；[真实临时双轮](CP10-1/temporary-transport.txt)在第一轮收到 `httpConnectionFailed`，未通过。此前开发包：[交接接收方、550 项测试与四次启动](CP10-8/handoff-recipient-build.txt)。此前[当前对话同步、总结首屏、550 项测试与四次启动](CP10-8/current-history-build.txt)。上版[执行结果未确认、544 项测试与四次启动](CP10-8/unconfirmed-executor-build.txt)。[重试追问包、543 项测试和四次启动](CP10-8/retry-followup-build.txt)另列。[真实重试后原线程追问](CP10-6/retry-followup.txt)为独立源码探针。此前[实现图键盘定位、541 项测试和四次启动](CP10-8/diagram-navigation-build.txt)与[同包真实五轮](CP10-8/diagram-navigation-runtime.txt)已通过受批新建、独立校验、备份和重启回放；[草稿保护包](CP10-8/draft-guard-build.txt)未复跑五轮。[此前的 540 项测试与真实五轮](CP10-8/analysis-tool-build.txt)单列。[临时 Codex 工具提案](CP10-3/analysis-tool.txt)仅限隔离适配器；[从工作流回填本组草稿](CP10-6/workflow-followup.txt)由用户决定发送。此前的[项目与实例选择、多文件实现图](CP10-8/projects-monitor-build.txt)、[工作流比较](CP10-8/selection-comparison-build.txt)、[外部压缩增量和历史窗口](CP10-8/compact-import-build.txt)、[主动压缩与续聊](CP10-8/native-compact-build.txt)、[三版图窗口](CP10-8/diagram-directions-build.txt)另列。

[原生历史可见性与跨进程冷恢复](CP10-1/native-scope.txt)使用原生替身，01-C 仍未通过。另见[线程及源码生命周期](CP10-8/thread-lifecycle-build.txt)、[工作台联合验证](CP10-8/source-diff-build.txt)、[长对话回看](CP10-8/transcript-build.txt)、[实现图节点反馈](CP10-7/node-feedback.txt)、[历史与校验回执](CP10-8/continuity-receipts-build.txt)。03-A [新输入实机只读九格通过](CP10-3/policy-fidelity.txt)，保留[旧输入自动 / 优先自行实现复验失败](CP10-3/policy-matrix.txt)。此前因窗口隐藏未能起测；执行结果未确认版的[合成流前台复验](CP10-6/unconfirmed-executor.txt)完成 400 项。矩阵中 `not_run` 指完整场景尚未跑齐，已测的部分不能作为整行结果。

## 复现准备

1. 记录提交、工作树差异摘要、构建号、操作系统、架构、Runner/协议/数据库版本、CLI 与模型版本、授权范围、工具能力、所用配置和夹具版本。使用已登记的隔离实例、专用测试账户及两个不同真实目录 A/B；禁止读取个人聊天、改写全局配置或把测试线程写入个人历史。普通冒烟保持临时；原生持久化实验必须使用隔离的原生数据目录及独立资产记录。
2. **F1 会话夹具**：A/B 各设一个不同随机标记；准备 0.9 库的只读副本（已完成、被中断、待确认审批和旧图），以及隔离的可恢复、被占用、已归档、损坏、同名异目录原生记录各一条。保留升级前基线、事件计数及备份摘要。
3. **F2 工作流夹具**：独立 Git 仓库中的小型支付回调项目，包含入口、服务、模拟存储、通知和测试，无真实网络或支付。预期包含签名失败、重复回调、首次成功、异步通知失败四条路径。准备两个固定版本：V1 故意缺少重复回调保护，V2 修复并有可运行的重复回调测试；通知失败分支仅有源码，刻意不运行。人工先写出预期参与者、边、分支、符号和文件摘要，不能让生成图的模型同时充当答案。
4. **F3 运行夹具**：主 Agent、两个同模型不同 ID 的执行实例、一条能报告原生子任务的适配器录制、一条无用量/子任务能力的适配器录制，以及一个真实的不同运行时。准备可控延迟、重复、乱序、缺序、断管、写满/锁库、超时、重启和用户拒绝。模拟用于确定性故障；实机结果单列。
5. 对照组：单 Codex、无委派、无额外报告调用；对照原生侧请求/响应、Runner 已提交事实、工作区前后差异、应用界面四处记录。凭据、原始聊天、源码正文和完整环境不入证据。F1 已有旧存储层往返和模拟原生记录，F2 已有独立 Git 仓库和真实 Node 测试，F3 已有同模型实例和故障注入。各自尚缺的实机对照见下方记录。文件名为覆盖目标，不能据此认定整行通过。

## 必跑的端到端走查

用 F2 在一个桌面窗口完成下列操作，每步记录同一 `conversationId`、本轮 `turnId` 和相应的原生绑定、任务与证据编号。

1. 在发送旁选择已配置的 Codex 模型，正常提问、停止生成，追加“重复回调不能重复记账”。完全退出再打开，追问此前约束。核对 Corax 对话 ID、workspace 持久历史和上下文来源，原生历史 list/read/resume 调用均为零。换模型继续后仍在原组。每个 workspace 首屏至多五条，展开后能找到并打开旧组。
2. 进入原生 Plan，确认只读并退出；在原生工作模式下按原生权限修改一处说明并运行测试。没有 Corax 编排卡、额外规划调用或重复批准。
3. 对同一项目要求编排实现。审阅分工、并行依赖和验收条件；确认授权后启动两个可区分的执行实例。切换右侧上下文，定向停止其中一个，确认另一实例仍运行；重试后重新连接，核对已完成步骤未重做。
4. 在 V1 查看预期图、真实执行图和最终实现图。找到缺失的幂等分支，点击源码提出修订；在原对话完成 V2，检查两版差异、重复回调测试及仍未验证的通知失败分支。导出后重新打开并核对引用。
5. 关闭并重启，从备份恢复到隔离数据目录。核对左侧仍只有一个主对话，右侧实例、事件、两版图和意见可追溯；无自动重发、重复扣费请求或新增工作区变化。

**0141 · Corax 会话在 Codex 历史中的可见性**：[持久 carrier 协议与隔离验证](CP10-1/native-history-visible-local-carriers.txt)通过，证明 Runner 请求 `ephemeral: false`、`threadSource: "user"`，并核对 workspace、只读 sandbox、on-request approval 与返回线程；本地 History 普通打开和续聊的原生 list/read/resume 调用仍为零。用户已在本机 Codex 桌面 App 中重复确认当前候选的唯一标记 `CORAX_HISTORY_CHECK_20261229` 出现在对应会话，故“本机 CLI 0.177.4 的 Codex 客户端历史可见性”子项标记 **pass**。该结论不扩展到其它 CLI 版本、平台、API-only 回合或 CP10-1/1.0 整阶段。T3 当前 Codex 主聊天路径也使用 app-server 持久线程而不是 hook；按 [0149](../../decisions/0149-agent-hook-ownership-and-removal.md)，native hook consumer 和 session-local callback 需具体 adapter/版本合同与生命周期实测，host-config hook 还需全局逐项资产/卸载执行器。当前 1.0 不新增 hook adapter，也不写入 Agent 配置。API-only 回合没有对应 Codex 历史项；Runner 重启后可能为同一 Corax 对话创建新的 Codex 历史项。

## 逐项验收矩阵

以下每行均必须执行。按平台、适配器、真实/模拟分别建证据行，不合并为一个笼统的“通过”。检查点编号与开发计划一致，证据按 `CP10-N/检查ID-平台.md` 归档。

### CP10-0 · 契约与迁移

[活动轮的重启门禁](CP10-1/active-local-restart.txt)：原生替身仍存活时拒绝第二个 Runner，旧库七类记录不变。与真实握手分列。

2026-12-25 · [真实原生残留的重启门禁](CP10-0/native-restart-real.txt)单次通过。受控暂停 Codex 后使 Runner 崩溃，候选 Agent 零启动，原库不变，旧原生 PID 与组消失后重开成功。真实路径只有握手，零模型请求。离线定向 9/9，不替代运行中的模型任务异常恢复、自然 EOF、Windows 或发行门禁。

2026-12-25 · [发送回执归属及分阶段测试](CP10-0/send-binding.txt)、[旧版升级回退和设置](CP10-0/resume-upgrade.txt)。本机隔离副本及内存凭据通过，真实外部资产未测。

00-A、01-B、02-D（2026-12-24）：[连接回执及回放](CP10-0/connection-receipts.txt)。损坏回执或错组绑定立即断开，未决操作保持结果未知；重连不会重发，旧连接不能结算新请求。定向 72/72，原生端使用替身。

[开发验证记录](CP10-0/00-macos.md)（部分自动化已执行；矩阵状态指整行验收）。

自动化目标：`protocol-compat.test.ts`、`history-migration.test.ts`，含旧数据双次重开。

| ID   | 操作                                                                                               | 通过条件                                                                                                             | 状态                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00-A | 对照开发入口、权限决策、版本能力表，向 UI 和 Runner 分别输入未知版本、错类型、超限值和不支持的能力 | 文档无适用范围冲突；无效载荷被拒，未知可选字段按版本规则处理；不支持的组合无法派发，有稳定错误                       | [0116 消息查找协议，开发分项](CP10-1/message-search.txt)；[连接回执与回环 Runner](CP10-0/connection-receipts.txt)；[本地 21 能力组合契约 8/8](CP10-0/capability-contract-matrix.txt)；真实运行时和跨平台组合未验                                                                                                                                                                                                  |
| 00-B | 升级 F1，重复打开两次；分别注入迁移写入失败、不可读备份和旧程序打开新库                            | 原会话、轮次、旧图和批准记录数量与摘要一致；无重复绑定、审批或任务。失败能安全退出并用原版备份恢复，旧程序不改写新库 | [工作区迁移 planned 发布恢复及目标边界 11/11](CP10-0/workspace-migration-receipt.txt)，另有[本轮迁移链接资产拒绝 14/14](CP10-0/workspace-migration-linked-assets.txt)；[活动轮拒启前后核对（替身）](CP10-1/active-local-restart.txt)；[workspace 历史迁移开发验证通过（隔离数据库）](CP10-1/local-history.txt)；[重启归属与旧进程升级回退通过（合成原生端）](CP10-0/restart-process.txt)；原安装包与 Windows 待验 |
| 00-C | 比较升级前后桌面偏好、Plan / Exec、外部历史和凭据归属                                              | 无静默权限升级、换服务或外发；新授权不进 UI 偏好。所有新增资产可由清单定位，外部历史不被接管或清理                   | [workspace 迁移资产及原库保留开发验证通过](CP10-1/local-history.txt)；[隔离旧库及合成设置通过](CP10-0/resume-upgrade.txt)；真实外部资产对照 blocked                                                                                                                                                                                                                                                               |

00-B（2026-12-24）：[旧 Runner 进程级回退](CP10-0/upgrade-recovery.txt)。两项目六次拒启，原版程序两次拒绝新库、四次打开原版备份的独立副本。原生端只模拟握手，不计作 01-C/F 或 08-C。

00-B/C 开发复验（2026-12-24）：[旧存储层往返与独立设置夹具](CP10-0/settings-upgrade.txt)。两次重开、旧图与八表核对、角色保留、偏好白名单和内存凭据隔离通过。专用账户外部资产及安装包升级另验。

2026-12-27 · [CP10-0 安装包输入盘点](CP10-0/install-input-inventory.txt)：当前 checkout 没有历史安装包、版本 tag 或 Windows 安装产物，只有开发构建 `.app`。真实旧版安装器升级和回退仍未验；固定源码迁移夹具不替代安装器测试。

### CP10-1 · 单对话连续性

**换模后重开同组续聊** · [分项证据](CP10-1/model-switch-reconnect-followup.txt)：离线 Desktop smoke 的 `completed-switch` 场景完成旧模型轮次、切换并完成新模型轮次，重开后保留两轮 Corax 本地历史，第三轮只发送一次并沿用新模型和原 session。三种窗口宽度与双语检查通过；不代表真实 Codex 重连或 CP10-1 阶段通过。

2026-12-27 · [0141 受控原生发送重放分项](CP10-1/native-write-repeat-send-local.txt)：Runner/SQLite/stdio fixture 在文件审批待处理时重放同一 `turn.send`，定向 11/11、Runner 全套 936/936、全仓质量门禁 1,256/1,256。仅验证请求与审批回执去重；真实原生文件副作用仍待验。

00-B、01-B/C/D、02-C、04-B、05-A · [0095 三个 Runner 与临时替身](CP10-1/unconfirmed-process.txt)对照首个请求已读未确认与已启动流式中断，50/50。[0096 活动记录和脱敏摘要](CP10-4/unconfirmed-run-history.txt)桌面 42/42、中英文受控调试窗口通过。未确认的请求保留来源，不算作已运行的一轮。真实模型执行中异常退出仍待验。

01-B/C/D、02-C · [0094 启动确认前中断](CP10-1/restart-before-confirmation.txt)：落库失败后连续重开两次，不重发、不改投。未确认正文保留在历史，换模型后实际输入仅含已确认的历史和新问题。联合 58/58；受控 WebView 两页回放核对提示、模型强度和仅一次手动发送。

[0071 重开后切回原模型](CP10-1/return-model-window.txt)：展开第六组、跨项目返回、第四轮换模，查看旁组再回原组。第五轮切回原模型，仅携带原组前四轮公开内容各一次。三代 Runner，原生替身，零原生历史调用。

[0070 按可见状态筛选](CP10-1/visible-status.txt)：运行中和待确认均可按行内文字查找，保留底层状态搜索。中英文三宽通过，筛选零新增请求。

[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)：A 六组，切 B 后返回 A，首屏以外的原组和草稿恢复。手动追问后原组置顶，三代 Runner 零原生历史调用。

[0067 已加载范围筛选](CP10-1/filtered-history.txt)：保留搜索词展开，前五条无匹配时说明范围；双语三宽找到第六条，打开仍为 Corax 原组。

[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)：首轮及 A → B，回放不读取原生历史，保留未完成回答。

按 [0065](../../decisions/0065-active-local-restart.md) [验收进行中的本地轮](CP10-1/active-local-restart.txt)。中断只补一条恢复事件，重开与重复回执不触发业务请求，改选 B 后逐字核对原问题和已保存的未完成回答。

2026-12-25 · [0041 未确认发送与中断续聊](CP10-1/local-unconfirmed-history.txt)：定向 57/57。两个三进程场景验证启动未知、拒绝及旧消息去重，另核对迟到确认及部分回答。真实模型和 Windows 仍待验。

2026-12-25 · [0040 编排结果换模型追问](CP10-1/workflow-cold-probe.txt)：离线 23/23，显式模型与默认模型不同的回归通过。真实入口在启动确认前停止，不计召回通过。

2026-12-25 · [在线主线程编排回执续聊](CP10-1/live-workflow-continuation.txt)。0039 定向 57/57：真实 Runner/WebSocket/SQLite、批准前拒绝、实际只读执行、同载体立即追问、重启换模型、交接预览、API 往返、拒绝与压缩后的追问、连续九版和旧回执去重。原生端为隔离无网络替身；真实模型跨进程、Windows 和正式发行仍待验。

2026-12-25 · [冷开后新建、草稿、五条上限和首页外选择](CP10-1/local-close.txt)。38 项定向通过；退出旧组走真实桌面通信与隔离 SQLite，首次拒绝由夹具注入。六组活动时折叠保留五条，双语三宽列表采用合成客户端。真实多项目模型走查与 Windows 另验。

2026-12-25 · [编排结果进入普通本地续聊](CP10-1/local-workflow-context.txt)。最近工作流结果以白名单事实进入同组上下文和交接预览，覆盖完成、失败、unknown、缺失最新回执、完整性拒绝和兼容模式状态上限。隔离 SQLite 与 SessionService 重开通过，原生历史 RPC 为零，真实模型跨进程召回另验。

2026-12-25 · [长历史公开窗口及终态模型沿用](CP10-1/public-history-window.txt)。33,000 条合法回答增量下旧扫描确定失败，新窗口的同组重开、预览及续聊通过。隔离 SQLite、SessionService 和原生替身，桌面窗口核对 B 中断、C 失败后的真实发送参数。

2026-12-25 · [Corax 本地续聊、迁移和最近五条](CP10-1/local-history.txt)，以及[重启归属门禁](CP10-0/restart-process.txt)。四次独立 Runner 启动、原生历史接口零调用和 macOS 双语三宽窗口通过，原生端及窗口客户端为替身。真实模型跨进程召回与真实异常退出另验。

此前旧路径的[原组绑定、重连与回放](CP10-1/resume-window.txt)：前两次历史窗口失败，修复后历史、续聊和 55 项定向通过。仅使用原生替身；当次 01-C/F 未通过。

2026-12-25 · 01-E [满页后的冲突与精确核对](CP10-1/discovery-pages.txt)：满额仍检查到第五页，循环游标拒绝，已绑定的第 101 条可从原组同步。仅为模拟原生端。

2026-12-25 · 01-E [原生历史冲突与刷新重选](CP10-1/discovery-conflicts.txt)：同号预览不一致、混入忙碌或异域记录时，排除该编号，保留其他组。导入重列遇冲突不读正文、不建组，重新选择一致记录后才导入。隔离替身和真实 SQLite，不计专用账户互通。

[原组导入与重建回执](CP10-1/history-receipts.txt)：定向 89/89；错组、错线程或刷新失败时保留原组，关闭确认弹窗不会重复创建，切组后迟到结果不切回。真实原生持久恢复与官方客户端另验。

00-A、01-C/D/F（2026-12-24）：[对话保存方式](CP10-1/native-persistence.txt)。在对话顶部展开说明，区分临时、持久、旧版与未核实的绑定。切组、重连和确认重建时重新核对，展开不发请求。定向 33/33；尚未验证官方客户端可见性。

01-C/D（2026-12-24）：[未决重建回放](CP10-1/rebuild-pending.txt)。重建结果未确认时，打开原组直接说明暂停原因，可回看旧消息。重连保留草稿和游标，明确拒绝后仍可重新确认。

01-C/D（2026-12-24）：[重建回执核对](CP10-1/rebuild-ownership.txt)：四项新反例修后通过，隔离 SQLite 两次重开未重复创建或派发。

01-B/C/D/E、02-A（2026-12-24）：[同号改写、五次独立启动、目录故障](CP10-1/public-receipt.txt)。直建与导入后各三种改写均拒绝合并和续聊；原组恢复一致后能继续。目录超时不阻塞重建预览。合成原生端，真实持久化与客户端互通仍待验。

01-A/B（2026-12-24）：[真实 Codex 断线后完成、补帧、同号重查及双项目](CP10-1/live-reconnect.txt)。旧连接关闭前 65 条事件，重连补回 99 条；第二轮模拟遗漏一条后自动补回，全部 176 条与 SQLite 回放一致。另测 A 三轮、B 两轮。真实临时进程和模拟桌面场景分列，未验证真实持久化、工具或 Windows。

01-C/E、03-B（2026-12-24）：[直建和导入后续聊的中间轮次核对](CP10-1/native-continuation.txt)。定向 83/83，全量 578/578，macOS 模拟历史窗口通过。已知主线程的顺序和终态不符时停止恢复，独立执行者不计入。未验证真实持久化和换端续聊。

01-A/B/E、02-C、08-B（2026-12-24）：[导入来源和本地回执](CP10-1/imported-messages.txt)。20 项定向测试与 macOS 历史窗口通过。导入片段保留来源，同文不认领本地回执，搜索、复制和编辑只取正文。原生端与剪贴板为替身。

00-A、01-B/C/D/E（2026-12-24）：[核对此对话的原生记录](CP10-1/current-history.txt)。模拟外部多一轮、100 条同名记录、核对途中归属变化与重复增量，关联 62/62。macOS 历史窗口保留草稿，用户发送才续接。专用账户仍待验证。

01-A/E、08-B（2026-12-24）：[导入题名与侧栏搜索](CP10-1/session-labels.txt)。29 项定向测试及三个调试窗口通过，模拟原生数据；题名未跨 Runner 存储。

01-A/C/F、02-C、08-B/C（2026-12-25）：[同窗口本地恢复、重开和切模型第四轮](CP10-1/local-projects-window.txt)。三代真实 Runner、固定目录和合成原生端，业务请求 5/2/2，零原生历史调用。[919 项与开发包](CP10-8/local-projects-build.txt)；包内首次启动失败，同包无模型复验通过。下列 12 月 24 日的只读路径为旧合同记录。

01-A/B、08-B/C（2026-12-24）：[同窗口 A → B → A 三代 Runner](CP10-1/projects-window.txt)。真实 macOS 窗口、进程与 SQLite，固定目录选择和临时 Agent 替身。两次验证回到 A 仅本地回放，未触发恢复或发送。

01-A/B、02-C、08-B（2026-12-24）：[项目选择和未发正文](CP10-1/window-selection.txt)。定向 29/29；真实 macOS 窗口切组及合成项目切换、错误恢复通过，系统选目录与真实原生冷续另验。

00-A、01-C/D/E、04-C（2026-12-24）：[数据域、子任务身份与单 ID 可见性](CP10-1/native-scope.txt)。定向 101 项及上下文隔离 2 项通过。模拟端 11 种异常只查询索引，未读正文、未派发。恢复前按当前可见范围复核，非账户独占证明；专用账户与客户端仍待验。

01-B/C/D（2026-12-24）：[独立进程、原生合包与退出确认](CP10-1/cold-processes.txt)。真实 Runner 服务和 SQLite，四次独立启动，替身原生端仅在同域新追问时按原 ID 恢复。定向 77/77。专用原生账户、CLI 及官方客户端另验。

01-B、08-A/B（2026-12-24）：[同组重开三页、字节和页数上限](CP10-1/replay-pages.txt)。macOS 调试窗口、固定模拟端，末轮 520 条用量和全组直播逐条核对。定向 20/20，全量 469/469，仅更新测试和夹具，未重打包。

01-C/E（2026-12-24）：[已导入历史的改写、增量与恢复](CP10-1/native-prefix.txt)。57/57，模拟历史调试窗口通过。只核对已存入回执的公开范围，不替代原生同 ID 冷恢复实测。

01-C/E（2026-12-24）：[外部压缩增量与原组续接](CP10-1/compact-import.txt)。新增反例复现后修复，定向 45/45。模拟历史、真实 SQLite 和桌面窗口，首导无公开消息不建组，纯压缩增量只更新一次。

01-E（2026-12-24）：[重列与读取时预览变化](CP10-1/preview-consistency.txt)。31/31，macOS 模拟原生历史窗口刷新重选、增量与续接通过。标题和时间均未变化的正文不在比对范围。

01-B/D（2026-12-24）：[单组历史被拒、错线程与原组重开](CP10-1/selection-recovery.txt)。`restore-selection.test.ts` 等定向 28/28；`--continuity` 两次通过，模拟传输拒绝，未验证真实原生失效。

01-A/B（2026-12-24）：[两个受管项目的实际临时 Codex 五轮](CP10-1/live-projects.txt)。A 完成、中断、追问，B 两轮，回到仍在线的 A 原组零派发。分别核对原生输入、回执和回放；未替代桌面切换及持久化验收。

[开发验证记录](CP10-1/01-macos.md) · [发送回执与 WebSocket 重连](CP10-1/send-receipts.txt) · [导入回滚、重建与冷重开](CP10-1/rebuild-import.txt)（模拟适配器、真实 SQLite，未替代原生实测）。

当前自动化目标包括 `local-conversation.test.ts`、`local-cold-processes.test.ts`、`workspace-history-migration.test.ts`、`runner-owner-recovery.test.ts`、`runner-native-lifecycle.test.ts`、`local-history-window.ts`。本地 resume 另验真实模型及桌面冷重启。旧兼容入口另验 `session-continuity.test.ts`、`resume-isolation.test.ts`、`resume-binding.test.ts`、`native-history.test.ts`、`rebuild-recovery.test.ts`、`import-recovery.test.ts`、`rebuild-replay.test.ts`、`send-receipts.test.ts`、`late-send.test.ts`、`send-replay.test.ts`；原生 CLI 恢复与外部客户端互通属于可选兼容观察。

**01-B 追加分项** · [0133 真实只读工具断线重连](CP10-1/local-tool-reconnect-live.txt)验证了工具在 WebSocket 断线期间完成、重连补放及回执去重。该项并入下方证据索引，但不改变 01-B 仍需完整桌面 F1 贯穿的状态。

**01-B 受控桌面追加分项** · [UI WebSocket 断线期间工具完成与同组回放](CP10-1/desktop-tool-reconnect.txt)通过，Runner/SQLite 真实、本机原生协议替身；该分项不覆盖真实 Codex 工具与写入副作用。

**01-B Runner 写入请求重放分项** · [批准运行的同 request ID 重放](CP10-1/approved-run-replay.txt)通过：真实 Runner/SQLite 按批准修订启动临时工作区文件创建，同 request ID 第二次提交返回相同结果，只有一个 `created` 事实。Codex adapter 使用固定替身，不能证明真实原生工具副作用去重，也不关闭完整 01-B 或 F1。

本批[开发质量门禁](CP10-8/quality-approved-run-replay.txt)通过，1,252/1,252 项测试、敏感扫描和依赖审计通过；该结果不改变发行阶段状态。

**01-B 真实原生写入重放探针** · [2026-12-27 旧入口前置记录](CP10-1/real-write-repeat-send.txt)保持当时 `not_run`。2026-12-28 新的[真实持久回执探针](CP10-1/native-write-receipt-live.txt)已在现有原生配置下一轮通过，包含完成后及 Runner 实例重开后的补查。旧默认登录状态不作为当前已配置原生连接的前置门禁，仍不关闭完整 01-B/F1。

**01-B 受控写入后的 Runner 崩溃恢复分项** · [证据](CP10-1/approval-side-effect-crash.txt)通过真实 Runner 子进程、SQLite 与固定原生 stdio fixture 验证文件副作用后 `SIGKILL`。重启后审批为 `unknown`、没有终态完成或原生响应重放，文件副作用仍只有一次。该证据不能替代真实 Codex/system-tool 故障矩阵、完整 F1 或 Windows。

**01-F 当前窗口复验** · [最近五条本地历史窗口](CP10-1/recent-five-current.txt)通过三种宽度的两轮检查并确认 Runner/端口清理与 workspace history 保留。该项只补记当前 UI 回归，不替代真实外部客户端互通或完整 F1。

**02-B Runner 终态组合追加分项** · [审批终态矩阵](CP10-2/approval-terminal-matrix.txt)通过 Runner/SQLite 与固定 Codex 替身验证，包含冷重开后的审批与事件回放。真实文件改动和 TTL 定时到期仍待验。

| ID   | 操作                                                                                                                             | 通过条件                                                                                                                                                                                          | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01-A | F1 在 A 连续三轮，停止后追问，切 B 再回 A                                                                                        | 同一 Corax 对话、三个不同轮次且各有一个终态，B 不含 A 标记。打开和续聊不调用原生历史接口                                                                                                          | [0133 页外原组与固定检查点，合成通过、真实最终审计失败](CP10-1/desktop-f1-history-overflow.txt)；[0122 桌面同组三轮与完全退出换模](CP10-1/desktop-f1-restart.txt)；[0120 真实同组三轮与跨项目隔离](CP10-1/local-stop-project-crash.txt)；[0076 在线交接去重](CP10-1/live-native-handoff.txt)；[0071 重开后切回原模型](CP10-1/return-model-window.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)；[显式导入后本地续聊窗口](CP10-1/local-import-window.txt)；[同窗口三代 Runner 与中断续聊](CP10-1/local-projects-window.txt)；[长历史与模型沿用开发验证](CP10-1/public-history-window.txt)；[本地同组连续性开发验证通过（隔离 Runner、原生替身）](CP10-1/local-history.txt)；完整真实场景待验                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 01-B | 流式时断开 UI，后台完成后重连；重复发同一请求 ID；再注入序号缺口和无效游标                                                       | 无重复消息和重复工具动作；重连补缺或取快照，不能恢复则显示不完整。排队/追加按原生能力执行一次或明确拒绝。受控桌面补帧及回执证据见 [desktop-tool-reconnect.txt](CP10-1/desktop-tool-reconnect.txt) | [0133 真实只读工具断线重连](CP10-1/local-tool-reconnect-live.txt)；[0132 真实桌面异常重连与换模](CP10-1/desktop-native-reconnect.txt)；[0131 同窗重连与原组恢复（离线）](CP10-1/desktop-runner-reconnect.txt)；[0130 真实只读工具部分证据及 44 条复算](CP10-1/local-carrier-tool.txt)；[0120 同号重查与冲突拒绝](CP10-1/local-stop-project-crash.txt)；[0109 同组回放](CP10-7/paired-recovery.txt)；[0108 编排图换模追问](CP10-7/paired-followup.txt)；[流式中断后的重复回执与冲突（替身）](CP10-1/active-local-restart.txt)；[漏收后逐条核对重连补放](CP10-5/intervention-replay.txt)；[四进程核对三条真实本地回执与冲突编号](CP10-1/local-model-roundtrip.txt)；[在线缺口与三页回放](CP10-4/observation-freshness.txt)；[拒绝和未知回执两次重启去重（替身）](CP10-1/local-unconfirmed-history.txt)；[本地路径旧回执与冲突消息编号去重开发验证通过](CP10-1/local-history.txt)；[pass（macOS 临时 Codex、连接与消息）](CP10-1/live-reconnect.txt)；[pass（窗口、原生替身）](CP10-1/stream-recovery.txt)；[重开后文本轮次的排他与去重](CP10-2/cold-handoff.txt)；[0134 真实文件与六次持久回执补查](CP10-1/native-write-receipt-live.txt)；[受控文件副作用后的 Runner SIGKILL 恢复](CP10-1/approval-side-effect-crash.txt)，真实 Codex/system-tool 任意写入故障矩阵与完整 F1 仍待验；[指令及点名检查先于恢复](CP10-2/command-preflight.txt)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 01-C | 退出并重启 Runner，只打开本地历史，再不重述标记追问；让原生历史接口全部失败                                                      | 打开无模型调用，续聊从 Corax 历史携带标记，仅派发一次；逻辑对话不变，list/read/resume 调用均为零                                                                                                  | [0133 页外原组与固定检查点，合成通过、真实最终审计失败](CP10-1/desktop-f1-history-overflow.txt)；[0132 真实桌面异常重连与换模](CP10-1/desktop-native-reconnect.txt)；[0131 同窗重连与原组恢复（离线）](CP10-1/desktop-runner-reconnect.txt)；[0122 完全退出后原组召回](CP10-1/desktop-f1-restart.txt)；[0120 真实停机后原组召回](CP10-1/local-stop-project-crash.txt)；[0116 项目切回后本地找回，开发分项](CP10-1/message-search.txt)；[0109 原组冷续](CP10-7/paired-recovery.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0101 从筛选结果打开旧组并换模](CP10-1/local-history-keyboard.txt)；[0098 无正文换模交接](CP10-1/local-handoff-outcomes.txt)；[0083 支付修订中换模续聊](CP10-1/payment-model-resume.txt)；[0076 在线交接去重](CP10-1/live-native-handoff.txt)；[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)；[0071 重开后切回原模型](CP10-1/return-model-window.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)；[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)；[崩溃重开两次、换模续聊（替身）](CP10-1/active-local-restart.txt)；[本地交接及重启往返（替身）](CP10-2/local-handoff-source.txt)；[两个模型只交付已确认问答（替身）](CP10-1/local-unconfirmed-history.txt)；[编排冷续首轮发送前失败](CP10-1/workflow-cold-probe.txt)、[修正后真实换模召回通过](CP10-1/workflow-cold-selected.txt)；[在线与三进程编排结果冷续（替身）](CP10-1/live-workflow-continuation.txt)；[两次本地打开与零原生历史请求](CP10-1/local-projects-window.txt)；[macOS 源码 Runner 三进程真实模型召回通过，零历史 RPC 尝试](CP10-1/local-cold-model.txt)；[四进程真实 A → B → A 往返](CP10-1/local-model-roundtrip.txt)；[33,000 条增量后的本地重开与续聊通过（原生替身）](CP10-1/public-history-window.txt)；[四进程替身冷续](CP10-1/local-history.txt)；[0122 桌面完全退出后换模](CP10-1/desktop-f1-restart.txt)；完整桌面场景与 Windows 待验 |
| 01-D | 注入临时载体创建拒绝、回执丢失、实例或 cwd 错配，重启后查询旧消息                                                                | 拒绝可重试，未知及错配零自动重建与派发。旧回执可查，不重放旧审批；临时身份仍须核实归属                                                                                                            | [0132 真实桌面异常重连与换模](CP10-1/desktop-native-reconnect.txt)；[0131 同窗重连与原组恢复（离线）](CP10-1/desktop-runner-reconnect.txt)；[0130 受控错配及明确拒绝重试 11/11](CP10-1/local-carrier-tool.txt)；[0120 流式期间 Runner 异常退出与旧回执](CP10-1/local-stop-project-crash.txt)；[0098 无正文换模交接](CP10-1/local-handoff-outcomes.txt)；[0095 已读未确认](CP10-1/unconfirmed-process.txt)；[0094 启动确认前中断](CP10-1/restart-before-confirmation.txt)；[0076 在线交接去重](CP10-1/live-native-handoff.txt)；[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)；[在途轮中断与载体归属（替身）](CP10-1/active-local-restart.txt)；[未确认启动与迟到确认（替身）](CP10-1/local-unconfirmed-history.txt)；[本地载体未知结果和旧回执去重开发验证通过](CP10-1/local-history.txt)；[合成重启归属](CP10-0/restart-process.txt)、[受控暂停真实空闲原生进程后重启](CP10-0/native-restart-real.txt)通过；真实模型流式期间 Runner 异常退出和同窗换模已由 0132 验证，受控错配矩阵已覆盖；真实只读工具断线补放与回执去重已有分项；[0134 真实文件回执补查](CP10-1/native-write-receipt-live.txt)已通过同进程 Runner 实例重开分项，任意写入崩溃窗口、第二真实工具 runtime 和发行包仍待验                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 01-E | 按项目预览导入 F1 两次，加入子任务、超限记录、同名异目录和损坏记录；回原生端新增消息再返回                                       | 合法条目只导入一次且可续聊；其余按范围跳过或明确标截断。已确认增量只合并一次，分歧不盲覆，外部数据未被直接写改                                                                                    | [0085 页外已有组导入](CP10-1/off-page-import.txt)；[pass（跨页冲突，模拟原生端）](CP10-1/discovery-pages.txt)；[pass（冲突记录与重选，模拟原生端）](CP10-1/discovery-conflicts.txt)；[受控外部增量导入后原组续聊合同](CP10-1/external-incremental-import.txt) 31/31；真实外部客户端增量 not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 01-F | workspace 分别准备 0、5、6、145 条，含相同更新时间及六组活动；展开、选旧组、收起、翻页失败、刷新竞争、跨项目迟到与返回、直接新建 | 收起只列最近五条且倒序稳定，旧的当前组和动态另提示，分页无重复或丢页，失败可重试，超过 128 条仍可精确打开；展开状态及迟到结果不跨 workspace，退出后原组仍可重开                                   | [0133 页外原组与固定检查点，合成通过、真实最终审计失败](CP10-1/desktop-f1-history-overflow.txt)；[0121 受控第 145 条重选与回放](CP10-1/oldest-model-recovery.txt)；[0116 145 组与提问查找，开发分项](CP10-1/message-search.txt)；[0114 最近五条与跨项目](CP10-1/recent-five.txt)；[0101 从筛选结果打开旧组并换模](CP10-1/local-history-keyboard.txt)；[0085 页外已有组导入](CP10-1/off-page-import.txt)；[0071 重开后切回原模型](CP10-1/return-model-window.txt)；[0070 按可见状态筛选](CP10-1/visible-status.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)；[0067 已加载范围筛选](CP10-1/filtered-history.txt)；[0058 连续新增超过五组的缺页恢复](CP10-1/history-page-coverage.txt)；[0051 第六条同组启动置顶](CP10-2/follow-model.txt)；[实际新建、旧组重开和草稿恢复](CP10-1/local-projects-window.txt)；[冷开后退出、活动溢出和第 145 条定位](CP10-1/local-close.txt)；[macOS 双语 320/768/1440 开发窗口通过（合成客户端，含分页竞争）](CP10-1/local-history.txt)；真实完整场景与 Windows 待验                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

01-B 开发复验：[macOS 调试窗口丢帧、后台完成、无效游标和再次重连](CP10-1/stream-recovery.txt)（2026-12-23，固定模拟线程），详见[阶段记录](CP10-1/01-macos.md)。未以合成窗口代替 F1 原生验收。

01-A/B 开发复验（2026-12-23）：[同组停止后追问、等待确认和拒绝追加](CP10-1/three-turn-window.txt)，真实 macOS 调试窗口、模拟临时线程。原生与双项目验收仍待执行。

01-A/C/D/E 开发复验（2026-12-23）：[两个同名项目 A → B → A、恢复事务与过期回执](CP10-1/resume-isolation.txt)。真实目录和本地 Runner，模拟原生 RPC。

01-E 开发复验（2026-12-23）：[扫描上限、弹窗迟到、改名归档与增量续聊](CP10-1/native-preview.txt)，真实 macOS 调试窗口、合成原生线程。

01-B/C/D/E、03-B/D 联合复验（2026-12-23）：[编排后续聊、旧轮次与迟到通知](CP10-1/after-orchestration.txt)。真实 SQLite 和 macOS 调试窗口、模拟原生线程，含四次窗口超时及复验记录。

01-C/E、02-C、03-B 联合复验（2026-12-23）：[原生重新导入与交接的公开内容](CP10-1/public-import.txt)。真实临时线程核对来源，模拟持久记录验证窗口、增量和接收内容。

01-A/B 开发复验（2026-12-23）：[真实临时 Codex 流式中断与无提示追问](CP10-1/live-native.txt)。三轮来自同一原生线程，标记仅在第一轮原生输入中出现。专用账户的持久化与双项目验收另列。

### CP10-2 · 原生能力与主 Agent 切换

02-E · [0142 原生 Agent 用户输入请求](../../decisions/0142-native-user-input-requests.md)：按 T3 runtime request 方式接收 Codex 的结构化问题，在当前对话输入区一次显示一道题；单选自动推进、最后一题自动提交，Other/自由文本明确继续，并按 question ID 回送给同一 turn。分别验证协议解码、待答事件/SQLite 回放、重复和错配回答、原生送达失败、turn 终态、Runner 重启以及与权限审批分离；真实固定版本、协议替身和桌面窗口分别记录。完成前状态为 `not_run`，不得由审批卡或普通续聊证据推定通过。

02-B 真实 Codex → Runner → macOS 隔离开发窗口 pass，正式验收 blocked。[同组四轮](CP10-2/native-payment-window.txt)仅首轮写入已有 service.mjs，Agent 自行运行测试 3/3 和 Diff，后续三轮零写入。另有[文件及命令允许](CP10-2/command-approval-ui.txt)、[错会话和重复答复](CP10-2/runner-approval-probes.txt)。启动期间早到的请求先有限暂存，确认 thread/turn 后再展示；[0092](../../decisions/0092-native-turn-approval-scope.md)绑定普通原生轮，停止和只读模式不授予写权限。专用账户及双平台同候选未验证。

[0071 同名连接与搜索](CP10-2/connection-labels.txt)：在发送菜单、按钮、设置和交接确认核对短编号。按可见名称可搜到两个连接，预览与发送仍按完整连接标识；受控客户端验证。

[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)：发送旁换模未派发，追问时只交接原组三轮公开上下文。退出后查库仍为四轮两载体，旁组、其他项目和草稿均未交接。

[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)：发送旁显示 B/high，沿用和改选各一次；下架后禁发。

01-A/B、02-C/D · [0060 冷开同组直接选模、同名来源与失败回收](CP10-2/cold-selection-labels.txt)。55/55；调试窗口展开第六组后切换目标，按连接和标识核对唯一发送。模拟端不计作真实服务。

2026-12-25 · [终态模型沿用与压缩回归](CP10-1/public-history-window.txt)。原生模型 B 中断或 C 失败后，下一条普通本地消息仍使用对应模型及档位。真实 macOS hook 与合成终态，不计为真实模型执行。

00-A、01-B、02-C/D、04-C（2026-12-25）：[单次只读交接验证](CP10-2/handoff-tool.txt)：38/38 与 macOS 调试窗口通过。普通发送与工具授权分开，错模型、换代、取消和终答异常不重发或切换主 Agent。侧栏按同轮回执区分已授权与已核对；模拟服务不计入真实运行时。

[终态与迟到的拒绝](CP10-2/late-command.txt) · SHA-256 `9e5c9c17cc30d104e235a51d1ddba5d7a884045c1dee6339beb2e17b2b011998`。修前完成和中断会回填旧正文。第一次调整后普通拒绝对照超时；最终复验完成和中断不回填，失败及普通拒绝保留未编辑草稿，迟到回执不覆盖已确认轮次的错误。三种终态均只创建和发送一次；模拟回执，不计真实原生互通。

[受控窗口结果](CP10-2/draft-clear.txt) · SHA-256 `f581cd6c2e842fd1f089237096fb3f22b879f54a2f3bed46c4018207fabf7267`。五种在途清空场景、未编辑对照和修正夹具后的历史窗口通过。首轮类型检查失败，改用共享命令类型后通过。

[主对话失败与回放](CP10-2/native-turn-failure.txt)：主对话原生失败按八类已核实原因提示，重开只读历史时在活动中可查。未知类别保留通用提示，错误原文不入库。

02-A、03-A（2026-12-24）：[八个命令与同组停止续聊](CP10-2/command-menu.txt)。在输入框下方点 `/corax` 或输入 `/corax` 后按发送快捷键。编排、委派、并行只准备草稿；查看实例、状态、总结、工作流保留未发正文。运行时可从菜单停止当前任务，遵守停止确认设置并等待终态。macOS 调试窗口、模拟原生端。

01-B、02-B/D（2026-12-24）：[同号冲突和受限动作](CP10-2/approval-wire.txt)。修前实际收到重复回执和未提供的取消动作。修后逐帧核对错误、原轮中断、撤销回调、回放和双语各 12 种卡片。模拟原生请求，不计真实原生改码通过。

02-C/D、03-A、08-B（2026-12-24）：[交接期间改选](CP10-2/handoff-options.txt)。模型、推理档位、执行者、策略和提供方变化使旧预览失效。七次改选零发送，用户重提确认后一次发送。真实调试窗口、内存客户端，定向 39/39。

02-C、01-B/C/D（2026-12-24）：[连续失败后重新确认及冷恢复前核对](CP10-2/handoff-retry.txt)。定向 66/66，全量 584/584；模拟原生与文本提供方。旧确认不能唤起原生线程，原请求回执可查询。

01-A、02-C、08-B（2026-12-24）：[交接未完成时的接收方与重选](CP10-2/handoff-recipient.txt)。取消与离线保留草稿，重选零发送，未知回执不得重试。中英文调试窗口与内存客户端通过。

01-A、02-C、08-B（2026-12-24）：[快捷提问、同组编辑和迟到交接](CP10-2/draft-guard.txt)。macOS 调试窗口复现并修正，36 项定向通过，交接时序由内存客户端控制。

02-C/D（2026-12-24）：[新建后首发拒绝、重试与过期交接](CP10-2/draft-binding.txt)。定向 31/31，调试窗口内存客户端复验原组模型和档位、两个失效预览。无额外外发，非真实跨服务验证。

00-A、01-B、02-C/D、04-C（2026-12-24）：[线程选模、推理强度和记忆归属](CP10-2/composer-thread.txt)。实际本地连接、模拟端，两组 8 次发送仅最后一次带手选档位。五组独立表单检查档位失效和归属变化，未验真实第二工具运行时。

01-B、02-B/D（2026-12-24）：[审批卡、迟到回执与长轮去重](CP10-2/approval-binding.txt)。定向 62/62；模拟窗口八种状态，未向原生端答复。原生改码和审批实测仍受阻。

00-A、02-A/C/D（2026-12-24）：[当前连接的原生能力和双语菜单](CP10-2/connection-capabilities.txt)。同组断线、重连、切换和键盘焦点均在模拟端的 macOS 窗口复验。

02-C（2026-12-24）：[切回失败、中断、重新预览及原组重试](CP10-2/return-failure.txt)。真实本地服务和数据库，模拟原生端与文本 API；未替代不同工具运行时的实测。

[开发验证记录](CP10-2/02-macos.md)。

自动化目标：`native-command-routing.test.ts`、`provider-handoff.test.ts`；主 Agent 至少两种不同运行时实测。

| ID   | 操作                                                                                                                                       | 通过条件                                                                                                       | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 02-A | 原生 `/plan`、`/review`、`/compact` 与 `/corax` 分别输入，切换工作模式、权限和编排策略；输入不支持的命令及引用文本                         | 原生指令未被编排截获；不支持时说明，不误调度。三项选择互不改写；只读模式下自写、委派写入均为零                 | [0074 换模失败与重新选择](CP10-2/native-recipient-return.txt)；not_run；[pass（未知指令和引用，隔离 Runner 及双语窗口）](CP10-2/command-preflight.txt)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 02-B | 真实 Codex 按允许的原生策略修改 F2 一个已有文件并跑测试；对下一次请求分别拒绝、取消、过期、重复答复                                        | 文件、Diff、测试退出状态和原生回执吻合。无 Corax 工作流前置步骤或第二次批准；拒绝/过期不写，旧会话决定不可复用 | [0109 受控单次审批](CP10-7/paired-recovery.txt)；[同组四轮与独立负向项目](CP10-2/native-payment-window.txt) macOS 开发路径 pass；[命令与文件卡](CP10-2/command-approval-ui.txt)；[错会话、重复与单次动作](CP10-2/runner-approval-probes.txt)；[早期 UI 通过与失败](CP10-2/native-approval-ui.txt)；[0052 仅替身拒绝及零允许](CP10-2/approval-feedback.txt)；专用账户、双平台同候选 blocked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 02-C | 在发送旁统一菜单切换全部已配置的原生/API 模型，含同名跨连接及 `A → B → A`；修改默认值，注入交接拒绝和在途变更                              | 模型决定实际 Agent 和连接，同组携带已授权本地上下文；草稿和在途请求不被默认值改投，推理档位只对支持的模型发送  | [0121 受控下架后手选模型和档位](CP10-1/oldest-model-recovery.txt)；[0122 真实桌面换模续聊](CP10-1/desktop-f1-restart.txt)；[0117 首包回执，受控分项](CP10-4/handoff-first-receipt.txt)；[0108 编排图换模追问](CP10-7/paired-followup.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0101 从筛选结果打开旧组并换模](CP10-1/local-history-keyboard.txt)；[0098 无正文换模交接](CP10-1/local-handoff-outcomes.txt)；[0094 启动确认前中断](CP10-1/restart-before-confirmation.txt)；[0093 草稿和双向恢复](CP10-2/composer-recipient-state.txt)；[0084 旧交接预览立即作废](CP10-2/retire-handoff-preview.txt)；[0083 支付修订中换模续聊](CP10-1/payment-model-resume.txt)；[0081 节点意见与换模追问](CP10-7/diagram-feedback-followup.txt)；[0078 本轮不委派](CP10-3/current-turn-delegation.txt)；[0076 在线交接去重](CP10-1/live-native-handoff.txt)；[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)；[0074 换模失败与重新选择](CP10-2/native-recipient-return.txt)；[0071 同名连接与搜索](CP10-2/connection-labels.txt)、[0071 重开后切回原模型](CP10-1/return-model-window.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)；[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)；[中断后 A → B 核对公开历史（替身）](CP10-1/active-local-restart.txt)；[冷启动多项失效](CP10-2/selection-policy.txt)；[同名选模](CP10-2/cold-selection-labels.txt)；[快捷提示关闭与草稿回焦](CP10-8/covered-window-recheck.txt)；[0051 同名 API 恢复和唯一发送](CP10-2/follow-model.txt)；[统一菜单双向交接与草稿隔离（替身）](CP10-1/local-import-window.txt)；[失效后重选及旧预览失效](CP10-2/local-model-recovery.txt)；[同名 API 三进程往返（替身）](CP10-2/local-handoff-source.txt)；[重启换模型排除未确认正文（替身）](CP10-1/local-unconfirmed-history.txt)；[编排冷续首轮发送前失败](CP10-1/workflow-cold-probe.txt)、[修正后真实换模召回通过](CP10-1/workflow-cold-selected.txt)；[发送旁选择两个原生替身模型及第四轮召回](CP10-1/local-projects-window.txt)；[中断与失败后的选模、长历史交接开发验证通过](CP10-1/public-history-window.txt)；[统一菜单与同组原生/API 切换开发验证通过（合成客户端及原生替身）](CP10-2/unified-model.txt)；[两种 Codex 请求模型跨进程切换召回通过](CP10-1/local-cold-model.txt)；[四进程真实 A → B → A 往返](CP10-1/local-model-roundtrip.txt)；[0140 真实 API 单次工具交接，原生端替身](CP10-2/provider-tool-live.txt)；第二真实工具运行时完整往返按 [0026](../../decisions/0026-1.0-harness-release-boundary.md) blocked |
| 02-D | 单 Codex 从统一模型菜单发送且不配置执行者；再分别加载只支持文本的 API 和可使用工具的实例，核对原生 Skills、MCP、子任务、推理强度及权限菜单 | 单 Agent 可独立工作；能力表、实际请求和菜单一致，未验证功能不可执行，纯文本模型不冒充原生工具运行时            | [0140 真实 API 工具能力分项](CP10-2/provider-tool-live.txt)；[0117 首包回执，受控分项](CP10-4/handoff-first-receipt.txt)；[0084 旧交接预览立即作废](CP10-2/retire-handoff-preview.txt)；[0052 命令与文件只读边界](CP10-2/approval-feedback.txt)；[失效推理档位与重选](CP10-2/local-model-recovery.txt)；[菜单身份、原生推理档位、纯文本能力边界开发验证通过](CP10-2/unified-model.txt)；[原生与文本指令拒绝](CP10-2/command-preflight.txt)；Skills/MCP/子任务完整真实能力矩阵待验                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

02-C/D 开发复验（2026-12-23）：[在途确认、模型冲突与切回技能](CP10-2/handoff-decision.txt)，本地内建 MCP、模拟 API 和 Codex。

02-A/D、04-B（2026-12-24）：[原生压缩、迟到通知和同组追问](CP10-2/native-compact.txt)。真实临时线程三轮、两次用户输入、一次压缩，53 条事件与回放一致。调试窗口与冷恢复为模拟端；未验真实持久化、Review 或权限切换。

02-A/C/D、01-B/C 开发复验（2026-12-23）：[原生 Plan、同组复位和桌面能力边界](CP10-2/native-plan.txt)。真实临时 Codex 两轮，原生设置通知、计划项及 SQLite 回放一致。恢复后选模、断线补缺与跨 Agent 切回为模拟协议窗口；未验真实持久历史、原生写权限或第二工具运行时。

02-C/D 窗口复验（2026-12-23）：[取消交接、离线草稿恢复和同组切回](CP10-2/handoff-window.txt)，真实调试窗口，合成原生端和内存文本提供方。

02-C/D 开发复验（2026-12-23）：[两个临时原生线程交替选模与同组回放](CP10-2/thread-model.txt)。4 轮、4 次用量，86 条事件与回放一致。单一 Codex 运行时；恢复及跨服务切回使用模拟端。

00-A、02-A/C/D 窗口复验（2026-12-24）：[文本主 Agent 的权限与指令](CP10-2/text-capabilities.txt)。双语桌面切换、保留草稿和交接前拦截通过，未增加工具能力。

### CP10-3 · 编排和主 Agent 自己实现

2026-12-27 · [受审新建独立单格复验](CP10-3/create-matrix.txt)：`suggest/adaptive` 完成 68 条事件回放，`auto/selfFirst` 完成 55 条事件回放。两次均由测试客户端以 `local_user` 审阅并由 Runner 文件代理创建固定标记文件，Runner shutdown 和隔离实例清理通过。两个独立结果不替代同一候选的完整九格，也未覆盖原生直接写入或第二工具 Harness。

2026-12-26 · 03-A/0044 复核：[策略诊断测试 5/5](CP10-3/policy-matrix.txt)与 [0044 委派模型绑定 20/20](CP10-3/delegated-planner-model.txt)通过。基础原生 `codex:smoke` 两轮只读对照通过；新临时线程显式选择矩阵模型 `sunhub/gpt-6.2-sol` / `low` 后以 `httpConnectionFailed` 结束。旧实机输入原文未留档，无法重现其 `revision_draft` 失败；单格真实文件零产物，独立 Codex 委派 smoke 在创建阶段失败。详见[单格真实尝试](CP10-3/real-single-dispatch.txt)。模型失败根因未证实，03-A 旧输入和 0044 真实派发/文件结果均未通过。

2026-12-26 · [03-B / 06-C 真实只读委派与 workspace 历史恢复](CP10-3/delegation-workspace-restore.txt)：真实 Codex 与受管 Runner 完成两步骤只读分工，关闭原 Runner 后在独立副本恢复历史与工作流回放一致；一个对话、两个原生线程、三个轮次、42 条事件、零文件。该子项通过不改变 03-A 受审新建九格或 0044 真实文件结果的状态。

[0068 原连接回选与重新审阅](CP10-3/return-executor.txt)：隔离 Runner 与两个受控同名模型连接核对实际去向。未提供来源、重新规划、模型下架和超出 16 版均拒绝。

03-A/B · [0063 本轮取消策略委派](CP10-3/local-opt-out.txt)。修前有效的计划形状回复被误存为提案。修后 59/59，双语窗口及同组两轮对照通过。该项为本地 Runner、合成原生端，不计实机写入。

[候选终答与文件写入](CP10-3/candidate-answer.txt) · 03-B、05-B、06-C：四例误写均已在隔离环境复现并修复。定向 97/97，核对主线程、委派、独立备份与报告；不替代实机九格。

[执行失败与回放](CP10-3/execution-failure.txt) · 03-B：已绑定执行者的八类明确失败只用于本机显示。隔离候选、错误归属和不重试检查通过，未复跑 03-A。

03-A/B、04-A（2026-12-24）：[大请求编排、异常分类与两步提案拦截](CP10-3/planning-budget.txt)。五种路由、合成原生端、真实 Runner/SQLite。额外步骤在矩阵审阅前被拦截，零运行事实、零文件。此前受审新建实机九格仍为 `fail`。

03-A（2026-12-24）：[真实临时 Codex 候选和 Runner 受审新建](CP10-3/create-matrix.txt)未通过整组。早期两版样本的 8 次成功覆盖 6 种组合，472 条回放一致，另有 6 次失败。2026-12-27 又有 `suggest/adaptive` 与 `auto/selfFirst` 两个独立单格成功，分别为 68、55 条事件回放一致。早期失败原样保留，不将跨批次成功合并成同候选九格通过；与只读矩阵、原生写权限分列。

03-C、06-B/C（2026-12-24）：[两组竞争、目标及输入变化](CP10-3/dispatch-conflict.txt)。第二组零候选调用；已知目标冲突零写入意图。定向 96/96，文件与 SQLite 为真实隔离资产，执行端及能力变化为模拟。

2026-12-27 · [批准后能力撤销](CP10-3/post-review-capability-revocation.txt)：批准后移除执行配置或其已批准能力时，本地准入拒绝；Runner 分项为 `run_refused`、零 worker 请求、零 `run.fact`、零原生轮次。定向 32/32。该项是模拟 Provider/执行配置合同，不代表实机权限变化或 03-C 整项通过。

03-B/C（2026-12-24）：[真实临时 Codex 工具提案与独立分析](CP10-3/analysis-tool.txt)。加严复验两轮、5 条运行事实、43 条事件逐项回放一致。测试客户端核对后审阅，不代答原生审批。普通桌面未开启该工具，持久工具及结果回送另验。[追问扩展前六次](CP10-3/analysis-followup.txt)有两次受理了第三轮；[第七次](CP10-3/03-macos.md)仍在首轮连接失败。[第八次回答不匹配，第九次完整通过](CP10-3/analysis-followup-recheck.txt)：同组两线程三轮，重取原回执，56 条事件回放一致。模拟回归 64/64。

03-A/B（2026-12-24）：[主 Agent 参与偏好和本轮委派](CP10-3/participation.txt)。三种偏好、候选勾选与切换、并行未点名和明确委派分别核对。模拟生成端，双语窗口首次超时后复验通过。

03-A（2026-12-24）：[明确核验对象后逐格复验](CP10-3/policy-fidelity.txt)，18 场景、27 轮、473 条回放一致。仅两组由策略批准，九组均零写入。[旧输入首轮 489 条及三次复验失败](CP10-3/policy-matrix.txt)单列，不能据此认定失败原因。模拟生成端配合真实文件代理另测。

02-A、03-A/B（2026-12-24）：[输入框与 Runner 编排判断](CP10-3/draft-routing.txt)。模拟窗口验证退出编排和原生 Plan、错误点名交接前阻止；未增加工具权限。

2026-12-23 · [同进程真实只读分工、逐实例用量、回放和包内复验](CP10-3/thread-ownership.txt)：一个对话、两个临时线程、三个轮次；44 条事件与回放一致。仅计开发子项。

[开发验证记录](CP10-3/03-macos.md)。2026-12-23 补充 [03-A/B/C 多步骤分工、窗口交回与实例变化](CP10-3/executor-choice.txt)：本机隔离场景通过，模型与身份变化为模拟；完整工具链、实际权限及跨实例验证仍待执行。

自动化目标：`orchestration-policy.test.ts`、`dispatch-recovery.test.ts`、`dispatch-crash.test.ts`、`dispatch-load.test.ts`、`candidate-isolation.test.ts`，复用 `execution.test.ts` 的并发基线。

| ID   | 操作                                                                                                          | 通过条件                                                                                                                                    | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 03-A | 遍历手动/建议/自动 × 仅编排/自主决定/优先自行实现九组；每组各跑普通原生请求和一轮编排，记录调度者与实际写入者 | 18 个场景逐一有回执。手动无明确委派不调用；建议未确认零委派；自动不超界。仅编排时主实例零写入，另两种可按策略认领；原生请求不受“仅编排”误限 | [0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0078 本轮不委派](CP10-3/current-turn-delegation.txt)；[0068 原连接回选与重新审阅](CP10-3/return-executor.txt)；[显式换模受审新建 9/9（原生端替身）](CP10-3/local-selected-matrix.txt)；[首格发送前停止及独立默认模型不匹配](CP10-3/create-preflight.txt)；[carrier 模型不匹配时零发送](CP10-3/carrier-model-gate.txt)；[整组未通过，早期六种成功并新增 suggest/adaptive、auto/selfFirst 两个独立单格成功](CP10-3/create-matrix.txt)；原生直接写入 not_run；[pass（新输入只读九格）](CP10-3/policy-fidelity.txt)；[fail（旧输入）](CP10-3/policy-matrix.txt)；[0110 API retry](CP10-3/paired-intervention.txt)                                                                                                                                                                                                                             |
| 03-B | 自然语言、`@`、快捷入口分别指定目标或要求独立完成；测试拒绝、调整、目标不可用、无执行者、同模型分工、递归委派 | 用户明确限制优先。目标无歧义、没有暗换，拒绝零派发，子任务默认无再委派权；仅编排缺少只读能力时拒绝该组合                                    | [0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[0078 本轮不委派](CP10-3/current-turn-delegation.txt)；[0079 审阅前核对连接](CP10-6/plan-connection-identity.txt)；[0068 原连接回选与重新审阅](CP10-3/return-executor.txt)；[委派取消和原组恢复](CP10-3/local-opt-out.txt)；[引用与代码末句](CP10-2/selection-policy.txt)；[编排冷续首轮发送前失败](CP10-1/workflow-cold-probe.txt)、[修正后真实换模召回通过](CP10-1/workflow-cold-selected.txt)；[未批拒绝与执行后原组追问（隔离 Runner）](CP10-1/live-workflow-continuation.txt)；not_run；[pass（临时工具提案、独立执行和原组追问）](CP10-3/analysis-followup-recheck.txt)；[pass（无效执行者在恢复前拒绝，隔离 Runner）](CP10-2/command-preflight.txt)；[0110 API intervention](CP10-3/paired-intervention.txt) |
| 03-C | 尝试旧修订、篡改摘要、越目录、变更主/执行实例、权限或输入；测试依赖环及两个实例修改同一文件                   | 每个非法动作实际写入数为 0；批准绑定有效范围且派发前复核；同目标不并发覆盖，冲突可见，拒绝后不经原生通道重试                                | [0115 原摘要冷审与独占创建，受控分项](CP10-7/paired-retry-recovery.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0079 审阅前核对连接](CP10-6/plan-connection-identity.txt)；[pass（macOS 模拟执行器、真实文件代理）](CP10-3/dispatch-conflict.txt)；[全部委派的规划模型复核](CP10-3/delegated-planner-model.txt)；实机权限变化与跨运行时 not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 03-D | 在意图提交前后、派发后未回执、写入中、取消中分别杀掉隔离 Runner 并重开两次；注入迟到终态                      | 未提交零派发；已提交的回执可查，外部结果不明进入待核对，零自动重复写入。按尝试去重，旧回执不关闭新任务                                      | [Provider shutdown 与 SIGKILL 恢复（合成网络，16/16 + 10/10）](CP10-3/provider-unknown-restart.txt)；[0115 意图前重试，未杀进程，受控分项](CP10-7/paired-retry-recovery.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[pass（macOS 隔离 Runner，模拟执行器）](CP10-3/03-macos.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 03-E | 32 个运行 × 8 步，设全局 3、每运行 2、受限实例 1；加入独立失败、重试与取消                                    | 正常组 256 步完成且峰值不越界；故障组仅重试允许项，依赖阻塞有原因，其他任务可停止，槽位最终释放                                             | [pass（macOS 真实调度与 SQLite，模拟执行器）](CP10-3/03-macos.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### CP10-4 · 实时上下文

2026-12-27 · [来源状态双语显示](CP10-4/context-source-states.txt)：隔离窗口通过 missing、unavailable、omitted、included、empty 的文案检查；included 同时 redacted/truncated 时两项可见，omitted 不重复显示通用截断提示。Desktop UI 类型检查与历史窗口 smoke 退出 0。该分项不替代前台计时、真实多运行时或完整 F3。

2026-12-26 · [04-A、05-A 前台合成流复验](CP10-4/delegation-foreground.txt)本次复测 400/400 个样本通过，主实例、两个执行实例与状态各 100 个，最高 P95 为 42.244 ms。完整真实 F3 仍待验。

[0068 前台合成流 400/400](CP10-4/workbench-observation.txt)：主实例与两个同模型执行实例各 100 次更新，最高 P95 41.15 ms。

[0067 补放中的实例和上下文](CP10-4/replay-view.txt)：正文与侧栏依据同一补齐状态显示实例；旧占用和提醒不冒充当前读数。

2026-12-25 · [当前源码 400 项前台合成流](CP10-4/workflow-api-foreground.txt)。main、alpha、beta 与 status 各 100 项，P95 分别为 41.911、40.948、40.714、41.094 ms。首次未取得完整样本，诊断复测通过，前台条件与门槛保持原样。另有 [Runner 重启后的迟到 child 边界静态复核](CP10-4/04-macos.md)：进程内归属状态不跨 Runner 重启，旧原生通知能否实际到达新 owner 未证实，保留真实运行时核验。真实多运行时与完整 F3 仍待验。

2026-12-25 · [API 响应模型与逐包 Token 回执](CP10-4/api-response.txt)。单包和两包、持久化回放、缺失与非法值、取消和连接绑定变化通过。macOS 生产上下文组件在中英文各三种宽度核对逐包字段与长模型名，数据为替身。不作为线程累计、窗口占比、费用或前台 P95 证据。

[长对话的用量与压缩边界](CP10-4/observation-retention.txt) · 04-B、05-C：513 个子轮后重放主轮旧读数不再写入历史。定向 57/57，当前窗口采样仍阻塞。

2026-12-25 · [续聊修复后的监控与支付回调窗口](CP10-4/resume-panels.txt)：04-A、05-A 前台条件超时，0 样本。支付两版及备份重开通过，06/07 完整走查另验。

[本轮窗口复核](CP10-4/window-recheck.txt) · SHA-256 `990e2580d3d0a6f26c376e6d13596c2158fe235d551399ff9072cec843cd673c`。前台观测未通过（exit 1）（合成输入），支付回调窗口通过，实现图窗口通过，离线 SVG 专项通过。前一轮隐藏窗口超时仍保留。真实运行时、人工审批和核图另验。

04-B/C（2026-12-24）：[记忆记录完整性及撤销时序](CP10-4/memory-assembly.txt)。定向 28/28，隔离工作区与 SQLite、模拟原生端。预算不足时只装入完整记录，规则读取期间已成功撤销、删除或替代的旧值不再装入。

04-A（2026-12-24）：[满预算下的编排路由和装配审计](CP10-3/planning-budget.txt)。五种路由都保留完整请求并核对实际字节；不代表原生上下文驻留情况。

04-A/B/C、05-A（2026-12-24）：[输入版本、原生工具与前台复验](CP10-5/attempt-detail.txt)。一次在后台未起测。最终前台 400/400，三实例 P95 最高 47.59 ms，状态 P95 42.39 ms。[前版合成流计时](CP10-6/unconfirmed-executor.txt)保留。两组均为合成流，真实模型与不同运行时另验。

04-C（2026-12-24）：[记忆检查器的模型范围](CP10-4/memory-target.txt)。当前线程、输入框选模、显式切换候选、缺失绑定及跨模型操作，含双语迟到列表、模拟输入和真实 SQLite 检查。

04-B、05-A（2026-12-24）：[按实例计算提醒与双语窗口](CP10-4/context-alerts.txt)。修正阈值提前触发，定向 28/28；未选择的活动实例可定位，合成窗口未作前台计时。

04-B（2026-12-24）：[压缩通知重放与实例隔离](CP10-4/compaction-replay.txt)。18/18，模拟重放保留新读数。无编号通知不能跨读数识别重复。

[开发验证记录](CP10-4/04-macos.md) · [macOS 前台合成流计时](CP10-4/foreground.txt)（三实例各 100 次，原生实测另验）。

2026-12-23 · [04/05 复验：子线程多轮与侧栏切换](CP10-4/child-turns.txt)。`npm run desktop:smoke -- --observation`：400 条前台计时样本来自合成事件，另测多轮、迟到回执、断线与恢复后的实例操作。

2026-12-24 · [04-C 同名项目切换、来源与撤销](CP10-4/project-sources.txt)。真实 Runner、SQLite 和内建只读 MCP，模拟原生和文本服务。`context-isolation.test.ts`、`context-files.test.ts` 和 `run-context.test.ts` 验证双向交接、逐轮来源、文件和工具。另测 macOS 临时 Codex 窗口、重启只读回看和包内记忆复用；未替代真实持久线程走查。

自动化目标：Runner 的 `context-inspector.test.ts`、`live-native-context.test.ts`，桌面端的 `run-context.test.ts`、`agent-projection.test.ts` 和调试窗口 `context-window.ts`。实时检查统一用同机单调时钟，从 Runner 接收并解码事件到前台窗口首次可见更新计时，不把模型未上报的等待时间计入。固定机器、构建、事件频率和样本量，分别记录原生与录制结果。

| ID   | 操作                                                                                         | 通过条件                                                                                                                    | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-A | F3 三实例各给不同窗口、用量、累计计费量和压缩信号，流式期间交替选中，每个实例至少 100 次更新 | 执行中即可见。每实例前台更新延迟 P95 ≤ 1 秒，结束值等于最后有效事件；不把累计量当窗口占用，不跨实例相加，不把占用当任务进度 | [0117 首包回执，受控分项](CP10-4/handoff-first-receipt.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[本轮当前工作树前台观测 400/400](CP10-4/foreground-current.txt)，[此前当前工作树前台合成流 400/400](CP10-4/delegation-foreground.txt)；[0085 前台合成流 400/400](CP10-4/selection-observation.txt)；[0068 前台合成流 400/400](CP10-4/workbench-observation.txt)；[0050 最终版前台失焦及隐藏 blocked](CP10-4/context-reading-basis.txt)；[0048 补齐期间读数 400/400，最高 P95 43.42 ms](CP10-4/observation-freshness.txt)；[错根通知复验 400/400，最高 P95 42.79 ms](CP10-5/child-lineage.txt)；[此前 400/400，最高 P95 42.56 ms](CP10-4/monitor-foreground.txt)；[此前 400/400，最高 P95 42.44 ms](CP10-4/local-import-observation.txt)；[pass（此前 macOS 前台合成流，同轮 400 项）](CP10-4/workflow-api-foreground.txt)；[此前首条未确认、复验失焦](CP10-5/instance-diagram.txt)；[此前前台超时，0 样本](CP10-4/observation-retention.txt)；真实多运行时和完整 F3 待验                                                                                                                                                                                                                                            |
| 04-B | 只给已用量不给上限；再给估算、空值、乱序、断线、压缩、来源被裁剪和过期标记                   | 原生实测、已记录、估算、不可用可辨；缺分母不画百分比，未知不填零，压缩后旧值不冒充最新实测。提醒按阈值触发，不连续刷屏      | [压缩后中断读数双语窗口](CP10-4/compact-interrupted-reading.txt)；[本轮来源状态双语窗口](CP10-4/context-source-states.txt)；[0115 按尝试核对用量，受控分项](CP10-7/paired-retry-recovery.txt)；[0106 API 尝试回执](CP10-4/api-attempt-receipts.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[0098 无正文换模交接](CP10-1/local-handoff-outcomes.txt)；[0096 未确认请求的上下文](CP10-4/unconfirmed-run-history.txt)；[0083 支付修订中换模续聊](CP10-1/payment-model-resume.txt)；[0082 从意见定位独立总结者](CP10-7/reporter-navigation.txt)；[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)；[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)；[0075 同名实例与连接编号](CP10-5/api-connections.txt)；[0067 补放中的实例和上下文](CP10-4/replay-view.txt)；[0050 缺报、零、超限、裁剪和压缩终态](CP10-4/context-reading-basis.txt)；[观测序号和 400 条合成样本](CP10-4/observation-order.txt)；[双语同一实例、时间、压缩与在线补齐](CP10-4/observation-freshness.txt)；[缺分母和阈值提醒](CP10-4/context-alerts.txt)、[压缩失效与回放](CP10-4/compaction-replay.txt)、[断联及重开 30 项](CP10-5/monitor-reload.txt)；完整矩阵 not_run；[0110 API call receipts](CP10-3/paired-intervention.txt) |
| 04-C | F1 两个工作区各放唯一的规则、Memory、文件与交接标记；切换实例、查看旧轮、撤销记忆、重启      | 可追溯规则、Skills、MCP、文件、工具和交接来源及范围；读取不等同驻留，旧轮不被新内容覆盖，撤销后不再次注入，跨项目泄露为零   | [0108 编排图换模追问](CP10-7/paired-followup.txt)；[0098 无正文换模交接](CP10-1/local-handoff-outcomes.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[0076 在线交接去重](CP10-1/live-native-handoff.txt)；[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)；[0075 同名实例与连接编号](CP10-5/api-connections.txt)；[同名项目 Corax 本地来源 18 项联合回归](CP10-4/local-sources.txt)；[编排冷续首轮发送前失败](CP10-1/workflow-cold-probe.txt)、[修正后真实换模召回通过](CP10-1/workflow-cold-selected.txt)；[在线来源游标及授权摘要往返（替身）](CP10-1/live-workflow-continuation.txt)；[本轮 F1 工作区来源组合 Runner/SQLite 受控证据](CP10-4/f1-workspace-sources.txt)；完整 F1 not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### CP10-5 · 执行 Agent 侧栏

[断线待核对实例侧栏](CP10-5/sidebar-reconciliation.txt)：`session.status` 异常结束的实例在连接不可用期间保留 `unknown` 行，连接恢复后隐藏，普通终态未知实例不出现在运行侧栏。Desktop UI 定向 **27/27**，`quality:check` **1,270/1,270**；本分项不代表真实 Codex 断线时序或 CP10-5 阶段通过。

[0073 本地校验计时](CP10-5/attempt-clock.txt)：等待依赖期间不累计执行耗时。[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)：从旧版报告打开对应主实例，返回后保留版本、展开状态和按钮焦点。

[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)：长列表中直接显示目标详情并聚焦。手动返回列表后，更新与普通切页不抢焦点。中英文受控窗口通过。

[0070 重选临时显示的父实例](CP10-5/reselect-parent.txt)：同线程两个子轮，重选已结束的父轮仍显示对应详情。定位到根轮后按原过滤规则收起。

[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)：跨项目返回后核对同名子实例的父轮、读数及侧栏过滤。六个观测事件只在 A，B 无子实例。

[0068 前台合成流 400/400](CP10-4/workbench-observation.txt)：100 次状态变化 P95 41.22 ms，前台焦点、可见性和顺序有效。未计作完整 F3。

[0067 断线时的正文与侧栏](CP10-4/replay-view.txt)：逐实例区分未确认与已结束；活动和证据面板同步展示未完成工具的待确认状态。

05-B/C、06-B/C · [0062 默认尝试与断线重试](CP10-5/intervention-window.txt)。双语抽屉修前漂移，修后固定原尝试。独立桌面和真实 Runner 只对 guard 重试一次，notify 保持首次尝试。退出后 SQLite 同组同轮、22 条事件、12 条事实与终图核对一致；原生端为替身。

2026-12-25 · [0048 在线补齐与容量](CP10-4/observation-freshness.txt)，前台状态 100 项 P95 为 42.16 ms，完整 F3 另验。

2026-12-25 · [错根通知前台状态计时](CP10-5/child-lineage.txt)与 04-A 共用同轮 400 项，状态 100 项 P95 为 41.28 ms；[此前侧栏重开](CP10-4/monitor-foreground.txt)为 41.82 ms；[此前状态组](CP10-4/workflow-api-foreground.txt)为 41.094 ms。合成流通过，真实多运行时、实机干预与完整 F3 仍待验。

[04-A、05-A 此前前台检查](CP10-4/observation-retention.txt)仍为 0 有效样本；前台隐藏且无焦点。05-B 隔离运行的[终答归属](CP10-3/candidate-answer.txt)另验。

05-B、06-B/C：[单步干预回执](CP10-5/attempt-feedback.txt)。单步停止和重试共享同一次尝试的请求状态。关掉侧栏或断线后，不重复提交已受理或结果未知的请求；明确拒绝后只能从当前尝试重新操作，兄弟实例独立。定向 28/28，模拟客户端。

02-A、05-B、06-B/C：[停止整个编排](CP10-5/run-stop.txt)。主停止与 /corax stop 共享请求状态。明确拒绝才允许重新确认，回执丢失保留待核实提示。等待整次运行终态时禁止重复停止和单步重试；运行与备份以真实事件为准。定向 35/35，隔离执行器及模拟客户端。

[执行失败与回放](CP10-3/execution-failure.txt) · 05-B：从失败节点定位同次尝试，双语显示明确原因或旧记录通用提示。使用模拟回执。

05-A/B/C（2026-12-24）：[尝试、状态与记录号](CP10-5/attempt-detail.txt)。历史窗口和实现图窗口分开验收。前置冲突、请求后绑定、重试、取消和相邻主轮工具均按各自证据展示。真实多实例窗口干预另验。

05-A/B/C（2026-12-24）：[结果未知时的详情和控制](CP10-6/unconfirmed-executor.txt)。按真实尝试定位，不据停止请求判定已经停止；状态计时与 04-A 共用同一批样本。

04-A/B、05-A/B/C、06-B/C（2026-12-24）：[真实同模型并行、定向中断重试与隔离恢复](CP10-5/delegation-restore.txt)。第二步旧轮中断后换线程，第一步正常完成。拒绝错号、重复和过期命令。两组独立实测各一个对话，最终对照 44 条、重试 48 条事件分别完整恢复；单独核对侧栏与工作流投影，未测可见窗口、追加指令或原生嵌套。

04-B、05-A/C、06-B（2026-12-24）：[同窗实例选择与工作流定位](CP10-5/monitor-selection.txt)。两次失败及复验通过，33/33。用调试窗口合成输入核对切组和定位后查看上下文，不计前台延迟。

04-B、05-A/B/C、06-B/C、07-D（2026-12-24）：[运行归属、操作与工作流缺口](CP10-5/run-ownership.txt)。双语窗口和模拟回放核对错号、缺少派发、重试及越范围回执；原生实测与前台时延另验。

04-A/B、05-A/C（2026-12-24）：[256 项上限与长子线程](CP10-5/instance-capacity.txt)。260 轮子任务和 256 个同时活动子项均按合成事件验证。首次历史窗口超时，新增分段检查后通过，未计入前台时延。

04-A、05-A/B/C（2026-12-24）：[同名运行、同线程多轮与重试辨识](CP10-5/instance-labels.txt)。中英文窗口逐项核对四个合成实例与选择器，未计为实时前台采样。

[开发验证记录](CP10-5/05-macos.md)（含 100 次前台状态变化与嵌套委派回放，原生与跨运行时未验齐）。

2026-12-24 · [05-A/C、08-B 运行监控设置与定位](CP10-5/monitor-preferences.txt)。`--continuity` 与 `--history` 调试窗口通过，合成输入、内存偏好；本次 `--observation` 起测前无法取得前台焦点，未获得时延数据。

自动化目标：`agent-projection.test.ts`、`agent-monitor.test.ts`、`run-ownership.test.ts`，配合桌面事件与截图时间线。

| ID   | 操作                                                                                                                    | 通过条件                                                                                                                                | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 05-A | 主 Agent 委派两个同模型任务，其中一个等待依赖；注入可识别的原生子任务、重复通知、未知父 ID 和一句虚构“我已启动十个助手” | 侧栏等待与运行可区分，树中实例与真实 ID 一一对应，未知关系单列，虚构实例为零；左侧不增组。使用 04-A 计时口径，100 次状态变化 P95 ≤ 1 秒 | [0117 首包回执，受控分项](CP10-4/handoff-first-receipt.txt)；[0115 同名异连接，受控分项](CP10-7/paired-retry-recovery.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0106 API 尝试回执](CP10-4/api-attempt-receipts.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[本轮当前工作树前台观测 400/400](CP10-4/foreground-current.txt)，[此前当前工作树前台合成流 400/400](CP10-4/delegation-foreground.txt)；[0085 前台合成流 400/400](CP10-4/selection-observation.txt)；[0075 同名实例与连接编号](CP10-5/api-connections.txt)；[0073 本地校验计时](CP10-5/attempt-clock.txt)；[0068 前台合成流 400/400](CP10-4/workbench-observation.txt)；[0050 最终版前台计时 blocked](CP10-4/context-reading-basis.txt)；[0048 补齐期间读数 400/400，最高 P95 43.42 ms](CP10-4/observation-freshness.txt)；[错根通知复验 400/400，最高 P95 42.79 ms](CP10-5/child-lineage.txt)；[此前 400/400，最高 P95 42.56 ms](CP10-4/monitor-foreground.txt)；[此前 400/400，最高 P95 42.44 ms](CP10-4/local-import-observation.txt)；[pass（此前 macOS 前台合成流，同轮 400 项）](CP10-4/workflow-api-foreground.txt)；[此前首条未确认、复验失焦](CP10-5/instance-diagram.txt)；[此前前台超时，0 样本](CP10-4/observation-retention.txt)；真实多运行时和完整 F3 待验；[0110 API instances](CP10-3/paired-intervention.txt)                                                                                                                                           |
| 05-B | 点击实例查看输入范围、公开消息、活动、文件、Diff 和上下文；对其中一个追加指令、停止后重试，另一个保持运行               | 目标和回执一致、兄弟任务不受干扰；干预对主 Agent 可见，重试关联原任务和新尝试。能力缺失时不可误操作，不支持费用时不显示虚假金额         | [0115 写前重试与兄弟隔离，受控分项](CP10-7/paired-retry-recovery.txt)；[0109 两实例与文件活动](CP10-7/paired-recovery.txt)；[0107 原生测试回执明细](CP10-7/native-test-trace.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0106 API 尝试回执](CP10-4/api-attempt-receipts.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[0099 指定原生轮次与回焦](CP10-7/native-report-basis.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[0082 从意见定位独立总结者](CP10-7/reporter-navigation.txt)；[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)；[0075 同名实例与连接编号](CP10-5/api-connections.txt)；[0073 本地校验计时](CP10-5/attempt-clock.txt)、[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)；[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)；[0067 断线时的正文与侧栏](CP10-4/replay-view.txt)；[漏收后逐条核对重连补放](CP10-5/intervention-replay.txt)；[断线后定向重试与终图（原生替身）](CP10-5/intervention-window.txt)；[双语回执定位与源码、差异核对](CP10-5/instance-diagram.txt)；[定向停止和重试](CP10-5/delegation-restore.txt)；[Runner 并发中兄弟实例隔离](CP10-5/sibling-intervention-runner.txt)；[双语不支持提示合成子阶段通过，真实多实例仍待验](CP10-5/steering-unsupported-ui.txt)；[0119 已绑定独立只读 Codex 单次追加、双语窗口和回放](CP10-5/worker-steering.txt)，完整多实例走查待验；[0110 API intervention](CP10-3/paired-intervention.txt) |
| 05-C | 切换会话、折叠完成项、断线并重启，再加载不报告子任务的适配器                                                            | 历史实例不复活，不串组；显示已知观测范围。窗口可折叠、调宽，选中态与实例详情一致                                                        | [0115 断线与隔离重开，受控分项](CP10-7/paired-retry-recovery.txt)；[0109 空配置恢复](CP10-7/paired-recovery.txt)；[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)；[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)；[0075 同名实例与连接编号](CP10-5/api-connections.txt)；[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)；[0070 重选临时显示的父实例](CP10-5/reselect-parent.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)；[0067 断线时的正文与侧栏](CP10-4/replay-view.txt)；[漏收后逐条核对重连补放](CP10-5/intervention-replay.txt)；[三代 Runner 和同名子轮实测（原生替身）](CP10-5/project-monitor.txt)；[0052 回执与回合状态分离](CP10-2/approval-feedback.txt)；[主轮、审批与委派的根归属](CP10-5/root-ownership.txt)；[观测容量与等待补齐](CP10-4/observation-freshness.txt)；[旧根轮、直接父轮复用与本地冷续](CP10-5/child-lineage.txt)；[双语重挂、Runner 两次重开和三宽续聊](CP10-5/monitor-reload.txt)；完整实机 not_run；[0110 reconnect replay](CP10-3/paired-intervention.txt)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

### CP10-6 · 计划图、实时工作流和终态图

[0073 本地校验计时](CP10-5/attempt-clock.txt)：固定事件回放中，前置步骤和重试占 60 秒，本地校验执行 1 秒。直播与回放保留同一首次事件号。

[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)：同模型列表按执行尝试定位。[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)：三次桌面启动，后两次只读核对原组事件，未重新执行。

[0068 节点回选与失效只读](CP10-6/return-executor-window.txt)：原模型仅出现在对应步骤的编辑菜单，失效后仍可查阅原图。

[0067 改派和工作流切页](CP10-6/workflow-position.txt)：默认跟随新修订，手选旧版则核对编号及摘要；新依赖与待审状态在图和审阅卡中一致。

[执行失败与回放](CP10-3/execution-failure.txt) · 06-B/C：模拟端失败终图可从独立备份重构。错误冲突不出完整图，追问不带错误原因。

06-B/C、07-D（2026-12-24）：[草稿与终图编号、尝试和回放](CP10-6/followup-provenance.txt)。已核对中断时不冒用绑定或意图的编号，另在真实 Runner 和模拟模型上完成获批清单与依赖顺序相反的两步运行。JSON 导出与备份回放一致，不含真实模型总结验收。

03-A、05-B、06-A/B/C（2026-12-24）：[文件操作与实际尝试](CP10-6/file-receipts.txt)。审阅时列预期文件，终图分别展示新建、独立校验与未确认意图。定向 21/21，双语调试窗口验证同名文件不同回执的定位、移除创建实例和离线回看，使用合成日志。

06-B/C（2026-12-24）：[派发与绑定的区别](CP10-5/attempt-detail.txt)。追问保留单次失败的派发依据，审阅卡区分控制请求和成功正文，离线不开放操作。完整 F2 待验。

05-B、06-B/C（2026-12-24）：[同一 Runner 交错执行两组任务](CP10-6/workflow-overlap.txt)。A 组内两个同模型委派期间，B 普通轮次独立完成。定向重试与 27 条备份记录核对通过。原生端为替身。

05-B/C、06-B/C（2026-12-24）：[执行结果未确认](CP10-6/unconfirmed-executor.txt)。定向 46/46，双语调试窗口将执行状态未知与编排失败分开，追问保留证据号。

03-B、05-B、06-B/C（2026-12-24）：[干预后逐次追问与隔离恢复](CP10-6/retry-followup.txt)。真实临时 Codex 先在提案阶段停止，后完整通过。原主线程根据用户主动发送的记录返回请求重试与第二次成功的证据号，一组五轮、67 条事件恢复一致。窗口操作另用模拟端，动态工具实验仍未通过。

03-B、05-B、06-C（2026-12-24）：[按终态记录在原对话追问](CP10-6/workflow-followup.txt)。37/37，双语窗口用合成事件检查草稿、重试和干预；无新增派发，不等同于自动工具回送。后续[主线程自执行、发送和切组回看](CP10-6/followup-window.txt)在模拟原生端三次越过新增检查，保留失败记录；[最终整套历史窗口复验通过](CP10-6/followup-window-recheck.txt)。

06-C、07-D（2026-12-24）：[上次运行比较与恢复](CP10-6/run-comparison.txt)。定向 55/55，合成三次运行在独立 SQLite 中重开两次，macOS 双语窗口验证缺基准时不误报无变化。完整 F2 另验。

06-B/C（2026-12-24）：[工作流和实例共用运行凭据](CP10-5/run-ownership.txt)。缺少步骤的完成通知不得提前释放会话，事后批准无法补成成功。

06-B/C（2026-12-24）：[派发输入与同次尝试的校验结果](CP10-6/input-receipts.txt)。34/34。双次恢复拒绝摘要冲突的图与导出，侧栏不接收旧尝试或其他文件的核验结果。

06-C、07-D（2026-12-24）：[终态图、审批版本与总结来源](CP10-6/terminal-evidence.txt)。合成记录的窗口检查覆盖冲突、保留静态图、独立总结和同号原生报告。

06-A（2026-12-24）：[同名步骤、依赖选择与直接父修订对照](CP10-6/assignment-revision.txt)。调试窗口核对步骤和审阅卡，独立服务验证成环、过期调整及未审阅启动被拒。

[开发验证记录](CP10-6/06-macos.md)。

05-B/C、06-B/C（2026-12-24）：[逐次尝试、重试与产物证据核对](CP10-6/attempt-navigation.txt)。窗口合成工作流可单独定位两次尝试，缺失或不匹配时不误跳。

06-B/C、01-A/B 开发复验（2026-12-23）：[原生活动与三轮同组定位](CP10-6/native-flow.txt)。同一调试窗口的原生 Plan、中断和追问分轮呈现；命令成功与文件拒绝为合成通知。未用实例列表推断执行依赖。

自动化目标：`workflow-projection.test.ts` 与 `workflow-projection-recovery.test.ts`，比较持久化快照、重建结果与 UI 可访问节点。

06-C 自动化子项已补齐 [持久化快照、冷重开和 UI 可访问投影一致性](CP10-6/workflow-projection-recovery.txt)。该测试通过原库两次冷重开、恢复后独立备份以及恢复前独立备份三条路径，比较 facts、持久化 graph、`projectFlow.final` 与 `Workflow` markup，并验证 event ID 冲突、事件序号缺口、hash、revision、step 和文件范围异常的 fail-closed 行为。它只关闭仓内自动化子项，完整 06-C 场景仍保持 `not_run`。

| ID   | 操作                                                                                 | 通过条件                                                                                                               | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 06-A | F2 编排前检查分工、并行依赖、文件和验收标准，改执行者及依赖再审阅                    | 每个节点可打开；预计与实际明确区分，新旧修订可比较；旧批准不能启动新流程                                               | [0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0079 审阅前核对连接](CP10-6/plan-connection-identity.txt)；[0068 节点回选与失效只读](CP10-6/return-executor-window.txt)；[0067 改派和工作流切页](CP10-6/workflow-position.txt)；[本地隔离修订与依赖](CP10-7/async-guards.txt)；完整场景 not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 06-B | 执行中插入等待、拒绝、取消、失败、重试、跳过和变更修订；同时运行一个无编排的原生任务 | 图在执行结束前更新，节点可定位实际 Agent、尝试及证据。原生图无伪造计划或依赖；最终图准确标出计划与实际差异             | [0115 重试与文件归属，受控分项](CP10-7/paired-retry-recovery.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0106 API 尝试回执](CP10-4/api-attempt-receipts.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[0082 从意见定位独立总结者](CP10-7/reporter-navigation.txt)；[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)；[0075 同名实例与连接编号](CP10-5/api-connections.txt)；[0073 本地校验计时](CP10-5/attempt-clock.txt)；[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)；[0067 断线时的正文与侧栏](CP10-4/replay-view.txt)；[漏收后逐条核对重连补放](CP10-5/intervention-replay.txt)；[真实 Runner 并发和重连（原生替身）](CP10-5/intervention-window.txt)；[本地并发、重试和追问](CP10-7/async-guards.txt)；完整场景 not_run；[0110 retry facts](CP10-3/paired-intervention.txt)                                                                    |
| 06-C | 注入缺序、重复、错归属和越范围事件；冷重开、分页及独立备份回放                       | 缺证据显示不完整，重复不增节点，错归属不入图；完整组的版本、节点、边、终态和证据引用一致。仅看图不调用模型、不重新执行 | [0118 并发对照、测试顺序和两版导出，受控分项](CP10-7/payment-race-and-test-order.txt)；[0115 终图与备份回放，受控分项](CP10-7/paired-retry-recovery.txt)；[0109 隔离回放](CP10-7/paired-recovery.txt)；[0108 编排图换模追问](CP10-7/paired-followup.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[持久化快照与 UI 投影一致性自动化](CP10-6/workflow-projection-recovery.txt)；[0076 在线交接去重](CP10-1/live-native-handoff.txt)；[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)；[漏收后逐条核对重连补放](CP10-5/intervention-replay.txt)；[0059 重试绑定恢复与导出 40 项](CP10-6/workflow-binding.txt)；[主线程追问与切组回放（替身）](CP10-1/local-import-window.txt)；[编排冷续首轮发送前失败](CP10-1/workflow-cold-probe.txt)、[修正后真实换模召回通过](CP10-1/workflow-cold-selected.txt)；[错配拒绝、连续九版与冷重开（隔离 Runner）](CP10-1/live-workflow-continuation.txt)；[本地冷重开和备份回归](CP10-7/async-guards.txt)；完整场景 not_run；[0110 event replay](CP10-3/paired-intervention.txt) |

### CP10-7 · 最终实现、总结与用户确认

2026-12-27 · [不支持的条件与控制流缺口](CP10-7/unsupported-flow.txt)：专项 11/11 和全仓 1,252/1,252；未支持条件、`while`/`for`/`do-while` 循环、`switch`、标签和动态作用域显式保留分析缺口，不计入完整 F2 或人工核图。

2026-12-27 · [导出失败后的备份恢复与重试](CP10-7/export-retry-after-restore.txt)：失败后隔离恢复两次，每次验证 Mermaid / SVG 时序与流程四种导出、用户资产回执、摘要、脱敏及事件不变；Runner 专项 29/29。该固定夹具证据不关闭完整阶段、人工核图或双端门禁。

[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)：工具明细已移出列表或该轮未调用工具时，仍可核对该版的请求模型、起止事件和独立测试回执。主实例缺失或归属冲突时不提供跳转。

[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)：两版各自保留测试回执和意见。原库重开核对八份报告及八份回执，隔离恢复后原库摘要不变。独立 Git 夹具另验源码仍在和旧版过期。

[0070 同终点分支与箭头](CP10-7/joined-branches.txt)：保留两条分支，桌面实际文字边界互不相交，SVG 端点和 Mermaid 关系核对通过。未代替人工审图。

[F2 两版逐例核验](CP10-7/payment-case-results.txt)：逐条比对 TAP，V1 仅重复回调返回错误，V2 三项全过。通知失败另验，不计入图的测试回执。

[0067 生成期间手动切版](CP10-7/generation-selection.txt)：同组成功且没有新选择才自动切到最新，回执迟到不撤销手选的快照与节点。

07-B/C · [0061 相邻实现图缺少源码时的比较](CP10-7/comparison-coverage.txt)。43/43，双语窗口及支付样例两版、独立备份重开通过。未分析不再显示为整批节点增删。独立审图另验。

07-B/D（2026-12-24）：[总结在途关闭与回放](CP10-7/assessment-close.txt)。模拟迟到成功，正常关闭两种路径各重开两次，意见不可用且无重复请求。另在[同包五轮](CP10-8/attempt-detail-build.txt)核对真实默认模型意见和恢复。

07-A/B/C/E、08-B（2026-12-24）：[窗口连线及八份文件逐项核对](CP10-7/payment-exports.txt)。F2 两版本，四份 SVG 离线渲染，独立恢复库 19 条事件，新增 0。全量 562/562。原生端为替身，真实项目走查和人工核图另列。

07-D（2026-12-24）：[模型意见前标出未确认步骤](CP10-7/summary-outcome.txt)。修复前未显示；双语调试窗口验证正常、未知、冲突与同号原生记录。

07-C、08-B（2026-12-24）：[实现图键盘与视口](CP10-7/diagram-navigation.txt)。macOS 调试窗口首次未能进入搜索结果，修复后通过键盘定位、双轴平移、缩放、切图、备份回看和单文件回归；系统辅助技术仍待验。

07-A/B/C/E（2026-12-24）：[迟到回执修复后复验](CP10-7/payment-delivery-replay.txt)再次通过同组反馈、八份导出和 19 条事件重开，原生端使用固定替身。

07-A/B/C/E（2026-12-25）：[多文件 F2 同组修订与隔离备份重开](CP10-7/payment-window.txt)、[最终复验](CP10-7/local-payment-window.txt)。macOS 调试窗口与原生替身：两次显式发送，八份导出，设置页备份，新进程打开隔离恢复库，19 条事件一致、零新增；恢复后 Corax 输入框保持可用，按 0027 继续沿本地对话。真实 Node 退出码 1 → 0，未测通知失败。仅覆盖贯穿步骤 4、5 的本地子集，未实测原生改码、双实例编排或正式发行。

07-A/E（2026-12-25）：[独立重开复验](CP10-7/mermaid-recheck.txt) · SHA-256 `9477b8ba7fd842dc9453986f4d1111072f53bace64a0adf7f95113c5cf9139db`。官方 11.12.2 归档通过长度及摘要检查，5/5，三份固定版本各两类视图，6 份 Mermaid 与 6 份 SVG 离线渲染通过。模拟原生端，人工核图与双平台贯穿仍待验。

07-A/E（2026-12-24）：[独立 Mermaid 11.12.2 与 SVG 离线复验](CP10-7/mermaid-offline.txt)。单文件 V2、多文件 V1/V2 各两种图、两种格式共 12 份重开通过。四种无效归档均拒绝。独立人工审图和双端桌面仍待验。

07-A/B/E（2026-12-24）：[变量绑定和多文件 F2 两版核对](CP10-7/payment-paths.txt)。修复前 0/2，修复后专项 13/13。两版 43 处源码、33 条局部流程边和 8 份导出通过，另验三版窗口。实际执行通知失败分支不在范围内；独立人工复核和第三方 Mermaid 渲染待验。

07-A/B、CP10-5（2026-12-25）：[通知失败回退与未绑定事件复验](CP10-7/payment-paths.txt)。通知异常分支已在 V1/V2 固定子进程真实运行并通过预期检查；Desktop reducer 196/196。该子集仍不代表完整 F2 单窗口实机、人工核图、真实原生改码或发行验收。

07-A/E（2026-12-24）：[同名参与者、深层跳转和离线方向](CP10-7/diagram-directions.txt)。修复前 5/7，修复后含本地 SVG 渲染 11/11。macOS 三版图窗口验证两个调用者的不同身份及箭头方向；独立 Mermaid 渲染和人工复核待验。

07-B/C（2026-12-24）：[重连、关闭与迟到回执](CP10-7/source-close.txt)。关闭后重查不复用旧差异、源码行或活动模型；同根另一组仍能比较。真实本地桥与合成关闭窗口分别验证。

07-B/C（2026-12-24）：[同组相邻两版的文件源码差异](CP10-7/source-diff.txt)。macOS 三版窗口核对新增幂等条件及回退。真实本地桥验证过期、同路径替换、跨组、淘汰与冷重开。只比较生成图时的文件内容，非 Git 补丁或写入归属证明。

07-B/D（2026-12-24）：[原生报告的工具明细和超限提示](CP10-7/activity-limit.txt)。模拟原生端、真实 SQLite 与双语调试窗口，区分超出收集上限、旧明细移出列表和无法追溯原轮次。未补造文件活动或追加模型请求。

07-B/C（2026-12-24）：[节点搜索与迟到的意见回执](CP10-7/node-feedback.txt)。窗口检验隐藏旧节点操作、从整图重新选择、提交期间切换符号、失败提示的版本和节点归属。固定夹具，非实机 Agent 写入。

06-C、07-A～E（2026-12-24）：[复合布尔条件、版本差异与证据一致性](CP10-7/compound-guards.txt)。46 项定向检查和窗口复验通过，静态路径、真实 Node 测试和模拟回执分别取证。

07-E（2026-12-24）：[停服后离线读取四份导出及回执](CP10-7/offline-export.txt)。固定夹具两份 SVG 经独立工具解析与渲染通过；两份 Mermaid 按预写结构完整比对，第三方渲染未验。

07-A/B/C/E（2026-12-24）：[短路分支、异常边和版本定位](CP10-7/branch-evidence.txt)。静态分析、导出及模拟端三版窗口复验通过。可选表达式等未覆盖处显示缺口。

[开发验证记录](CP10-7/07-macos.md)。

自动化目标：`implementation-diagram.test.ts`、`reporter.test.ts`、`report-recovery.test.ts`、`f2-payment.test.ts`、`diagram-versions.test.ts`。F2 答案由未参与图生成的审查者按版本固定，逐个检查参与者、关键边和反例。

07-B/D · [0087 测试回执边界](CP10-7/test-receipt-boundaries.txt)以独立轮次验证 32、33 条和两种矛盾退出码。空退出码、负数、截断和未结束均标明证据缺口。跨页配对、拒绝、冷重开、自动与手动重算通过。完整实机矩阵和人工核图仍待验。

| ID   | 操作                                                                                                                     | 通过条件                                                                                                                                                                 | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 07-A | 对 V1、V2 分别生成 UML 时序图和业务流程图，逐条核对入口、调用方向、返回、条件、异步通知及错误路径                        | 两种图均可生成、切换；V1 明示缺失幂等保护；V2 有对应条件与早返。夹具关键路径全部可定位，错误调用方向和把推断当实测的边均为 0                                             | [本轮两版支付修订窗口](CP10-7/payment-resume-current.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0104 两个 API 步骤与原组冷审（Runner）](CP10-3/paired-api.txt)；[0103 子目录源码（受控窗口）](CP10-7/nested-sources.txt)；[0099 指定原生轮次与回焦](CP10-7/native-report-basis.txt)；[0070 同终点分支与箭头](CP10-7/joined-branches.txt)；[F2 两版逐例核验](CP10-7/payment-case-results.txt)；[异步短路与两版支付回调窗口](CP10-7/async-guards.txt)、[本地续聊最终复验](CP10-7/local-payment-window.txt)；[此前窗口](CP10-4/resume-panels.txt)；独立人工核图 not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 07-B | 从图点击幂等判断，打开源码、Diff、任务与测试；查看未关联到图回执的通知失败分支。随后改名、移动行号、删除文件及更换工作区 | 路径、版本、符号、行与证据吻合；固定夹具通知失败回退已连接到独立实现报告和流程图文本导出，不能计为用户项目源码覆盖。过期、缺失、推断和冲突可见，不能越工作区打开同名文件 | [本轮两版支付修订窗口](CP10-7/payment-resume-current.txt)；[通知失败报告关联](CP10-7/notification-failure-report.txt)；[0118 并发对照、测试顺序和两版导出，受控分项](CP10-7/payment-race-and-test-order.txt)；[0115 创建尝试与过期源码，受控分项](CP10-7/paired-retry-recovery.txt)；[0109 过期源码与两版来源](CP10-7/paired-recovery.txt)；[0108 编排图换模追问](CP10-7/paired-followup.txt)；[0107 原生测试回执明细](CP10-7/native-test-trace.txt)；[0103 子目录源码（受控窗口）](CP10-7/nested-sources.txt)；[0099 指定原生轮次与回焦](CP10-7/native-report-basis.txt)；[真实回放、窗口超时及替身两版核验](CP10-7/test-receipt-boundaries.txt)；[0081 节点意见与换模追问](CP10-7/diagram-feedback-followup.txt)；[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)；[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)；[F2 两版逐例核验](CP10-7/payment-case-results.txt)；[0067 生成期间手动切版](CP10-7/generation-selection.txt)；[0059 重复绑定不可定位](CP10-6/workflow-binding.txt)；[实际文件回执与失效检查](CP10-5/instance-diagram.txt)；[本地源码定位与失效](CP10-7/async-guards.txt)；[通知失败回退开发复验](CP10-7/payment-paths.txt)；完整场景 not_run |
| 07-C | 放大、平移、搜索、键盘定位，对比 V1/V2；用户标记遗漏，回原对话要求修改，再确认 V2                                        | 意见关联图版本和节点，重开仍可追溯；不把图的确认当作执行批准，不产生额外对话组                                                                                           | [本轮两版支付修订窗口](CP10-7/payment-resume-current.txt)；[0118 并发对照、测试顺序和两版导出，受控分项](CP10-7/payment-race-and-test-order.txt)；[0115 原组换模修订，受控分项](CP10-7/paired-retry-recovery.txt)；[0109 同组 V1→V2](CP10-7/paired-recovery.txt)；[0108 编排图换模追问](CP10-7/paired-followup.txt)；[0107 原生测试回执明细](CP10-7/native-test-trace.txt)；[0103 子目录源码（受控窗口）](CP10-7/nested-sources.txt)；[0099 指定原生轮次与回焦](CP10-7/native-report-basis.txt)；[0083 支付修订中换模续聊](CP10-1/payment-model-resume.txt)；[0081 节点意见与换模追问](CP10-7/diagram-feedback-followup.txt)；[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)；[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)、[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)；[0067 生成期间手动切版](CP10-7/generation-selection.txt)；[放大回焦、意见与恢复](CP10-7/export-recovery.txt)；[双语版本定位与焦点](CP10-5/instance-diagram.txt)；[本地版本、意见和原组追问](CP10-7/async-guards.txt)；完整场景 not_run                                                                                                                                 |
| 07-D | 分别用手动、编排后自动、所有代码变更后自动策略跑原生、编排、无变更及中断任务；模拟报告超时、模型不可用和重启             | 调用次数和选择一致，单个终态不重复发起；摘要区分实际修改、测试、未验证、差异与遗留。失败时原终态不变，可查看真实清单；只读 Reporter 无写入和再委派能力                   | [0118 并发对照、测试顺序和两版导出，受控分项](CP10-7/payment-race-and-test-order.txt)；[0107 原生测试回执明细](CP10-7/native-test-trace.txt)；[0102 真实 Codex 只读委派窗口](CP10-5/desktop-delegation.txt)；[0099 指定原生轮次与回焦](CP10-7/native-report-basis.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[0082 从意见定位独立总结者](CP10-7/reporter-navigation.txt)；[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)；[本地三种策略、超时与冷重开](CP10-7/reporter-deadline.txt)；完整实机矩阵 not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 07-E | 导出 Mermaid 与 SVG，离线重新打开；输入无效语法、超限节点、外链、脚本、敏感标记和绝对路径                                | 合法导出结构与展示一致，默认不含秘密、聊天原文和本机绝对路径。不执行脚本、不发外部请求，异常时有文本替代，原始证据仍可读                                                 | [本轮两版支付修订窗口](CP10-7/payment-resume-current.txt)；[导出失败后的备份恢复与重试](CP10-7/export-retry-after-restore.txt)；[0118 并发对照、测试顺序和两版导出，受控分项](CP10-7/payment-race-and-test-order.txt)；[0103 子目录源码（受控窗口）](CP10-7/nested-sources.txt)；[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)；[0070 同终点分支与箭头](CP10-7/joined-branches.txt)；[导出异常与文本替代](CP10-7/export-recovery.txt)、[导出安全](CP10-7/export-safety.txt)、[八个导出与备份复验](CP10-7/async-guards.txt)、[此前窗口导出与备份重开](CP10-4/resume-panels.txt)、[固定样本 Mermaid 11.12.2 和 SVG 离线重开](CP10-7/mermaid-recheck.txt)、[0059 固定归档复验 6/6](CP10-7/mermaid-recheck-0059.txt)；第三方 CLI 兼容性矩阵、人工核图、双端离线与完整异常矩阵仍 not_run                                                                                                                                                                                                                                                                                                                                                                                     |

07-B/C 开发复验（2026-12-23）：[认可节点前校验源码版本](CP10-2/thread-model.txt)。V1 过期、文件移动或硬链接时拒绝认可，不追加事件；V2 可核实节点可认可。

07-A/B/C 开发复验（2026-12-23）：[支付回调的版本回退、比较与同窗口核验](CP10-7/version-window.txt)。真实 macOS 调试窗口，模拟原生端仅一轮文本，外层测试提供固定单文件。重开面板后仍可核对三版和两条意见；未实测真实 Agent 改码、跨进程重开或完整 Git Diff。

07-B/C/D/E 开发复验（2026-12-23）：[根目录身份、冷恢复、进程退出及导出回执](CP10-7/report-recovery.txt)。模拟原生端、真实 SQLite 和 macOS 调试窗口，另列开发包内五轮。该次未测原生写入和独立报告模型。

07-D、04-A/B、05-A/B/C 开发复验（2026-12-23）：[独立总结、逐实例用量与恢复](CP10-7/independent-reporter.txt)。同一真实 Codex 实例四轮，三线程、一组，52 条事件逐条回放一致。窗口设置和侧栏使用模拟输入，前台计时因窗口隐藏未通过，不计入本次实测。

### CP10-8 · 平台与发布

2026-12-26 · [0072、0073 开发包 1045 项](CP10-8/payment-restart-build.txt)：macOS 受控窗口通过[0072 原库重开与备份恢复](CP10-7/payment-original-restart.txt)、[0072 长列表实例定位](CP10-5/instance-focus.txt)与[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)。临时签名包两项目四次启动，零业务轮。真实只读双轮沿用 0071 源码结果，未正式发行。

2026-12-26 · [0071 开发包 1044 项](CP10-8/model-identity-build.txt)：macOS 调试窗口通过五轮换模往返与同名连接核对（受控数据）。源码真实 Codex 临时只读双轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0070 开发包 1043 项](CP10-8/visible-status-build.txt)：macOS arm64 受控窗口、六份既有 SVG 离线渲染、源码真实 Codex 临时只读双轮通过；临时签名包两项目四次启动，零业务轮。未正式发行。

2026-12-26 · [0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)和[F2 两版逐例核验](CP10-7/payment-case-results.txt)通过，定向 13/13，全仓 1042/1042。macOS 调试窗口使用原生替身；本次只改探针、测试和文档，未重新打包。

2026-12-26 · [0068 工作流开发包 1042 项](CP10-8/return-executor-build.txt)：macOS arm64 调试窗口复验改派与前台合成流（400/400，最高 P95 41.22 ms）。源码真实 Codex 临时只读双轮通过，临时签名包两项目四次启动、零业务轮。未正式发行。

2026-12-26 · [0067 工作台开发包 1033 项](CP10-8/view-continuity-build.txt)：macOS 隔离窗口通过历史筛选、补放状态、工作流改派和实现图切版。源码真实只读双轮，临时签名包零业务轮，前台计时与正式发行待验。

08-A/B/D · [0066 开发包 1033 项](CP10-8/restart-model-build.txt)，macOS 临时签名、四次启动，未冻结。

08-A/C · [0065 离线活动轮恢复](CP10-1/active-local-restart.txt)全仓 1030/1030；未新增发行包。

08-A～D · [0064 开发包 1027 项](CP10-8/routing-replay-build.txt)；[0063 开发包 1025 项](CP10-8/opt-out-build.txt)。临时签名、两项目启动和退出通过。此前的包摘要均为各自构建时快照。

08-A～D · [冷启动、定向干预与相邻实现图开发包](CP10-8/intervention-build.txt)。全仓 1023/1023，macOS 临时签名、崩溃回收和退出通过。无冻结候选，零业务轮的包内检查不计活动任务恢复。

2026-12-25 · [0041 未确认启动开发包](CP10-8/local-unconfirmed-build.txt)，940/940、离线 Rust、macOS 临时签名及包内四次无模型启动通过。08-A 未通过。

2026-12-25 · [0039 在线编排续聊开发包](CP10-8/live-workflow-build.txt)，933/933；[0040 验收工具](CP10-1/workflow-cold-probe.txt)随后全仓 937/937，未重打包。

2026-12-25 · [本地退出、五条上限与旧组定位开发验证](CP10-8/local-close-build.txt)。全仓 913/913、Rust 3/3、双语三宽窗口、macOS 临时签名和包内四次无模型启动通过。质量检查与打包之间有并行界面变更，未冻结候选；此前标准 Codex 冒烟失败仍保留，08-A 未通过。

2026-12-25 · [编排续聊与 API 回执开发包](CP10-8/workflow-api-build.txt)。最终 883/883、离线 Rust、双语三宽合成窗口、临时签名完整性及本包四次无模型启动通过。首次夹具失败、两项 Runner 超时与复验均归档，正式候选未冻结。

2026-12-25 · [长历史与终态模型开发包](CP10-8/public-history-window-build.txt)。861/861、离线 Rust、双语三宽合成窗口、临时签名完整性和本包四次无模型启动通过，正式候选未冻结。

2026-12-25 · [项目切换与迟到回执复验](CP10-8/late-projects-recheck.txt)：此前项目窗口首次超时，同一入口复验三代 Runner 与两个项目通过。该次项目复验未重跑全仓测试。[此前门禁](CP10-8/late-command-build.txt)为 727/727，[后续停止回执修复](CP10-8/send-stop-final-build.txt)为 733/733；Rust、macOS 构建、临时签名完整性与包内四次无模型启动通过。真实原生能力、前台计时及双平台发行待验。

2026-12-25 · [迟到回执开发验证](CP10-8/late-command-build.txt)：本地门禁尚未通过，详见退出码。此前源码实机失败、前台计时、第二运行时与双平台发行仍待验。

[真实临时双轮和前台条件](CP10-8/draft-clear-native.txt) · SHA-256 `ca00a8d3d942aec39174972ca38e009fa31ecfdb789facf1955f88eb7d3dd25a`。本次源码双轮未通过（未取得可核实的返回）；前台计时仍缺样本。包内仅验证生命周期，08-A 未通过。

2026-12-25 · [在途草稿开发验证](CP10-8/draft-clear-build.txt)：全仓质量门禁通过（727 项通过），Rust 通过，macOS 开发包构建通过，包内无模型生命周期通过。包内真实模型、Windows 与正式发行另验，08-A 未通过。

[原组导入与重建回执开发包](CP10-8/history-receipts-build.txt)：全仓 723/723，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。

[连接回执开发包](CP10-8/connection-receipts-build.txt)：全仓 721/721，历史与续聊调试窗口、临时签名完整性和两项目四次启动通过。包内未发模型请求，08-A 仍未通过。

[对话保存方式开发包](CP10-8/native-persistence-build.txt)：全仓 715/715，历史与续聊调试窗口、临时签名完整性及两项目四次启动通过。本次未重发真实模型请求，08-A 仍未通过。

[单步干预开发包](CP10-8/attempt-feedback-build.txt)：全仓首次 711/712，进程组退出检查失败；单测 4/4，原命令复验 712/712。历史、续聊窗口及两项目四次启动通过。未重发真实模型请求，08-A 仍未通过。

[停止运行开发包](CP10-8/run-stop-build.txt)：708 项测试、双语续聊窗口与两项目四次启动通过。本次未重发真实模型请求；上次源码首轮连接失败，08-A 仍未通过。

[主对话失败分类开发包](CP10-8/native-turn-failure-build.txt)：705 项测试、历史窗口与包内四次启动通过，源码临时双轮未通过。包内本次仅验生命周期，上包首轮失败后未重发，跨会话记忆待验。

02-A、03-A、08-A～D（2026-12-24）：[命令菜单开发包](CP10-8/command-menu-build.txt)。687 项测试、续聊窗口、源码真实临时两轮和两项目四次启动通过。[同包五轮首轮失败](CP10-8/command-menu-runtime.txt)，未进入记忆轮。

01-C/D、08-A～D（2026-12-24）：[待核对提示开发包](CP10-8/rebuild-pending-build.txt)。685 项测试、历史窗口、源码真实临时两轮和两项目四次启动通过。包内仅验生命周期，实机任务与跨会话记忆仍待复验。

01-C/D、08-A～D（2026-12-24）：[重建回执开发包](CP10-8/rebuild-ownership-build.txt)。683 项测试、macOS 历史窗口及四次启动通过，源码实机冒烟未通过。包内只验生命周期，未复验上一包实机失败。

04-B/C、08-A～D（2026-12-24）：[记忆装配开发包](CP10-8/memory-assembly-build.txt)。679/679，macOS 三档宽度及生命周期通过；两项真实调用均在首轮失败，未确认同因。

08-A～D（2026-12-24）：[本包与跨会话记忆轮](CP10-8/execution-failure-build.txt)。受审创建及校验完成，记忆轮未等到成功，后续备份和回放未执行。验收器改进仅离线验证。

00-B、06-B/C、08-A～D（2026-12-24）：[本包结果与实机失败](CP10-8/upgrade-recovery-build.txt)。645/645；macOS 窗口、签名完整性与包内生命周期通过。源码 `turn.1: timeout`，包内 `executor_failed`，未确认两者原因，不以历史成功替代。

03-A/B、04-A、08-A～D（2026-12-24）：[编排预算、开发包及真实临时五轮](CP10-8/planning-budget-build.txt)。629/629；源码双轮、三档宽度、macOS 临时签名、两项目四次启动通过。同包另测受审两步方案、独立校验、备份和重启回放。未替代九格、原生工具、持久历史、人工走查和双平台发行验证。

01-B/C/D/E、02-A/B/D、08-A～D（2026-12-24）：[恢复、审批和 macOS 开发包](CP10-8/continuity-approval-build.txt)。620/620，Rust、三档宽度、源码临时双轮、签名校验与包内四次启动通过。仍缺真实账户、实际写入与第二工具运行时、受审新建完整矩阵、实机多实例、F2 同窗人工核图、Windows 与双平台发行验证。

03-A、05-B、06-A/B/C、08-A～D（2026-12-24）：[文件核对与运行操作开发包](CP10-8/file-receipts-build.txt)。605/605、Rust、真实临时双轮、双语图窗口、开发包和两项目四次启动通过。窗口核对按钮收到内容吻合时仍保留未确认。发行门禁分列。

08-A～D（2026-12-24）：[窄窗、质量检查和 macOS 开发包](CP10-8/attempt-detail-build.txt)。603/603、两组宽度、源码临时双轮、包内四次启动和真实临时五轮通过。未测 Windows、正式签名及安装升级回退卸载。

05-B、07-B/C、08-A/B（2026-12-24）：[桌面工作台分栏与导航](CP10-8/workbench-layout.txt)。macOS 四套模拟窗口及开发包双项目四次启动通过。真实 Codex 首轮返回 `httpConnectionFailed`，Windows 和正式发行另验。

01-A、02-C、08-A～D（2026-12-24）：[交接接收方开发包](CP10-8/handoff-recipient-build.txt)。真实临时 Codex 首次在 turn.1 失败，单独复验仍未通过。macOS 临时签名和四次启动通过。

00-A、01-B/C/D/E、07-D、08-A～D（2026-12-24）：[当前对话同步与总结首屏开发包](CP10-8/current-history-build.txt)。550/550、两套 Rust、源码临时两轮、macOS 临时签名与包内四次启动通过。未满足正式发行门禁。

04-A、05-A/B/C、06-B/C、08-A～D（2026-12-24）：[执行结果未确认开发包](CP10-8/unconfirmed-executor-build.txt)。544/544，macOS 临时签名和双项目四次启动通过，未验 Windows 与正式发行。

07-A/E、08-A～D（2026-12-24）：[实现图方向开发包](CP10-8/diagram-directions-build.txt)。502/502。三版图窗口、两套 Rust、临时 Codex 两轮、macOS 临时签名和包内四次启动通过。正式发行门禁未齐。

00-A、01-C/D/E、04-C、08-A～D（2026-12-24）：[原生历史范围开发包](CP10-8/native-scope-build.txt)。首次 498/499，更新上下文隔离的调用序列后 499/499。两套 Rust、临时 Codex 两轮、两套模拟窗口、macOS 临时签名和包内四次启动通过。双平台正式发行待验。

01-B/C/D、02-C/D、08-A～D（2026-12-24）：[冷恢复及草稿开发包](CP10-8/cold-process-build.txt)。488/488，两套 Rust、临时 Codex 两轮、历史和续聊窗口、macOS 临时签名和包内四次启动通过。未通过正式发行验收。

00-A、01-B、02-C/D、04-C、07-B/C、08-A～D（2026-12-24）：[线程和源码生命周期开发包](CP10-8/thread-lifecycle-build.txt)。484/484，三套模拟端窗口、两套 Rust、真实临时 Codex 两轮和 macOS 包内双项目四次启动通过。临时签名，未验持久化或正式发行。

01-B、03-A/B、04-B/C、05-A、07-B/C/D、08-A～D（2026-12-24）：[三页回放、主 Agent 参与、上下文和相邻源码对照联合开发包](CP10-8/source-diff-build.txt)。480/480，两个 Rust 配置、临时 Codex 两轮、macOS 临时签名和包内无对话生命周期通过。各阶段窗口与实机探针分别取证，未作完整贯穿或双平台发行结论。

07-B/C、08-A～D（2026-12-24）：[图节点、长对话阅读位置与开发包](CP10-8/transcript-build.txt)。macOS 窗口 128 对合成消息、流式增长、退出搜索和面板变宽变窄通过。全量 465/465，临时签名与包内无对话生命周期通过。未作长历史端到端或双平台发行结论。

01-C/E、04-B、06-B/C、08-A～D（2026-12-24）：[历史、上下文与校验回执](CP10-8/continuity-receipts-build.txt)。全量首轮 464/465，补齐夹具并增加反例后 465/465。两套 Rust、macOS 临时签名与包内无对话生命周期通过。原生实机恢复和双平台发行另验。

08-B、08-A/C/D（2026-12-24）：[大字号和窄屏返回](CP10-8/large-layout-build.txt)。20px 的中文浅色、英文深色三档窗口通过。检查覆盖 40 行草稿，不代替长对话、系统辅助技术或安装后重启。

08-B、08-A/C/D（2026-12-24）：[组合输入与快捷键复验](CP10-8/keyboard-build.txt)。模型搜索的组合按键与表单归属检查由失败转为通过，续聊和图窗口正常退出。系统输入法、读屏与正式发行另验。

01-B/E、02-B/D、08-A～D（2026-12-24）：[原生预览和审批归属开发包](CP10-8/preview-approval-build.txt)。440/440，macOS 开发包签名与无对话生命周期通过；不替代实机策略或发行验收。

04-B、05-A/B/C、06-B/C、07-D、08-A～D（2026-12-24）：[运行归属开发包、临时签名与生命周期](CP10-8/run-ownership-build.txt)。449 项均通过，未测 Windows 与双平台正式发行。

01-B/D、03-A、04-A/B、05-A/C、08-A～D（2026-12-24）：[历史与实例容量开发包](CP10-8/history-monitor-build.txt)。历史调试窗口超时后复验通过，实机策略复验失败另列。开发包临时签名，未执行 Windows 或双平台发行走查。

04-A、05-A、06-C、07-A/E、08-A～D（2026-12-24）：[工作台和包内恢复复验](CP10-8/workbench-verification.txt)。质量、macOS 临时签名与包内运行通过。`--observation` 零有效样本，真实前台、Windows 和发行门禁未验齐。

[macOS 构建、窗口、包内运行与阻断清单](CP10-8/08-macos.md)。开发子项的成功、失败和复验均单列，整行以同一发行候选为准。

00-C、03-A、08-A/C/D（2026-12-24）：[410 项质量检查、开发包与两套恢复](CP10-8/packaged-lifecycle.txt)。无对话四次启动、同包真实五轮通过，签名为 ad hoc。未替代双平台发行验收。

03-C、08-A/D（2026-12-25）：[0044 全部委派模型复核开发包](CP10-8/delegated-planner-build.txt)。957/957、Rust、macOS 临时签名、包内四次无模型启动通过；实机多运行时、Windows 和正式发行仍待验。

05-C（2026-12-25）：[未绑定对话事件边界](CP10-5/unbound-event-boundary.txt)。空状态不会被其他 session 的普通 Runner 事件抢先绑定；创建回执和退休会话行为均有 reducer 回归。

08-A/D（2026-12-25）：[0045 未绑定事件边界开发包](CP10-8/unbound-event-build.txt)。958/958、Rust、临时签名和包内零模型生命周期通过；正式发行门禁仍未关闭。

08-A · 2026-12-26：[质量门禁批次（历史）](CP10-8/quality-current.txt)通过，1,118/1,118。此项为本机开发质量证据，未冻结正式候选，也不关闭 08-A 至 08-D 的完整发行验收。

08-B 字体专项按 [0137](../../decisions/0137-ui-font-role-spacing.md) 验收。中英界面和输入字体列表须排除等宽字体，代码字体列表须包含有序推荐项；中文与英文、数字混排保持紧凑；历史界面等宽字体偏好须显示系统字体回退。[开发门禁](CP10-8/font-role-spacing.txt)通过，双语窗口复验尚未执行，不替代完整 08-B 验收。

| ID   | 操作                                                                                                                    | 通过条件                                                                                                                                                    | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 08-A | 在同一候选修订执行下列质量与构建命令，并核对新增测试发现列表                                                            | 退出码 0，相关用例及断言确实执行，缺少入口不得当通过；真实调用、录制与模拟分列                                                                              | [当前质量门禁与实机失败记录](CP10-8/quality-current.txt)；[0084、0085 开发包 1068 项](CP10-8/selection-import-build.txt)；[0083 开发包 1065 项](CP10-8/payment-model-build.txt)；[0081、0082 开发包 1063 项](CP10-8/diagram-feedback-build.txt)；[0078～0080 开发包 1058 项](CP10-8/plan-monitor-build.txt)；[0076、0077 开发包 1054 项](CP10-8/live-native-build.txt)；[0074、0075 开发包 1049 项](CP10-8/recipient-connections-build.txt)；[0072、0073 开发包 1045 项](CP10-8/payment-restart-build.txt)；[0071 开发包 1044 项](CP10-8/model-identity-build.txt)；[0070 开发包 1043 项](CP10-8/visible-status-build.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)、[F2 两版逐例核验](CP10-7/payment-case-results.txt)；[0068 工作流开发包 1042 项](CP10-8/return-executor-build.txt)；[0067 工作台开发包 1033 项](CP10-8/view-continuity-build.txt)；[0066 开发包 1033 项](CP10-8/restart-model-build.txt)；[0065 离线进程场景，全仓 1030 项](CP10-1/active-local-restart.txt)；[0064 开发包 1027 项](CP10-8/routing-replay-build.txt)；[0063 开发包 1025 项](CP10-8/opt-out-build.txt)；[1023 项与临时签名开发包](CP10-8/intervention-build.txt)；[1018 项及隔离选模九格](CP10-3/local-selected-matrix.txt)；[1009 项、真实双轮、支付回放及开发包](CP10-8/project-monitor-build.txt)；[0059 Trajectory 审批回执开发包 998 项](CP10-8/trajectory-approval-rendering-build.txt)；[0051/0052 988 项与开发包](CP10-8/follow-approval-build.txt)；[0050 全仓 984 项、真实双轮和开发包](CP10-8/context-reading-build.txt)；[真实 Codex 同线程双轮通过](CP10-8/root-focus-codex.txt)；[根轮与弹窗 980 项](CP10-8/root-focus-build.txt)；[子轮归属 974 项](CP10-8/child-lineage-build.txt)；[967 项、真实标准双轮及开发包](CP10-8/export-recovery-build.txt)；[此前本地导入开发包](CP10-8/local-import-build.txt)；[959 项、此前 macOS 开发包及包内真实临时五轮](CP10-8/f2-unbound-build.txt)；[0042 / 0043 开发包 943 项](CP10-8/local-model-build.txt)；[0041 开发包 940 项](CP10-8/local-unconfirmed-build.txt)；[0039 开发包 933 项](CP10-8/live-workflow-build.txt)；[0040 脚本 937 项及真实失败](CP10-1/workflow-cold-probe.txt)；[919 项与包内首次启动失败、同包复验](CP10-8/local-projects-build.txt)；[913 项与后续开发包，未冻结](CP10-8/local-close-build.txt)；[此前 883 项与开发包](CP10-8/workflow-api-build.txt)；[此前 861 项与开发包](CP10-8/public-history-window-build.txt)；[此前 855 项与开发包](CP10-8/local-history-build.txt)；[此前 837 项与开发包](CP10-8/command-preflight-build.txt)；[此前 827 项与开发包](CP10-8/instance-diagram-build.txt)；[此前 822 项与开发包](CP10-8/reporter-deadline-build.txt)；[此前 805 项与开发包](CP10-8/cold-handoff-build.txt)；[此前 792 项与开发包](CP10-8/async-guards-build.txt)；[此前 769 项与开发包](CP10-8/handoff-tool-build.txt)；[此前 751 项与开发包](CP10-8/resume-binding-build.txt)；[此前 745 项与开发包](CP10-8/discovery-pages-build.txt)；[源码临时双轮未通过](CP10-8/discovery-pages-smoke.txt)；[前包源码双轮失败](CP10-8/discovery-build.txt)；[早期项目切换复验](CP10-8/late-projects-recheck.txt)；[此前源码双轮未通过](CP10-8/draft-clear-native.txt)；[fail（此前源码首轮连接失败）](CP10-8/native-turn-failure-build.txt)；[此前五轮 fail](CP10-8/command-menu-runtime.txt)；[前包源码失败](CP10-8/rebuild-ownership-build.txt)；[此前包内实机失败](CP10-8/memory-assembly-build.txt)；正式候选未冻结；[0110 targeted desktop](CP10-3/paired-intervention.txt) |
| 08-B | macOS / Windows 原生窗口分别执行贯穿场景，检查 320、768、1440px，中英文、浅深色、键盘、读屏名称、输入法、长对话和大字号 | 无遮挡、误发、丢草稿、跨会话显示或无法关闭的面板；图有文本替代，窄屏可返回主对话，重启后设置真实保存                                                        | [0116 消息查找双语三宽，开发分项](CP10-1/message-search.txt)；[0115 七次 macOS 调试启动，受控分项](CP10-7/paired-retry-recovery.txt)；[0109 七次开发窗口](CP10-7/paired-recovery.txt)；[0108 编排图换模追问](CP10-7/paired-followup.txt)；[0107 原生测试回执明细](CP10-7/native-test-trace.txt)；[0105 三窗口冷审与双执行者](CP10-5/paired-desktop.txt)；[0103 子目录源码（受控窗口）](CP10-7/nested-sources.txt)；[0101 从筛选结果打开旧组并换模](CP10-1/local-history-keyboard.txt)；[0099 指定原生轮次与回焦](CP10-7/native-report-basis.txt)；[0084、0085 开发包 1068 项](CP10-8/selection-import-build.txt)；[0083 开发包 1065 项](CP10-8/payment-model-build.txt)；[0081、0082 开发包 1063 项](CP10-8/diagram-feedback-build.txt)；[0078～0080 开发包 1058 项](CP10-8/plan-monitor-build.txt)；[0079 审阅前核对连接](CP10-6/plan-connection-identity.txt)；[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)；[0076、0077 开发包 1054 项](CP10-8/live-native-build.txt)；[0074、0075 开发包 1049 项](CP10-8/recipient-connections-build.txt)；[0072、0073 开发包 1045 项](CP10-8/payment-restart-build.txt)；[0071 开发包 1044 项](CP10-8/model-identity-build.txt)；[0070 开发包 1043 项](CP10-8/visible-status-build.txt)；[0069 第六条对话换模续聊](CP10-1/six-project-conversations.txt)；[0068 工作流开发包 1042 项](CP10-8/return-executor-build.txt)；[0067 工作台开发包 1033 项](CP10-8/view-continuity-build.txt)；[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)；[弹层与图窗口复验通过，前台计时受阻](CP10-8/covered-window-recheck.txt)；[锁屏期间部分窗口超时，待复验](CP10-8/covered-window.txt)；[本地选模、审批与分页](CP10-2/follow-model.txt)；[0050 读数与续聊、选模三档窗口](CP10-4/context-reading-basis.txt)；[窄屏设置与重挂](CP10-5/monitor-reload.txt)、[图表回焦与文本替代](CP10-7/export-recovery.txt)；[历史与模型双语三宽窗口](CP10-1/local-import-window.txt)；[macOS 失效模型提示与恢复](CP10-2/local-model-recovery.txt)；[macOS 同窗口 A → B → A](CP10-1/local-projects-window.txt)；[macOS 双语三宽 API 回执窗口通过（生产组件与合成数据）](CP10-4/api-response.txt)；[macOS 双语三宽本地历史、统一菜单及 /compact 开发窗口通过（合成客户端）](CP10-1/local-history.txt)；[统一菜单详情](CP10-2/unified-model.txt)；[双语图与三种宽度续聊](CP10-5/instance-diagram.txt)；完整双平台场景 not_run；[macOS 双语未知指令与强制提交](CP10-2/command-preflight.txt)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 08-C | 两平台各做签名检查、干净安装、0.9 升级、备份恢复、回退、崩溃与退出、卸载和重启；核对 S0–S4 基线                         | 与 [SPEC §11.1](../../spec/SPEC.md#111-测试状态链) 一致：无孤儿进程、监听或复活，无误删；原生历史、外部进程、凭据及用户保留数据不受损，未知残留不得判 clean | [0109 受控备份恢复](CP10-7/paired-recovery.txt)；[0097 并行重试强退与同组换模](CP10-6/interrupted-workflow-steps.txt)；[macOS 源码活动轮中断与回收（替身）](CP10-1/active-local-restart.txt)；blocked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 08-D | 对照实际包、操作说明、支持矩阵、版本号、证据摘要与失败清单                                                              | 每项公开能力有版本、平台和真实证据；已知限制写明。各入口可找到实时上下文、运行 Agent、最终图及核验方法                                                      | [0084、0085 开发包 1068 项](CP10-8/selection-import-build.txt)；[0083 开发包 1065 项](CP10-8/payment-model-build.txt)；[0081、0082 开发包 1063 项](CP10-8/diagram-feedback-build.txt)；[0078～0080 开发包 1058 项](CP10-8/plan-monitor-build.txt)；[0076、0077 开发包 1054 项](CP10-8/live-native-build.txt)；[0074、0075 开发包 1049 项](CP10-8/recipient-connections-build.txt)；[0072、0073 开发包 1045 项](CP10-8/payment-restart-build.txt)；[0071 开发包 1044 项](CP10-8/model-identity-build.txt)；[0070 开发包 1043 项](CP10-8/visible-status-build.txt)；[0068 工作流开发包 1042 项](CP10-8/return-executor-build.txt)；[0067 工作台开发包 1033 项](CP10-8/view-continuity-build.txt)；[0066 开发包 1033 项](CP10-8/restart-model-build.txt)；[0064 开发包 1027 项](CP10-8/routing-replay-build.txt)；[0063 开发包 1025 项](CP10-8/opt-out-build.txt)；[0058、0059 开发包与未满足项](CP10-8/project-monitor-build.txt)；[选模与审批开发包](CP10-8/follow-approval-build.txt)；[0050 开发包与未通过项](CP10-8/context-reading-build.txt)；[开发包与门禁](CP10-8/root-focus-build.txt)；[弹窗焦点与回填](CP10-8/modal-focus.txt)；[侧栏与图表开发包及摘要](CP10-8/export-recovery-build.txt)；[0042 / 0043 开发包 943 项](CP10-8/local-model-build.txt)；[0041 开发包 940 项](CP10-8/local-unconfirmed-build.txt)；[0039 开发包 933 项](CP10-8/live-workflow-build.txt)；[0040 脚本 937 项及真实失败](CP10-1/workflow-cold-probe.txt)；[三代 Runner 窗口开发包](CP10-8/local-projects-build.txt)；[本地退出与旧组定位开发包](CP10-8/local-close-build.txt)；[此前 macOS 包、版本与说明核对](CP10-8/workflow-api-build.txt)；[此前长历史开发包](CP10-8/public-history-window-build.txt)；[此前本地历史开发包](CP10-8/local-history-build.txt)；[此前指令与执行者开发包](CP10-8/command-preflight-build.txt)；[此前运行实例与实现图](CP10-8/instance-diagram-build.txt)；[此前总结超时与部分运行](CP10-8/reporter-deadline-build.txt)；[此前按接收方恢复](CP10-8/cold-handoff-build.txt)；[此前操作说明与摘要（历史快照）](CP10-8/package-guide.txt)；[当前包、支持矩阵与说明复核](CP10-8/package-guide-current.txt)；[当前 macOS 包内生命周期](CP10-8/runner-build-current.txt)；正式候选与 Windows not_run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## 命令与证据归档

0114 · `npm run desktop:smoke -- --local-history` 和 `npm run desktop:smoke -- --projects` 分开运行，见[最近五条、筛选及恢复](CP10-1/recent-five.txt)。0113 · [已停机的配对项目回放命令](CP10-4/paired-history-replay.txt)仅使用已登记的原项目、续办清单及已核实的库摘要。此项不加载 Provider、不调用 `--resume`，独立于默认测试和窗口模拟。

`npm run desktop:smoke -- --paired-recovery`：完整运行下列五段后，在原组发起普通原生修订、核对单次审批、两版图及意见，桌面备份后在空设置下隔离恢复。使用离线适配器，外层测试器仅在核实审批后写入固定样例。见[0109 结果和失败记录](CP10-7/paired-recovery.txt)。

`npm run desktop:smoke -- --paired-followup`：完整运行下列三段后再开两次，核对原图意见、取消及重选、实际原生请求与最终零派发回看。使用同一新建隔离项目和离线服务，见[0108 结果](CP10-7/paired-followup.txt)。

0105–0106 · `npm run desktop:smoke -- --paired-fixture`，macOS 专项，按[调试窗口边界](../../decisions/0105-paired-desktop-restart.md)及[服务回执约束](../../decisions/0106-api-attempt-receipts.md)核对[三窗口](CP10-5/paired-desktop.txt)和[同名实例](CP10-4/api-attempt-receipts.txt)。不访问外部模型或用户凭据。

0104 · [双执行者约束](../../decisions/0104-paired-api-executors.md)与[首次停止和续办证据](CP10-3/paired-api.txt)。离线复验使用 `node --disable-warning=ExperimentalWarning --import tsx scripts/paired-provider-smoke.ts --offline-restart`，同名不同连接。普通质量检查不访问本地密钥，不自动重跑真实请求。仅原组显式审阅可以恢复最近一轮尚未批准的远程提案；已审未启动的跨进程恢复未在此扩展。

0103 · [只读源码边界](../../decisions/0103-nested-diagram-sources.md)与[子目录及多文件窗口](CP10-7/nested-sources.txt)。串行运行 `npm run desktop:smoke -- --diagram`、`npm run desktop:smoke -- --payment-resume`，分别记账。

0102 · macOS 空项目只读委派：[范围](../../decisions/0102-desktop-delegation.md)与[结果](CP10-5/desktop-delegation.txt)。先执行 `npm run desktop:smoke -- --delegation-fixture`；核对替身和隔离条件后，`npm run desktop:smoke -- --native-delegation` 使用真实临时 Codex 与固定模型，发生不匹配或失败即停。两项均为独立显式入口。

现有命令基线，按仓库根目录执行。`quality:check` 包含 lint、格式、测试、类型、前端构建、敏感信息扫描及依赖审计；不替代 Rust、原生包或真实 Agent。升级脚本时同步更新此处，禁止用 0.9 脚本的成功退出代替 1.0 新断言。

```bash
npm run quality:check
npm run rust:check
npm run codex:smoke -- --workspace .
npm run tauri:build
```

0090～0094：`npm run desktop:smoke -- --local-history`、`--history`、`--payment-resume` 按序占用调试端口，使用替身。[审批实测](CP10-2/02-macos.md)用 `npm run desktop:smoke -- <参数>`，`--approval` 分轮文件与命令；`--native-payment`、`--native-decline`、`--native-cancel`、`--native-expiry` 分别使用新项目；`--native-followup` 在同一组跑四轮。`npm run probe:corax-runner-approval:repeat-decline` 核对真实 Runner 的重复和错组回复。`--native-report` 在独立 F2 项目追加手动生成与来源核对。真实场景需隔离和已登记权限，单次执行，失败即停，不补发；不能混拼批次。

专项：`node --import tsx --test apps/runner/test/native-restart-probe.test.ts`。仅 macOS 执行离线进程场景；含 [0033](../../decisions/0033-native-restart-probe.md) 握手和 [0065](../../decisions/0065-active-local-restart.md) 未完成回答续聊，命令不调用真实模型。

同组换模往返见 [0049](../../decisions/0049-local-model-roundtrip.md)。`npm run codex:local-cold -- --roundtrip --synthetic` 使用固定离线替身；去掉 `--synthetic` 会发送三轮真实只读请求。单次执行，失败即停，禁止自动重试。

编排冷续专项见 [0040](../../decisions/0040-workflow-cold-probe.md)。`npm run codex:local-cold -- --workflow --synthetic` 使用隔离替身；去掉 `--synthetic` 即为一次真实验证，失败停止、留存，禁止自动重试。

专项：`node --import tsx --test apps/runner/test/{cold-processes,rpc-lines,runner-process,process-tree}.test.ts`。用合成标记验证四次重启、异域回放、同域冷续、重复回执及多帧顺序。分别检查流结束、主动断开、退出信号和清单。禁止替换为个人原生数据目录。

当前专项为 `node --import tsx --test apps/runner/test/{local-close,local-conversation,local-cold-processes,public-history-window,workspace-history-migration,runner-owner-recovery,runner-native-lifecycle}.test.ts` 和 `npm run desktop:smoke -- --local-history`。分别验证本地零历史 RPC、同组上下文、迁移故障，以及统一模型菜单与双语三宽五条分页。窗口在 `first` 前通过真实回环客户端、Runner 和隔离 SQLite 验证退出本地选择及草稿，第一次拒绝人为注入；列表、模型与 API 展示使用合成客户端或数据。所有项目均隔离，原生端为替身，不调用真实模型。

`--local-history` 另以受控客户端分页回放验证[0066 无轮号中断后恢复选模](CP10-2/restart-model.txt)，核对原组发送参数，不推断模型已接受。

`--local-history` 另以中文窗口复验[0071 同名连接与搜索](CP10-2/connection-labels.txt)：输入屏幕显示的连接名，核对菜单、设置、交接及实际发送的命令。定向和全仓命令见[0071 开发包 1044 项](CP10-8/model-identity-build.txt)。

`--local-history` 还在调整宽度前以中英文分别验证[0074 换模失败与重新选择](CP10-2/native-recipient-return.txt)，随后在两种语言、三种外窗宽度下以 244 px 容器核对[0075 同名实例与连接编号](CP10-5/api-connections.txt)，包括无回执的失败轮次和运行中轮次。配置、客户端及事件为受控输入。定向和全仓命令见[0074、0075 开发包 1049 项](CP10-8/recipient-connections-build.txt)。

`--local-history` 另核对[0076 在线交接去重](CP10-1/live-native-handoff.txt)的第 5 次预览、空节选提示和取消后草稿。`npm run desktop:smoke -- --history` 的 `sources` 阶段在 244 px 容器核对中英文[0077 逐轮请求记录](CP10-4/recent-run-recipients.txt)及原上下文来源。侧栏修正后的定向命令与合并结果见[0076、0077 开发包 1054 项](CP10-8/live-native-build.txt)。

依次执行 `npm run desktop:smoke -- --local-history`、`npm run desktop:smoke -- --history` 和 `npm run desktop:smoke -- --observation` 复验[旧交接预览作废](CP10-2/retire-handoff-preview.txt)、[页外已有组导入](CP10-1/off-page-import.txt)与[前台合成观测](CP10-4/selection-observation.txt)。前两项使用隔离客户端或原生替身；计时须保持前台、连续两帧可见并按实例独立统计，不能把锁屏或失焦结果计为有效样本。合并开发包见[0084、0085](CP10-8/selection-import-build.txt)。

依次执行 `npm run desktop:smoke -- --payment-resume`、`npm run desktop:smoke -- --payment` 复验[0083 支付修订中换模续聊](CP10-1/payment-model-resume.txt)。前者在 V1 标记遗漏后退出，重开旧组再选模型；后者在同一窗口切换。核对上下文字节、请求次数、两版图、原库和备份重放。重启后仅比较静态节点，同窗口另验行差异。两项均用隔离样例和替身。

`npm run desktop:smoke -- --local-history` 核对双语草稿与未确认提交；`npm run desktop:smoke -- --payment` 复验[0081 节点意见与换模追问](CP10-7/diagram-feedback-followup.txt)中的支付两轮、原库和备份。`npm run desktop:smoke -- --diagram` 检查认可后追问、[0082 从意见定位独立总结者](CP10-7/reporter-navigation.txt)以及返回原图的焦点。三个桌面命令依次运行；不同连接间的交接另见 0081 的 Runner 定向测试。

`npm run desktop:smoke -- --history` 检查[0078 本轮不委派](CP10-3/current-turn-delegation.txt)的双语输入框。`npm run desktop:smoke -- --diagram` 检查[0079 审阅前核对连接](CP10-6/plan-connection-identity.txt)的审阅、改派及只读记录和[0080 默认显示运行中的实例](CP10-5/running-instance-default.txt)的运行与上下文选择；`--local-history` 复验手动停止与重试的目标。首次图窗口超时和复验结果见[0078～0080 开发包 1058 项](CP10-8/plan-monitor-build.txt)。

[0070](../../decisions/0070-visible-status-and-branches.md) 窗口复验：`npm run desktop:smoke -- --local-history` 核对状态筛选，`--history` 核对父轮重选，`--diagram` 对照同终点分支的文本、图形边界和端点。定向命令及构建结果见[0070 开发包 1043 项](CP10-8/visible-status-build.txt)。

[0068](../../decisions/0068-workflow-return-executor.md) 回选的定向命令见 [Runner 记录](CP10-3/return-executor.txt)。`npm run desktop:smoke -- --diagram` 核对节点菜单及来源摘要，`npm run desktop:smoke -- --observation` 在前台核对三实例和状态变化。

[0067](../../decisions/0067-workbench-view-continuity.md) 增补窗口断言：`--local-history` 筛选后翻页，`--history` 正文与运行侧栏、活动和证据在补放中的状态，`--diagram` 离页期间新修订、改派与生成回执先后到达。独立组件的合成输入、回执和真实 Runner 结果分列。

编排续聊和 API 回执专项为 `node --import tsx --test apps/runner/test/{local-workflow-context,workflow-context-integrity,api-response,provider-handoff-tool,providers}.test.ts apps/desktop-ui/test/api-response.test.ts packages/protocol/test/api-observation.test.ts`。与本地历史及公开窗口联合定向共 52 项，完整命令和结果见[编排续聊证据](CP10-1/local-workflow-context.txt)。上述桌面入口同时检查 API 每包模型、Token 字段、缺失提示及窄容器。真实服务结果单列。

旧兼容入口专项：`node --import tsx --test apps/runner/test/{native-scope,native-history,app-server,thread-ownership,context-isolation,resume-isolation}.test.ts`。复核启动域、缓存接口、创建中换域、旧临时记录和持久记录。只打开持久记录不发 RPC；冷续先查单 ID，再读取和恢复。原生端模拟，只证明旧兼容入口，不作为 0027 的 01-C/F 证据。

专项：`npm run desktop:smoke -- --continuity` 在 macOS 隔离窗口核对模拟原生端三轮、停止后追问、重连、模型与权限菜单、中英文设置、草稿和快捷键。第三轮追加 520 条用量，同组重开后对照旁路直播逐条核对三页事件。组合输入以 `isComposing` 与键码 229 两种事件验证，另用 `--diagram` 核对放大层退出和焦点返回。应看到两组 `width320 → width768 → width1440` 和 `passed`，检查字号、窄屏返回与零额外业务命令。最后另挂载 128 对固定消息，检查中段阅读、末尾流式增长、过滤与退出、宽度变化、返回最新和换组重置。

专项：`npm run desktop:smoke -- --payment` 在 macOS 受管夹具创建两版图并登记备份，退出后先开原库，再从备份恢复到独立目录。核对三次业务请求数 3/0/0、两版意见与源码不可用提示。见[0072 支付回调原库重开与备份恢复](CP10-7/payment-original-restart.txt)。`--diagram` 另用中英文长列表核对[0072 从工作流和实现图定位实例](CP10-5/instance-focus.txt)。

专项：`node --import tsx --test apps/desktop-ui/test/attempt-clock.test.ts` 核对[0073 本地校验计时](CP10-5/attempt-clock.txt)。`npm run desktop:smoke -- --diagram` 以中英文核对[0073 原生报告按轮定位](CP10-7/native-turn-record.txt)：新旧版本、无工具、明细移出、归属冲突、详情及返回焦点。完整定向命令与构建结果见[0072、0073 开发包 1045 项](CP10-8/payment-restart-build.txt)。

专项：`npm run desktop:smoke -- --diagram` 只在 macOS 调试构建操作受管隔离夹具。通过真实面板核对 V1、V2 与回退、旧图过期、搜索、源码、缩放、意见和原对话草稿。另用同一份源码比较回执在独立面板注入关闭事件，核对清空与迟到响应。外层测试程序负责文件版本，模拟适配器不修改源码。

专项：`npm run desktop:smoke -- --history` 在 macOS 调试窗口用固定替身验证预览变化、主动刷新、增量和交接。导入第二组后核对选模与迟到回执，另用本地组件检查重连、选择失效和双语审批卡。内存客户端单独核对新组首发拒绝、手动重试、换组及重建或关闭后的迟到确认。长轮和重复请求另用 `node --import tsx --test apps/runner/test/approval.test.ts apps/desktop-ui/test/approval-projection.test.ts`；不向真实原生端发送决定。

专项：`npm run desktop:smoke -- --intervention` 在独立 macOS 调试窗口选模，审阅并启动两个只读步骤。两项绑定后断线，重连后只对原目标重试一次。再模拟 WebView 漏收停止到总结的事件，重连比对原游标和全部漏收事件，见 [0064](../../decisions/0064-routing-and-replay-evidence.md)。核对 RPC 数量、终图与总结，退出后只读核对新项目的 SQLite。原生端为隔离替身，保留项目历史，参见 [0062](../../decisions/0062-monitor-intervention-selection.md)。

专项：`CORAX_VERIFY_SVG=1 node --import tsx --test apps/runner/test/{diagram-bindings,diagram-directions,implementation-diagram,f2-payment,compound-guard}.test.ts` 在 macOS 使用本机 `xmllint` 和 `rsvg-convert` 离线重开固定夹具 SVG。默认测试核对停服后的文件、回执、摘要、连线方向和节点边界，不含第三方渲染。

独立 Mermaid 专项：预先取得 [Mermaid 11.12.2 官方归档](https://registry.npmjs.org/mermaid/-/mermaid-11.12.2.tgz)，在归档所在路径按实际文件名重定向标准输入：`CORAX_VERIFY_MERMAID=1 CORAX_VERIFY_SVG=1 node --import tsx --test --test-isolation=none apps/runner/test/implementation-diagram.test.ts apps/runner/test/f2-payment.test.ts < mermaid-11.12.2.tgz`。从仓库根目录执行，macOS，Node 24.14.1，沿用上项 SVG 工具；归档须通过长度与 SHA-512 校验。漏跑任何一个视图均失败。

专项：`node --import tsx scripts/verify-upgrade.mjs` 需要本地保有脚本固定的 0.9 提交。仅在临时目录中生成旧记录和补充设置夹具，核对升级、备份、旧版拒读、回退、角色与凭据归属。

专项：macOS `node --import tsx scripts/verify-upgrade.mjs --recovery` 在上述检查前重新构建固定版 Runner，要求本机依赖与旧锁文件匹配，使用端口 4310、独立临时项目和只握手的替身。核对进程拒读、故障注入与备份恢复。若无法确认测试资产回收，保留临时现场。

专项：`node --import tsx --test scripts/verify-followup.mjs` 使用模拟原生端与真实文件代理，只在既有临时夹具内按批准步骤独占新建 `task.txt` 并校验；比对导出序号、回执和独立备份上的中英文草稿。与 `npm run desktop:smoke -- --diagram` 的界面检查分列。

专项：`npm run desktop:runtime -- --lifecycle`（Windows 在标志后指定实际 runtime 目录），使用包内 Node、Runner 和本机 Codex 进程，四次启动核对项目策略、崩溃恢复及未知残留。只发送会话列表和策略命令，不创建会话、不发送模型请求。完整包内五轮另跑。

专项：`node --import tsx scripts/codex-continuity-smoke.ts` 使用受管空目录和临时 Codex，实际调用三轮，检查流式停止、无提示取回标记、重复提交与回放，不验证持久化。

专项：`node --import tsx scripts/codex-continuity-smoke.ts --projects` 使用两个独立受管目录和在线临时原生进程，A 三轮、B 两轮，回 A 仅重开与回放。检查不同随机标记、原生输入与输出、事件归属和无隐式重发。

专项：`node --import tsx scripts/codex-reconnect-smoke.ts` 只在受管空目录和临时只读 Codex 0.177.4 上执行两轮。第一轮流式断开，后台完成后重连，第二轮核对前序缺口；要求两次完整回放一致且无重复模型调用。仅计真实客户端断线与桌面会话流，不计原生持久化或 WebView 操作。

专项：`npm run desktop:smoke -- --projects` 仅 macOS 调试窗口，固定目录和原生替身。A 原组三轮留草稿，主动新建五组各发一轮；展开找第六条，切 B 一轮，回 A 重新分页、重开和收起旧组，第四轮换模追问。退出选择、查看旁组、再回原组，第五轮切回原模型追问新代号。核对三代进程、15/2/4 业务请求、零原生历史调用及两库终态；保留两项目和历史。见[0071 重开后切回原模型](CP10-1/return-model-window.txt)；[0069 四轮走查 15/2/2](CP10-1/six-project-conversations.txt)；[0038 旧走查 5/2/2](CP10-1/local-projects-window.txt)。

专项：`node --import tsx scripts/codex-native-compact-smoke.ts` 限 macOS Codex 0.177.4，受管空目录、单个临时线程。验证两轮普通聊天之间的一轮 `/compact`，核对原生压缩项、用量、终态、同组追问、重复回执与完整回放。`npm run desktop:smoke -- --continuity` 在原三轮后追加第四轮模拟压缩，核对禁用、运行、完成与防重复。

专项：`node --import tsx scripts/codex-native-plan-smoke.ts` 限 macOS Codex 0.177.4，受管空目录、临时线程，实际两轮，检查原生 Plan 和 Default 的设置通知、结构化计划、无工具、重复提交及回放。另跑 `npm run desktop:smoke -- --continuity` 和 `npm run desktop:smoke -- --history`，分别用固定替身核对同组断线与恢复后的切换。

专项：`node --import tsx scripts/codex-thread-model-smoke.ts` 在受管空目录中创建两个临时原生组。要求目录同时提供 `sunhub/gpt-6.2-astra` 与 `sunhub/gpt-6.3-astra`，后者为启动模型。实际调用 4 轮，核对原生输入、模型归属、标记、用量与回放，不读写持久原生历史。

专项：`node --import tsx scripts/codex-delegation-smoke.ts` 只验证临时同模型主线程与独立候选，会实际调用三轮；限匹配固定双步骤只读提案，超出范围即停止。独立于普通冒烟和包内单文件验证。

专项：`node --import tsx scripts/codex-delegation-restore.ts` 在同一固定任务上加验原生用量、备份、原进程退出后的隔离接管和桌面投影。指定 `--retry` 时第二步最多重试一次，四轮；指定 `--retry-followup` 时再模拟用户编辑并显式发送一条普通追问，共五轮。三种入口分别调用真实临时 Codex，无文件操作和工具，不能连接个人原生历史。只保留受管 Corax 记录、备份和恢复副本，临时工作区须为空并正常清理。前台计时另验。

专项：`node --import tsx scripts/codex-analysis-tool.ts` 限 macOS 0.177.4，单个受管空目录，真实临时主线程提出一次独立分析，固定测试客户端核对提案、批准并启动，实际调用至多两轮。仅限当前隔离探针注册，无持久化、原生审批或写入。另加 `--followup` 时，上限为三次转发，测试客户端从终图生成草稿、编辑首行后显式追问，核对原生输入和回复、回执去重与回放。两种命令的结果分别记录。

专项：`node --import tsx scripts/codex-policy-matrix.ts --all` 仅限 macOS 0.177.4 和指定模型，按九个独立受管空目录实际调用至多 27 轮。可用空格分隔的 `manual/coordinate`、`suggest/adaptive`、`auto/selfFirst` 等组合代替 `--all`。只允许固定单步、无工具、无文件输入；当前探针要求核对输出和给定 JSON 逐字段一致，遇首个不符立即停止。测试客户端只对须审阅的匹配修订发 Corax 审阅，不处理原生审批。

专项：`node --import tsx scripts/codex-create-matrix.ts --all` 与只读入口分开，组合参数相同。限 macOS 0.177.4 / sunhub/gpt-6.2-sol，每组建立全新的保留项目，三轮上限。唯一受审新建目标为固定标记文件，由现有文件代理写入，不开放工具；项目、结果回执与用户历史保留。任一不符即停，失败现场不自动清理。见[隔离和清单边界](../../decisions/0025-workbench-boundaries.md)。

专项：`node --import tsx scripts/codex-delegation-smoke.ts --reporter` 要求同一原生实例提供 `sunhub/gpt-6.3-astra` 主线程和 `sunhub/gpt-6.2-astra` 独立总结模型，在上述固定提案基础上增加一轮实际总结。检查输入范围、独立绑定、原生用量、单组回放和空目录。`npm run desktop:smoke -- --history` 与 `npm run desktop:smoke -- --observation` 另用合成数据核对设置和侧栏，不计为实机模型调用。

- macOS：`npm run desktop:native -- macos`、`npm run desktop:runtime`、`npm run desktop:smoke`、`npm run desktop:smoke -- --expiry`。按用例设置可用的测试执行模型并记录实际版本。
- Windows：`npm run desktop:native -- windows`，`npm run desktop:runtime -- <便携包的实际 runtime 目录>`。现有 `desktop:smoke` 仅覆盖 macOS；Windows 必须补原生等价自动化或逐步实机证据，交叉编译不能替代。
- 对应测试随检查点加入仓库实际测试入口；原生持久化、外部互通、授权写入及额外模型调用使用专门隔离场景，不能混进普通 `codex:smoke`。未具备前置条件记录 `blocked` 及解除条件。

每次复验新增记录，不覆盖先前失败证据。复制以下表头到检查点证据文件，回填本页状态和相对链接；大日志仅保存脱敏摘要、可复现命令和 SHA-256。截图与导出物先检查隐私。

| 检查 ID / 日期 | 平台、构建、CLI / 模型 | 夹具 / 前置条件 | 命令或具体操作 | 预期 / 实际 | 状态与原因 | 证据路径及 SHA-256 | 复验关联 |
| -------------- | ---------------------- | --------------- | -------------- | ----------- | ---------- | ------------------ | -------- |
| 待填           | —                      | —               | —              | —           | not_run    | —                  | —        |

## 发布判定

- `pass` 必须有操作、实测结果和可复查证据；`fail` 为不符合预期，`blocked` 为前置缺失，`not_run` 为未执行。`not_in_scope` 仅用于计划明确排除的可选能力，附理由，不计通过。对某适配器不支持的能力仍要验证如实降级。
- CP10-0 至 CP10-8 必跑项、贯穿走查、至少两种真实运行时和双平台发布门禁必须全部通过。Corax 创建的 Codex 持久用户线程是否出现在受支持客户端版本的会话历史中，是 [0141](../../decisions/0141-codex-history-visible-local-carriers.md) 的必验项；未经实机观察不得宣称可见性通过。CLI 恢复、换端续聊及原生历史读取仍不是 Corax 本地 resume 的依赖。普通打开和续聊必须证明零原生历史接口调用。
- 任一越权写入、重复副作用、跨会话泄露、伪造 Agent、把推断当实测、误删外部资产均阻断发布。修复后复验对应失败场景和关联回归。仅完成文档、单平台冒烟或 UI 展示均不得标记 1.0 已交付。
  2026-12-28 · CP10-8 [`pnpm run tauri:dev` 启动与残留进程生命周期](CP10-8/tauri-dev-lifecycle-current.txt)：修复私有 workspace 包被镜像解析为 404，以及上一轮 Tauri/Vite 孤儿进程占用 4173 的问题。包装器按工作目录、Tauri 配置父链和监听进程组做身份核验，正常 Ctrl-C 和强杀后重启均清理成功。`npm test` **1298/1298**，类型、格式、lint 和差异检查通过。该证据只覆盖 macOS 开发命令，不改变完整 CP10-0 至 CP10-8 **0/9** 和未正式发行状态。
