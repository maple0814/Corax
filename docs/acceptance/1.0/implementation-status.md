# Corax 1.0 实现与验收差距

## 当前数据根合同

开发和发行均使用用户目录下的 `.corax`。History 位于 `.corax/data/workspace-<sha256-prefix>/history.sqlite`，Provider 设置位于 `.corax/data/providers/settings.sqlite`。开发启动不再在仓库或所选 workspace 创建数据目录，也不自动迁移或删除旧项目 `.corax`。本轮代码与定向路径测试已覆盖该合同，真实 `pnpm run tauri:dev` 文件系统复验仍需单独记录。该路径变更不改变下方历史验收证据的原始状态。

2026-12-28 · CP10-1 [F1 低频诊断复验](CP10-1/desktop-f1-diagnostic-followup.txt)：新增脱敏诊断后的最新真实运行在第一窗口 `timeout_before_ready`，observer 没有 thread/turn，工具阶段未开始；smoke exit 1，shutdown 检查仍报告 `gone=false`。命令退出后只读进程与端口检查通过，但不覆盖运行中的 shutdown 回执缺失。此前另一批已走到 reopen，但缺少 `CORAX_F1_RPC reopen 1`。真实整场仍 `blocked`，先定位 WebView/Runner readiness 和结束握手；不需要用户登录 Codex，也不继续频繁调用真实模型。

随后 synthetic F1 退出 0，两个窗口、reopen RPC/工具回放和清理均通过。这确认合成桌面路径正常，不说明真实 Provider 模式的 ready 超时原因。

2026-12-28 · CP10-8 [最新完整开发质量门禁](CP10-8/quality-current.txt)：`npm run quality:check` **1,306/1,306**，敏感扫描 1,609 个文件无发现，`npm audit` 0 vulnerabilities；lint、Prettier、两端 TypeScript 和生产构建通过。本批未运行 Rust check 或打包；完整阶段仍 **0/9**。

2026-12-28 · CP10-0 [全局 Corax Provider 配置边界](CP10-0/global-provider-scope.txt)：Provider、模型目录、主 Agent、Planner/Executor 角色和 Agent 策略已经从 workspace History 路径解耦，统一使用 Corax root 的应用级 Provider 数据库。Provider/storage 定向 21/21，冷进程续聊定向 7/7，完整 `npm test` 1300/1300，`quality:check`、`rust:check` 和 `git diff --check` 通过。该记录只证明开发工作树合同，完整阶段仍 **0/9**，未正式发行。

2026-12-28 · CP10-8 最新开发门禁复跑：`npm run quality:check` **1,294/1,294**，敏感扫描 **1,590** 个文件无发现，`npm audit` 0 vulnerabilities；`npm run rust:check` 和 `git diff --check` 通过。F1 定向回归 **11/11**，合成 F1 退出 0。本批没有读取 `.env` 或调用 Provider/模型。该结果只确认未冻结 macOS 开发工作树，完整阶段仍 **0/9**，未正式发行。

2026-12-28 · CP10-1 [本机第三方 Provider 真实 F1](CP10-1/desktop-f1-local-provider-current.txt)：本机 `magpie` Provider 在 Codex app-server 下能返回 30 个模型，并实际支持 F1 所需的两个模型和五轮真实请求，无需 Codex 默认账号登录。A/B 两个 UI 窗口和清理通过，History 只读审计通过；但 Runner 未发出最后 `CORAX_F1_RPC reopen 1`，外层退出 1，真实整场保持 `blocked`。之前 `timeout_stream`/`gone=false` 记录保留为历史，不再视为当前 provider 阻塞原因。下一步是给 Runner 内部 observer/tool 最终断言增加安全阶段诊断，再决定是否进行一次低频真实复验。

2026-12-28 · CP10-1 [真实桌面 F1 修复状态](CP10-1/desktop-f1-real-current.txt)：已完成 desktop reopen observer stage 对齐、共享 `local-cold-observer` 的 `plan` item 白名单和 F1 通过后的有序 Runner shutdown。修复后的本地定向回归 **11/11**，合成 F1 退出 0，五轮、两个 workspace、History 保留、换模续聊、`sleep 2` 工具断线回放和进程清理均通过。随后只执行一次真实整命令，首轮以 `timeout_stream` 受阻，状态为 `blocked`，不能记为真实 CP10-1 通过。完整阶段仍 **0/9**。

2026-12-28 · [当前桌面 F1 synthetic 复验](CP10-1/desktop-f1-synthetic-current.txt)已在纯空白助手前导修复后重新通过，退出 0，覆盖五轮、换模续聊、历史恢复、只读工具、UI 断线后台完成和重连回放。结果为 44 条事件、49 条全局事件、5 轮、3 个原生载体、`nativeHistory=0`、`realCodex=false`。该证据只关闭合成桌面 F1 分项，真实 Codex F1、完整阶段和正式发行仍待验。

2026-12-28 · CP10-1 [受控文件副作用后的 Runner SIGKILL 恢复](CP10-1/approval-side-effect-crash.txt)定向 **14/14**。Runner 子进程在固定原生 stdio fixture 写入 sentinel 后被杀，冷重开将审批恢复为 `unknown`，不发送终态完成、不重发原生 accept，文件副作用仍只有一次。这补充一个本机崩溃窗口，不证明真实 Codex/system-tool 写入故障矩阵、完整 F1 或 Windows。未调用 Provider 或模型，完整阶段仍 **0/9**。

2026-12-28 · CP10-3 [当前 `.env` Provider 低频实测](CP10-3/paired-api.txt)一次通过。`api1 · gpt-6.3-astra` 规划，`model1`、`model2` 各执行一次；两个目录 GET 与三个 POST 均为 HTTP 200，未重试。最新隔离 Runner 核对 22 条事件、2 个步骤、2 个产物和 4 个实现图动作后正常关闭。审批由 `local_user` 测试客户端提交；未验证桌面人工审批、真实工具调用、源码测试或完整 18 场景。本轮只补录实测证据，未重跑全仓质量门禁；完整阶段仍 **0/9**。

2026-12-28 · CP10-5/6/7 本地合同复核：运行侧栏与选择隔离 **7/7**，工作流投影、恢复、依赖与同场修订 **35/35**，报告调度、恢复、独立总结者、实现图方向与导出回执 **50/50**。这些测试未读取 `.env`、未调用模型，补强本地状态和 provenance 合同，不替代真实 F2/F3、异构运行时、人工核图、Windows 或发行门禁；完整阶段仍 **0/9**。

2026-12-28 · CP10-7 [报告调度并发正常完成回归](CP10-7/assessment-concurrency-local.txt)定向 **7/7**。两个活动报告达到容量上限时第三个请求得到 `unavailable`，首个报告正常完成后释放 slot，后续请求重新进入且每个运行只产生一次结果。该本地 Runner 合同不代表真实 F2 同场、真实报告策略全矩阵、人工核图、Windows 或 CP10-7 整阶段，完整阶段仍 **0/9**。

2026-12-28 · [CP10-2 失败/停止后的交接重复提交幂等回归](CP10-2/handoff-failure-resend-local.txt)定向 **15/15**。固定 Provider 夹具覆盖失败、取消和成功分支的终态重复提交，均返回原 `turnId`，请求数和持久化事件不增加。本分项没有读取 `.env` 或调用模型，只补强 Runner 本地合同，不代表第二真实工具运行时或 CP10-2 整阶段，完整阶段仍 **0/9**。

2026-12-28 · CP10-1 [真实原生文件与持久回执](CP10-1/native-write-receipt-live.txt)一轮通过，六次补查均回原轮，第二代 Runner 零原生建组、发送与历史请求。78 条事件、发送回执及文件快照保持一致，独立只读核对单消息、单轮、单审批和两代退出记录。定向 **4/4**，[完整开发门禁](CP10-8/quality-current.txt) **1,291/1,291**。重开在同一探针进程中重建 Runner/store 与原生子进程，不能外推到 Runner 进程崩溃、桌面人工审批或任意崩溃窗口。本批未读取 `.env`，只调用一轮原生模型，无重试。完整阶段仍 **0/9**。

2026-12-28 · CP10-1 [页外原组 F1](CP10-1/desktop-f1-history-overflow.txt)把停止、补充中文约束、A/B/A、最近五条、第六条原组、完全退出和换模召回纳入同场窗口。合成修正版退出 0，定向 **3/3**，全仓 **1,282/1,282**。真实五轮批次的窗口与调用观察器通过，但最终审计因关闭检查点边界错误退出 1。修复后只读诊断保留库，未独立留存旧摘要，仍需修正版真实整命令重验。该证据不关闭完整 F1、真实写入去重或 CP10-1；未读取 `.env`、未请求三个 Provider 测试模型，完整阶段仍 **0/9**。

2026-12-28 已对照 36 项矩阵更新[当前差距快照](gap-current.md)。核心工作台能力已有实现与分项证据，第二真实工具运行时和部分原生能力仍需实测，F1/F2/F3、同候选 18 场景及双平台发行仍需完整验收。Review 拒绝、编排独占新建及追加指令只读沿用当前支持边界。原生历史导入和外部互通仅作可选兼容观察，不作为 Corax 本地 resume 的必需门禁。CP10-8 [清单消费边界复验](CP10-8/runtime-manifest-consumption.txt)定向 **19/19**，通过目录别名执行现有包生命周期退出 0，全仓 `quality:check` **1,281/1,281**，Rust 检查通过。本批没有读取 `.env`、调用模型或重建 Tauri 包。完整阶段仍 **0/9**，不能据此计算功能完成率或声明正式发行。下方逐批结果保留各自测试口径。

**CP10-8 运行时消费 macOS 包清单** · [分项证据](CP10-8/runtime-manifest-consumption.txt)已把 macOS `asset-manifest.json` 校验接入 `desktop-runtime` 的 runtime 复制前路径。`.app` 布局在启动前复核 11 项固定资产和 `runtime.json` 元数据，普通 runtime 资产篡改、缺失清单或元数据不匹配均 fail closed；portable runtime 保持兼容。`package-preflight` 定向 **12/12**，`desktop:runtime -- --lifecycle` 退出 0。没有 Provider 或模型调用。该分项不代表 Windows、正式签名/公证、安装升级/回退/卸载或 CP10-8 整阶段通过；完整验收继续为 **0/9**。

# CP10-4 SessionStream gap 回放与上下文观测组合

[分项证据](CP10-4/session-stream-observation-gap.txt)把实时 `SessionStream` 缺口恢复接入 `conversationReducer → agent-projection`，验证 seq=4 `compacted` 在 seq=5 最新 `usage` 前被持久化回放，旧百分比不会在回放期间复活，最新 60% 读数在恢复后出现。定向 `session-stream` **10/10**，随后 `npm run quality:check` 通过 **1,271/1,271**，`npm run rust:check` 和 `git diff --check` 通过。使用离线协议夹具，没有读取 Provider `.env` 或调用模型。该证据不代表真实 Codex 事件时序、跨运行时 F3、Windows 或 CP10-4 整阶段通过；完整验收继续为 **0/9**。

**CP10-1 换模后重开同组续聊** · [分项证据](CP10-1/model-switch-reconnect-followup.txt)在 `local-history` Desktop smoke 中加入 `completed-switch` 三轮路径。第一轮完成后切换到新模型并完成第二轮，重开同一组后仍可见两轮 Corax 本地公开消息，第三轮只发送一次并使用新模型与原 session。三种窗口宽度、双语检查、Runner/端口/临时目录清理通过，未调用 Provider 或模型。该证据只覆盖离线 Desktop/Runner fixture，不代表真实 Codex transport reconnect、第二 Harness、Windows 或 CP10-1 整阶段通过；完整验收继续为 **0/9**。

**CP10-5 断线待核对实例侧栏** · [分项证据](CP10-5/sidebar-reconciliation.txt)修正 `session.status` 异常后实例被 `!end` 过滤而从运行侧栏消失的问题。桌面投影为活动实例设置本地 `reconciliationRequired` 标记并保留 `unknown` 终态；连接断开时侧栏显示待核对行，连接恢复后隐藏，普通终态未知实例不保留。`agent-projection`、`sidebar-agents` 和 `agent-monitor` 定向 **27/27**，`npm run quality:check` **1,270/1,270**，敏感扫描 1,559 个文件无发现，`npm audit` 0 漏洞，Rust 检查和差异检查通过。没有 Provider 或模型调用，没有重建 Tauri 包。该分项仍不代表真实 Codex 断线时序、跨运行时恢复、Windows 或正式发行，完整验收继续为 **0/9**。

**CP10-1 初始回放缺口后的同组重连** · [分项证据](CP10-1/replay-incomplete-reconnect.txt)补齐 `event_replay_incomplete` 后的下一次同组重连合同。旧 socket 关闭后，新连接重新执行同组 `session.replay`，只投递完整历史，迟到旧事件被丢弃；`runner-wire` 定向 **16/16**，Desktop UI 类型检查、Prettier 和 Rust 检查通过。该分项使用受控 WebSocket fixture，不代表真实 Codex 回放、跨进程恢复、Windows 或 CP10-1 整阶段通过；完整验收仍 **0/9**。

**CP10-8 pre-sign 资产边界回归** · [分项证据](CP10-8/pre-sign-asset-boundary.txt)将 `pre-sign` 限定为 macOS 主程序，在构建和验证两条路径拒绝 Windows、runtime 资产及伪造标记，并交叉核对 `runtime.json` 的版本、协议、平台和架构。定向 **9/9**，新增场景 **3/3**，`npm run typecheck:runner` 和 Prettier 通过；随后 `npm run quality:check` **1,266/1,266**，敏感扫描 1,557 个文件无发现，`npm audit` 0 漏洞，`npm run rust:check` 通过。没有 Provider 或模型调用。该分项不关闭正式签名、公证、Windows、安装生命周期或 CP10-8 整阶段；完整验收仍 **0/9**。

**CP10-7 `changes` 无文件变更回归** · [分项证据](CP10-7/changes-no-files.txt)验证整个只读运行没有 created artifact 时，自动 `changesOnly` 报告返回成功但不写入 `diagram.created` 或 `Implementation` 报告，工作流图保持空 artifact。定向 **13/13**，新增场景 1/1，没有 Provider 或模型调用。该分项只覆盖本机 Runner/SQLite，不关闭真实 F2、人工核图、Windows 或 CP10-7 整阶段；完整验收仍 **0/9**。

**CP10-4 F1 冷重开后当前 workspace 读取** · [分项证据](CP10-4/cold-reopen-current-read.txt)在 `native`、`corax` 两种来源合同中验证第二次批准读取只使用冷重开后当前 workspace 文件，第一次回放前缀保持不变，另一 workspace 的同名文件不会成为回退来源。定向 **8/8**，随后 `npm run quality:check` **1,263/1,263**，敏感扫描 1,556 个文件无发现，`npm audit` 0 漏洞，`npm run rust:check` 通过。该分项只覆盖 Runner/SQLite 受控夹具，不关闭真实桌面 F1、第二真实工具运行时、Windows 或 CP10-4 整阶段；完整验收仍 **0/9**。

**CP10-2 Provider 分块响应边界** · [响应证据](CP10-2/provider-response-body.txt)覆盖兼容 Provider 适配器的合法 JSON 1 MiB 边界、跨块 UTF-8 解码和超限后的 reader 取消。Provider 定向 **20/20**，新增测试 **3/3**；随后 `npm run quality:check` **1,263/1,263**，敏感扫描 1,556 个文件无发现，`npm audit` 0 漏洞，Rust 检查通过。该证据使用固定流，不证明真实 HTTPS 服务、真实模型输出、第二 Harness、Windows 或 CP10-2 完整阶段；工作树未冻结，完整验收仍 **0/9**。

**0144 CP10-1 客户端不完整回放闭环** · [客户端证据](CP10-1/replay-incomplete-client.txt)覆盖 `RunnerClient.restoreSession()` 的初始回放 fail-closed 行为：不完整页面导致连接关闭、稳定错误 `event_replay_incomplete`、连接守卫失效，旧 socket 迟到事件不进入桌面状态。`runner-wire` 定向 **14/14**，Desktop UI 类型检查、Prettier 和 Rust 检查通过；随后 `npm run quality:check` **1,259/1,259**，敏感扫描 1,551 个文件无发现，`npm audit` 0 漏洞。该证据仅覆盖受控 WebSocket 客户端合同，不证明真实 Codex 回放时序、跨进程恢复、真实工具副作用、Windows 或 CP10-1 完整阶段；工作树未冻结，完整验收仍 **0/9**。

**0143 CP10-1 受控本机文件副作用去重与当前开发门禁** · [Runner/SQLite/stdio 证据](CP10-1/native-write-repeat-send-local.txt)新增 `approval_offer_file_side_effect` fixture，审批接受后的 sentinel 文件与独立 `accepted` 日志均只出现一次；审批前后重放、重复审批和历史回放保持单轮事实。定向 **12/12**，Runner 全套 **937/937**，`npm run quality:check` **1,258/1,258**，敏感扫描 1,551 个文件无发现，`npm audit` 0 漏洞，`npm run rust:check` 通过。证据范围是受控 stdio fixture 的实际本机副作用，不能外推到真实 Codex 工具、真实操作系统工具链、跨进程重启或 Windows；工作树未冻结，完整验收仍 **0/9**。

**0142 CP10-6 同场多修订恢复与当前开发门禁** · [同场恢复证据](CP10-6/same-scene-recovery.txt)覆盖同一 Corax 对话中的多次 revision、步骤依赖、失败、跳过、`workflow.unavailable`、Runner 重开、桌面投影和两次备份恢复。Desktop 定向 **4/4**，Runner overlap/context 定向 **5/5**；`npm run quality:check` **1,257/1,257**，敏感扫描 1,550 个文件无发现，`npm audit` 0 漏洞，`npm run rust:check` 通过。使用隔离 SQLite 和固定本地适配器，没有读取 Provider `.env` 或调用模型。该分项补齐本机同场恢复合同，仍不能替代真实 F2、人工核图、Windows 或完整阶段验收；工作树未冻结，完整验收仍 **0/9**。

**0141 CP10-1 受控原生发送重放与当前开发门禁** · [Runner/SQLite/stdio 证据](CP10-1/native-write-repeat-send-local.txt)定向 **11/11**，Runner 全套 **936/936**；`npm run quality:check` **1,256/1,256**，敏感扫描 1,550 个文件无发现，`npm audit` 0 漏洞，`npm run rust:check` 通过。新用例核对重复发送回原轮、只有一次原生 `turn/start`、一条文件审批请求、一次答复和一次终态，事件回放一致。使用固定 Codex stdio fixture，不证明真实操作系统写入去重。本批没有读取 Provider `.env` 或发起模型调用，未重建 Tauri 包；工作树未冻结，完整验收仍 **0/9**。

**本轮 CP10-3 合同回归后的全仓开发门禁** · [质量记录](CP10-8/quality-current.txt)：`npm run quality:check` 通过 **1,255/1,255**，失败、取消、跳过和待定均为 0；ESLint、Prettier、Runner/Desktop UI 类型检查、Vite 构建、敏感扫描（1,549 个文件无发现）和 `npm audit`（0 漏洞）通过。新增分项为 [批准后能力撤销](CP10-3/post-review-capability-revocation.txt) **32/32**。本轮没有 Provider 请求、`cargo check` 或 Tauri 重建；工作树未冻结，完整验收仍 **0/9**。

**本轮 CP10-3 批准后能力撤销合同** · [证据](CP10-3/post-review-capability-revocation.txt)：批准修订的执行能力降级会拒绝准入；Runner 撤销执行配置后返回 `run_refused`，无 worker 请求、运行事实或原生回退。定向 **32/32**。这是模拟配置合同，不证明实机权限变化或完整 03-C。

**本轮 CP10-7 静态分析与 CP10-0 能力契约补测后的完整开发门禁** · [CP10-7 证据](CP10-7/unsupported-flow.txt)新增 `DoWhileStatement`、`LabeledStatement` 和 `WithStatement` 回归并整文件拒绝线性动作；[CP10-0 证据](CP10-0/capability-contract-matrix.txt)覆盖 21 种能力的依赖、UI 投影和伪造能力拒绝。定向分别为 **11/11** 与 **8/8**；`npm run quality:check` 通过 **1,254/1,254**，敏感扫描 **1,548** 个文件无发现，`npm audit` 0 漏洞。没有调用 Provider 或模型；F2、真实 runtime 能力组合、人工核图、双端离线导出和发行门禁仍未通过。

**CP10-0 00-A 本地能力契约矩阵** · [证据](CP10-0/capability-contract-matrix.txt)：协议逐一校验 21 种能力及 `resume/history`、`workspaceWrite/approvals` 两项依赖，Desktop UI 只呈现实际支持的标签，Runner 拒绝客户端伪造能力；定向 **8/8**，Runner/Desktop UI TypeScript 检查通过。真实 runtime 的完整能力组合和 Windows 仍未验，不将该分项记为 CP10-0 或 1.0 阶段通过；没有 Provider 或模型调用。

**本轮 CP10-6 恢复拒绝投影与全仓门禁** · [CP10-6 证据](CP10-6/workflow-projection-recovery.txt)定向 **3/3** 通过。Runner 恢复生成的五类 `workflow.unavailable` 事件经桌面 reducer 和修订证据投影后，工作流状态组件显示不一致提示且隐藏流程节点；隔离固定原生适配器的 `--diagram` 桌面窗口通过；完整场景仍 `not_run`。[质量门禁](CP10-8/quality-workflow-recovery-projection.txt) `npm run quality:check` 通过 **1,252/1,252**，门禁扫描 **1,546** 个文件无发现，补齐文档后复扫 **1,547** 个文件无发现，`npm audit` 0 漏洞。Vite 主 chunk 958.43 kB，保留超过 500 kB 的构建提示。四份更新文档的 614 个相对链接目标和 `git diff --check` 均通过。本轮没有 Provider 或模型调用，完整阶段仍 **0/9**。

**本轮 CP10-1 Runner 写入重放与全仓门禁** · [Runner/SQLite 证据](CP10-1/approved-run-replay.txt)专项 **9/9**；[开发质量门禁](CP10-8/quality-approved-run-replay.txt) `npm run quality:check` 退出 0，**1,252/1,252** 测试通过，门禁扫描 1,543 个文件无发现；补齐证据后独立复扫 **1,544** 个文件无发现，`npm audit` 0 vulnerabilities。Vite 主 chunk 958.27 kB，保留超过 500 kB 的体积提示。固定 Codex adapter 不证明真实原生工具副作用去重，完整阶段仍 **0/9**；本轮没有调用 Provider 或模型。

**CP10-1 真实原生写入探针前置检查** · [记录](CP10-1/real-write-repeat-send.txt)：只读认证状态为 `Not logged in`，新增的真实同 request ID 文件创建探针保持 `not_run`。没有启动模型轮、审批或工作区写入。

**本轮 CP10-2 审批终态矩阵与全仓门禁** · [审批终态证据](CP10-2/approval-terminal-matrix.txt)的 Runner/SQLite 专项 30/30，Runner 类型检查通过；随后[完整开发门禁](CP10-8/quality-approval-terminal-matrix.txt) `npm run quality:check` 退出 0，**1,252/1,252** 测试通过，门禁内敏感扫描 1,541 个文件无发现，`npm audit` 0 vulnerabilities。补齐文档后复跑敏感扫描，1,542 个文件无发现。Vite 主 chunk 958.27 kB，保留超过 500 kB 的体积提示。工作树未冻结，完整阶段仍 **0/9**；没有 Provider 或模型调用。

**CP10-1 受控工具重连扩展** · [证据](CP10-1/desktop-tool-reconnect.txt)：窗口重发相同 `turn.send` envelope 和 request ID，两份结果回执完整 JSON 一致；重连后只丢弃目标 session/turn/item 的工具完成事件。指定重连 socket 的 `session.replay` 成功响应实际包含同一 `eventId` 和 `seq`，活动面板只投影一个完成项。SQLite 仍核对单组、单线程、单轮及唯一工具事实。该受控分项不等于真实工具运行时、写入副作用去重或 01-B 完整验收。

**本轮 CP10-7 静态分析边界** · [证据](CP10-7/unsupported-flow.txt)：无法表达的比较条件改为 `unknown` 并标记 `source_partial`；循环、`switch`、标签和动态作用域结构停止整份源码动作分析，防止显示成线性流程。专项 **11/11**，`npm run quality:check` **1,251/1,251**，lint、格式、两端 TypeScript、构建、敏感扫描和依赖审计均通过。未调用 Provider 或模型；真实 F2、独立人工核图、双端离线打开及 CP10-7 整行验收仍未关闭。

**CP10-1 受控桌面工具重连分项** · [证据](CP10-1/desktop-tool-reconnect.txt)：macOS 调试窗口在合成工具运行期间断开 UI WebSocket，工具后台完成后从同一组回放；SQLite 15 条事件、唯一 dispatch、工具开始/完成/输出和最终回复核对通过，原生历史调用为 0。`quality:check` **1,250/1,250**、敏感扫描 1,537 个文件无发现、`npm audit` 0 漏洞，Rust 检查通过。该分项使用原生协议替身，不关闭完整 01-B、F1 或阶段验收。

**本轮 CP10-3 低频实测** · [当前 `.env` Provider 复验](CP10-3/paired-api.txt)以 `api1 · gpt-6.3-astra` 规划，`model1`、`model2` 各执行一次；两个目录 GET 与三个 POST 均返回 200，无重试。真实 Codex `auto/selfFirst` 独立单格完成三轮和 55 条事件回放，受审后新建固定文件，Runner 及受管实例清理通过。测试项目和回执按 `user_data` 规则保留。Provider 探针与 Codex 单格分别取证，不能合并成九格通过；完整验收仍为 **0/9**。

**macOS 开发包可试用，1.0 尚未发行。** [逐项矩阵](README.md#逐项验收矩阵)共 36 项，9 个阶段都有实现或分项证据，完整验收 0/9。另有[五步桌面走查](README.md#必跑的端到端走查)，尚未在同一真实项目、同一对话、同一候选中贯穿。不能据此换算代码完成率。

**本轮 CP10-4 F1 工作区来源组合** · [Runner/SQLite 受控证据](CP10-4/f1-workspace-sources.txt)：`native`、`corax` 两种续聊合同分别覆盖同名文件、规则、Memory、Skill/MCP、工具回执、history 来源与范围、交接、记忆撤销和冷重开。定向 **2/2**，全仓 `quality:check` **1,250/1,250** 通过，敏感扫描 1,535 个文件无发现，npm audit 0 vulnerabilities。没有调用 Provider/Codex 模型。此项不覆盖完整桌面 F1、真实第二工具运行时或人工审批，整体验收仍 **0/9**。

**本轮 CP10-1 最近五条窗口复验** · [当前窗口记录](CP10-1/recent-five-current.txt)：`npm run desktop:smoke -- --local-history` 退出 0，三种窗口宽度各检查两轮；Runner、子进程与端口清理通过，隔离 workspace history 保留。窗口使用模拟历史数据，没有 Provider 或模型请求。此分项不覆盖真实外部客户端导入、F1 贯穿或发行门禁，整阶段仍为 **0/9**。

**0140 真实 API 工具分项** · [单次交接证据](CP10-2/provider-tool-live.txt)记录 `api1` 的 `model1` 一次目录查询和两次模型请求均为 200，无重试。严格工具调用、两份响应回执、重复提交零增发、同组回程及 16 条事件回放通过。原生端为替身，生产 Provider 设置与系统凭据库未变。该结果增加真实 API 工具能力证据，完整 CP10-2、同候选双运行时与发行门禁仍未通过。

[分阶段进度](#分阶段进度) · [五步走查现状](#五步走查现状) · [发布判定](README.md#发布判定)

**历史开发门禁** · 2026-12-27，CP10-7 静态分析边界回归后，`npm run quality:check` 退出 0，**1,251/1,251** 测试通过，敏感扫描 **1,537** 个版本控制或非忽略文件无发现，`npm audit` 0 vulnerabilities；lint、格式、Runner/Desktop UI TypeScript 和 Vite 构建通过。`npm run rust:check` 退出 0。随后 `npm run tauri:build` 构建 130.10 MiB macOS ad-hoc 开发包，签名验证与包内生命周期通过。Vite 主块为 958.27 kB，保留超过 500 kB 的提醒。本批未调用 Provider/Codex 模型，工作树未冻结，完整阶段仍 0/9，未正式发行。

**CP10-7 当前支付修订窗口复验** · [证据](CP10-7/payment-resume-current.txt)：固定替身窗口完成 V1 预期失败、V2 成功、两版图和导出回执、模型切换后的同组公开上下文，以及原库和备份冷恢复。随后敏感扫描检查 1,516 个文件无发现，`docs/` 下 3,168 个本地 Markdown 链接目标全部存在，`git diff --check` 通过。该证据没有真实模型请求，CP10-7 仍缺真实 F2、独立人工核图和双端离线导出。

**0136 文档增量核验** · 更新了 [CP10-8 当前包说明](CP10-8/package-guide-current.txt) 和兼容矩阵的当前包入口。随后 `npm run security:secrets` 检查 **1,514** 个版本控制或非忽略文件，无发现；`git diff --check` 和新增证据的本地链接核对通过。未运行完整质量门禁、未重建包，也未调用模型。

**本轮 CP10-0 迁移链接资产回归** · [补充证据](CP10-0/workspace-migration-linked-assets.txt)：专项 **14/14**，迁移、备份及 Runner owner 组合 **22/22**。无旧源目标硬链接和已完成迁移回执的符号链接/硬链接均在资产登记前拒绝，源、目标、回执与链接目标字节保持不变。

**本轮 CP10-4 前台合成观测** · [当前工作树结果](CP10-4/foreground-current.txt)：`--observation` 400/400，可见回执通过，四组 P95 均低于 43 ms；进程、端口与临时目录清理通过。没有真实 Agent 或 Provider 请求。

**本轮 CP10-8 macOS 包内复验** · [当前 package 与 lifecycle 证据](CP10-8/macos-package-current.txt)：`APPLE_SIGNING_IDENTITY=- npm run tauri:build` 退出 0，包为 130.02 MiB，11 项资产 preflight 与签名后摘要复核通过；`codesign --verify --deep --strict` 通过，签名为 ad-hoc，未公证，包内 `.env` / `.env.*` 为 0。`npm run desktop:runtime -- --lifecycle` 通过 4 次启动、2 个项目和 0 业务轮，并保留两项未知资产。证据整理后敏感扫描检查 1,508 个文件，无发现。本批没有 Provider/Codex 请求。它仅补充 macOS 开发包证据，不能替代 Windows、冻结候选、正式签名/公证或安装器升级回退卸载，阶段仍为 0/9。

**CP10-3 当前 `.env` Provider 低频复验** · [完整分项记录](CP10-3/paired-api.txt)：一次显式 `--live` 隔离探针中，`api1 · gpt-6.3-astra` 规划，`model1` 和 `model2` 各执行一次；两个目录 GET 和三次 POST 均为 200，无自动重试。隔离 Runner 核对 22 个事件、2 个步骤、2 个产物和 4 个实现动作后正常关闭。审批由测试客户端提交，不是桌面人工审批；该证据不代表完整 03-A 18 场景、第二真实工具 Harness 或完整 F2/F3 通过。配置值和响应正文未记录。

**CP10-3 受审新建独立单格复验** · [完整记录](CP10-3/create-matrix.txt)：本机 Codex 0.177.4 的 `suggest/adaptive` 与 `auto/selfFirst` 各完成一次独立复验，分别为 68、55 条事件回放一致；两次都经测试客户端 `local_user` 审阅后由 Runner 文件代理创建固定标记。Runner 与受管资源清理通过，项目及回执按 `user_data` 规则保留。不同批次不合并成九格通过；完整 03-A 和第二工具 Harness 仍缺。

**本轮 CP10-7 Mermaid 窗口回归** · [Mermaid 结果回退证据](CP10-7/diagram-mermaid-window.txt)验证成功回执、明确失败回退及回包不确定状态。模拟 API 和固定报告用于检验窗口投影，不证明真实工作区文件、第三方渲染器或人工核图。

**本轮 CP10-1 真实工具断线重连** · [0133 真实只读工具断线重连](CP10-1/local-tool-reconnect-live.txt)：一次隔离 Codex 轮在 WebSocket 断开期间完成只读工具，重连补放 8 条事件；原请求回执保持幂等、异文被拒、原生历史 RPC 为 0，Runner 正常关闭。定向 Runner 回归 **1/1**，macOS 开发包生命周期四次启动通过。此次真实 Codex 请求没有使用项目 `.env` Provider，Provider 结构检查请求计数为 0。它补上 0130 修正后的真实工具在线场景分项，仍不代表桌面 F1 贯穿、写入副作用去重或完整 01-B 验收。

**此前 `.env` Provider 低频复验** · [paired API 证据](CP10-3/paired-api.txt)：隔离 Runner 用 `api1 · gpt-6.3-astra` 规划、`model1` 与 `model2` 各执行一次；两次模型目录 GET 和三个 POST 均返回 200，无 retry。22 个事件、2 个步骤、2 个产物、4 个实现动作，`nativeTurns=0`，Runner 正常关闭。`.env` 只供显式探针进程解析，凭据走该批测试的内存 Vault；桌面生产 Provider 设置与系统凭据库未变。此分项不证明人工桌面审批、原生工具、第二真实工具 Harness、完整 CP10-3 或发行门禁。

**本轮 CP10-4 来源状态显示** · [双语隔离窗口证据](CP10-4/context-source-states.txt)：五类来源状态的中英文标签通过；included 同时脱敏与截断时显示两项，omitted 不重复显示通用截断提示。Desktop UI 类型检查和历史窗口 smoke 通过，没有 Provider/Codex 模型请求。该可见性合同不提供 F3 前台时延或真实多运行时证据，完整阶段仍为 **0/9**。

**本轮 CP10-4 压缩后中断读数** · [双语隔离窗口证据](CP10-4/compact-interrupted-reading.txt)：同一选中实例从阈值提醒进入压缩，再收到 `session.status: interrupted`。投影变成 unknown，清除旧用量但保留压缩时间；Agent 与 Context 面板均无百分比和活动提醒。Desktop UI 类型检查与 history smoke 通过，没有模型请求。该合同不提供实时 F3 时延或完整阶段通过证据。

**本轮 CP10-0 迁移恢复** · [工作区迁移回执](CP10-0/workspace-migration-receipt.txt)：有效 `planned` 回执在目标发布后按边界恢复，错配目标及无回执冲突均保留原数据并拒绝；无源目标链接也拒绝。迁移专项 **11/11**，含备份与 Runner owner 的组合 **26/26**；固定源码升级/回退通过。

**本轮 CP10-3 在途 Provider 恢复与桌面回放** · [请求中断后的 Runner 恢复](CP10-3/provider-unknown-restart.txt)：合成 API 覆盖有序 shutdown 中止，以及 worker POST 回调进入后 Runner 子进程 SIGKILL。SIGKILL 后连续冷启动两次，保留唯一 `bound(callId)`，不产生第二次 POST、retry 或 succeeded；旧批准修订再次启动被拒。桌面回放将对应 API 尝试显示为“结果待核对”，保留原 `callId` 并链接中断记录号。Provider 定向 **16/16**、Runner crash **10/10**、工作流回放 **7/7**；完整质量门禁 **1,243/1,243**，敏感扫描 1,503 文件无发现，npm audit 0。`.env` 未加载到 Provider，未调用真实 Provider 或模型。

**本轮桌面待核对语义** · 只从持久化 `bound(callId)` 与同一 run 的 `interrupted` 事实推导 UI 状态，不更改 Runner 恢复逻辑、权限、协议或数据库 schema，也不表示已证明远端收到请求。中英文提示均有回归断言。

**本轮 CP10-3 Provider 绑定与低频真实复验** · [双执行者与真实 Provider 记录](CP10-3/paired-api.txt)：新增批准后 Provider identity 轮换合同，旧 revision 启动返回 `run_refused`，worker 请求和运行事实均为零；`providers.test.ts` 定向 **17/17**。随后只执行一次真实 `--live` 探针，`api1 · gpt-6.3-astra` 规划、`model1`、`model2` 各一次 POST 200，隔离运行 `22` 个事件、`2` 个步骤、`2` 个产物和 `4` 个实现图动作。该结果只推进真实 HTTPS Provider 分项，不关闭角色变更完整矩阵、第二 Harness、原生能力、完整 CP10-3 或发行门禁。

**本轮 CP10-7 通知失败证据关联** · [通知失败报告关联](CP10-7/notification-failure-report.txt)：固定 F2 V2 夹具在本机 Node 子进程触发通知异常和排队，实际 TAP 回执关联到真实 Runner/SQLite 生成的实现报告；异常边与源码节点可定位，Mermaid 流程文本导出回执和 SHA-256 通过，隔离备份两次重开一致。相关专项 **7/7**。这不是用户项目的源码测试覆盖，也不代表完整 F2 桌面走查或图表离线渲染。

**本轮 CP10-7 导出失败恢复** · [失败后的备份恢复与重试](CP10-7/export-retry-after-restore.txt)：同一图发生渲染/目录故障后，隔离备份恢复两次并逐次完成时序 / 流程 × SVG / Mermaid 四类导出；核对文件、`user_data` 回执、摘要、脱敏和事件不变。Runner 专项 **29/29**，Runner 类型检查、ESLint 与 Prettier 通过。没有运行完整质量门禁或调用模型；此项仅增强离线恢复证据。

**本轮新增 01-E 证据** · [CP10-1 外部增量导入后原组续聊](CP10-1/external-incremental-import.txt)：受控测试覆盖显式增量导入、重复导入幂等、导入后沿原 native thread `resume` 发送，以及 Runner 重开后的同组续聊；`current-history`、`native-continuation`、`native-history` 定向合计 **31/31**。固定原生协议替身不替代真实外部 runtime 或完整 F1。

**本轮新增 CP10-8 本地资产证据** · [外部用户资产保留](CP10-8/external-user-data-retention.txt)：`npm run desktop:runtime -- --lifecycle` 退出 0，四轮启停后 receipt、SQLite、WAL/SHM 和 sentinel 均按字节保留，`externalUserDataRetained=true`。这是隔离清理合同，不是安装器升级/回退或发行验收。

**本轮门禁复验** · 2026-12-27 · CP10-3 桌面 API 结果待核对回归后的完整 `npm run quality:check` 退出 0：**1,243/1,243**，失败、取消、跳过、待定均为 0；敏感扫描 **1,503** 个文件无发现，`npm audit` **0 vulnerabilities**。ESLint、Prettier、Runner/Desktop UI TypeScript 和 Vite 构建通过；主块 958.27 kB 仍有超过 500 kB 的体积提示。敏感扫描仅报告检查结果，未输出匹配值；`.env` 未加载到 Provider，未调用 Provider/Codex 模型。

**本轮新增边界证据** · [CP10-4 委派输入快照边界](CP10-4/dispatch-input-boundary.txt)：按 0025 固化每次尝试最多 32 项、单项 32 KiB、合计 64 KiB；计划准入排除预期产物后计数，执行按实际 UTF-8 内容字节二次校验，协议回放同边界 fail closed。定向 **9/9**、执行回归 **9/9**、Runner 类型检查通过；未调用 `.env` Provider。该项关闭本地边界合同，不提升真实工具运行时、完整 F3 或正式阶段 0/9。

**现在可试用：** 每个项目默认最近五组，展开或按提问查找旧组。发送旁选模，切换后按授权范围携带本组历史。普通续聊不查询原生历史。可选编排、分工审阅、运行实例、上下文、工作流、版本化实现图和反馈均有开发实现。

**仍有限制：** 原生 Review 未开放，追加限独立只读尝试，Corax 编排写入仅支持批准范围内独占新建。真实 HTTPS 规划和候选生成已有三模型证据，另有一次真实 API 工具分项；完整真实 Codex 与第二工具运行时的往返、拒绝、停止和重开仍待验。下一批重点按 CP 顺序补原版升级回退、F1 完整贯穿与真实工具去重、第二运行时往返与 18 个策略场景、F3 前台观测，再同组完成真实支付项目 F2 和人工核图。正式签名与双平台安装生命周期仍待独立验证。

**本轮真实桌面实测** · [0132 真实桌面异常重连与换模](CP10-1/desktop-native-reconnect.txt)：一次完整 macOS 同窗场景通过，真实 Codex 两次发送，gpt-6.2-astra 残片重连后保序，切换 gpt-6.3-astra 从 Corax 历史找回 marker，第三代仅回放；`events=321`，一组、两轮、一中断一完成，原生历史 RPC 为 0。一次首轮后断言失败保留为失败证据，不计通过。

**本轮实测** · 2026-12-27 · [0131 同窗重连](CP10-1/desktop-runner-reconnect.txt)：Runner 异常退出后，用户点击重连可回到原组；原组缺失时不会切到最新对话。macOS 调试窗口两次异常退出，三代 Runner、一组、两次发送、一次中断、一次完成，草稿恢复。原生端用离线替身；[开发门禁](CP10-8/quality-current.txt) **1,231/1,231**，独立真实 Codex 双轮、macOS 临时签名构建与生命周期通过。完整阶段 0/9。

**前批实测** · 2026-12-27 · [0130 临时线程与断线重查](CP10-1/local-carrier-tool.txt)：修复原生线程回执编号冲突。受控 10 种异常及明确拒绝重试通过。真实只读工具仅执行一轮，原探针未通过；停机只读复算从第 36 条补齐 8 条，44 条事件一致，未重发。[开发门禁](CP10-8/quality-current.txt) **1,227/1,227**，Codex 双轮、macOS 开发包与生命周期通过；9 阶段仍无整阶段验收通过。

**上次验证** · 2026-12-27 · [侧栏按实例定位与两批三模型回放](CP10-5/sidebar-instance-focus.txt)：同名执行者定向查看、断线与补放、双语窄栏及重试归属已在受控窗口验证。两批停机记录各 22 个事件，分别核对侧栏、用量和实现图，无新增模型请求。[当批开发门禁](CP10-8/quality-current.txt) **1,214/1,214**，[桌面壳启动校验与开发包](CP10-8/runtime-validation.txt) Rust 7/7、macOS 临时签名构建和包内生命周期通过。正式退出仍为 0/9。

## 分项验证记录

2026-12-27 · CP10-8 post-sign 普通资产与 CP10-2 composer 上下文边界：post-sign 阶段继续复核普通 runtime/license 资产，package-preflight 定向 **6/6**；`useComposerContext` 为并发查询绑定 Runner `instanceId`、workspace 和 refresh generation，定向 **20/20**。Desktop UI TypeScript、`git diff --check` 和全仓质量门禁 **1,212/1,212** 通过，敏感扫描 1,475 个文件，npm audit 0 vulnerabilities；未读取或调用 `.env` 三模型。该项只补强本地资产和异步状态合同，不提升第二真实运行时或完整退出 **0/9**；详见 [CP10-2/composer-context-refresh.txt](CP10-2/composer-context-refresh.txt) 和 [CP10-8/package-preflight.txt](CP10-8/package-preflight.txt)。

2026-12-27 · CP10-5 运行 Agent 侧栏与当时的全仓质量门禁：`Sidebar` 现在从 `conversation.instances` 显示所有未结束执行实例，保留 unknown 断线实例，并展示角色、步骤、模型和实时状态；点击可打开 Agent Monitor。定向 Sidebar/AgentMonitor **9/9**，Desktop UI TypeScript 通过。`npm run quality:check` **1,209/1,209**，敏感扫描 1,471 个文件，npm audit 0 vulnerabilities；Vite 主 chunk >500 kB 提示仍为既有问题。`APPLE_SIGNING_IDENTITY` 现在真正传入 codesign，定向 package-preflight 5/5；未使用真实证书。该结果仍是未冻结 macOS 开发工作树，不改变真实多运行时、Windows、正式签名/安装生命周期和完整退出 **0/9**；详见 [CP10-5/sidebar-running-agents.txt](CP10-5/sidebar-running-agents.txt)、[CP10-8/quality-current.txt](CP10-8/quality-current.txt) 和 [CP10-8/signing-identity.txt](CP10-8/signing-identity.txt)。

2026-12-27 · 历史质量门禁：`npm run quality:check` **1,206/1,206**，ESLint、Prettier、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,467 文件）和 npm audit 0 vulnerabilities；该结果已被 signing identity 修复后的 1,207/1,207 批次取代。

2026-12-27 · CP10-7 workflow graph hash 绑定：Desktop `reportEvidence()` 现在在报告绑定前验证 `WorkflowGraph.hash === PlanRevision.hash`；伪造 graph hash 时返回 `graph_inconsistent`，不提供 report evidence。定向 **5/5**、Desktop UI TypeScript、Prettier 和 `git diff --check` 通过，详见 [CP10-7/workflow-graph-hash.txt](CP10-7/workflow-graph-hash.txt)。该项只补强本地 provenance，不提升真实 F2、人工核图、第二 Harness 或完整退出 **0/9**。

2026-12-27 · 历史质量门禁：`npm run quality:check` **1,205/1,205**，ESLint、Prettier、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,466 文件）和 npm audit 0 vulnerabilities；Vite 主 chunk >500 kB 提示仍为既有问题。未读取或调用 `.env` 三模型。该结果仍是未冻结 macOS 开发工作树，不改变真实多运行时、Windows、正式签名/安装生命周期和完整退出 **0/9**；详见 [CP10-8/quality-current.txt](CP10-8/quality-current.txt)。

2026-12-27 · CP10-2 原生 compact 能力握手边界：`CodexAppServer.nativeCompact` 现在必须由成功的 `collaborationMode/list` 握手确认；模式错误或重复时 profile 不宣称 `compact`，`startCompact` 在 RPC 前返回 `capability_unavailable`。定向 **45/45**、Runner TypeScript 和 Prettier 通过，详见 [CP10-2/compact-capability.txt](CP10-2/compact-capability.txt)。该项只收紧本地 fail-closed 合同，不提升真实第二运行时、Windows、原生写入或完整退出 **0/9**。

2026-12-27 · 当前 `.env` 真实 Provider 分项复验：隔离 `paired-provider-smoke.ts --live` 成功，`api1 · gpt-6.3-astra`、`model1`、`model2` 各一次 HTTP 200，22 个事件、2 个步骤、2 个产物、4 个实现图动作，`nativeTurns=0`，Runner 正常关闭；详见 [CP10-3/paired-api.txt](CP10-3/paired-api.txt)。该批次不包含真实 Codex app-server、原生审批、第二真实工具 Harness、完整九格或双平台发行，因此完整退出仍为 **0/9**。

2026-12-26 · CP10-5 child lineage 缺失 root 回归：已登记 child 在父轮次切换后，首个 child turn 缺少 `rootTurnId` 仍按已登记父轮次记录；未登记 child 不因缺失 root 被推断挂接。Runner 定向 **6/6**，相关 lineage/context/retention/recovery/reporter/local-history 组合 **33/33**。该项保持旧 Codex 兼容语义，不新增协议字段，不提升真实上游时序、完整 F3、第二 Harness、Windows 或完整退出 **0/9**；详见 [CP10-5/child-lineage-missing-root.txt](CP10-5/child-lineage-missing-root.txt)。

2026-12-26 · 历史质量门禁批次：`npm run quality:check` **1,203/1,203**，ESLint、Prettier、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,465 文件）和 npm audit 0 vulnerabilities；Vite 主 chunk >500 kB 提示仍为既有问题，`git diff --check` 通过。未调用 `.env` 三模型。该结果不改变真实多运行时、Windows、正式签名/安装生命周期和完整退出 **0/9**。

2026-12-27 · CP10-7 导出回执状态：`ExportReceipt` 明确区分 `saved`、确定的 `failed` 和回包不确定的 `unknown`；定向 `diagram-export-receipt.test.ts` **2/2**，`desktop:smoke -- --diagram` 退出 0。unknown 仅显示状态提示，不推断文件是否落盘，也不显示失败 alert；该项不提升 Windows、人工核图或完整退出 **0/9**。

2026-12-27 · CP10-3 重复执行者协议边界：新增协议和 Runner WebSocket 回归，定向 **11/11**；相同 `executor` / `secondExecutor` 在 `isCoraxCommand` / `decodeCoraxRequestEnvelope` 阶段 fail closed 为 `invalid_command_envelope`，FakeCodex 的 thread/turn 启动数均为 0。该项只补强本地输入边界，不改变真实 18 场景、第二 Harness、真实 F2 或完整退出 **0/9**；未调用 `.env` 三模型。

2026-12-27 · CP10-7 实现报告来源完整性：Runner 在显式源码子集时写入 `source_partial`，混合非源码 artifact 时完整源码集合不误报 partial，Desktop 在无该 gap 时拒绝遗漏已确认源码回执；定向 Runner/Desktop **9/9**，两端类型检查和 `git diff --check` 通过，对应全仓质量门禁 **1,200/1,200**、敏感扫描 **1,461 文件**、npm audit 0 vulnerabilities。该项只推进本地 provenance 合同，不提升真实 F2、人工核图、第二 Harness 或完整退出 **0/9**。

2026-12-27 · CP10-1 历史列表存储失败边界：`session.list` 在 `listSessions()` 抛出异常时返回稳定 `history_unavailable`，定向 **6/6**，Runner TypeScript 通过。该项只补强本地 fail-closed 历史合同，不提升真实异常退出、外部 runtime、第二 Harness 或完整退出 **0/9**。

2026-12-27 · 本轮路径边界与本地回归：补充 0025/0024、SPEC、PHASE_PLAN、PLAN_1.0 和验收索引，明确普通 Corax resume 只依赖本地 History，原生 thread 恢复仅限主动导入或显式兼容入口；T3 仅为概念参考。将 workspace `.env` 权限收紧为仅所有者可读写。Provider、选模、续聊和 child lineage 定向测试共 **43/43** 通过，`git diff --check` 通过；未调用三模型。该项不改变完整退出仍为 **0/9**。

2026-12-27 · CP10-6/CP10-7 证据术语复核：工作流与总结验收文件统一说明 `local/real` 只代表本机 SQLite、Git、Node 测试或桌面进程真实执行，`synthetic/stub` 代表模型、原生 Agent、通知或执行活动替身；F2 隔离 Git 测试名称改为 `local Node test failure and fix`，定向 **2/2** 通过。该项只降低证据误读风险，不提升真实 F2、人工核图或第二 Harness 状态。

2026-12-27 · `--live` provider 探针安全边界：读取 workspace `.env` 前增加 group/other 权限拒绝，当前文件 `0600`；Runner 生产 Provider 仍不读取该文件。Runner TypeScript 检查通过，未调用模型；该项只保护受控探针凭据，不改变 CP10-3 真实执行或发行门禁。

2026-12-27 · Provider 配置边界复核：根目录 `.env` 的 `api1`、`model1`、`model2` 映射仅由显式 `scripts/paired-provider-smoke.ts --live` 探针读取；桌面 Runner 的 `Providers` 仍通过 `provider.manage`、项目 `settings.sqlite` 和系统凭据库工作。该复核没有新增模型请求，也没有把明文密钥接入生产路径。现有低频真实 provider 证据仍按 CP10-3 单独记录，不能视为桌面 Provider 已完成配置或第二真实 Harness 已验收。

2026-12-27 · CP10-4/CP10-8 本地合同补强：观测投影定向 19/19，验证普通 Agent 与 reporter 仅按更高 Corax seq 接受相同或更低累计量的新用量；包 preflight 4/4，manifest 额外资产 fail closed。两项只收紧本地合同，不改变真实上游 freshness、真实 F2/F3、第二 Harness、Windows 或 0/9 正式发行状态。

2026-12-27 · 历史质量门禁批次：`npm run quality:check` 1,201/1,201，ESLint、Prettier、Runner/Desktop UI TypeScript、Vite 构建、敏感扫描（1,461 文件）和 npm audit 0 vulnerabilities；`git diff --check` 通过。未调用 `.env` 三模型，Vite 主 chunk >500 kB 提示仍为既有问题。该结果不改变真实多运行时、Windows、正式签名/安装生命周期和完整退出 0/9。

2026-12-27 · CP10-8 macOS bundle 生命周期分项：`npm run tauri:build` 后在隔离临时
`Applications` 目录完成复制、三次包内 runtime 生命周期、包替换、回退、删除和 4310 端口清理；
开发包生命周期回执均 `launches=4 / projects=2 / policyRestored=true / crashReclaimed=true /
unknownRetained=2 / turns=0 / shutdown=true`，用户数据 sentinel 保留。两次为同一 0.9.0
开发包副本，不能替代版本安装器、Windows、正式签名/公证或卸载器，完整退出仍为 **0/9**。

2026-12-27 · CP10-1 工具活动与观测事件断线重放去重：`session-stream.test.ts` 新增工具活动开始/完成、`agent.observed` 相邻帧、持久页重放与 live 重复的合同回归，定向 **9/9** 通过。该证据只关闭桌面 SessionStream 的本机去重缺口，不提升真实工具执行、真实断线时序、异常退出同场、第二 Harness 或真实外部 runtime 增量导入；完整退出仍为 **0/9**。

2026-12-27 · CP10-1/CP10-2/CP10-8 本地合同补强：`history.import` 并发回归 5/5，
未登记远程 runtime/model 的 handoff 与 turn admission 回归 4/4，包 preflight 回归
4/4；完整 `npm run quality:check` 为 **1,196/1,196**，敏感扫描 1,453 个文件无发现，
npm audit 0 vulnerabilities。没有读取或调用 `.env` 三模型。生产行为没有扩大权限、
改变 `resume` 归属或引入新的协议字段；完整退出仍为 **0/9**。

随后脚本和决策文档加入后，完整质量门禁仍为 **1,196/1,196**；敏感扫描当前检查
1,456 个文件，无发现，npm audit 仍为 0 vulnerabilities。

同日一次低频真实 provider 复验再次在 `proposal` 阶段停止：两个目录请求和
`api1 · gpt-6.3-astra` 规划请求均为 200，`model1`/`model2` 未调用。它加强了真实
规划可达性的记录，但没有关闭 CP10-3 的固定提案、真实执行、原生审批或完整矩阵缺口。

随后在写入 [0127](../../decisions/0127-live-planner-risk-tolerance.md) 的风险边界后，
单独重跑一次真实 provider 探针成功：`api1 · gpt-6.3-astra`、`model1`、`model2` 各一次
HTTP 200，隔离 Runner/SQLite 完成 22 个事件、2 个步骤、2 个创建产物和 4 个实现图动作。
这是受限真实 HTTPS Provider 分项，未调用原生 Codex、未执行源码测试，不能替代真实 F2、
第二 Harness 或九格策略矩阵；完整退出仍为 **0/9**。

本轮新增证据关闭同一 Runner 进程内的并发导入、未登记模型 fail-closed 和包清单边界
合同。它们不能替代真实外部 runtime 增量导入、第二真实 Harness、真实 F2/F3、Windows、
冻结候选、正式签名/公证或安装升级回退卸载门禁。

## 历史分项记录 · 0126

2026-12-27 · CP10-0 只读备份边界再补强：新增 receipt 硬链接拒绝回归，并将缺失 receipt 锁定为 `backup_not_found`；备份/迁移专项 20/20，完整 `quality:check` 为 1,194/1,194，敏感扫描 1,453 个文件无发现，npm audit 0 vulnerabilities。生产实现仍未改变，完整退出保持 0/9。

2026-12-27 · CP10-3/CP10-7 选模、编排和三种报告策略组合回归：新增 `local-selected-matrix-report.test.ts`，与九格本机矩阵、报告策略回放联合 24/24，覆盖 `manual/workflow/changes`；同一 session 的显式模型选择、批准 hash、七条运行事实、workflow graph、实现报告和冷回放保持一致。完整 `quality:check` 为 1,193/1,193，未读取或调用 `.env` 三模型。该证据只补联合状态合同，不提升真实 18 场景、第二 Harness、人工核图或 0/9 发行退出。

2026-12-27 · CP10-8 包级资产 preflight：新增发布包 `asset-manifest.json`，macOS 放在 `Contents/Resources`、Windows portable 放在包根；manifest 覆盖入口/runtime 资产，主 Mach-O 记录 pre-sign 摘要，签名后由 codesign 负责完整性。真实 `tauri:build` 与 `codesign --verify --deep --strict` 通过，定向 4/4，全仓质量门禁 1,190/1,190。仍未完成 Windows 实机、冻结候选、正式签名/公证和安装生命周期。

2026-12-27 · CP10-0/CP10-8 只读备份错误边界补强：`verifyBackup` 对损坏 SQLite 映射稳定 `backup_integrity_failed`，并拒绝 workspace 错配、备份及 receipt 的符号链接/硬链接；定向备份/迁移回归 19/19，全仓 `quality:check` 1,186/1,186 通过。仍不写 receipt、不复制或覆盖历史、不提供 restore 或公开 RPC；完整退出保持 0/9。

2026-12-27 · CP10-0 备份验证：persistence 层新增只读 `SqliteStore.verifyBackup(name)`，复用 receipt、摘要、SQLite 完整性、schema migration 链和 event 边界校验；16/16 通过。该方法不写 receipt、不复制或覆盖历史、不挂载 WAL，也不提供公开 restore RPC；正式安装包、Windows 和外部资产门禁仍待验。

2026-12-27 · CP10-0 迁移回执边界：完成迁移 receipt 现在 fail closed 校验 64 位小写 SHA-256 格式；专项 `workspace-history-migration.test.ts` 6/6 通过。该摘要是完成回执的身份格式校验，不是对迁移后持续变化数据库的篡改检测；真实安装器、Keychain、外部资产与 Windows 仍待验。

2026-12-27 · CP10-4 修正停机验收边界：`cold-handoff.test.ts` 现在调用真正的 Runner shutdown drain，而不是只关闭 WebSocket。首包回执持久化、第二包 pending 时，Runner close 确实 Abort provider；冷重开只回放 `turn.started/item.completed/turn.failed`，没有完整回答或重试，并确认持久化状态失败、同组下一轮可重新授权且不受旧 slot 阻塞。定向 17/17、全仓 `quality:check` 1,179/1,179 通过。该本机合同不提升真实第二运行时或发行阶段；完整退出仍 0/9。

2026-12-27 · CP10-4/CP10-5 回归后的完整 `quality:check` 通过：全仓 1,178/1,178，类型检查、构建、敏感扫描（1,443 文件）和依赖审计均通过；本轮未调用 `.env` 三模型。质量门禁不改变完整退出仍为 0/9，Windows、第二真实 Harness、冻结候选和正式发行链仍缺。

2026-12-27 · 新增切模回归后的 `npm run quality:check` 通过：全仓 1,176/1,176，Runner/Desktop UI 类型、构建、敏感扫描（1,441 文件）和依赖审计均通过；本轮未调用 `.env` 三模型。质量门禁不改变完整退出仍为 0/9，Windows、第二真实 Harness、冻结候选和正式发行链仍缺。

2026-12-27 · CP10-4 停机首包回放：新增 `cold-handoff.test.ts` 场景，第二包 pending 时通过 Runner 关闭路径取消 provider 请求，冷重开只保留 `turn.started/item.completed/turn.failed`，无完整观测、回答、重试或重复请求；17/17 通过。该证据只覆盖本地 Abort/SQLite 合同。

2026-12-27 · CP10-5 terminal-first child：`agent-projection.ts` 不再丢弃首个终态 child observation；新增侧栏回归保留失败 child 的 `end`、状态和父子树位置，定向 26/26 通过。该修复不改变真实嵌套、跨运行时和 Windows 未验收状态。

2026-12-27 · CP10-2 本地切模续聊回归：新增 `local-selection-admission.test.ts` 组合断言，同一 Corax session 在 `default → chosen` 切换后保持 session/thread 与临时载体，selection 按发送顺序转发，原生历史 list/read/resume 和 workspace 匹配查询均为 0；定向 4/4 通过。该证据是 fixture 回归，不替代真实 Codex 换模或第二真实运行时验收。

2026-12-27 · CP10-3 本机显式选模九格复验：`node --disable-warning=ExperimentalWarning --import tsx --test apps/runner/test/local-selected-matrix.test.ts` 通过 9/9。它验证手动/建议/自动 × 仅编排/自主决定/优先自行实现的本机受控路由、审批边界、执行身份、文件回执和逐事件回放；原生端与审阅客户端为合成替身，没有调用 `.env` 模型，因此不提升真实 18 场景、第二运行时或 0/9 阶段退出状态。

2026-12-26 · 桌面 smoke watchdog 收紧：超时强杀前只按本次 manifest 已核验的 Runner/Codex 进程组 identity 终止，无法核验时保留 PARTIAL 失败现场；定向 F1/生命周期 34/34、完整质量门禁 1,175/1,175 通过。该修复改善清理边界，不增加真实平台或发行覆盖。

2026-12-26 · 低频真实 API 规划复验：`api1 · gpt-6.3-astra` 目录和规划请求均为 HTTP 200；模型补充风险导致固定提案等值检查停止，未调用两个执行模型，仍不计 CP10-3 真实执行或策略矩阵通过。详见 [CP10-3/paired-api.txt](CP10-3/paired-api.txt)。

2026-12-26 · 最终开发门禁复验：`quality:check` 1,175/1,175、`rust:check`、`codex:smoke`、`desktop:runtime -- --lifecycle`、`tauri:build`、adhoc 签名完整性和包内 `.env*` 为 0 均通过；未调用本轮 `.env` 三模型。`a505f55` 加未冻结工作树，开发版本 0.9.0。按[开发计划](../../PLAN_1.0.md)、[原生工作台决策](../../decisions/0024-native-agent-workbench.md)、[模型和本地恢复决策](../../decisions/0027-corax-conversation-and-model-selection.md)及[验收矩阵](README.md#逐项验收矩阵)核对。

同日新增 [CP10-1 受控外部增量导入](CP10-1/external-incremental-import.txt) 6/6，复验 `verify-upgrade.mjs`，并复验 [CP10-3 受控双执行者冷审](CP10-3/paired-api.txt)：固定旧源码的升级/回退、合成设置、持久化审阅和双执行者回放均通过。上述结果都没有改变真实外部 runtime、真实安装包或 Windows 的未验收状态。

## 近期场景记录

2026-12-27 · [0120 真实同组停止、切项目和 Runner 崩溃恢复](CP10-1/local-stop-project-crash.txt)：两个同名项目、五个进程、六轮 Codex，未访问原生历史。正文区分已停止、生成失败和重启前未确认完成。[0121 第 145 条恢复与模型下架](CP10-1/oldest-model-recovery.txt)双语受控窗口通过。见[开发门禁](CP10-8/quality-current.txt)。
2026-12-27 · [0122 桌面同组停止、切项目与完全退出后换模](CP10-1/desktop-f1-restart.txt)：真实批次已通过一次；合成复跑严格校验和失败清理，未重发真实模型。
2026-12-27 · [0123 中断事实与历史裁剪](CP10-1/history-truncation.txt)：完整公开回复不因单纯停止/失败误标截断，超长和未确认反例保留。

2026-12-27 · [0119 独立只读执行者追加指令](CP10-5/worker-steering.txt)：真实 Codex 一次目标轮次受理，45 条事件回放一致。受控窗口追加、重连、定向重试和兄弟隔离通过；等待回执时仍能停止。当前前台计时因焦点丢失受阻。[开发门禁](CP10-8/quality-current.txt)与正式发行分开。

2026-12-27 · [0118 支付并发与测试顺序](CP10-7/payment-race-and-test-order.txt)：同组七次桌面启动，固定样例每版 7 项，复现 V1 并发记账和通知两次、V2 各一次；8 份图导出、原库和隔离备份重开通过。实现图提示测试结束后记录的变更。模型为替身，独立测试不计作图覆盖。见[开发门禁](CP10-8/quality-current.txt)。

2026-12-27 · [0117 只读交接的首份回执](CP10-4/handoff-first-receipt.txt)：第二次响应返回前已有首包模型和用量；停止、失败、重开仍可查，完整成功时两份各显示一次。专项 43/43、两个 macOS 受控窗口及[开发门禁](CP10-8/quality-current.txt)通过。接口为替身，未替代真实跨运行时验收。

2026-12-27 · [0116 按本地提问查找旧组](CP10-1/message-search.txt)：侧栏可主动查找当前项目中自己问过的话，结果不受已加载列表限制。145 组隔离库、双语三宽受控窗口、两项目三代 Runner 分别通过。v1 新增只读 `session.search`，SQLite v3 不变。见[开发门禁](CP10-8/quality-current.txt)。

2026-12-27 · [0115 重试后换模、修订和恢复](CP10-7/paired-retry-recovery.txt)：同一项目与对话七次启动，guard 在写入意图前定向重试，notify 仅执行一次。两次重连，交接引用第 2 次尝试，原库、备份和恢复库 42 条事件一致。离线替身，未新增真实模型请求。见[当前差距](implementation-status.md)和[开发门禁](CP10-8/quality-current.txt)。

[0114 最近五条](CP10-1/recent-five.txt)和[开发门禁](CP10-8/quality-current.txt)已复验。 [0113 实例回放](CP10-4/paired-history-replay.txt)用 0112 停机库核对三份真实用量、三种错配及两份文件回执；同组跨运行切换另用合成数据验证。0112 的真实请求由隔离脚本驱动，测试客户端以 `local_user` 提交审批。

## 分阶段进度

2026-12-28 · [0135 F1 工具断线组合](CP10-1/desktop-f1-tool-reconnect.txt)的离线桌面场景退出 0，
核对五轮 `3/1/0/1`、同组工具完成回放、请求幂等和活动投影去重。真实场景首轮已完成但因纯空白
助手消息项触发窗口数量假设，在 `timeout_reply` 退出，未进入后续轮次，不能记为真实整场通过。
本轮定向工具测试 6/6，`npm run quality:check` **1,289/1,289**，`rust:check` 通过。
完整阶段仍 **0/9**。

2026-12-28 · [CP10-5 session.status 异常状态矩阵](CP10-5/session-status-reconciliation-matrix.txt)
将 `interrupted`、`failed`、`closed` 三种异常终态纳入同一待核对实例投影合同，定向
`agent-projection.test.ts` **18/18**，矩阵场景 **3/3**。随后全仓 `quality:check`
**1,291/1,291**，敏感扫描 1,582 个文件无发现，`npm audit` 0 漏洞，`rust:check` 和
`git diff --check` 通过。该证据只关闭 Desktop UI 离线状态合同，不能替代真实异构实例、原生
嵌套、重启或 CP10-5 整阶段，完整阶段仍 **0/9**。

括号内是必跑项总数。每行列出已有证据与仍缺的条件，不将分项成功记为整阶段通过。

| 阶段（检查数）             | 已有实现及可复核结果                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 未完成项与性质                                                                                                                                                                                                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CP10-0 协议与迁移（3）     | 版本拒绝、旧库往返、故障及隔离重开已有证据；只读备份验证专项 20/20，覆盖 receipt、摘要、SQLite 完整性、schema 链、事件边界、备份和 receipt 链接资产拒绝，以及缺失 receipt 的稳定错误码。[工作区迁移回执恢复](CP10-0/workspace-migration-receipt.txt) 11/11 为此前批次；[本轮迁移链接资产专项](CP10-0/workspace-migration-linked-assets.txt) 14/14，迁移/备份/Runner owner 组合 22/22，覆盖已完成回执及无旧源目标的符号链接和硬链接拒绝。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | **实测/发行缺口：** 原版安装包升级回退、外部资产与凭据归属、Windows 同版本对照。当前迁移代码和本机副本结果不足以替代真实安装器与另一平台验收。                                                                                                                                                                               |
| CP10-1 本地对话（6）       | 四进程真实 Codex A → B → A 同组带回两个标记，原生 list/read/resume 均为零；按 workspace 收起最多 5 条，展开可定位旧组；受控窗口中双语三宽打开第 145 条，另场跨项目按原提问检索并打开第六条换模续聊。0120 用真实 Codex 同场完成主动停止、跨项目隔离、运行中 Runner 崩溃和不重述召回。0121 在同一受控窗口找回第 145 条、核对下架提示、手选可用模型发送并切组重开。0122 又在真实桌面完成 A/B/A、完全退出、重开换模和原组召回。0123 修正了完整中断回复的历史截断误报；受控外部增量导入现在覆盖重复导入幂等、导入后 `resume` 续聊和 Runner 重开后的同组续聊，定向 31/31。[0130](CP10-1/local-carrier-tool.txt) 经两次重开验证 10 类异常与明确拒绝手动重试，真实只读工具 44 条停机事件复算通过。[0131](CP10-1/desktop-runner-reconnect.txt) 在同窗两次故障后恢复原组和草稿，缺组拒绝改开其他组；原生端为离线替身。[0132](CP10-1/desktop-native-reconnect.txt) 又在真实 Codex 同窗完成两次异常退出、残片保序、换模召回和第三代零派发；[0133](CP10-1/local-tool-reconnect-live.txt) 补充真实只读工具断线后重连补放及幂等回执。[0141/0143 受控原生发送重放](CP10-1/native-write-repeat-send-local.txt)覆盖相同请求在审批待处理时只启动一次原生轮次、只答复一次，并在审批接受后的受控 fixture 中核对 sentinel 文件和副作用日志均只写入一次；该 fixture 自身不证明真实原生文件副作用、跨进程重启或 Windows 工具链的幂等性。另见[0134 真实单文件回执补查](CP10-1/native-write-receipt-live.txt)，本批同进程重建 Runner/store 与原生子进程，一轮、六次补查通过。[0144 客户端不完整回放](CP10-1/replay-incomplete-client.txt)又验证了初始回放缺口时的断开和迟到事件丢弃。[当前桌面 F1 synthetic 复验](CP10-1/desktop-f1-synthetic-current.txt)在空白助手前导修复后覆盖五轮、工具断线后台完成和重连回放并退出 0。一次真实五轮窗口批次仍因关闭审计边界失败，未计为真实 F1 通过。 | 固定检查点修正版的真实整命令、完整 F1 故障矩阵与任意真实写入崩溃窗口仍需实测。[0134](CP10-1/native-write-receipt-live.txt)已补齐单文件写入后六次补查及 Runner 实例重开分项。外部原生增量导入与桌面互通保持可选兼容观察，不作为本地 resume 必需门禁。                                                                         |
| CP10-2 模型与主 Agent（4） | 发送旁统一模型目录按连接和模型派发；真实同 Codex 换模与原生审批各有单项证据；0132 在同一异常重连窗口中以 gpt-6.2-astra → gpt-6.3-astra 续聊并核对了两个临时载体。composer 查询现在按 Runner 实例、workspace 和 refresh generation 丢弃迟到响应，定向 20/20；Provider 分块响应边界定向 20/20，覆盖合法 JSON 1 MiB 上限、跨块 UTF-8 和 reader 清理；第二运行时的只读工具交接已接线；[0140](CP10-2/provider-tool-live.txt) 用真实 API B 完成一次两包工具交接、两份回执和 16 条事件回放，A 及回程为原生替身。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **真实运行时缺口：** 需专用账户验证第二运行时往返、拒绝、停止和重开；纯文本 API、同 Codex 换模和替身不计。**产品能力边界：** 原生 Review 仍明确拒绝，Skills/MCP 及原生子任务能力未验齐，不能宣称全量原生支持。                                                                                                               |
| CP10-3 策略与执行（5）     | 手动/建议/自动 × 三种编排后主 Agent 策略有本机矩阵证据；新增 `manual/workflow/changes` 三种报告策略组合回归 24/24，串起显式模型选择、审阅批准、执行事实、workflow graph、实现报告和冷回放。真实 API 已有旧批次手动/仅编排规划、冷审和两次独占新建；0112 的 `api1 · gpt-6.3-astra` 规划响应返回 HTTP 200，新增三条风险后未通过固定结构复核；随后同组冷续办未重发规划，按保存 hash 由测试客户端以 `local_user` 提交审批，`model1` 与 `model2` 各完成一次固定单文件创建。0115 在同一组核对创建前定向重试、兄弟隔离、两次重连及后续换模。另有[三模型独立实测](CP10-3/paired-api.txt)：最新低频批次两次目录 GET 与规划/两次实现 POST 均为 200，22 个事件、两份产物、四个节点，无重试；`suggest/adaptive` 与 `auto/selfFirst` 分别有一次 68、55 事件回放一致的受审新建独立单格实测，详见 `create-matrix.txt`。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | **实现与实测缺口：** 新组合回归只用合成 Codex/隔离 Runner，不计真实执行。真实冷续办是受限双 API 分项；最新单格成功不能与不同批次拼成受审新建九格，普通与编排共 18 场景仍需按适用口径逐格取证。当前样本不调用工具、不运行源码测试，也不证明第二种真实工具 Harness。自动调度仍不授权写入，受审候选仍不代表可任意修改已有文件。 |
| CP10-4 上下文（3）         | 当前工作树前台合成流 [400/400](CP10-4/foreground-current.txt)，四组 P95 为 42.867、41.861、42.743、42.180 ms；来源状态双语窗口覆盖 missing、unavailable、omitted、included、empty，并检查省略提示与脱敏/截断提示；同一实例的高用量提醒、压缩和 session interrupted 组合窗口现已核对 unknown、无百分比/提醒并保留压缩时间；真实 Codex 窗口有输入、窗口与累计读数，API 首包和中断结果可回看。项目来源与撤销已有 [18/18 本地隔离证据](CP10-4/local-sources.txt)；[本轮 F1 来源组合](CP10-4/f1-workspace-sources.txt)又在 `native`、`corax` 续聊合同中组合验证同名文件、规则、Memory、Skill/MCP、工具回执、交接、记忆撤销与冷重开。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **实测缺口：** 合成流不能证明不同真实运行时延迟；完整 F3 和跨运行时压缩/断线场景仍未验证。项目来源及撤销已有本地合同证据，但尚未纳入完整 F3 同场贯穿。                                                                                                                                                                       |
| CP10-5 运行侧栏（3）       | 真实 Codex 窗口及 0110、0115 离线 API 窗口核对了独立实例、callId、单目标重试、兄弟不重跑和回放。Desktop 现将所有未结束实例投影到 workspace 左侧“运行中的 Agent”区块，保留 unknown 断线实例，显示角色/步骤/模型/实时状态，点击定位到匹配首次事件号的实例，补放或断线显示未知。已核对[同名双执行者定位与两批真实记录回放](CP10-5/sidebar-instance-focus.txt)。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | **实现边界：** 0119 已实测独立只读 Codex 执行者定向追加，其他角色和写入步骤未开放。此前曾因失焦受阻，0135 当前工作树的合成观测已 400/400 通过。**实测缺口：** 真实不同运行时同场、原生嵌套、能力不同的实例与重启尚未完整覆盖。                                                                                               |
| CP10-6 工作流（3）         | 计划节点、重试中断恢复和实机终图已有分项证据，真实 API 产物可与批准摘要对照，0115 的 16 条运行事实可还原终图和两份文件的真实创建尝试。恢复拒绝投影分项覆盖五类 unavailable 事件经 reducer、修订证据和共享状态组件检查（定向测试 3/3）。本轮新增[同场多修订恢复](CP10-6/same-scene-recovery.txt)，在一个受控场景中核对多 revision、依赖、失败、跳过、Runner 重开、桌面投影和两次备份恢复，Desktop 4/4，Runner 5/5。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **实测缺口：** 本机同场恢复合同已经补齐，但仍缺真实 F2 场景中的修订分工、依赖、失败/跳过、重连、备份还原和人工核对，真实多运行时与多版本图引用仍待验。                                                                                                                                                                       |
| CP10-7 总结与实现图（5）   | 受控 F2 窗口做过两版图、反馈、导出和隔离重开；报告可定位历史轮次和测试原命令；固定 V2 通知失败夹具可将本机 Node 失败分支回执关联到实现报告，异常边和源码节点可定位；另验证导出失败后的隔离恢复两次与四种格式重试，文件、`user_data` 回执、摘要、脱敏和事件不变，Runner 专项 **29/29**；手动源码分析有界；选模/编排/`changes` 联合回归确认 workflow report 绑定执行 run 且冷回放幂等；导出回执回归 2/2，丢失回包保持 `unknown`；Mermaid 成功、失败与丢失回包窗口见 [07-A/E](CP10-7/diagram-mermaid-window.txt)。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **实测缺口：** 新增证据仍是固定源码夹具、合成 Codex/隔离 Runner；真实原生报告窗口曾超时；独立人工核图、真实报告策略全矩阵、双端图表离线导出待验。模型报告或工作流完成不能代替源码图人工核验。                                                                                                                                |
| CP10-8 发行（4）           | 当前完整[开发门禁](CP10-8/quality-current.txt)为 **1,294/1,294**，门禁内敏感扫描 1,590 个文件无发现，`npm audit` 0 漏洞。Rust 检查和 `git diff --check` 通过，本批未修改 Rust 源码。最新清单消费专项 **19/19**，并通过目录别名完成现有开发包四次零业务轮生命周期。另有本轮[macOS 包内 Runner 变更复验](CP10-8/runner-build-current.txt)重建 130.10 MiB ad-hoc arm64 开发包，11 项资产 preflight、codesign 校验和四次零业务轮生命周期通过，并确认用户数据保留。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | **发行缺口：** 没有冻结候选，缺 Windows、专用账户、正式签名与公证、真实版本安装器升级/回退，以及同一候选的双端安装/恢复/卸载和资产保留验收。                                                                                                                                                                                 |

本轮 CP10-0 安装包输入盘点见[检查记录](CP10-0/install-input-inventory.txt)：当前 checkout 未找到历史安装包或版本 tag，只有开发构建 `.app`。真实安装器升级与回退因此保持未验，不能由固定源码夹具代替。

**实现边界。** [Codex 能力表](../../../apps/runner/src/codex/profile.ts)尚未开放 Review，追加指令仅支持受限的独立只读尝试；[编排写入](../../../apps/runner/src/workspace/approved-files.ts)使用独占新建，已有文件沿用原生权限和审批。[API 只读交接](../../../apps/runner/src/providers/handoff-tool.ts)已有一次真实 API 工具分项，仍需专用账户验证真实 Codex 与第二工具运行时完整往返、停止/拒绝和重开。支持范围、真实测试缺口、平台发行条件分别记录，不能互相替代。

**CP10-0 外部条件。** 当前本地没有版本标签；仓库 [旧版回退验证](../../../scripts/verify-upgrade.mjs) 使用固定 0.9 源码和替身。范围内未找到可直接复验的旧版签名安装器，不将源码级回退当作安装包实测。

**离 1.0 还差什么。** 发送旁选模、同组换模、项目最近五条和本地检索已能在 macOS 开发版试用。接下来最有价值的是把分散通过的能力放进同一场真实任务。按本轮复核，四组证据尚不能相互替代：

- F1：真实 Runner 的停止、切项目、异常退出与重开召回已通过，另有受控目录的第 145 条下架重选。0122 已覆盖真实桌面正常停止、退出重开与换模，0131 已补离线同窗故障恢复，0132 已补真实同窗异常退出、残片恢复和同组换模，0133 已补真实 Codex 只读工具断线后重连补放与幂等回执；还需在同一桌面任务中贯穿补充约束、展开旧组、工具断线重连和恢复。真实外部客户端的增量导入与桌面互通继续作为可选兼容观察。本地 Runner 的导入后同组续聊合同已由 31/31 定向回归覆盖。
- 02–05：第二种真实工具运行时需登记专用账户；验证往返、拒绝、停止、压缩和恢复，按九种策略核对 18 个普通/编排场景。在前台保持可见且获焦点重测时延，另做真实异构并发、原生嵌套和定向干预。
- F2 和五步贯穿：同一真实项目、同一 Corax 对话和同一候选中完成两版支付修订、执行失败与重试、测试和文件证据、人工核图、导出及备份重开。
- 00 / 08：原版安装包、Windows 环境和正式签名公证链；在同一冻结候选上验证升级、回退、卸载和外部资产保留。

**下一步。** 按 CP 顺序先补原版安装包升级回退和桌面 F1 组合，准备第二运行时专用账户；再按适用策略验证 9 组普通/编排共 18 场景，核对异构实例和原生子任务。把本次已串通的干预、换模、两版图和备份放入完整 F2，同组覆盖原生 Plan、工具、测试、依赖、人工核图及导出。最后在同一冻结候选验证 macOS 和 Windows 的签名与安装生命周期。

**0109 同组修订和恢复。** [七次独立桌面启动](CP10-7/paired-recovery.txt)把双执行者、编排 V1、换模追问、原生单次审批、V2 反馈和隔离恢复放在同一组。原 28 条逐行保留，修订后原库、备份和恢复库各 38 条，回看没有新增事件或模型调用。版本菜单和比较区区分两版来源；旧源码过期时只能比较持久节点。使用离线替身和固定修订，不能代替真实原生改码。

**0110 同组 API 执行者干预。** [定向重试与断线回放](CP10-3/paired-intervention.txt)在一个 Corax 组、同一批准修订中核对两个不同连接的只读 API 执行者。guard 仅在用户点击后重试一次，notify 不重复；三份 callId、12 条运行事实和两次断线回放进入 completed WorkflowGraph。该结果关闭的是受控 API 子项，不能替代真实写入九格、完整 F3、同组 F2 贯穿或发行门禁。

**0111 开发门禁和包生命周期。** [质量与包记录](CP10-8/quality-current.txt)最终 1,147/1,147，`rust:check`、adhoc 签名验证、打包和两项目四次启动通过；首次质量门禁失败的未使用导入已修正，最终结果单独重跑。测试包哈希已归档。这确认当前 macOS 开发工作树的可构建性，不增加真实 Agent 或发行覆盖。

**0112 真实 API 规划与同组冷续办。** [独立探针结果](CP10-3/paired-api.txt)使用 `.env` 中登记的连接发起一次 `api1 · gpt-6.3-astra` 规划请求，响应 200。持久提案与固定输入递归比较仅发现额外三条风险，严格断言因此停止，未自动审批或派发。随后在原 workspace/session/hash 上不重新调用规划模型，由测试客户端以 `local_user` 提交审批，两个 API 执行模型各收到一次请求并创建固定单行文件，图和 12 条运行事实完成，进程退出、端口关闭、原项目历史保留。这个结果证明了真实规划可达、原组冷审和受限双执行可用；它不计作精确提案匹配、真实写入九格、完整 F2/F3 或第二真实工具 Harness 通过。本批没有重发规划请求。

## 五步走查现状

以下分项来自不同批次；仍需在[同一真实项目与对话](README.md#必跑的端到端走查)中核对。

| 步骤       | 0115 / 0118 同组离线走查已核对                                                                                                                                                                                                                              | 同一场景仍缺                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 对话     | 发送旁选模、换模确认、原组重开、从本地历史继续。0120 另场真实 Runner 停止和重启后追问，0121 另场受控第 145 条重选。 [0133](CP10-1/desktop-f1-history-overflow.txt)合成窗口已同场完成停止、追加约束、A/B/A、冷开选回第六条与换模；真实窗口和调用观察器通过。 | 固定关闭检查点修正版的真实整命令尚待重验。首次真实最终审计失败，保留库只读诊断不能替代独立原摘要；后续原生文件工作与完整五步同场仍未验收。 |
| 2 原生工作 | 仅请求修改一个文件，实际窗口审批一次，未重新编排。                                                                                                                                                                                                          | 原生 Plan 只读进入及退出、真实工具修改说明与运行测试。                                                                                     |
| 3 委派     | 两个同名不同连接的实例并行，guard 重试一次，notify 未重做；两次重连补齐记录，文件与用量归属正确。                                                                                                                                                           | 在完整 F2 中审阅依赖分工，使用真实执行者同场复验干预和重连。                                                                               |
| 4 核图     | 从 V1 指出遗漏，交接带第 2 次创建尝试和重试数；换模后修订 V2，核对静态差异及意见；两版独立并发对照和 8 份脱敏导出通过。固定 V2 通知失败已另做本机 Node 运行，并绑定到失败分支报告和流程文本导出。                                                           | 同一真实项目中的入口、存储和通知；真实原生测试回执、人工核图，以及完整窗口中的通知失败呈现仍未同场验收。                                   |
| 5 恢复     | 42 条事件、5 条轮次回执一致，保留原组、三次调用、两版图和意见。隔离配置，无重发。                                                                                                                                                                           | 在完整真实流程和双平台冻结候选上复验。                                                                                                     |

**0108 历史批次。** [五次独立桌面启动](CP10-7/paired-followup.txt)在同一项目和原对话中完成选模、冷审、双 API 并行、查看两种图、指出遗漏、切换原生模型并确认交接、再次重开核对。原 22 条记录不变，新增意见与追问后共 28 条。两端使用离线替身；此次只追问风险，未执行第二版修改。后续 V2 与备份恢复见 0109。

**0107 验收进展。** [两份原生历史只读核对与四次离线桌面启动](CP10-7/native-test-trace.txt)已验证：同名测试的不同回执不会混用；即使测试 3/3 通过，本轮也可能中断。真实超时样本最后等的是 Diff 开始，未进入绘图。本次未重发请求，原失败仍保留。现有证据支持在 macOS 开发环境分项试用，尚不能验收完整 1.0。

**0105–0106 桌面验证。** 独立受管项目从输入框选择两个同名不同连接的执行者，退出后在原组审阅，并行期间切换实例，成功后核对各自服务响应，再次启动仍可回看同一工作流与两种实现图。桌面测试使用离线替身，无真实模型请求。

**0104 真实 API 分项。** 在空项目的一组 Corax 历史里，编排结果首次因风险和验收文案与夹具不同而停在审批前。重启后按原摘要审阅，两个 API 分别创建一个指定函数，工作流和实现图均可从持久化事件复核。已验证的是固定内容按连接分发、授权落盘与追溯；未验证模型自主拆解复杂业务、任意修改、执行源码或三模型在同一桌面窗口中的交互。两个 HTTPS 服务不能折算为两个已验收的工具运行时。

**按用户路径核对（0117）**

- 发送旁的[模型选择](../../../apps/desktop-ui/src/components/ComposerModel.tsx)和[主 Agent 参与策略](../../../apps/runner/src/orchestration/planner.ts)已有实现。[四进程真实换模](CP10-1/local-model-roundtrip.txt)证明本地续聊；[第六条与按原提问查找](CP10-1/message-search.txt)有受控桌面证据。这两项可在开发包中试用。
- [真实原生 F2 文件审批与测试](CP10-2/native-payment-window.txt)有单项通过，不能用较早的合成审批卡覆盖该结果。[受审新建矩阵](CP10-3/03-macos.md)早期 8 次成功仅覆盖 6 种组合，另 6 次失败；2026-12-27 又有 `suggest/adaptive` 和 `auto/selfFirst` 两个独立单格成功，分别完成三轮、68 与 55 条事件回放。跨批次按组合名去重已有八种成功记录，仍缺 `suggest/selfFirst` 的成功实测，且需同一候选重验完整九格。后续受控 9/9 与真实服务分开。尚需以同一候选补验 9 组策略的普通 / 编排 18 个场景，不能将成功次数当覆盖组合数。
- [真实同模型两实例](CP10-5/05-macos.md)验证了定向干预；[两版图和恢复](CP10-7/paired-retry-recovery.txt)是受控模型。当前最能缩小差距的工作是让同一个真实支付项目贯穿上述步骤，并在第二运行时上核对交接，而非重复调用文本模型。

**0117 当时的建议优先级（当前顺序见上方「下一步」）**

1. 优先补齐[同组支付回调走查](README.md#必跑的端到端走查)：选模 → 停止和冷续 → 原生操作与测试 → 两实例委派、干预及重连 → 对比 V1/V2、反馈、备份恢复。先定位已有超时和连接失败的原因，按独立批次取证；不能用不同项目的局部成功拼成贯穿通过。
2. 按 0026 取得第二真实工具运行时和专用账户的同组往返证据；补不同能力的实例与真实写入策略矩阵。按 1.0 能力表验证明确降级，不擅自放开 Review、追加、任意目录写入或全仓分析。
3. 完成人工核图和跨平台桌面走查，再在同一冻结候选上执行[发行判定](README.md#发布判定)。原生客户端能否列出历史只作兼容观察，不能把普通恢复切回原生线程。
