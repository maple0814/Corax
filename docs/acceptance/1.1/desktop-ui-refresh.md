# Corax 1.1 · 桌面界面更新验收

2027-01-01 · Windows x64 · Node 24.10.0 · Codex CLI 0.180.0 · 桌面包 0.9.0。基线为 `0aa49e2`，版本查询由 `8bd5ac7` 引入。桌面界面与本记录同次提交。范围见[更新计划](../../PLAN_1.1-desktop-ui-refresh.md)，版本源与权限见[决策 0211](../../decisions/0211-desktop-version-checks.md)。

## Windows 便携包

- **pass**　串行运行 `npm run tauri:build`，生成 `src-tauri/target/release/Corax-portable-ToaPOw`，11 项资产预检通过。`asset-manifest.json` SHA-256 为 `11f77d3f5095641586378e7b191423bb4892004a59e05878b25cb346a2d01396`。`Corax.exe` 为 `e27ee37055f6dc3e20ab2a1264813f74f7a89e8cc7b43364cf99dd265b159617`。
- **pass**　使用两个独立 WebView2 配置目录启动便携包。英文窗口 1440 × 920，点击齿轮，通用显示 6 个预设，依次打开 Agent management、Relays、About。Esc 返回对话，Ctrl + 逗号重开设置，搜索 API Key 后回车进入 Relays。两次均有 1 个随包运行时子进程，窗口可响应。按本次启动记录核对 PID、路径与启动时间，关闭主窗口后退出码均为 0，子进程退出。
- **pass**　第一次检查确认 Gemini CLI 0.73.0 和 Grok Build 1.0.112 有更新。第二次 Codex 0.180.0 已为最新，Claude Code 显示 2.1.352 → 2.1.358，兼容性尚未验证。此时 Gemini 和 Grok 的发布源检查失败，左下角仅出现一个更新按钮。打开详情并按 Esc，焦点回到该图标。
- **blocked**　这台机器未发现 Antigravity，暂缺可靠的同渠道发行源。Corax 返回版本信息不足，实际存在适用新版时的提示只做了受控验证。安装识别以系统 PATH 和所选入口附近的包元数据为准，多安装路径展示与非 npm 安装的版本核验仍待补齐。

## 场景核对

用隔离 Chromium 加载桌面实际组件，注入示例项目 Atlas、两站 gpt-5.4、会话记录、版本响应和只读差异。中文深色、英文浅色各执行一遍。模型检测按控制器收到的模型身份计数，一个模型可对应多个接口。

| 场景         | 结果与边界                                                                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 左下角       | **pass**　228 像素侧栏依次展示两项、六项和零项更新。七个按钮处于一行，内容宽和可用宽均为 227 像素。详情复查后移除图标，Esc 回到齿轮。                                          |
| 版本边界     | **pass**　前端校验未安装、缺版本、同版、降序、跨位数、预发行和检查失败。Rust 校验包名、正式版本、平台限制和缺少资产。多安装版本对照为 **not_run**。                            |
| 工作区与导航 | **pass**　全仓回归覆盖工作区隔离、晚到事件与会话恢复。真实项目运行中 A → B → A、系统通知定位和草稿滚动联合复测为 **not_run**。                                                 |
| 选模与交接   | **pass**　1024 × 640 展开选模，左侧 Codex，右侧两条 gpt-5.4 分别显示中转站 A、B。方向键移至 B，按钮仍显示 A，Esc 收起。真实双站连续计费回合和取消请求计数为 **not_run**。      |
| 权限与审批   | **pass**　运行已有自动化，覆盖 Codex 中转站权限菜单、Claude 和 Gemini 审批归属与交接约束。五个 Agent 的全部实机版本权限组合为 **not_run**。                                    |
| 阅读与资源   | **pass**　主窗显示 Markdown 和实际回合身份。从概览打开活动后返回，选择另一回合再点文件变更，显示对应文件和三行差异。长会话性能基线、真实资源停止及断线联合走查为 **not_run**。 |
| 设置与偏好   | **pass**　从通用切换潮汐，外观同步选中。设置搜索 API Key 进入中转站，带预设目标打开设置后焦点落在主题控件。六套明暗及重开专项见计划第 4.1 节。                                 |
| Agent 与连接 | **pass**　展开 Codex，打开关联站点后返回，展开行与焦点恢复。真实凭据导入与跨项目写入复测为 **not_run**。                                                                       |
| 按需检测     | **pass**　每站 300 个候选，含一个已加入项。新增勾选 5 项，切站往返，确认前 0 个检测命令。确认后只收到 model-0 至 model-4。回写成功结果再勾 2 项，累计恰为 model-0 至 model-6。 |
| 扩展与作用域 | **pass**　沿用独立 MCP、技能、Hooks、Computer Use 入口和全仓自动化。真实项目切换后逐项复测为 **not_run**。                                                                     |
| 键盘与焦点   | **pass**　核对搜索回车、上下站点导航、版本弹窗 Esc 和 Agent 返回。原生输入法与屏幕阅读器联合验证为 **not_run**。                                                               |
| 尺寸         | **pass**　1024 × 640、1280 × 800、1440 × 920 下，通用、Agent、中转站、关于的主要容器均无横向溢出。多 DPI 拖动为 **not_run**。                                                  |

## 质量门禁与重试

- **pass**　首轮 `npm run quality:check` 通过。增加历史回合选择时，ESLint 拦截直接使用 details 和 summary，改用仓库 Disclosure 后复验通过。最终一轮 1,537 通过、38 跳过、0 失败，类型、生产构建、敏感信息检查通过。输入框按钮移位和站名宽度另跑 ESLint、Prettier 与组件窗口验证。
- **fail → pass**　最终一轮的 npm audit 请求被重置，原命令退出 1。单独重跑 `npm run security:audit` 返回 0，仍有两项 moderate，门槛为 high。
- **pass**　`npm run rust:check` 通过，既有 sha2 依赖未使用警告仍在。`cargo test --offline --manifest-path src-tauri/Cargo.toml --quiet` 通过 27 项。`npm run codex:smoke -- --workspace .` 使用真实 app-server stdio，双轮各收到 6 个流式增量，stderr 为空。桌面新建真实对话发送为 **not_run**。
- **fail → pass**　首次 Tauri 打包与另一次前端构建并行，静态文件被替换导致 generate_context 找不到资源。完成前端构建后串行打包成功，见上方资产摘要。
- **blocked**　`npm run desktop:smoke -- --settings-ui` 在 Windows 返回 `macos_required`。macOS 窗口、安装包及跨平台发行验收仍待相应环境。

## 截图与摘要

| 受控组件截图                                                      | SHA-256                                                            |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| [desktop-ui-agents.png](../../assets/desktop-ui-agents.png)       | `f8cc89d49e38442c5b984f5778d8cbc476554fa5d0c40b10df2bb814829f952c` |
| [desktop-ui-diff.png](../../assets/desktop-ui-diff.png)           | `49869f6dc5fc796d67f2eb42848cb759c277903882a75270c7cb17e8cef0173e` |
| [desktop-ui-general.png](../../assets/desktop-ui-general.png)     | `7829923f7e209a00d5832c2294be223acc189acb5cca3835d35723bddcf8c833` |
| [desktop-ui-overview.png](../../assets/desktop-ui-overview.png)   | `08c4b568d10594c588505497843cd0a5fc060a3c15e96e579e0a5c6133599799` |
| [desktop-ui-picker.png](../../assets/desktop-ui-picker.png)       | `06ce9561ccf1cbb29dec3fe56f1de43e6870f0582b8df498dc26d59348d896bd` |
| [desktop-ui-providers.png](../../assets/desktop-ui-providers.png) | `400992cf95e7cd98e21d40c19d628a90bcc252c300bf33532aae2a2a3356e360` |

本次会话验证目录 `01a2cb59-7f9e-79b3-8692-3aafa624b046` 中的本地日志摘要如下。

| 文件                   | SHA-256                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| qualityrefresh.log     | 2924081d0afe7cb67445239f8517abe22029ae7312beff664cef0beae85f3086 |
| finalquality.log       | 0435a2fca035a38bcac2d29ef3d9ce39affe15eae9983e799441d32637114949 |
| auditRetry.log         | 90b2b3459c43ce857c72bae7ba741eb6b04523453314fe6686a494aac6129ceb |
| rustgate.log           | 4ae346d10f73602b155eeeeba3936295d0111e2f1c441f4fce51e93762e31637 |
| rustfinal.log          | 7b0f2792794f1bbde8a9708fb857a24fd22fda446f731243acfe10d53c21c05e |
| codexrefresh.log       | cdec8423e1a6621b8c35669f4feb732ed34eed7976df3b3f0eda32b6b6de2747 |
| buildrefresh.log       | bad875a21b2bc21d6179436fe5493b4c3e7b9a9dc7229f8a19df12394f73a4d9 |
| finalbuild.log         | 4f3b3d92e7fbdb7f2b52232d8b22ac5431a4c9514f5489a962adc135b5782a0a |
| windows-ui-results.txt | 5503e46735513870896fbdc650287f4decda0bb5f8232e7955ede9001e64946d |
