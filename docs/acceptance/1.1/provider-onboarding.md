# CP11-PA3 · 首次模型连接引导验收

范围见 [计划](../../PLAN_1.1-model-agent-classification.md) 和 [0175](../../decisions/0175-provider-onboarding.md)。以下为 macOS arm64 的本地检查，不能替代 Windows 发行验收。

## 受控窗口回归

使用桌面 UI、独立回环 WebSocket、真实 Providers 服务及临时 SQLite；本机发现、模型目录 HTTP、凭据库和工作区回复使用替身。未提交生产凭据、未调用外部付费模型。测试在开发窗口中进行，未接管用户已有的 Provider 数据。

| 场景 | 操作及结果 |
| --- | --- |
| 首次、跳过与返回 | 全局空配置启动只有 list，未挂载设置页或工作台。稍后配置、重载、空工作台重进通过。已有连接无需进引导；从「设置 → 模型提供方 → 配置引导」重开并直接退出，默认模型不变。 |
| 本机 | 点击后读取、展开模型预览，取消勾选 Claude Code 后只写入 Codex。导入后中断再启动恢复到选模型；选择非首项再启动仍保持。Claude Code 目录不能单独作为原生默认执行目标。 |
| API | 探测后未写凭据，修改密钥清除预览；再次测试并保存后选择 DeepSeek 模型，核对完整连接引用。未提交表单重载不恢复密钥，引导进度不含连接信息。 |
| 实际发送请求 | 在模拟工作区检查桌面端发出的 turn.send：本机为 Codex 和所选模型、当前目录报告的 high；远程为完整模型引用及配置的 high。目录移除本机默认模型后禁发，没有改发其他模型。未将此项作为外部模型执行成功的证明。 |
| 异常与布局 | 存储读取失败显示重试，恢复后进入欢迎页。检查 320 / 768 / 1440 px、中英切换、浅色与深色路径。 |

## 自动化及桌面门禁

- npm test：1,487 通过，1 跳过（可选本机 Claude Code 场景），0 失败。调整远程发送后，另跑 onboarding、composer-models、runner-wire、providers 四组测试，60 项通过。
- npm run typecheck、lint、改动文件 Prettier、Rust 离线检查与 rustfmt、敏感信息扫描通过。依赖审计未发现高危问题，报告 minimatch 一项中危。
- npm run codex:smoke -- --workspace .：本机 Codex app-server 两轮流式文本通过；不代表本次引导完成了新账户 OAuth 或真实第三方 API 登录。
- npm run quality:check 未整体通过：全仓格式检查报告 apps/desktop-ui/test/local-history-window.ts 和 scripts/local-history-window.js，不在本次修改范围内。
- npm run desktop:smoke 两次在冷启动检查完三个宽度后停于 wait_timeout_channel_settings，退出时已确认进程及端口释放。未通过完整的 Tauri 冷启动和重启门禁。
- npm run tauri:build：macOS arm64 前端、Runner、Corax.app 和 12 项资源预检通过。最终包已通过 codesign --verify --deep --strict；未执行 Windows 构建或公证。
