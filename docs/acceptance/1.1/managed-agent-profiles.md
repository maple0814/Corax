# 0210 · Corax 受管 Agent 与多 Agent 工作台验收

2027-01-01，Windows x64，Node 24.10.0，Tauri 2.10.3，工作树基线 4f748ec。范围见 [0210 决策](../../decisions/0210-managed-agent-profiles.md)。本次构建沿用项目包版本 0.9.0、协议 v1。1.1 是计划及验收目录。

## 六项交付与验证

| 项目 | 使用与验收结果 |
| --- | --- |
| 来源与单项覆盖 | 项目、设备、共享项显示来源、作用域、拥有者。项目键绑定工作区。同名条目可分别隐藏。Codex 中转按配置和服务名收紧 MCP 与 Computer Use 启动权限，已删除的服务跳过。内置审阅可禁用、沿用全局设置或仅用本地清单。其他第三方扩展由对应宿主管理。 |
| 健康 | 扩展总览按需显示“扩展需要处理”、读取异常来源、配置异常和 MCP 错误。发现刷新和显式复测独立。内置 MCP 通过固定清单合同检查。 |
| 能力矩阵 | 项目工具的模型页按精确路由展示 Provider、模型、Agent、实测版本、检测状态、有效权限、Plan、工具、MCP、技能及受管限制。测试使用两个同名 gpt-5.4 站点和本机模型，A 限请求批准，B 缺少运行时声明时显示未知。 |
| 生命周期 | 右栏按会话显示中转进程、子 Agent、编排、评估与 MCP，项目终端按项目读取元数据。测试覆盖空闲期限、释放、MCP 重启、旧代次拒绝、进程停止和命令重启预览确认。 |
| 受管配置 | 设置 → 模型分配。按完整路由启用一份命名配置，保存采用应用级 SQLite 事务与修订号冲突检查。主执行器及工作执行器快照参与编译摘要。审阅后修改受管配置，旧修订派发被拒绝，执行调用和 run 记录均为零。配置整体修订变化需要重新审阅。 |
| 辅助模型与输出 | 终端选区、交接预览或模型页输入经用户编辑并点击后提交。工具、摘要只列支持独立文本处理的中转路由。真实 Codex 中转测试分别仅向 A、B 发送一次。备用模型在对应 Agent 分组内标出，手动改选，跨站沿用交接确认。内置清单和 Corax 中转网关检查输出。对 Responses、Messages、Gemini 工具结果实行单项 32 KiB、累计 128 KiB、嵌套深度与二进制限制，敏感数据按策略阻止或脱敏。 |

## 工程与运行时

- npm run quality:check 最终通过。1572 项中通过 1534，跳过 38，失败 0。lint、格式、类型、构建及敏感信息扫描通过。一次复测的审计阶段退出 1，单独复测和最终全链通过。依赖审计保留 minimatch 与 @isaacs/nonrecursive-glob-match 两项中等风险。Rust 离线检查及 25 项测试通过，保留 sha2 未使用警告。git diff --check 通过。
- npm run codex:smoke -- --workspace . 验证 Codex 0.180.0 app-server stdio 两轮，各 6 个增量。五个中转测试脚本通过 node --import tsx 运行，使用受控端点。cli-routing-smoke 验证 A → B → A、拒绝交接、独立并发、同线程三轮、权限、受管配置和资源释放。首次停用已删除的 MCP 导致 invalid transport，修正为匹配实际声明。只改进程参数仍能启动测试服务，补齐 thread/start 覆盖后连续两次通过，测试配置内容一致，启动标记不存在。
- cli-compatibility-smoke 覆盖 Claude SDK、Gemini CLI 0.73.0 连续对话、审批、停止、委派、隔离工作树。grok-compatibility-smoke 覆盖 Grok Build 的审批、拒绝、停止与重建。antigravity-compatibility-smoke 和 agent-switch-smoke 首轮因缺少 agy.exe 失败。隔离目录临时加载经官方 SHA-512 验证的 1.6.7 后通过，程序已清理。隔离文本回合遇工具调用按预期失败。同一会话依次切至 Codex、Claude Code、Gemini CLI、Antigravity、Grok Build、Codex，每轮一次请求，六轮完成。
- npm run tauri:build 通过。Windows 便携包位于 src-tauri/target/release/Corax-portable-PnYhiG，11 项资产预检通过。npm run desktop:runtime -- --lifecycle src-tauri/target/release/Corax-portable-PnYhiG/runtime 通过，两个隔离项目、四次启动、策略恢复、崩溃回收、保留两项未知资产和外部数据、退出完成。此检查对话轮数 0。
- npm run desktop:smoke -- --settings-ui 在 Windows 返回 macos_required。采用独立 Tauri/WebView2 夹具，真实桌面组件和样式配合受控服务回执。仅重跑 reopen 时因上轮已恢复显示而缺少预置条件，完整 seed → reopen 复测通过。八个界面在 320、768、1440px 共 24 次布局检查通过。真实第三方站点、完整便携包窗口对话、macOS 以及双平台签名和安装生命周期尚未验证。

## SHA-256

~~~text
Corax.exe dbf709c31e9ecaab7839346a855ac7890d6b29b111cbfd2a63389aeb7aa9f6e4
asset-manifest.json fd6209c78e7e6c7642907a82bc2b3285494717a93a0d4def2216de689c7e9052
runtime/runner.mjs db4d8224267b175083d6599f98bac11b70dfe04772e297943b95bebb04d3e793
scripts/cli-routing-smoke.ts 0e9f34cddd73c886747b384c38029f887bf486115d626cb6c2844023f0669320
apps/runner/test/managed-agents.test.ts 4c460be1c6fd47e3c43199a3220b63c1de969b00ab12eb309f553117e760598a
fixture.tsx 09f0dc476ce3a52cf6d573f8cf3ffb7c6844c5816902c84d9c900d2e92c8e8be
WebView2 fixture 16016c41be10bf6d1d3423f32ab9f29446a680881ff31ba85c2a9716d306e8b2
~~~

## Windows 隔离窗口回执

~~~text
fixture pid 22324
mode start
pass legacy disabled before exit
fixture pid 42488
mode start
reopen legacy off and runtime fields present
size 320
layout {"page":"settings","width":320,"nodes":15,"overflow":[],"clipped":[]}
size 768
layout {"page":"settings","width":768,"nodes":15,"overflow":[],"clipped":[]}
size 1440
layout {"page":"settings","width":1440,"nodes":15,"overflow":[],"clipped":[]}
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
profiles ["Provider\nA\nAgent\nCodex\n检测\n已加入\n运行时声明\nCodex 0.180.0\n受管 Agent 配置\nStation A · 编排仅允许读取\n权限\n请求批准\nPlan\n未声明\n工具调用\n支持\nMCP\n未声明\nSkills\n未声明","Provider\nB\nAgent\nCodex\n检测\n已加入\n运行时声明\n未知\n权限\n未知\nPlan\n未知\n工具调用\n未知\nMCP\n未知\nSkills\n未知","Provider\n此设备\nAgent\nCodex\n检测\n本机模型目录\n运行时声明\nCodex 0.177.4\n权限\n只读\nPlan\n支持\n工具调用\n未声明\nMCP\n未声明\nSkills\n未声明"]
size 320
layout {"page":"models","width":320,"nodes":16,"overflow":[],"clipped":[]}
size 768
layout {"page":"models","width":768,"nodes":16,"overflow":[],"clipped":[]}
size 1440
layout {"page":"models","width":1440,"nodes":16,"overflow":[],"clipped":[]}
size 320
layout {"page":"editor","width":320,"nodes":14,"overflow":[],"clipped":[]}
size 768
layout {"page":"editor","width":768,"nodes":14,"overflow":[],"clipped":[]}
size 1440
layout {"page":"editor","width":1440,"nodes":14,"overflow":[],"clipped":[]}
size 320
layout {"page":"profiles","width":320,"nodes":10,"overflow":[],"clipped":[]}
size 768
layout {"page":"profiles","width":768,"nodes":10,"overflow":[],"clipped":[]}
size 1440
layout {"page":"profiles","width":1440,"nodes":10,"overflow":[],"clipped":[]}
filter Station A => Files,Legacy,Project
size 320
layout {"page":"override","width":320,"nodes":14,"overflow":[],"clipped":[]}
size 768
layout {"page":"override","width":768,"nodes":14,"overflow":[],"clipped":[]}
size 1440
layout {"page":"override","width":1440,"nodes":14,"overflow":[],"clipped":[]}
size 320
layout {"page":"board","width":320,"nodes":7,"overflow":[],"clipped":[]}
size 768
layout {"page":"board","width":768,"nodes":7,"overflow":[],"clipped":[]}
size 1440
layout {"page":"board","width":1440,"nodes":7,"overflow":[],"clipped":[]}
size 320
layout {"page":"command","width":320,"nodes":7,"overflow":[],"clipped":[]}
size 768
layout {"page":"command","width":768,"nodes":7,"overflow":[],"clipped":[]}
size 1440
layout {"page":"command","width":1440,"nodes":7,"overflow":[],"clipped":[]}
fallback B selected once
pass profile create, duplicate, effective permissions, override, manual summary B, release and command confirm
~~~
