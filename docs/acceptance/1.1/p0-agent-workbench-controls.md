# P0 · Agent 工作台控制与运行资源

本记录对应 [0209](../../decisions/0209-p0-agent-workbench-controls.md)，覆盖扩展来源与单项控制、扩展健康、模型能力矩阵、受管运行资源状态和多 Agent 事件边界。

## 开发范围

- Discovery 支持 MCP、Skill、Hook 和 Computer Use 的来源、作用域、拥有者与稳定显示 key。旧四字段 Discovery 仍可解码。
- 设置页支持按类别关闭发现，并保存单项扩展开关。关闭记录只影响 Corax 的发现列表和设置界面，不修改第三方 Agent 配置。
- 扩展总览汇总本机发现失败、部分读取、MCP 检查失败、配置无效和阻止状态。重新检查连接需用户显式触发。
- 模型页使用实际 Provider、模型检测结果和 Agent Profile 组成能力矩阵。缺少实测 Profile 时显示未知，不从模型名称推断权限或工具能力。
- `session.status` 返回后台任务、中转会话、MCP 会话、子 Agent、待审批、待用户输入和回收状态的有界快照。计数来自受管服务，未扫描或终止外部进程。
- Codex、Claude Code、Gemini、Grok Build 和 Antigravity 的权限路径继续绑定选中的运行时和当前回合。中转 Codex 的权限选择回归测试通过。

## 初次自动化门禁（修正前）

| 门禁                   | 结果                                      |
| ---------------------- | ----------------------------------------- |
| `npm test`             | 通过，1560 项，1522 通过，38 跳过，0 失败 |
| `npm run typecheck`    | 通过                                      |
| `npm run lint`         | 通过                                      |
| `npm run format:check` | 通过                                      |
| `npm run build`        | 通过                                      |
| `npm run rust:check`   | 通过，保留已有 `sha2` 未使用依赖警告      |
| `npm run tauri:build`  | 通过，生成 Windows 便携包                 |
| `git diff --check`     | 通过                                      |

## 复验 · Windows x64

基于 `4f748ec` 的工作树，Node 24.10.0，Corax 0.9.0，协议 v1。旧条目与新条目共用显示指纹。设备最多隐藏 128 项。来源、作用域、Agent 筛选在有多个选项时出现。Cursor 目录显示其真实来源。工具和权限来自对应运行时声明，本机目录条目单列来源。回收计数仅纳入所属会话的受管资源，编排步骤与评估占用计入后台任务。中转会话保留期间可见，空闲释放后归零。

| 检查                                                                                                   | 状态    | 预期及实测                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 旧协议、本机偏好、同名站点、状态条及资源生命周期                                                       | pass    | 首次新增的组件测试因正则转义错误无法编译。修正后专项 64/64 通过，覆盖旧条目隐藏与重新读取、非法与重复 key、同名模型隔离、失败复测、审批与输入、迟到子事件、并发会话及回收。 |
| `npm test`                                                                                             | pass    | 1566 项中 1528 通过，38 跳过，失败和取消均为 0。                                                                                                                            |
| `npm run typecheck`、`npm run lint`、`npm run format:check`、`git -c core.safecrlf=false diff --check` | pass    | 类型、ESLint、Prettier、Rust 格式及差异检查通过。                                                                                                                           |
| `npm run security:secrets`、`npm run security:audit`                                                   | pass    | 扫描 2055 个文件无发现。首次审计发生 ECONNRESET，重试达到 high 门槛，minimatch 和 @isaacs/nonrecursive-glob-match 各有一项中等风险。                                        |
| `npm run codex:smoke -- --workspace .`                                                                 | pass    | 本机 Codex CLI 0.180.0，默认模型（脚本未报告型号），真实 app-server stdio 两轮分别收到 6、6 个增量，文本校验通过。                                                          |
| `npm run rust:check`、`npm run tauri:build`                                                            | pass    | 离线检查保留 sha2 未使用警告。构建含 npm run build 与运行时打包，11 个资产预检通过。                                                                                        |
| `npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-tFygPN/runtime`        | pass    | 打包 Runner 在两个隔离项目启动四次，策略恢复、崩溃回收、保留两个未知资产与外部用户数据、退出均通过。此夹具对话轮数为 0。                                                    |
| `npm run desktop:smoke -- --settings-ui`                                                               | blocked | Windows 环境返回 macos_required。两平台实际窗口的单项开关冷启动、320/768/1440px 布局和真实跨站资源变化为 not_run。                                                          |

### 证据与复现

- Windows 构建目录为 `src-tauri/target/release/Corax-portable-tFygPN/`。文件 `Corax.exe` SHA-256 为 `8fabd0c69b3d989ceaddf055c093a48fb4b9413b294eb7fc81060d505a4ce9ee`，`asset-manifest.json` 为 `269acd98a30257f6361a0b6ee9cda7a92ee384b9a9e1112800cda97a501444fb`。
- 专项采用受控站点回执、内置只读 MCP、模拟原生事件和静态组件渲染。运行下方命令可复核。

```text
node --import tsx --test apps/runner/test/child-lineage.test.ts apps/runner/test/user-input.test.ts apps/runner/test/context-isolation.test.ts apps/runner/test/extensions.test.ts apps/runner/test/live-sessions.test.ts apps/runner/test/studio.test.ts apps/desktop-ui/test/workbench-resources.test.ts apps/desktop-ui/test/preferences.test.ts packages/protocol/test/protocol-compat.test.ts apps/runner/test/execution.test.ts
```

## 补验 · Windows Tauri/WebView2 隔离组件

- 内置浏览器访问本机夹具时，插件缺少所需网络策略，状态为 blocked。随后用 Tauri 2.10.3 的隔离测试窗口加载同一工作树的桌面组件与样式，使用独立的 WebView2 数据目录。Vite 6.4.6 构建，Cargo 离线构建开启 custom-protocol，依次运行 seed 和 reopen 两个进程。两个进程均以 0 退出，专项测试复跑 64/64 通过。
- 测试使用真实的 `usePreferences`、`ExtensionPanel`、`Insights` 和 `RuntimeStatus` 组件，发现、MCP、模型与会话数据由夹具提供。临时夹具源码 SHA-256 为 `cfc5a05e4865f8a4e41e069facddfa2f768dc66a3e18528081705c46e0856142`，测试程序为 `ca91a56bfed5b39544c50472b061c33bd488f1c9799c0188dfbeee986f577603`。下方保留测试回执，本文件的 SHA-256 见验收索引。
- 单项偏好和筛选 pass。首次启动关闭仅有四个字段的 Legacy，第二次启动时检查开关和扩展总览。Legacy 仍关闭，总览中仅展示其他条目。恢复开关后总览再次显示 Legacy。逐项选择 Codex、.mcp.json 和本机，重置各筛选器后均恢复三条记录。
- 健康与复测 pass。首次检查连接返回失败，切换至总览后同时展示发现不完整和连接失败。刷新发现只解除第一项，显式重新检查连接后解除第二项。共调用两次连接检查。
- 同名模型与运行状态 pass。对 gpt-5.4 分别提供 A 站、B 站与本机配置，检查权限和运行时版本。B 站缺少运行时声明时显示未知。提供活动资源快照后状态条显示子 Agent 和待输入数量，归零且回收就绪时隐藏。
- 布局 pass。三页分别设置 320、768、1440 CSS px 的实际内容区宽度，检查主要容器的滚动宽度与可用宽度之差不超过 1 px，检查按钮、开关、输入框和能力字段水平边界。九组均通过。正式窗口最小宽度为 1024px，完整便携程序内的设置交互、macOS 窗口和真实跨站回合仍为 not_run。

```text
fixture pid 7348
mode start
pass legacy disabled before exit
fixture pid 40088
mode start
reopen legacy off and runtime fields present
size 320
layout {"page":"settings","width":320,"nodes":14,"overflow":[],"clipped":[]}
size 768
layout {"page":"settings","width":768,"nodes":14,"overflow":[],"clipped":[]}
size 1440
layout {"page":"settings","width":1440,"nodes":14,"overflow":[],"clipped":[]}
size 320
layout {"page":"health","width":320,"nodes":11,"overflow":[],"clipped":[]}
size 768
layout {"page":"health","width":768,"nodes":11,"overflow":[],"clipped":[]}
size 1440
layout {"page":"health","width":1440,"nodes":11,"overflow":[],"clipped":[]}
recovery discovery refresh independent from explicit MCP retry
filter Codex => Files,Legacy
filter 所有 Agent => Files,Legacy,Project
filter .mcp.json => Project
filter 全部来源 => Files,Legacy,Project
filter 本机 => Files
filter 全部作用域 => Files,Legacy,Project
profiles ["Provider\nA\nAgent\nCodex\n检测\n已加入\n运行时声明\nCodex 0.180.0\n权限\n请求批准 / 自动接受编辑 / 自动审查 / 完全访问权限\nPlan\n未声明\n工具调用\n支持\nMCP\n未声明\nSkills\n未声明","Provider\nB\nAgent\nCodex\n检测\n已加入\n运行时声明\n未知\n权限\n未知\nPlan\n未知\n工具调用\n未知\nMCP\n未知\nSkills\n未知","Provider\n此设备\nAgent\nCodex\n检测\n本机模型目录\n运行时声明\nCodex 0.177.4\n权限\n只读\nPlan\n支持\n工具调用\n未声明\nMCP\n未声明\nSkills\n未声明"]
size 320
layout {"page":"models","width":320,"nodes":13,"overflow":[],"clipped":[]}
size 768
layout {"page":"models","width":768,"nodes":13,"overflow":[],"clipped":[]}
size 1440
layout {"page":"models","width":1440,"nodes":13,"overflow":[],"clipped":[]}
pass restored legacy and zero-count strip hidden
```
