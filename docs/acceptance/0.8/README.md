# Corax 0.8 开发态验收

macOS arm64 27 · Node 24.14.1 · Codex CLI 0.177.4 · Rust 1.93.1。命令预期正常退出且满足下表要求，日志为本机临时摘要，SHA-256 按当次文件计算。

CP08-1/2/3：extensions.test.ts 验证显式选择、优先级、冲突、断开、空闲与 pending、连续三次未完成启动恢复、未知配置保留和拒绝篡改。包内读取实际 MCP 资源；turn.starting 在获得 turnId 前产生，已将断言改为同会话请求区间。独立读库核验 PID 已退出、配置已移除；窗口检查启用、停用、卸载预览和确认。测试仅覆盖内置扩展，整机 S0–S4 和正式卸载仍未通过发布验收。

|检查 ID|要求|复现命令|结果|状态|证据与 SHA-256|
|---|---|---|---|---|---|
|0.8-quality:check|静态检查、测试、构建、脱敏扫描、依赖审计|`npm run quality:check`|162 项通过|pass|`/tmp/corax-08-quality-check.log` · `79e4e91c0590fe5dfcdb56a4836535ba9bdab99dd0c5ab2f003b6acee2dd2b65`|
|0.8-rust:check|桌面壳静态检查|`npm run rust:check`|通过|pass|`/tmp/corax-08-rust-check.log` · `db2642f63d9c5b8e5dd47fae6d298725960fa40945c11462a30c4d3b31fd7448`|
|0.8-tauri:build|生成 macOS 应用包|`npm run tauri:build`|通过|pass|`/tmp/corax-08-tauri-build.log` · `4a5303492c210372509da27de912e45d40945874c2bdc71b85b1fc404afe8bd9`|
|0.8-desktop:runtime|包内运行、目录隔离、备份、强杀恢复、退出|`npm run desktop:runtime`|通过|pass|`/tmp/corax-08-desktop-runtime.log` · `fb6a3d0e9add6e8594942dfd0a66e4ef4ba8236b43c12bfd60d75c3826c1a027`|
|0.8-codex:smoke|真实两轮流式回复|`npm run codex:smoke -- --workspace .`|通过|pass|`/tmp/corax-08-codex-smoke.log` · `399e13a9a10fe274ef120b8b8b7bfb437fce775b5405a211379a652dab40fa84`|
|0.8-desktop:smoke|调试窗口交互、冷重启、退出|`npm run desktop:smoke`|通过|pass|`/tmp/corax-08-desktop-smoke.log` · `e7768c1aa28cbd0e6aadd7bd2b4836c018a713c77fce24720f2f4d3cbad9dd7e`|

Windows 原生构建、安装、升级、卸载、回滚和进程树验证 blocked；macOS 正式签名、升级与卸载演练 not_run。按 [0015](../../decisions/0015-desktop-release-gates.md) 属发布前硬门禁。
