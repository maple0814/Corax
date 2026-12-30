# 0162 · F3 运行与恢复复验

2026-12-29 UTC · macOS arm64，Node 24.14.1，Corax 0.9.0，基线 5bd545d 加当前未冻结工作树。依据 [0162](../../../decisions/0162-f3-runtime-acceptance.md) 和 [0025](../../../decisions/0025-workbench-boundaries.md)。**分项 pass，完整 F3 保持开放。** 本次未修改生产权限或原生配置。

## 前台窗口与执行实例（受控输入）

依次执行 `npm run desktop:smoke -- --intervention`、`--delegation-fixture`、`--observation`。使用真实 Tauri WebView、Runner、SQLite、WS，原生端是 stdio 夹具。各次退出 0，进程组消失、4173/4310 关闭、Runner 实例删除，保留登记的隔离历史。沿用桌面调试夹具目录，不用于证明正常桌面的数据路径。

| 组 | 样本 | P50 ms | P95 ms | 最大 ms |
| --- | ---: | ---: | ---: | ---: |
| 主线程 | 100 | 35.564 | 42.993 | 50.633 |
| alpha | 100 | 35.812 | 42.962 | 49.078 |
| beta | 100 | 35.229 | 42.174 | 42.726 |
| 50 次开始和 50 次完成 | 100 | 37.015 | 48.081 | 75.874 |

04-A、05-A 计时子项：400/400，四组 P95 均 ≤ 1000 ms。保留前台焦点、双帧、可见命中、末值和样本数检查。落库 418 条，其中 child 106、usage 301、compacted 4；额外事件不计入延迟样本。不是对线上模型出字速度的测量。

05-B/C：只在批准同一修订后派发，同模型两执行者，guard 停止后重试一次，notify 不重试。两组均为 1 组、1 主轮、1 持久主绑定、12 条事实、3 个不同执行线程、2 个图节点；业务 RPC 均为 5 thread/start、5 turn/start、1 interrupt、4 unsubscribe。干预组另有 1 steer，仅目标有 pending → accepted，断线两次（第二次隐藏部分事件再补放），无自动重派，24 条事件。委派组 26 条事件，主轮 1、notify 2、guard 第二次 1 个用量样本，guard 第一次不借用读数。退出后只读核对修订、批准、尝试、终态和图。

失败与修正：timeout_turn_0、timeout_select_1、timeout_chosen 分别修复主载体合同、来源行与身份行混淆、模型图标和标签混淆。timeout_plan_1_0 / invalid_result 经命令级诊断确定为 reporter_unavailable；全局 reporter 不属于模拟目录。初次隔离后误调用了仅历史夹具实现的 verify，退出失败；独立设置库也不符合空项目资产白名单。最终改用只读内存设置并按夹具类型校验，SQLite 审计由临时绑定修正为唯一持久主绑定。业务失败不再统一误报为清理失败。未忽略任何退出错误。

## 真实跨运行时（Runner，非桌面窗口）

`node --import tsx scripts/provider-tool-smoke.ts --f3` 离线先验：18 条事件，远程 HTTP 0，模拟原生 2 轮。`node --import tsx scripts/provider-tool-smoke.ts --f3 --live` 单次实测：本机 Codex 0.177.4 → api1/model1 Chat Completions → Codex；用户根隔离空工作区、临时凭据、随机回环端口。无业务文件。只允许预设公开标记及固定问答通过交接。首次只读原生回答后，错误摘要和缺少工具授权均 binding_changed 且零 POST；明确批准工具摘要后执行 corax.read_handoff.v1 一次，收到 2 个模型回执，重复 messageId 不再请求。目录 GET 1 次、POST 2 次均 HTTP 200。

原生 6 次 RPC，业务仅 2 thread/start 和 2 turn/start，无原生 History 读取、委派或额外报告。切回时检查新载体收到两轮原文摘要，未在第三轮问题透露标记。3 轮完成、1 个 Corax 组、1 条逻辑线程、2 个持久绑定。两条原生 usage、一条 api 观测。重连新 WS 后从 0 回放 58/58 与直播一致，无新增调用。Runner 关闭，Codex 停止，实例删除，登记 History 留存。此项证明真实工具服务交接，不证明 Claude Code 原生执行器、原生子任务录制或同窗实机干预。

单 Codex 对照：`npm run codex:smoke -- --workspace . --project-root "$HOME/.corax"` 双轮通过，deltaCounts 1/1，stderr 空。该对照是原生 stdio 单项。

## 故障与数据核对

`node --import tsx --test apps/runner/test/{child-lineage,observation-capacity,observation-retention,worker-steering,recovery-matrix,storage,dispatch-recovery,provider-handoff}.test.ts apps/desktop-ui/test/{sidebar-agents,agent-projection,agent-monitor,session-stream}.test.ts` 70/70。`apps/runner/test/{persistence-faults,app-server}.test.ts` 通过，含页耗尽、WAL 冲突、启动退出和超时。新增 `apps/runner/test/f3-observation-recovery.test.ts` 2/2：独立 SQLite 写连接 BEGIN IMMEDIATE，第二条读数写锁失败，序号不前移，重开只回放已提交读数，无额外原生请求；第二轮仅声称派了十个助手，未产生子任务或复用第一轮用量。两项为受控通知及服务重开，不充当独立实机录制。

退出后只读检查以下各库 quick_check=ok、单组、序号无缺口、WAL 0 字节。按夹具 ID 列出 history.sqlite SHA-256：

```text
dev-window-probe-59af6c37-84b3-4372-a10b-d9e92b328720  9a413c9859036021780568f724ac9aa2467146ab263ae2ad5063255aa2b90783
dev-window-probe-d666d190-5c02-4777-a925-5cc46fdefb60  7dff4e6c9f4b97e5d0c998ec0b247a8414932a98dd0a2d6dcabdfa210dcb8c3b
dev-window-probe-ba3b9479-725c-43c5-9abc-758baef1068a  526b64ae3715e895fab2097534501d8c8ba6fea39fc93592aab4c6c9954f5734
dev-local-cold-c63659de-7547-4ea5-bf4e-fb62ee8e39fa  316e15451c52e322a3d550e59d3ed9f432a2c1d94449b76b20e4a94158aaeb7a
dev-local-cold-8c34ccf6-7b81-426a-bbf2-06391da29c6a  7f6fd50177d47a1660a2ba3a259a1c0fd06780461196e4fb04d84c56667ce655
```

## 开发质量门禁

首次 lint 因清理错误未保留 cause 失败，修正后 npm run quality:check 全部通过（lint、格式、测试、类型检查、构建、敏感扫描、依赖审计 0 漏洞），npm run rust:check、git diff --check 通过。npm run tauri:build 通过，macOS arm64 开发包 0.9.0，11 项资源，清单 SHA-256 5de14ac5e9ffeeaeea3a98b52f18f7260525d5927d3993e6dc71417d05d33e4b。非正式签名、公证、Windows 或发行验收。

## 普通桌面人工验收（1/4）

1. **编排、拒绝与多实例展示：人工通过。** 用户反馈“测试一通过”（截图界面时间 2026-12-30 09:10）。拒绝后未派发及重新批准流程按用户确认记录。截图可核对：同一对话内 guard、notify 均由 Codex 的 auto/gpt-6.2-sol 执行，侧栏分别列出第 1 次尝试，工作流执行完成，界面未列文件写入、命令或测试。模型验收意见为“仍需核对”，不等同于用户对交互的验收。两步均显示“最多重试 0”，此轮未验证重试、并行时序或底层调用。
2. **定向干预：已确认 guard 可单独停止；真实追问与重试待验。** 新计划批准前核对 guard 的 `retryPolicy.maxRetries = 1`、notify 为 0，两个独立只读步骤均使用 Codex。若 guard 仍为 0，先要求修订。执行前先打开 Agent 侧栏。guard 第一次尝试仍运行时点该行「追问」，输入“只列两个要点”，点「追加指令」。看到「运行时已受理」后，趁 guard 仍在运行点「停止后重试」。普通「停止」会结束当前尝试，不能再对它追加；整次执行结束后才用主输入框继续普通对话。确认 notify 不重启，guard 有第 2 次尝试，左侧仍为一个组。如果提前结束或按钮不可用，记录该状态。
3. **原生子 Agent：待验。** 另开普通原生对话，不使用编排指令，要求 Codex 委派两个只读子任务。核对有明确原生事件才出现子实例。
4. **历史恢复：待验。** 执行结束后切换到另一项目再返回，退出重开原组，核对结果、已完成项折叠、详情选择、图和重试次数，无重新执行。可直接使用测试一已完成的对话。

人工反馈只需各步骤结果和异常位置。真实原生子任务与无上报适配器的脱敏录制、跨项目来源/撤销及实机对照需工程侧核对，不能用用户截图替代。先前 [0102](desktop-delegation.txt) 的临时主绑定结果不直接转记为本候选通过。

## 2026-12-30 · 运行中追问入口回归

- 在 macOS 临时副本使用 24173/24310，避免占用开发窗口。真实 Tauri + 受控 Codex 替身，非模型实测。脚本在导入探针前上报加载，修正兄弟绑定断言。最终 `npm run desktop:smoke -- --intervention` 通过，RPC verified：24 events、12 facts、2 steering（pending、accepted）、3 attempts、1 retry、1 group、1 turn。先选 notify，再从 guard 行追问并确认焦点；断开、恢复后显式停止后重试，notify 未重启，旧回执未漂移，退出和清理通过。受控计划两步都有 1 次重试额度，不能证明真实计划的 notify 为 0。
- `--local-history` 通过（320/768/1440）；另一条 `--history` 通过 monitor 后在原生导入后的 /plan 续聊超时 timeout_follow_up，另报 runner_unconfirmed_shutdown，最终进程、端口和实例目录已清理，未记通过。此项不覆盖或撤销用户验证的 Codex 客户端历史可见性。
- 仓库 1452/1452、lint、格式、typecheck、UI 构建、敏感扫描、Rust 离线检查、macOS arm64 应用构建及真实 Codex 普通两轮 smoke 通过。依赖审计报告 minimatch 中危 1 项。尚未通过完整 F3 或发行验收。
