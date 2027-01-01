# Corax 1.1 多 Agent 工作台 · Windows 验收

## 2027-01-01 · Windows x64 复验

Node 24.10.0，工作树基线 4f748ec。以下使用官方本机程序、独立临时目录、测试用凭据和受控协议响应。程序均由 Runner 实际启动，模型输出由夹具提供。耗时单位为毫秒，测量窗口为发送至观察到终态。真实站点首段耗时和用量待测。

| 阶段 | 已核验的路径 | 待验范围 |
| --- | --- | --- |
| 01–03 | Windows 五运行时在同一 Corax 会话中切换两次完整链路。每次按 Codex → Claude Code → Gemini CLI → Antigravity → Grok Build → Codex 执行。四个受控站点各自使用独立随机密钥。Google 两个运行时在同一站点共用精确模型 gemini-4-neon。五次缺确认的切换均返回 handoff_required，额外主请求为零。确认后各一次主请求，收到上一轮答案和当前问题，核对站点、模型和历史事件。 | 真实中转和账号、长上下文裁剪、逐项独立安装与其他版本 |
| 02–04 | Codex 0.180.0 中转连问三次 505 / 141 / 131，一个线程。另测 A → B → A、审批与停止。Claude Code 2.1.352 和 SDK 0.3.352 三轮 2603 / 44 / 46。Gemini CLI 0.73.0 ACP 三轮 3958 / 48 / 45。Claude 和 Gemini 允许、拒绝、等待审批时停止、计划只读与各自自动模式均通过。 | 同时等待审批时的真实窗口、各组合崩溃与后台服务 |
| 02–04 | Grok Build 1.0.112 (87734434fd21)，grok-4.6，三轮分别一次主请求，复用会话。根目录新文件单次允许 2 次请求含工具回执，重复批准拒绝。拒绝和停止各 1 次请求、零写入，冷建成功。 | 真实 xAI 元数据、工作区自定义配置、覆盖文件、其他工具和权限 |
| 02–04 | Antigravity CLI 1.6.7，ACP gemini-api-key 隔离认证，25 个原生候选，当前模型 gemini-4-neon-high。受控站点只收到 gemini-4-neon HIGH。三轮 1053 / 106 / 106，停止 208，冷建 1027。每轮一次主请求。辅助模型请求被回环拦截。真实程序在空目录直接执行 write_file，未发起 ACP 审批，因此准入限独立空目录文本对话。注入工具回执时 186 毫秒内返回 provider_response，零审批、零项目写入、零重复主请求。临时程序已核对官方 SHA-512 并清理。 | 真实站点、账号、提供逐次批准的原生写入版本 |
| 05 | 本地目录分页提供其他对话最近主运行，来源为同会话同线程已解码事件。旧记录缺少原生模型时显示已知 Agent，缺少终态时待核对。Edge 组件 320、768、1024、1440 × 640，中英文，核对 A/B 和 Google 两种运行时的选模、同名项目、待审优先、跨会话目标、焦点和横向溢出。 | 完整读屏、真实多 Agent 同时审批、其他会话的完整子实例树 |
| 06 | Claude 规划并委派 Gemini CLI 与中转 Codex。Codex 0.180.0 实际子线程和轮次绑定，追加一次澄清，受控站点收到追加内容，错轮次、重复与过期控制拒绝，独立停止通过。Grok 与 Antigravity 限普通项目对话，选择器和 Runner 均限制编排。 | 其他运行时的原生子任务控制和长时后台运行 |
| 07 | 两个独立 Runner 在两个 Git 工作树分别批准并行创建同名文件，源目录脏文件保留。批准修订带仓库、工作树、分支和 HEAD 证据。不同工作树同名文件按已核实创建摘要比较。已审阅独立步骤可以在其他工作树起草，Edge 320 和 1440 像素模拟双 Runner 验证预览、空白上下文、目标草稿与零自动派发。既有工作树夹具覆盖取消、错选、仓库不匹配、关闭失败、重试及保护目标草稿。 | 同一父任务的跨 Runner 执行回执汇总、基于批准前版本修改已有文件、合并冲突和测试回执汇总 |
| 08 | 新增会话列表字段按请求返回，兼容无记录的旧对话。会话和转发授权仅驻内存。 | 用户旧库副本升级与回退、macOS、签名安装及卸载 |

### 失败与复测

- 早期 Windows 全量 1548 项有 1 项失败。冷重启夹具使用 fetch 访问随机端口，遇到 HTTP 禁用端口并返回 bad port。改为直接建立回环 TCP 连接，只接受 ECONNREFUSED。专项 4/4，全量复测通过。
- 并行实机检查中一次 Gemini 初始化超过 35 秒，单独复测通过。Antigravity 首次工具异常回执导致超时及 runner_shutdown_incomplete。转发器现在立即通知原生会话取消，隔离文本每轮最多一次主请求。复测成功，核对并移除首轮遗留的两个测试目录。
- 质量检查的依赖审计遇到 npm registry ECONNRESET，曾有单项重试通过。审计列出 minimatch 和 @isaacs/nonrecursive-glob-match 两项中危。Vite 仍报告大块，Cargo 提示 sha2 未使用。

### 可复核脚本

用 node --import tsx 依次运行下表五个 smoke 脚本。Antigravity 相关脚本要求已核验的 agy.exe 在本次进程 PATH 中。桌面使用者需在本机安装对应程序，站点选中 gemini-4-neon 后执行模型检测。跨运行时脚本的 Codex 使用独立临时 CODEX_HOME。

| 文件 | SHA-256 |
| --- | --- |
| `scripts/agent-switch-smoke.ts` | `55276b59df37b17c5ae2c1818dab1e55ca193462a926157b83bc52e276a774d5` |
| `scripts/antigravity-compatibility-smoke.ts` | `a2c78364649eb19203c44c24b430a5d7c4682de1ecdacfd7b97347d8a5177f07` |
| `scripts/grok-compatibility-smoke.ts` | `aeb3266029a7af11371ecf33569db6ffaf2e566e9a97ea22b6a0d347447a646a` |
| `scripts/cli-routing-smoke.ts` | `2868b47a15ca2d33fbf69a8720742e6b2728b1ec0bc0aa66c97c46fff41e97e7` |
| `scripts/cli-compatibility-smoke.ts` | `89f757b547206ef92dd178fa87d0335c98ea48d1639e6911ce41cf80c864d752` |
| `scripts/fixtures/codex-response.ts` | `a53aa2db61ae97d63e83ec580707c38be42a94f6c73bb8f3b6b429d71bbccffc` |
| `apps/runner/test/live-sessions.test.ts` | `5027de0282760cca3ea93dd30a861df1fe3a410790072a2e3154383d48e9610a` |
| `apps/desktop-ui/test/inbox.test.ts` | `6a64ce05a57c90b0f41e92a0e7568c5419b998e3073c79308a7c4bc0252f5693` |
| `apps/runner/test/session-organization.test.ts` | `63110c2d63d1975eccdbdabf667e68cd38149cb620103e232893a28e40f6b30b` |
| `apps/desktop-ui/test/plan-composer.test.ts` | `29bace3882d873d6b744a02f1eff389ccf6d6d18a9f3326a9b52749315dbf898` |
| `src-tauri/target/release/Corax-portable-I83KQd/Corax.exe` | `e9d17633127c5eaf364ca3837c5a58cbf998c6ed774d320ca336a565b3db5071` |
| `src-tauri/target/release/Corax-portable-I83KQd/asset-manifest.json` | `9163bf509f53eb07393acca2314c19e26b2cdb32216ead7bfc665ed07e0e36af` |
| `src-tauri/target/release/Corax-portable-I83KQd/runtime/runner.mjs` | `5f20567d8408fda4256043bf0f2c5f8c7b07a36634fbdebda4844fc35f43d06f` |

### 工程和桌面

Windows 便携候选目录为 `src-tauri/target/release/Corax-portable-I83KQd`，应用版本沿用 0.9.0。`npm run tauri:build` 退出 0，预检 11 个资产。`npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-I83KQd/runtime` 完成 4 次启动、2 个项目，核对策略恢复、崩溃回收、两项未知记录及外部用户数据保留。生命周期夹具的对话数为 0。真实 WebView2 分别两次冷启动，均有 1 条已建立连接，窗口响应正常。关窗退出码均为 0，所属 Runner 退出，4310 监听消失。

`npm run codex:smoke -- --workspace .` 两轮各 6 个增量。`npm run rust:check` 与 `cargo test --offline --manifest-path src-tauri/Cargo.toml` 通过，Rust 25/25。`git -c core.safecrlf=false diff --check` 通过。`npm run quality:check` 最终退出 0。两次早期复测在 npm 审计遇到连接重置。全量测试 1552 项，1514 通过、38 跳过、0 失败。Lint、格式、类型检查、桌面前端构建和敏感扫描通过。

## 上一候选版本的验收记录

2026-12-31，Windows x64，Node 24.10.0。基于工作树 4f748ec 及本地未提交改动。候选目录为 `src-tauri/target/release/Corax-portable-UKbSFY`，应用版本沿用 0.9.0。工程检查通过。五运行时及双平台发布验收为 `blocked`。详见[计划](../../PLAN_1.1-multi-agent-workbench.md)与[运行合同](../../decisions/0201-workbench-runtime-leases.md)。

## 驱动和凭据

下表采用本机真实程序、临时项目、临时凭据和受控流式服务。时间从发起发送至观察到终态，以毫秒计，受本机并发与轮询影响。首段耗时、真实用量和远端推理性能均为未知。

| 运行时 | 路径及模型 | 同站三轮 | 权限与实测范围 |
| --- | --- | --- | --- |
| Codex 0.180.0 | stdio app-server，gpt-5.4 | 591 / 129 / 149，三次请求、一个新增持久线程 | 四档，含显式允许、取消、停止、自动审查拒绝和完全访问 |
| Claude Code 2.1.352 | 官方 SDK 0.3.352，claude-sonnet-4-6 | 2571 / 44 / 44，同一异步输入流，后两轮获得在线回执 | 四档、连续允许再拒绝、停止。计划与隔离文本候选使用既有 stream-json 路径 |
| Gemini CLI 0.73.0 | ACP，gemini-2.5-pro | 4056 / 41 / 51，后两轮获得在线回执 | 三档、连续允许再拒绝、计划只读、停止 |
| Antigravity 1.6.7 | 临时官方 Windows 二进制，agy acp | 初始化成功，session/new 返回 -32000 Authentication required | 声明 oauth-personal、gemini-api-key、agent-platform。隔离验证后已清理，本机发现结果为 missing |
| Grok Build 1.0.112 | grok agent --no-leader stdio，认证与代理端点指向关闭的回环端口 | 初始化成功，session/new 返回 -32000 Authentication required | 官方程序版本及 ACP 会话能力共同校验。设置发现返回 initialized，未授予聊天或工具能力 |

Antigravity 取自 [Windows 发布清单](https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/windows_amd64.json)，按清单 SHA-512 核对，程序大小 336719392 字节。两次独立空目录探针均关闭 stdin 后退出，退出码 0，临时目录及登记清单已清理。两种新 ACP 运行时仅接入发现与身份核对。后续需补齐各自授权、模型路由、工具权限和取消、断线、退出验证，才能加入可选模型。

## 分阶段结果

| 阶段与走查 | 已核验 | 剩余范围 |
| --- | --- | --- |
| 01、02 · B、G、H | 运行时与模型协议分别准入。三个 Windows 组合各三轮在线发送。工具循环另测。ACP 错身份、版本和缺失字段拒绝。 | 五种运行时共存、两项新 ACP 账号与实际会话、逐项进程启动计数及外部服务 |
| 03 · A、C | 同名模型 A → B → A 对应三个独立持久线程。拒绝交接及持旧摘要更换权限零派发。中断 A 时 B 完成。仅勾选模型检测及旧库读取由全仓测试覆盖。 | 五运行时完整切换链、实际站点、长历史裁剪后的连续性 |
| 04 · D、F | 每个 Runner 每类在线驱动默认 4 个槽位，空闲 5 分钟回收。可控时钟覆盖忙碌保护、过期、最近最少使用回收、清理失败和旧请求拒绝。便携包 4 次启动、2 个项目、崩溃回收和外部数据保留通过。 | 真实后台服务、运行中强退和全部运行时进程树联合走查。生命周期夹具对话轮数为 0 |
| 05 · D | 右侧面板汇总已打开项目当前选中对话，按状态筛选。待处理按原请求定位。Edge 组件夹具渲染 3 个项目，宽 320、768、1024、1440，高 640，中英文覆盖。四次均优先定位待批项目，保留焦点，无横向溢出。 | 读屏、主题与缩放、实窗中多个真实 Agent 同时审批和未选中会话全量看板 |
| 06 · E | Claude 规划，分别委派中转 Codex 与 Gemini CLI 只读任务。未批准、错误摘要零派发。批准后执行，按尝试核对结果与无写入意图。 | 子任务为隔离文本候选，独立可交互原生子会话及后台子任务控制待实现 |
| 07 · E | 两个独立 Runner 在临时 Git 两个工作树中分别审批。Claude 与 Gemini 互为规划、执行方，Runner 按已批范围分别新建 result.txt，内容独立，主目录脏文件保留。HEAD 漂移使旧批准失效。 | 同一父任务跨 Runner 自动分发、受批修改已有文件、跨树冲突与测试回执汇总待实现。现有创建工作树和整合入口分别确认 |
| 08 · F | 兼容旧数据的可选协议字段，新增运行状态仅驻内存。两次真实 Tauri WebView2 冷启均有连接，关窗退出码 0，4310 监听与对应 Runner 均已退出。 | macOS、真实用户旧库副本升级回退、签名、安装、卸载及双平台发布 |

## 可复核证据

- `npm run quality:check` 退出 0，1546 项，1508 通过，38 跳过，0 失败。审计报告 ESLint 开发依赖 minimatch 与 @isaacs/nonrecursive-glob-match 两项中危，未达 high 阈值。Vite 报告部分大块。扩展夹具后复核类型、脚本 ESLint、格式、敏感扫描及两项实机脚本。
- `npm run codex:smoke -- --workspace .` 通过，两轮各 6 个增量。独立执行 `node --import tsx scripts/cli-routing-smoke.ts`、`node --import tsx scripts/cli-compatibility-smoke.ts` 均退出 0。
- `npm run rust:check` 与 `cargo test --offline --manifest-path src-tauri/Cargo.toml` 通过，25 项通过。Cargo 提示 sha2 未使用。
- `npm run tauri:build` 通过，预检 11 个资产。执行 `npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-UKbSFY/runtime` 与真实关窗核验。`git -c core.safecrlf=false diff --check` 通过。

### 受控脚本实际输出节选

~~~text
Persistent user threads 3
Codex CLI, exact model and independent authorization verified [ 'A', 'B', 'A' ]
Unconfirmed handoff withheld, B completed while A was pending, A interrupted
Codex same station, 3 turns, 1 thread. Turn elapsed ms [ 591, 129, 149 ]
approval-required accept marker true
auto-accept-edits accept marker true
auto review marker false
full-access direct marker true
approval-required cancel marker false
approval-required stop marker false
anthropic 2.1.352
anthropic CLI destination, model, key, output verified
Claude SDK 3 turns, one session [ 2571, 44, 44 ]
claude approval-required accept turn.completed undefined asked true written true
claude approval-required decline turn.completed undefined asked true written false
claude auto-accept-edits direct turn.completed undefined asked false written true
claude auto direct turn.completed undefined asked false written true
claude full-access direct turn.completed undefined asked false written true
claude full-access plan turn.completed undefined asked false written false
claude approval-required stop turn.interrupted undefined asked true written false
gemini 0.73.0
gemini CLI destination, model, key, output verified
Gemini ACP 3 turns, one session [ 4056, 41, 51 ]
gemini approval-required accept turn.completed undefined asked true written true
gemini approval-required decline turn.completed undefined asked true written false
gemini auto-accept-edits direct turn.completed undefined asked false written true
gemini full-access direct turn.completed undefined asked false written true
gemini full-access plan turn.completed undefined asked false written false
gemini approval-required stop turn.interrupted undefined asked true written false
Claude to Gemini CLI read-only delegation, revision gate and result verified
Claude to Codex relay read-only delegation verified
Two approved project runners created result.txt in separate worktrees, dirty source preserved
Requests 39
{"check":"packaged-lifecycle","version":"0.9.0","launches":4,"projects":2,"policyRestored":true,"policyScope":"corax","crashReclaimed":true,"unknownRetained":2,"externalUserDataRetained":true,"turns":0,"shutdown":true}
~~~

| 文件 | SHA-256 |
| --- | --- |
| `scripts/cli-compatibility-smoke.ts` | `09459caff3786a9032ddc898cb25a2e120853c2ddfcb03e5715db72aa1e6de46` |
| `scripts/cli-routing-smoke.ts` | `2868b47a15ca2d33fbf69a8720742e6b2728b1ec0bc0aa66c97c46fff41e97e7` |
| `scripts/fixtures/codex-response.ts` | `872c45ad273cd8d8eac7f617c804ae72e4de91bffe8295764429efd83730d30c` |
| `apps/runner/test/live-sessions.test.ts` | `7c23d0f17f48dcfbdb262e07dc88836032bb6792d6bc6ef391d95cc9a01024bb` |
| `src-tauri/target/release/Corax-portable-UKbSFY/Corax.exe` | `ec81b935f7e97b60f0e56de999ed61c9d3bb7f729b76d50245d5475498b49834` |
| `src-tauri/target/release/Corax-portable-UKbSFY/asset-manifest.json` | `e71cf3e7f4695c9f39b1e953764a457b41760a638d1a4c52c41d0b1d75ece9a2` |
| `src-tauri/target/release/Corax-portable-UKbSFY/runtime/runner.mjs` | `8a489e383aca2e28dbe206a3f7c78efcb034f25d8891e24f912c3ba01e0fc543` |
