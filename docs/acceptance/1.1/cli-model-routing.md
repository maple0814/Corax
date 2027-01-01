# 1.1 · 本机 CLI 与中转站路由验收

2026-12-31，Windows 11 x64，基线 4f748ec 加当前工作树，包内版本 0.9.0，协议 v1，模型路由 v1，Node 24.10.0。对应[改造计划](../../PLAN_1.1-cli-model-routing.md)和[决策 0196](../../decisions/0196-cli-model-routing.md)。第七阶段双平台发行门禁为 `blocked`。

## 产品场景

| 编号 | 状态 | 操作、期望和实测 | 其余门禁 |
| --- | --- | --- | --- |
| 01 | pass | 用合成 TOML 预览两站，忽略凭据与无关表。预览后库为空。逐项确认后配置入库，再次导入保留 Corax 自定义名、原 ID 和另一站。重开读取新模型与推理偏好，推理数为零。 | not_run · 两个真实桌面入口分别核对原生登录及授权状态。 |
| 02 | pass | 目录 300 项，首批 m2、m8、m13、m64、m150，第二批 m7、m200。自动模式各 10、4 个协议请求，未选模型 0。刷新新增 m500，m2 下架且拒绝派发。 | not_run · 真实 Tauri 目录到对话全程。 |
| 03 | pass | 429、返回模型不符、取消、跨实例并发抢占、重放、移除后迟到请求及目录修订过期均按项处理。 | not_run · 真实站点鉴权失败、超时与断电后未知回执。 |
| 04 | pass | 通过 Runner WebSocket 对同一会话选择同名模型，回合站名和受控 HTTP 请求均为 A → B → A。两次省略交接确认均拒绝且站点计数不变。三轮独立非临时用户线程。 | blocked · Windows 自定义站只开放文本，带原生工具的交接与客户端历史列表可见性待实测。 |
| 05 | pass | A 请求保持挂起，另一条会话 B 正常结束，再单独停止 A，收到了对应中断终态。含前序的站点记录为 A、B、A、A、B。 | not_run · 同站多模型、杀死运行中的目标 CLI 与断线后迟到事件组合。 |
| 06 | pass | Windows 便携包冷启、重开与关闭两次，打包运行时跨甲乙四轮启动，强制中断第二轮后回收，保留未知资产和外部用户数据。无项目和切换项目定向测试通过。 | not_run · 当前包使用原生选择器附加项目并多轮续聊。旧版窗口结果见 [0195](../1.0/CP10-8/windows-workspace-0195.md)。 |
| 07 | pass | 移除、改名、旧库升级后重开，原连接 JSON 逐字节一致，旧目录成为候选，裸引用无法发起新对话。 | blocked · 系统凭据轮换、真实旧安装升级中断、回退和重新安装。 |
| 08 | pass | 三种固定版 CLI 均在受控端点返回指定模型文本。模拟 Codex 启动失败后仍可读取工作区设置并建 Corax 会话。 | blocked · 真实双站、新版本工具权限、审批、编排全链路、仅安装 Claude 的独立主机。 |
| 09 | pass | 开发组件在 320 / 768 / 1024 / 1440 × 640 下切换搜索和勾选，按钮可见，弹层水平溢出 0，方向键 A 到 B，收起显示 gpt-5.4 · B。 | not_run · Tauri 实窗四宽度、读屏、输入法、缩放及附件保留。 |

每项 pass 仅对应第三列列明的操作。第四列独立记录未完成条件。

## 复验入口

### 协议、存储与生产路由

- pass · `node --import tsx --test apps/runner/test/model-routing.test.ts` 共 6 项。配置与目录使用临时数据库、内存凭据库、受控 fetch 和固定 CLI 探测替身。CLI 不可用场景走真实 Runner 协议入口。
- pass · 上述测试与 window-selection、project-slots、i18n、runner-wire、desktop-runtime、unassociated、runner-drain 共 35/35。升级验证采用独立副本，模拟旧库时去除新增路由和请求表。生产升级读旧连接、单独建表，实际旧版客户端回退另列门禁。
- pass · `node --import tsx scripts/cli-routing-smoke.ts`，Windows Codex CLI 0.180.0、gpt-5.4。隔离的原生用户目录，两个独立回环 HTTP 服务逐次检查路径、模型、流式模式和各自的授权，回合计数排除设置探针。脚本检查交接摘要含上一轮内容和持久会话文件数量。
- pass · `node --import tsx scripts/cli-compatibility-smoke.ts`，Claude Code 2.1.352 配 claude-sonnet-4-6，Gemini CLI 0.73.0 配 gemini-2.5-pro。真实进程经回环转发到受控 fetch。各一次探针和一次对话，核对目标、模型、凭据、增量文本及最终文本。两个 CLI 的服务回执均由夹具生成。
- pass · `npm run codex:smoke -- --workspace .` 走本机默认 Codex 配置，两轮各收到 6 个文本片段，stderr 为空。blocked · 外部两站计费联调需要两站地址、可用授权与选定的模型范围。

### UI 与应用包

- pass · Chrome 无头窗口加载实际 ProviderEditor、ComposerModel 和翻译资源。320 / 1024 使用中文深色，768 / 1440 使用英文浅色。目录中预置两项，搜索勾选 model-8、27、34、65、200 后仅追加 42 和 56。主操作底边分别约为 623、559、549、549 px。截图为开发组件，见[目录](check-1024-1565.png)和[同名模型](check-1024-1870.png)。
- pass · `npm run tauri:build` 生成 Windows x64 便携包，预检通过 10 个资产。用独立 WebView2 数据目录启动 Corax.exe 两次，每次验证主窗、Runner 父进程和 4310 端口的一条已建立连接，再发正常关窗请求。
- pass · `npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-hVfppo/runtime`。按 [0138](../../decisions/0138-global-corax-provider-configuration.md) 核对共享策略，保留独立的会话域。结果如下。

```text
{"launch":1,"app":24548,"window":{"value":1443098},"ready":true,"responding":true,"runner":32640,"webview":true,"connections":1}
{"exit":0,"listening":false,"runnerLive":false}
{"launch":2,"app":41840,"window":{"value":656164},"ready":true,"responding":true,"runner":28464,"webview":true,"connections":1}
{"exit":0,"listening":false,"runnerLive":false}
{"check":"packaged-lifecycle","version":"0.9.0","launches":4,"projects":2,"policyRestored":true,"policyScope":"corax","crashReclaimed":true,"unknownRetained":2,"externalUserDataRetained":true,"turns":0,"shutdown":true}
```

### 质量与平台门禁

- pass · npm run typecheck、npm run lint、npm run build、npm run rust:check、cargo fmt 检查、git diff --check。cargo test --offline --manifest-path src-tauri/Cargo.toml 为 25/25。Rust 报已有 sha2 未使用警告。npm run security:secrets 通过，npm run security:audit 通过 high 阈值，报告 2 项 moderate。
- fail · npm run quality:check 在 lint 之后的格式检查停止，当前 CRLF 工作树有 1019 个文件被报告。pass · 使用 core.autocrlf=false 导出、叠加本次修改并统一 LF 后，npm run format:check 通过。
- fail · npm test。独立导出的 4f748ec 共 1527 项，1199 通过、290 失败、38 跳过。本轮最终一次与基线按文件和测试名核对，失败列表一致。旧 API 回执、报文与交接测试显式采用 LegacyApiProviders 替身，生产入口使用带 CLI 绑定的引用。

```text
ℹ tests 1533
ℹ pass 1205
ℹ fail 290
ℹ skipped 38
ℹ duration_ms 103632.6167
```

- blocked · npm run desktop:smoke 返回 macos_required。当前主机是 Windows。双平台签名、安装、老版本升级、回退、卸载和用户数据保留均需对应发行环境。

### 失败与复验记录

- fail · 首轮全仓 341 项失败，部分旧测试依赖直连入口。隔离历史替身后 290 项失败。另一次并行构建时 local-cold-probe 的 late-tool 清理用例使失败数到 291，再单独复测为 290。
- fail · 第一轮键盘走查未移动焦点，索引缺少取模。修复后四种宽度均可从第一项移至第二项。新增站名字段后构建曾因收件人类型遗漏失败，补齐字段后重建通过。
- fail · Node 24.10 在本机 E 盘到 C 盘临时目录递归复制后缺少 runtime，改为逐文件复制后可以启动。生命周期测试先后发现旧的按项目保存策略断言和延迟启动后的崩溃清理问题。按 0138 修正断言，增加启动前标记，最终包四次启动通过。
- fail · 早期 Gemini 夹具经 Windows 版本管理器启动时真实 ACP 进程仍占用目录。改为管理实际进程后兼容性脚本通过。旧临时目录 corax-gemini-AJ1YUc 的递归删除被执行策略拦截，复验时仍存在。

## 证据 SHA-256

文件路径相对仓库根目录。发布物在本机构建目录。

| 脚本、截图或产物 | SHA-256 |
| --- | --- |
| `scripts/cli-routing-smoke.ts` | `5051615287665a80ed08a8feb1a752ef0d810697cd539a35c0940772fac82bdb` |
| `scripts/cli-compatibility-smoke.ts` | `d299fe470fa249b41a3b5ff380dc80e880211e898b314f433a9d11b20f627c57` |
| `apps/runner/test/model-routing.test.ts` | `ef7f6eab339b47970f0d93a8264d9f5322a047ee61bdea08355c833d3b4903a2` |
| `scripts/desktop-runtime.ts` | `5e6288e392b38d0ea92f93dbb7d2f70fe05c91d76f2f58c42d3f079a626527fc` |
| `src-tauri/target/release/Corax-portable-hVfppo/Corax.exe` | `febf38be203dcaf70fcaa5322b248b2d5e06d39bc2d192bd736dda713e866f57` |
| `src-tauri/target/release/Corax-portable-hVfppo/asset-manifest.json` | `63f97b21956080d78d54062a5c7be762cca8227e7c17dc1db46b1aa4183fafb7` |
| `src-tauri/target/release/Corax-portable-hVfppo/runtime/runner.mjs` | `b39880f3bbbec261d8af96075055cff2c41c5f52681449672b6d3bb233583547` |
| `docs/acceptance/1.1/check-1024-1870.png` | `0db155b1b3126d8c2b7104fd90100e31e4aac29b9aeb2dbc9f4dd9c742ac5e80` |
| `docs/acceptance/1.1/check-1024-1565.png` | `915e14dc6e92b069b247358e27ae2f9f30b6cf0aa77c3ca63a9894bfb5d252ae` |

## 0197 · 中转 Codex 权限复验

对应[决策 0197](../../decisions/0197-codex-relay-permissions.md)。以下为 Windows 11 x64、Codex CLI 0.180.0 的追加结果，更新上方 04 与 08 的权限范围。

- pass · `node --import tsx scripts/cli-routing-smoke.ts` 使用真实 Codex、Runner WebSocket、临时项目与用户目录、两座受控 Responses 站。确认交接后同名模型按 A → B → A 请求。B 的运行时身份用于 A 时拒绝。空闲时选择的权限持久化到 Corax 会话，每轮绑定自己的 CLI 进程与原生审批。
- pass · 同一会话依次发起六轮 marker.txt 命令。请求批准、自动接受编辑两轮均在命令审批前检查文件不存在，允许一次后写入。自动审查使用站点的结构化拒绝，文件未创建。完全访问权限直接写入。切回请求批准后两轮均收到审批，分别取消和停止，均以中断结束，文件未创建。脚本验证开始、审批结算、工具活动与终态事件。
- pass · 中英文 Chrome 开发组件分别在 1024 和 768 宽度展示四项，从请求批准选择完全访问权限，绑定会话后切到 B、重挂回 A，均保留档位并更换实例 ID，随后切回请求批准。协议、输入区、审批、路由定向测试 45/45。Windows 工作区别名用目录联接覆盖规范路径校验。
- pass · `npm run codex:smoke -- --workspace .` 默认 CLI 两轮各 6 段，stderr 为空。lint、typecheck、build、rust:check、diff --check、security:secrets 通过。依赖审计通过 high 阈值，保留两项 moderate。LF 导出副本 format:check 通过。
- fail · 当前 CRLF 工作树 `npm run quality:check` 在格式检查报告 1006 个文件。全量 `npm test` 与 4f748ec 按文件、用例名比对，新增失败 0，减少工作区别名用例 1 项。

```text
ℹ tests 1536
ℹ suites 0
ℹ pass 1209
ℹ fail 289
ℹ cancelled 0
ℹ skipped 38
ℹ duration_ms 109480.7916
```

- pass · `npm run tauri:build` 共 10 个资产。用隔离 WebView2 目录冷启并重开，主窗与 4310 连接可用，正常关窗后无残留监听或 Runner。打包运行时跨两个项目四次启动完成崩溃回收。实际窗口仅验证生命周期，权限操作由以上组件与 Runner 实测覆盖。
- not_run · 用户实际站点、macOS 中转、打包实窗内完整选模和审批。双平台发行门禁继续 blocked。
- 初测记录 · Windows granular 握手缺少 experimentalApi 时失败，声明能力后完全访问通过。最初的连续对话夹具遗漏交接确认被拒绝，补齐预览摘要后六轮通过。旧符号链接夹具遇到 EPERM，目录联接用 rmSync 清理报 EISDIR，改用 unlinkSync 后通过。

| 本轮脚本或产物 | SHA-256 |
| --- | --- |
| `scripts/cli-routing-smoke.ts` | `b0a1bb513b1641c306dfa2d174c11135fcc00c9c4022b0785b75be52d97031e0` |
| `src-tauri/target/release/Corax-portable-DDjFJX/Corax.exe` | `ac2434cc8a1ef91e89ba73663344ea021e4107772e14d50777de8522e9a14eeb` |
| `src-tauri/target/release/Corax-portable-DDjFJX/asset-manifest.json` | `ff38775cf3d34e1aeee4afeb193e9973bffb570c9d72ffc9a292667109ee328a` |
| `src-tauri/target/release/Corax-portable-DDjFJX/runtime/runner.mjs` | `64878e51a29db008db4e695391e66311285dc27b385f3866cce4fec6dacef9e3` |

## 0198 · Claude Code、Gemini CLI 与中转权限复验

对应[决策 0198](../../decisions/0198-agent-relay-permissions.md)。2026-12-31，Windows 11 x64，Node 24.10.0，4f748ec 加当前工作树，便携包 0.9.0。以下结果更新上方场景 04 和 08，覆盖项目内显式选择的 CLI 目标。脚本使用临时目录、测试密钥与受控协议响应。

- pass · `node --import tsx scripts/cli-compatibility-smoke.ts` 通过 Runner SessionService、SQLite 和真实 CLI 核对模型、站点、认证、工具事件及回执，共 28 次受控请求。错误实例、重复决定均被拒绝。允许前检查文件不存在，单次允许后写入，拒绝与停止后文件仍不存在。Plan 以只读终态结束。
- pass · Claude Code 2.1.352 以 Messages 请求 `claude-sonnet-4-6`。七轮覆盖允许、拒绝、自动接受编辑、自动审查、完全访问、Plan 和等待审批时停止。本次写文件操作在三档自动模式下均执行，原生回调继续生效。
- pass · Gemini CLI 0.73.0 以 ACP 启动，原生请求使用 `gemini-2.5-pro`。六轮覆盖允许、拒绝、自动接受编辑、完全访问、Plan 和停止。普通对话提供三档，后两档仅在用户明确选择后向该 CLI 子进程传递项目信任，单次审批只对应 `allow_once` 或 `reject_once`。
- pass · `node --import tsx scripts/cli-routing-smoke.ts` 通过 Runner WebSocket 驱动 Codex 0.180.0，`gpt-5.4` 同名切站 A → B → A，未确认交接被拒绝，另一个会话独立完成。六轮工具回归与 0197 结果一致。
- pass · 设置 `CORAX_TEST_CLAUDE_LOCAL=1` 后运行下方第一条命令，52/52。Claude Code 额外使用 `claude-sonnet-4-5` 和 Bash 命令，原生 auto 收紧为请求批准，拒绝后未写文件。分支只带到锚点的历史，未包含后续 Plan，继续对话成功，24 项登记资源均已回收。第二条命令 13/13，覆盖同名项目隔离、冷恢复、过期确认、失败及中断交接、三进程同名切站。

```text
node --import tsx --test packages/protocol/test/chat-permission.test.ts apps/desktop-ui/test/composer-agent.test.ts apps/desktop-ui/test/approval-projection.test.ts apps/runner/test/model-routing.test.ts apps/runner/test/approval.test.ts apps/runner/test/gemini-acp.test.ts apps/runner/test/claude-permission.test.ts
node --import tsx --test apps/runner/test/context-isolation.test.ts apps/runner/test/local-handoff-outcomes.test.ts apps/runner/test/local-same-model.test.ts
```

- pass · Chrome 开发组件加载实际权限菜单、选择 Hook 与本地存储，中文 320、1024 和英文 768、1440 像素宽度，菜单右边界均在视口内。按 Claude Code → Gemini CLI → Codex 依次显示 4、3、4 项。Claude 当前轮收紧为请求批准，显示值与派发值一致，结束后恢复自动审查。切至 Gemini 先显示请求批准，明确选择自动接受编辑后切换到新站点仍先请求批准，返回原站点恢复原选择。
- pass · `npm run codex:smoke -- --workspace .` 默认 CLI 两轮各 6 段，stderr 为空。lint、typecheck、build、rust:check、security:secrets、diff --check 通过。security:audit 通过 high 阈值，保留 2 个 moderate。Rust 报告 sha2 未使用。LF 导出副本的 format:check 通过。
- pass · `npm run tauri:build` 核验 10 个资产。对下表便携包运行 `npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-m3uQuU/runtime`，跨两个项目启动四次，策略恢复、崩溃回收、外部数据保留和退出均通过。隔离 WebView2 用户目录启动实际窗口两次，主窗响应并建立连接，退出码均为 0，4310 监听与 Runner 均回收。
- fail · 工作树 `npm run quality:check` 在格式检查报告 999 个文件。单独运行 `npm test`，按文件及用例名与 0197 的 289 项失败比对，新增 0，减少 33。全量门禁仍阻塞。

```text
ℹ tests 1539
ℹ suites 0
ℹ pass 1245
ℹ fail 256
ℹ cancelled 0
ℹ skipped 38
ℹ todo 0
ℹ duration_ms 132348.1556
```

- 初测记录 · Gemini 在隔离用户目录中启动时会回到 default，首个审批选项可能为长期允许。改为核对实际会话和模式并显式匹配单次选项。Claude 测试曾将 auto 的 Bash 操作预期为直接执行，复验按真实回落和审批结果断言。Windows 恢复时 SQLite 路径大小写与进程路径不一致导致分支交接摘要失配，修正后通过。8 项交接测试清理报 EPERM，先关闭 SQLite 后清理通过。默认 Codex 冒烟首次并行运行超时，单独重跑通过。
- not_run · 用户真实中转站、macOS 中转权限、打包窗口内完整选模和工具审批。双平台正式发行门禁仍为 blocked。

| 脚本、产物或本机临时日志 | SHA-256 |
| --- | --- |
| `scripts/cli-compatibility-smoke.ts` | `ee83ecc7a5ae5740bd09bfe2bb8628f6acf738d6174c910f112addd38e2f5387` |
| `scripts/cli-routing-smoke.ts` | `b0a1bb513b1641c306dfa2d174c11135fcc00c9c4022b0785b75be52d97031e0` |
| `src-tauri/target/release/Corax-portable-m3uQuU/Corax.exe` | `7afdd6d9c369fdd0ae6f6b9da81feb3958784456521bd5a1db9fa0b195e862df` |
| `src-tauri/target/release/Corax-portable-m3uQuU/asset-manifest.json` | `df4db04b6909e0e16af7e4380c38e287dbf2a3c99d7d1b04ceeb1b331aaa84df` |
| `src-tauri/target/release/Corax-portable-m3uQuU/runtime/runner.mjs` | `fd2d07ac5e3eb0619ae4134e5baa3ef1cfeed973b7fbe123b12d3e2bbe608743` |
| `apps/runner/test/claude-permission.test.ts` | `5160f5b5b193a0e3d7beab58c328f870d1ac461e85d58ab2eabce8e2a90adfc9` |
| `apps/runner/test/local-handoff-outcomes.test.ts` | `4dee327b0d49193bdcbfb91fbac143a83e1716205f8503358dab997ffc6d2573` |
| `%TEMP%/corax-routing-compat198final.log` | `3bf18b6ff5b926bea7862fe554d7d1d897fcc116eafa7854c3945ffb0270f11c` |
| `%TEMP%/corax-routing-route198final.log` | `0b4a1946dddd5ecb2bfcb714ab665484b9a8b6bd5100364c1a45d081f37e405d` |
| `%TEMP%/corax-routing-focus198final.log` | `053a2baa9d9a1d3a9503be31e0d443ef389e6b554b2e6867ceff314df24bb6a1` |
| `%TEMP%/corax-routing-iso198b.log` | `c181300a2c0e46b014d33bd59fe0940b0d746a8336503a9f51e9e0c29e53742c` |
| `%TEMP%/corax-routing-chrome198b.log` | `7dcc4041ef01a67920008ef40b0d506d0293063abcad43918da125f79076876f` |
| `%TEMP%/corax-routing-all198final.log` | `c89e33c12427d740e02337ee52bc6278ee9d6a91f81650faeab3af621fef92e2` |

## 0199 · Windows 全量测试和桌面生命周期复验

2026-12-31，Windows 11 x64，Node 24.10.0，基线 4f748ec 加当前工作树。对应[决策 0199](../../decisions/0199-windows-runner-stability.md)。本节更新 0198 的全量测试、工作树格式检查和场景 06 至 08 的 Windows 结果。

### 原始失败与修复

| 0198 失败表现 | 数量 | 复验内容 |
| --- | --- | --- |
| 删除目录遇到 EPERM | 209 | Runner 在启动或监听失败时也释放会话和历史库。测试结束先关闭活跃 Runner 和 SQLite，最后清理临时目录。 |
| 断言失败 | 32 | Windows 持久化键和交接摘要按规范路径计算，搜索与会话返回真实路径。发布增量前核验连接修订和凭据，换密钥后旧流停止。按平台核对 CLI 握手、报告与权限。 |
| 创建文件符号链接遇到 EPERM | 9 | 优先使用文件符号链接，本机缺少创建权限，使用 NTFS 目录联接验证重解析点及断链拒绝。相关 24/24。 |
| 移动工作区遇到 EPERM | 4 | 将正在使用的历史库放在项目目录外，实际移动并替换工作区，复验审批和崩溃恢复。相关 36/36。 |
| 等待超时、Git 初始化失败 | 各 1 | 复验异步回执与 Git 工作树。临时仓库隔离换行转换，并使用 Windows 支持的初始化参数。 |

- pass · 在当前 Windows 工作树运行 `npm run quality:check`，lint、format:check、npm test、typecheck、build、security:secrets 和 security:audit 均通过。Prettier 按单文件统一换行符，支持 CRLF 和 LF。审计按 high 阈值通过，保留 2 项 moderate。
- pass · 按用例名和出现次数对照 0198 全量日志，原 256 项均进入通过列表，38 项跳过与上轮一致。新增 Windows 未开放原生 Plan 时的拒绝测试。支持 Plan 的测试适配器另行验证只读回合拒绝写入，相关 21/21。
- pass · `npm run rust:check`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo test --offline --manifest-path src-tauri/Cargo.toml`（25/25）和 `git diff --check`。Rust 报告已有 sha2 未使用警告。

```text
ℹ tests 1540
ℹ suites 0
ℹ pass 1502
ℹ fail 0
ℹ cancelled 0
ℹ skipped 38
ℹ todo 0
ℹ duration_ms 144027.8318
```

### 真实 CLI 与受控站点

- pass · `node --import tsx scripts/cli-routing-smoke.ts`，Codex 0.180.0 使用 gpt-5.4 同名切站 A → B → A。分别检查站点、模型和授权。交接未确认时阻止派发，挂起 A 时 B 能独立结束。复验 0197 的六轮权限、取消和停止。
- pass · `node --import tsx scripts/cli-compatibility-smoke.ts`，Claude Code 2.1.352 七轮、Gemini CLI 0.73.0 六轮，共 28 次受控请求。核对站点、模型、凭据、增量文本、允许、拒绝、自动模式、Plan 和停止。拒绝、Plan 和等待审批时停止均无写入。
- pass · 设置 `CORAX_TEST_CLAUDE_LOCAL=1` 运行 `node --import tsx --test --test-reporter=tap apps/runner/test/claude-permission.test.ts`，2/2。`npm run codex:smoke -- --workspace .` 使用本机默认配置，stdio 两轮各 6 段，stderr 为空。
- 初测记录 · 与其他构建或全量测试并发时，Codex 脚本曾等待 Runner 消息超时，Claude 首次版本探测未得到版本。保留超时和版本校验，单独重跑均通过。

### Windows 便携包

- pass · `npm run tauri:build` 预检 10 个资产。`npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-PuMLCJ/runtime` 在两个项目间启动四次，验证策略恢复、崩溃回收、外部数据保留与退出。使用隔离 WebView2 数据目录冷启、关窗、重开并再次关窗。两次主窗均响应，连接到对应子进程，退出后 Runner 和 4310 监听均已回收。
- not_run · 当前包内通过原生文件选择器切项目并连续对话、打包实窗完整选模和审批、用户实际中转站、系统凭据轮换、Windows 文件符号链接和 macOS 验收。双平台正式发行门禁仍为 `blocked`。

```text
{"check":"packaged-lifecycle","version":"0.9.0","launches":4,"projects":2,"policyRestored":true,"policyScope":"corax","crashReclaimed":true,"unknownRetained":2,"externalUserDataRetained":true,"turns":0,"shutdown":true}
{"launch":1,"app":28544,"window":{"value":3407938},"ready":true,"responding":true,"runner":36624,"webview":true,"connections":1}
{"exit":0,"listening":false,"runnerLive":false}
{"launch":2,"app":2080,"window":{"value":1311250},"ready":true,"responding":true,"runner":37412,"webview":true,"connections":1}
{"exit":0,"listening":false,"runnerLive":false}
```

| 脚本、产物或本机临时日志 | SHA-256 |
| --- | --- |
| `scripts/cli-compatibility-smoke.ts` | `ee83ecc7a5ae5740bd09bfe2bb8628f6acf738d6174c910f112addd38e2f5387` |
| `scripts/cli-routing-smoke.ts` | `b0a1bb513b1641c306dfa2d174c11135fcc00c9c4022b0785b75be52d97031e0` |
| `src-tauri/target/release/Corax-portable-PuMLCJ/Corax.exe` | `e6b00657e19dc5ccfdeb458a04ded065feada271ed21a6401096159152231322` |
| `src-tauri/target/release/Corax-portable-PuMLCJ/asset-manifest.json` | `fe51c6ec11673303e6548d9d50acb68551e9976c20549dddb8261d667411e1b4` |
| `src-tauri/target/release/Corax-portable-PuMLCJ/runtime/runner.mjs` | `6d80f8722ba5ee07dbf2b401eeecac29000be2894f431938274692b702176723` |
| `%TEMP%/corax-routing-stab-quality.log` | `e2671bdbae2e9053a636bff2e8493d7e1fae3209fb56a7a57ae24c56afa43e7b` |
| `%TEMP%/corax-routing-stab-rusttest.log` | `4db3881d26aa25b2ec4ca94a986c020d7f11b5f2918d334948b283dc1928c51c` |
| `%TEMP%/corax-routing-stab-codex2.log` | `a357b3d9ca93dd9ef52a56a381b0d5b47fa77c85c7630a8a96af8bcabb7afdb7` |
| `%TEMP%/corax-routing-stab-compat2.log` | `197f13a4c50a483f665dad85f66da20872258928e45cad50835d631c8189cbfb` |
| `%TEMP%/corax-routing-stab-default.log` | `cdec8423e1a6621b8c35669f4feb732ed34eed7976df3b3f0eda32b6b6de2747` |
| `%TEMP%/corax-routing-stab-claude.log` | `bb215f778ad10c7d4c4a0f9aad55d5ece949200a5ceb56902aaa159b3f713837` |
| `%TEMP%/corax-routing-stab-tauri.log` | `084d1e782ad66375026e9700d165239c5badc53ec97bf154c7b4c4c923f8eb36` |
| `%TEMP%/corax-routing-stab-syml.log` | `259b51b84fec2e2764f25d7ba0b1d9be95f33104fc5f5b91d96e4018788dd34e` |
| `%TEMP%/corax-routing-stab-wire3.log` | `589b4427d5eeb4c81dbd8b08276158d0c9dda5822661d961f2dec6e047eeb411` |
| `%TEMP%/corax-routing-stab-git.log` | `d3c836a107ae75d141552eee22c309fe8da603ab60b01c08fb1876d666709f88` |
| `%TEMP%/corax-routing-stab-move2.log` | `50a54528d5a79f859ebb6166f193c06ad4fcad6fd6e30e0e2df2aeb9ee1e2f73` |
