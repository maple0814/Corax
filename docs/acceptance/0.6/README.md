# Corax 0.6 开发态验收

macOS arm64 27 · Node 24.14.1 · Codex CLI 0.177.4 · Rust 1.93.1。命令预期正常退出且满足下表要求，日志为本机临时摘要，SHA-256 按当次文件计算。

CP06-1/2/3：调度、重试、取消、目录身份和审批拒绝见 execution.test.ts。包内真实 Codex 独立执行器创建 greeting.txt，本地 verifier 回读摘要并拒绝重复执行。模型目录默认项首次请求上游 404，已改用实际线程模型。一次调试窗口复测等待审批超时，退出清理正常；相同断言重新执行冷启动与重启均通过。缺少 DeepSeek API 凭据，HTTPS 仅验证模拟契约，真实第二语言模型验证 blocked。

|检查 ID|要求|复现命令|结果|状态|证据与 SHA-256|
|---|---|---|---|---|---|
|0.6-quality:check|静态检查、测试、构建、脱敏扫描、依赖审计|`npm run quality:check`|157 项通过|pass|`/tmp/corax-06-quality-check.log` · `f39496cafb98fde6af10696fc953ed245f5104b5e472536ff1825e64fbbad845`|
|0.6-rust:check|桌面壳静态检查|`npm run rust:check`|通过|pass|`/tmp/corax-06-rust-check.log` · `fccd491e39438ae49c43e471de4ddcc27c1f1da2f8c7aeb32c963fa7f16acad0`|
|0.6-tauri:build|生成 macOS 应用包|`npm run tauri:build`|通过|pass|`/tmp/corax-06-tauri-build.log` · `aae357f21807436880014fddf9f941b0dfb4e77f87cc998de28ee19649e55785`|
|0.6-desktop:runtime|包内运行、目录隔离、备份、强杀恢复、退出|`npm run desktop:runtime`|通过|pass|`/tmp/corax-06-desktop-runtime.log` · `9ae4b87cbef9f3d6184d6f2d27edf98a08f94c5448b12b67074b7ffc8e5cecc6`|
|0.6-codex:smoke|真实两轮流式回复|`npm run codex:smoke -- --workspace .`|通过|pass|`/tmp/corax-06-codex-smoke.log` · `288a73a240f8dd67307426d815c8e357dbc75b15692043bd0aad37cacbbc35ce`|
|0.6-desktop:smoke|调试窗口交互、冷重启、退出|`npm run desktop:smoke`|通过|pass|`/tmp/corax-06-desktop-smoke.log` · `45a15ce671b18397d7a152a315e95d2337db6c901903bd6b063e2ec86c88f23d`|

Windows 原生构建、安装、升级、卸载、回滚和进程树验证 blocked；macOS 正式签名、升级与卸载演练 not_run。按 [0015](../../decisions/0015-desktop-release-gates.md) 属发布前硬门禁。
