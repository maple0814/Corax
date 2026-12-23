# Corax 0.7 开发态验收

macOS arm64 27 · Node 24.14.1 · Codex CLI 0.177.4 · Rust 1.93.1。命令预期正常退出且满足下表要求，日志为本机临时摘要，SHA-256 按当次文件计算。

CP07-1/2/3：memory.test.ts 覆盖隔离、过期、替代、撤销、敏感输入拒绝和重启。包内真实计划、执行和摘要校验后，提取回执候选并删除；人工确认的项目偏好由另一会话复述成功，随后撤销。原生调试窗口实际检查候选来源、激活、撤销、删除及切换中英文。历史备份不含独立记忆库。

|检查 ID|要求|复现命令|结果|状态|证据与 SHA-256|
|---|---|---|---|---|---|
|0.7-quality:check|静态检查、测试、构建、脱敏扫描、依赖审计|`npm run quality:check`|158 项通过|pass|`/tmp/corax-07-quality-check.log` · `51f86ba9d59f5c535d71da1efb42debda6de7792ce73bae1e9dcd26dc1e172ee`|
|0.7-rust:check|桌面壳静态检查|`npm run rust:check`|通过|pass|`/tmp/corax-07-rust-check.log` · `087e2219043144619b8997342a6ecc4618d8a2283e625d0dc0290c4942f461bf`|
|0.7-tauri:build|生成 macOS 应用包|`npm run tauri:build`|通过|pass|`/tmp/corax-07-tauri-build.log` · `df70df0c9369fb635044feb1768d8ba57f77721b3179731d487a9bf165f55aed`|
|0.7-desktop:runtime|包内运行、目录隔离、备份、强杀恢复、退出|`npm run desktop:runtime`|通过|pass|`/tmp/corax-07-desktop-runtime.log` · `d73ff31985b87b64299ac466ad894a0500e6a2b685970cc320151e7af0d0b665`|
|0.7-codex:smoke|真实两轮流式回复|`npm run codex:smoke -- --workspace .`|通过|pass|`/tmp/corax-07-codex-smoke.log` · `7c16bcb5f3eff6920f6c8582badf4eae53fdf820d354c9066bc2b06a1a9e2402`|
|0.7-desktop:smoke|调试窗口交互、冷重启、退出|`npm run desktop:smoke`|通过|pass|`/tmp/corax-07-desktop-smoke.log` · `179b19895ebac036ec0941e33de7ac7073c40a4ab22edf7ce208ecf673f988fe`|

Windows 原生构建、安装、升级、卸载、回滚和进程树验证 blocked；macOS 正式签名、升级与卸载演练 not_run。按 [0015](../../decisions/0015-desktop-release-gates.md) 属发布前硬门禁。
