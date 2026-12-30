# 云笺与夜航 · 本地开发验证

环境：macOS arm64、Corax 0.9.0 工作树、Node 24.14.1、Codex CLI 0.177.4。UI 检查使用隔离的 Chrome 配置和桌面 Vite 开发入口，阻断 Runner 请求，未写用户外观偏好。

- `theme-select` · `pass`：打开设置 → 外观，用 Enter、空格切换，模拟系统明暗变化。系统模式随系统，手动选择保持固定。两套主题分别点击六个强调色，预览的画布和发送按钮计算颜色均与主界面相符。选夜航与森林后重载仍选中；恢复默认后回到跟随系统与靛蓝。
- `theme-layout` · `pass`：在中文、英文下分别切换两套主题，窗口宽 320、768、1440px，检查主题和强调色按钮、标签、预览无横向溢出。按标准主题不透明色值计算，正文与画布的对比度为云笺 10.82:1、夜航 12.27:1，六种强调色中按钮前景与背景最低分别为 6.17:1、9.13:1。该读数不代替全界面无障碍审计。
- `theme-desktop` · `fail`：`npm run desktop:smoke` 首次 `wait_timeout_startup`，独立复跑通过三宽度检查，随后在 `scripts/desktop-history-smoke.js:69` 的 `summary_assistant_count` 停止。两次均确认进程退出、端口关闭、测试实例已清理。原生主题步骤未执行，Windows 未测。
- `quality` · `pass`：`npm run quality:check` 首次 1466/1470，四项 Runner 重启或冷恢复用例失败；独立复跑 1470/1470，构建与扫描通过，依赖审计报告一项中危 minimatch。`npm run rust:check`、`npm run codex:smoke -- --workspace .`（两轮）与 `npm run tauri:build` 通过。macOS 包 `Contents/Resources/asset-manifest.json` SHA-256：`82b6af53366433acac8098ae0c3e8c67ae787ec8647e849abdedb8e080e3778b`。

本机截图目录：`~/.codex/visualizations/2026/12/28/01a2ba56-0bac-7f22-9761-5689219df872/`。在上述开发窗口以默认靛蓝、中文、1440 × 940 选择相应主题，截取 `.settings-page`。

- `corax-appearance-light.png` SHA-256：`1df6589bd526c775a189692809c38ccbfc99d0074d8577460b7ad51703708d25`
- `corax-appearance-dark.png` SHA-256：`ca4737adb36d74e4b8c47b160ddb393645927eb4d66f12bff131732f51dc6af8`
