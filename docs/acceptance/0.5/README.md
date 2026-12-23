# Corax 0.5 开发态验收

macOS arm64 27 · Node 24.14.1 · Codex CLI 0.177.4 · Rust 1.93.1。命令预期正常退出且满足下表要求，日志为本机临时摘要，SHA-256 按当次文件计算。

CP05-1/2：plan-admission 和 plan-flow 测试覆盖摘要、工作区、执行配置、拒绝/修订/批准、重复请求与非法模型输出。CP05-3：包内真实 Codex 生成计划，审批回读摘要一致，前后目录为空。首次强杀发现本组 Git 子进程超时，确认退出并清理测试目录；禁用本实例插件、应用及技能依赖自动安装后复测通过。窗口首轮一次等待超时，无放宽断言重跑通过。原生窗口中逐字比对审批摘要尚未独立实测。

|检查 ID|要求|复现命令|结果|状态|证据与 SHA-256|
|---|---|---|---|---|---|
|0.5-quality:check|静态检查、测试、构建、脱敏扫描、依赖审计|`npm run quality:check`|148 项通过|pass|`/tmp/corax-05-quality-check.log` · `ca5ba3b9014ac877b6ca7c054fcc3f911dc9bda9ac3917a2729cad5a9d12ba3b`|
|0.5-rust:check|桌面壳静态检查|`npm run rust:check`|通过|pass|`/tmp/corax-05-rust-check.log` · `4cc7c7a760a598682cd9e26c434b08f7e4ed774a76f55a2e9b704ae5924b2f4b`|
|0.5-tauri:build|生成 macOS 应用包|`npm run tauri:build`|通过|pass|`/tmp/corax-05-tauri-build.log` · `fbfa89a16cb05b2e74a1cc01e2879a15267525b3d2a4d25b53a352f074837dda`|
|0.5-desktop:runtime|包内运行、目录隔离、备份、强杀恢复、退出|`npm run desktop:runtime`|通过|pass|`/tmp/corax-05-desktop-runtime.log` · `cbe141898385950c4f55e0ba1c21d65c5610f502fe1fa6b7f6d3b6f95aa33de7`|
|0.5-codex:smoke|真实两轮流式回复|`npm run codex:smoke -- --workspace .`|通过|pass|`/tmp/corax-05-codex-smoke.log` · `baf81c172b85df14555fdba5f88f0252ab19f94d934997bf595a1151d338c5cd`|
|0.5-desktop:smoke|调试窗口交互、冷重启、退出|`npm run desktop:smoke`|通过|pass|`/tmp/corax-05-desktop-smoke.log` · `39337cdff3fcf1033f63b4a92b0385b5dec4811c43b2c74e47e903e7f4fd03f8`|

Windows 原生构建、安装、升级、卸载、回滚和进程树验证 blocked；macOS 正式签名、升级与卸载演练 not_run。按 [0015](../../decisions/0015-desktop-release-gates.md) 属发布前硬门禁。
