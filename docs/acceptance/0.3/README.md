# Corax 0.3 本地历史与恢复验收

2026-12-22 UTC。macOS 27.0.1 arm64、Node 24.14.1、rustc 1.93.1、Codex CLI 0.177.4。测试基线为 `20c8287` 加本次 0.3 工作树；应用标识仍为 0.1.0。本次交付为开发态，**跨平台门禁 blocked**。参见 [0.3 范围与验收条件](../../PLAN_0.3.md)、[SQLite 决策](../../decisions/0011-local-sqlite-runtime.md) 和 [0.2 审批记录](../0.2/README.md)。

## 检查点与实测结果

以下自动化测试均由 `npm run quality:check` 运行。测试文件相对于 `apps/runner/test/`，另有桌面 UI 与共享协议测试。最右列对应下方日志编号。

| 检查点 | 预期 | 实际证据与边界 | 结果 |
| --- | --- | --- | --- |
| 00、01 存储 | 数据按工作区隔离，迁移失败不能接单 | `persistence.test.ts`、`persistence-faults.test.ts`：新建/重开、v1→v2 失败回滚、损坏库、SQLite 页数耗尽、WAL checkpoint 被占用、并发进程、目录及伴生文件链接；页数上限模拟磁盘满，未写满主机磁盘 | pass Q |
| 02 事件和快照 | 幂等追加、保存成功后才广播 | `server.lifecycle.test.ts` 注入 started 和关闭期间写入失败，未伪报成功或继续发任务；`persistence.test.ts` 核对重复 ID、序号、快照与审批投影 | pass Q |
| 03 会话归属 | 同目录三个会话不串线，外部 thread 不得导入 | `app-server.test.ts` 的独立 Node stdio fixture 约束 `thread/list` 的 ID、来源、页数与 cwd；错 ID/目录、意外分页拒绝。真实临时 thread 没有索引时，只能打开本地只读历史 | pass Q、D |
| 04 恢复 | 冷启动无自动重发，断线补缺口 | 同一数据库重开验证 running → interrupted；`session.replay` 分页为 256 + 4，缺序拒绝；真实连接关闭与补齐见下文 | pass Q、D |
| 04A 切换 | 重启保留同工作区三组记录，可重新选择同一会话 | 真实窗口恢复 4/1/1 轮，筛选后按新→中→旧→新切换，检查各自消息、审批、运行数、只读状态及重启后新会话可用 | pass D |
| 04B 上下文 | 来源和预算可审计，规则不能越界 | `context.test.ts` 检查 UTF-8、转义开销、符号链接、超大规则、跨会话隔离与脱敏；窗口核对五项来源。总预算 96 KiB、请求 64 KiB，token 数为字节估算，非精确分词 | pass Q、D |
| 04C 审批 | 不自动补发未确认审批 | `approval.test.ts` 和 `persistence.test.ts`：五元绑定、重复/过期、意图落库失败、RPC 失败与释放；重启前 `requested` → `expired`，`sending` → `unknown`，不追加允许决定 | pass Q、E |
| 04D 流与诊断 | 拆分输出仍脱敏，历史摘要排除正文 | `redaction.test.ts` 覆盖跨块、交错 item 与上限；`apps/desktop-ui/test/history-summary.test.ts` 校验白名单、去正文、命令、标识和路径；真实复制按钮验证见下文 | pass Q、D |
| 05 原生交付前置 | 同修订两平台各原生构建并验证退出 | macOS 已构建并核对开发窗口退出。Windows 无原生执行环境，安装、升级和签名未验收 | blocked M、W |
| 05A 离线与摘要 | 离线回复恢复一次，重启前后摘要一致 | 真实 UI WebSocket 关闭，观察连接收到终态后重连；摘要核对消息计数、终态、来源及隐私字段 | pass D |

数据库与资产清单位于 `.corax/data/workspace-<sha256-prefix>/`。SQLite 数据库、WAL 和 SHM 为 `user_data`，不随临时实例删除；本次窗口验证只确认本次受管进程、监听、实例和空测试工作区的清理，不代表卸载器通过。数据库保留脱敏后的历史，诊断摘要不含消息正文。项目规则只记录来源审计，不写入长期记忆。

## 可重跑命令

在工程根目录运行。桌面自动化使用空白隔离工作区、真实调试窗口及已可用的本机 Codex。保持桌面解锁，4173、4310 端口空闲。两个场景顺序运行，勿与其他 Vite 构建并发。

| 编号 | 命令 | 预期及实测 | 状态 |
| --- | --- | --- | --- |
| Q | `npm run quality:check` | ESLint、Prettier、Rust fmt、118 个测试（零失败、零跳过）、两端类型检查、UI 构建、敏感扫描（145 个文件，零发现）、npm audit（零漏洞） | pass |
| C | `npm run codex:smoke -- --workspace .` | 真实 app-server stdio 两轮回复均通过文本校验，各 6 个 delta，stderr 空 | pass |
| R | `npm run rust:check` | 离线 cargo check 通过 | pass |
| T | `cargo test --offline --manifest-path src-tauri/Cargo.toml` | 诊断只转发固定错误码的 1 项测试通过 | pass |
| M | `npm run desktop:native -- macos` | 内部执行 `npm run tauri:build -- --no-bundle`，确认 CLI 报告的文件与 Mach-O arm64 可执行头，`aarch64-apple-darwin`；提交前 `dirty:true` | pass |
| W | `npm run desktop:native -- windows` | 本机 macOS 预期拒绝，实际退出 1，`native_platform_required`；只证明不会用 Mac 充当 Windows | blocked |
| D | `caffeinate -di npm run desktop:smoke` | 冷启动和重启均退出 0，两次 `gone=true, portsClosed=true, removed=true` | pass |
| E | `caffeinate -di npm run desktop:smoke -- --expiry` | 保持产品五分钟期限，窗口观察 `approval → expired → passed`，退出 0，三项清理均 true | pass |

M 的二进制 SHA-256 为 `58cd80afe7244d2d074938f5eb6a7b71c967ba5d203d65b7cf9162a45470e756`。编译通过仅证明原生构建；当前生产二进制尚无自包含 Runner，目录选择和窗口场景在 debug 执行。

### 真实桌面与历史失败

- D：320/768/1440px、中文默认、英语切换、输入法、设置、权限、模型入口、活动抽屉、同一 thread 两轮流式对话和两段式停止。真实 Codex 文件审批期间注入窗口启动错误并点击重连，核对只有一张待审批卡和一次 requested、零提前决定，中英文切换后拒绝。
- D：第三个会话从真实 WebSocket 断开，独立观察连接确认离线期间收到完成事件；界面在离线期间没有助手回复。点击重连后同一条回复准确出现一次。冷启动与重启分别核对第三个会话的用户/助手消息数 1/1、completed 运行数 1、审批数 0、来源数 5。重启恢复的三个会话均禁用输入和模型选择。复制按钮的写入仅在测试窗口中由内存替身接收；没有读取或验证系统剪贴板。
- E：核对 session/thread/turn/item/approval 五个标识、一次请求与一次过期、到达截止时间、拒绝决定、中文提示及无可点操作。若 Codex 另发新审批，必须有不同的 item 和审批 ID，再点击取消并等待中断。退出用非递归删除确认隔离工作区为空。
- 早期 D 有两次停在 768px，启用 `caffeinate` 后继续；另一次把待审批重连错等为 ready，实际应为 working。早期 E 首次审批在 300.007 秒后过期，但 Codex 又发起独立请求，等待结束超时。以上四次均退出并释放进程、端口和实例；修正验收断言后复测通过。早期敏感扫描误报测试常量、测试脚本 lint 失败亦已修正，未降低规则。

### 本地脱敏日志索引

路径前缀 `.corax/evidence/0.3/2026-12-22/corax-03-`，后缀 `.log`。日志均未提交。可用 `shasum -a 256 .corax/evidence/0.3/2026-12-22/*.log` 核对本次记录；重跑时 PID、计时、修订或构建产物可能不同。

| 编号 | 路径中段 | SHA-256 |
| --- | --- | --- |
| Q | quality-verified | `beffbbced87c61b9688327494c16fa7aa0654b068c545013cefc42b62c146c6f` |
| C | cli-recheck | `f937ee837c912fd18af4799125a914ebdc33ec34e8688d4f1b6003ea157252d2` |
| R | rust-gate | `9d8e82877ffbcfae60a664115ed2917e5c023b35ecdafad8258a91f07ff6e61a` |
| T | rust-test-gate | `ee66347edd452b67014390417e5ac30c283fe4e0dfa247e1bf164030422865b2` |
| M | native-final | `5185e39410eee0577f9d7f5d719aa6949cb64208bf5694e4384cfc87be97a61b` |
| W | native-reject | `f70e7455d3fac74e33a3f782ab16f7b345bad2700a8b21c25e2c55869d8bcd44` |
| D | desktop-verified | `a5f6a9205c39b5c2c9c23cb55af8402f20fb74e05de552b63ac392b773f50e9d` |
| E | expiry-final | `9c0fe2ad3f973db5a2f284b7298bd96ec59b0523554075b53528af01993235ca` |
| D 初测 | desktop-final | `199c8b9434469c6b3e2b109b9381eaa3d225bde2ddd40fc364d25d6078322560` |
| D 初测 | desktop-repeat | `aaf7a15d329948e86cb395eb1b1fcc83fb2625ffbc1909d0c236cdb8436ac061` |
| D 初测 | desktop-awake | `5bbfcef0b615e5b12b05a346ee5a1564fcc3ecef998195350c595471175c57ea` |
| E 初测 | expiry | `29c4a060e1fcc7ce319eb34a88aee84de782030db4ec04e1bbc7fd46d46aa73d` |

## CP-0.3-04E

2026-12-22 UTC，`082d80f` 之后的 Runner 修复，见[决策 0012](../../decisions/0012-runner-late-results.md)。本节覆盖本地故障恢复，不改变 05 的平台门禁。上文 118 项为原始 0.3 基线，本轮增加 12 项。

- `runner-late-results.test.ts`：初测 7 项均失败。退出先于启动响应时原先可能写回错误状态或报告成功；启动通知落库失败时可能保留活动 ID；启动或绑定失败后，停止异常会掩盖原错。修复后上述 7 项和已完成回合 ID 不符的补测均通过。回滚测试检查数据库关闭、原始错误及保留 `startup/PARTIAL`，未确认的进程不标为已移除。
- `app-server.test.ts`：Node stdio 测试进程拒绝初始化，注入停止异常。初测只收到停止错误，修复后收到原始 `initialize` RPC 拒绝。
- `approval-recovery.test.ts`：真实 WebSocket 与 SQLite、模拟 Codex。发出审批答复后注入终态写入失败，重复请求被阻止；数据库重开只有一条 `unknown`，无决定字段，模拟端只收到一次答复。此用例未执行真实文件变更。
- `runner-drain.test.ts`：正常关窗期间才确认或拒绝启动。初测均失败，前者没有中断，后者丢失明确拒绝。修复后收尾期间拒绝新建，确认的回合收到一次中断，拒绝的回合回到空闲，两种情况重启时需异常恢复的会话数均为零。初次重开时测试目录别名与清单不符，已让 fixture 使用与 Runner 相同的规范路径，保留原有资产校验。

命令同上表，日志前缀为 `.corax/evidence/0.3/2026-12-22/`。本轮未改变审批期限，五分钟实测沿用 E。

| 编号 | 本轮结果 | 日志 | SHA-256 |
| --- | --- | --- | --- |
| Q | 130 项通过，零失败和跳过；格式、lint、类型、UI 构建通过，151 个文件扫描零发现，依赖审计零漏洞 | `04e-quality-final.log` | `d7b671d994a1f5a3b3590e8ad267455250cf28ecf7c3c660ab97799027962638` |
| C | 真实 Codex 两轮各 6 个 delta，文本校验通过，stderr 空 | `04e-cli.log` | `f937ee837c912fd18af4799125a914ebdc33ec34e8688d4f1b6003ea157252d2` |
| R | 离线 Rust 检查通过 | `04e-rust.log` | `ad9442989e914f26a7c14bc0ff7d28777fd3229bd5110eeea339b7d224ac85ef` |
| D | 冷启动与重启通过，退出码均为 0，进程、端口和实例清理均通过 | `04e-desktop-final.log` | `3a5560dd64629753e612ba2bcb9a09d407453d7e1230be9ae821a1e53d2e9c6b` |
| M | macOS 原生构建通过，提交前 `dirty:true`；独立核对二进制 SHA-256 与上文 M 一致 | `04e-native.log` | `c061b9c0f0417fe590316e0389e3a72163aa46eab5570f9d4eef186533b712e6` |

## CP-0.3-04F

2026-12-23 UTC，基于 `e2ec17c` 的 [Context 修复](../../decisions/0014-context-budget.md)。初测 3 项失败：两份各 12 KiB 的制表符规则会误丢第二份；长流只剩最后 64 段；超长问题返回空文本。

- `recent-history.test.ts` 使用临时真实 SQLite：8 轮、512 个相关事件和 12 KiB 历史正文预算；80 段交错流、同名 item、超长中文与 emoji、脱敏和错回合覆盖。旧轮先整体移除，最新轮裁剪时为助手保留空间。缺少可信回合归属时拒绝拼接。
- `context.test.ts` 验证 64 KiB 请求优先、96 KiB 封装总预算和 JSON 转义。上述高转义规则仍能纳入超过 3,800 字节的第二份；无空间的非空来源显示 `omitted`，保留旧版 `empty` 兼容性。
- `run-context.test.ts` 核对终态、重启中断、无审计旧记录、跨线程和导出白名单。真实桌面在冷启动及重启后分别展开不同会话首两轮，首轮无历史，次轮字节数与该会话首轮问答相符；首次运行额外核对独立观察连接的最后一条回复事件序号。

日志前缀 `.corax/evidence/0.3/2026-12-23/context/`。命令同前表，未更改审批 TTL。

| 编号 | 本轮结果 | 日志 | SHA-256 |
| --- | --- | --- | --- |
| Q | 144 项通过，零失败和跳过；格式、lint、类型、UI 构建通过，167 个文件扫描零发现，依赖审计零漏洞 | `quality.log` | `a40b6ae6c6cc09a330b78100d929e5e2130002a6f8dd92eb5e770a1a66b985a9` |
| C | 真实 Codex 两轮各 6 个 delta，文本通过，stderr 空 | `codex.log` | `f937ee837c912fd18af4799125a914ebdc33ec34e8688d4f1b6003ea157252d2` |
| R | 离线 Rust 检查通过 | `rust.log` | `526f05a70ee1a95bd516737bdb07d2b39f0947d5668b1ab19ff84c6fb1dab31f` |
| D | macOS 三种宽度、审批、断线、三会话重启通过；两次退出码均为 0，进程、端口和实例已清理 | `desktop.log` | `c386754395b5f8b21c6fa248bf592b4697b91980cdf78e7e91112587111ff385` |
| M | macOS 原生构建提交前 `dirty:true`；独立复核可执行文件 SHA-256 为 `8697e8f913c23183e86f2b42facbd3df4939bba774b55ac590c55c50814f642b` | `native.log` | `82b27af045797c937be1a3afb13c680237fb8ab52c711d1c287f3a488f84bd6c` |

## 下一检查点：Windows 原生门禁

需要 Windows x64 或 arm64 桌面、同架构 Node 24 与 Rust MSVC、Visual Studio C++ Build Tools 与 Windows SDK、WebView2 和 Git。GUI 复测还需可认证的原生 `codex.exe`；文件符号链接测试需具备创建权限。仅从干净修订构建，不复制 Mac 的 `node_modules`、`.corax` 或 `target`。如使用本地 Git bundle，在其所在目录运行前两行；已有同一提交的干净检出可直接从第三行开始。

```powershell
git clone --config core.autocrlf=false -b main .\Corax-0.3.bundle Corax
Set-Location Corax
git rev-parse HEAD
npm.cmd ci --ignore-scripts
npm.cmd run desktop:native -- windows
```

`core.autocrlf=false` 仅对新检出生效。用 `082d80f` 的 bundle 在 macOS 实测，开启自动转换换行后格式检查失败，关闭后同一修订在含中文和空格的路径下通过 118 项测试和原生构建。此项只验证检出方式。

逐步检查退出码，任一失败停止并保留脱敏错误码。通过时保存最后一行 JSON，要求 `status=pass`、`platform=windows`、`dirty=false`、修订与交接提交一致、host 为对应的 MSVC 三元组。核对 `Get-FileHash .\src-tauri\target\release\corax-desktop.exe -Algorithm SHA256` 与 JSON 一致。回传该 JSON 和系统版本即可核对构建，无需提供用户目录、会话库或环境变量。

接着运行 `npm.cmd run quality:check`、`npm.cmd run rust:check` 和 `npm.cmd run tauri:dev`。使用独立空目录验证含空格和中文的路径、同一目录下三会话、审批拒绝与重启后的只读恢复；核验退出时本次 Runner、Codex、所创建的子进程、监听和临时实例消失，外部进程及用户历史保留。记录通过、失败及跳过项，不能使用 macOS 专用 `desktop:smoke` 或跳过的 POSIX 测试替代 Windows 进程证据。跨平台原生构建是[总计划第 17 节](../../DEVELOPMENT_PLAN.md)的正式发布前置条件（[0015](../../decisions/0015-desktop-release-gates.md)）；Job Object、自包含运行时、安装、升级及卸载仍须单独验收。
