# Corax 0.9 开发态验收

macOS arm64 27 · Node 24.14.1 · Codex CLI 0.177.4 · Rust 1.93.1。命令预期正常退出且满足下表要求，日志为本机临时摘要，SHA-256 按当次文件计算。

- CP09-1：打包运行时实测 `sunhub/gpt-6.3-astra` 规划与只读验收，`sunhub/gpt-6.2-astra` 在批准后生成候选，Runner 独占创建 greeting.txt，校验器核对 SHA-256。两个模型共用 Codex app-server。DeepSeek HTTPS 仅模拟合约通过，直连缺少凭据；Codex 目录的两个 DeepSeek 路由实测失败，详见 [兼容矩阵](../../COMPATIBILITY.md)。
- CP09-2：首份持久化流程图与重启后分页回放、独立备份副本中的图一致；备份副本通过 SQLite integrity_check。验收意见按模型、审批摘要与运行 ID 绑定，重启回放一致；导出排除验收意见正文、目录和文件名。历史缺失、越界事实、旧版计划和无效意见均有回归测试。差异比较通过自动化用例，不计耗时、事件序号变化。模型意见不等同语义测试。
- CP09-3：调度器测试 32 个运行 × 8 步，测试限额全局 3、单运行 2、受限 profile 1；中断恢复两次只追加一次终态与快照。包内目录隔离、强杀清理、未知资产保留通过。调试窗口曾出现窄屏和记忆表单等待超时；改为加载完成后才允许提交，保留原有断言，最终复测三种宽度、模型切换、记忆增删、审批、冷重启与退出清理。正式发行和整机卸载演练另行验收。

|检查 ID|要求|复现命令|结果|状态|证据与 SHA-256|
|---|---|---|---|---|---|
|0.9-quality:check|静态检查、测试、构建、脱敏扫描、依赖审计|`npm run quality:check`|171 项通过|pass|`/tmp/corax-09-quality-check.log` · `c42c35dff2eed7c881b50ab32cdbec0462dc33f009d7fbd76ff9e54a8255bd9c`|
|0.9-rust:check|桌面壳静态检查|`npm run rust:check`|通过|pass|`/tmp/corax-09-rust-check.log` · `34c41a069d05ed34f9e530b64e2d584d45f1dc1412fe14f6a388df7718929c10`|
|0.9-tauri:build|生成 macOS 应用包|`npm run tauri:build`|通过|pass|`/tmp/corax-09-tauri-build.log` · `f1bceca4526a743f28ab88e621e37c162ac29c64b43cb06ab18a3314264229bd`|
|0.9-desktop:runtime|包内运行、目录隔离、备份、强杀恢复、退出|`CORAX_TEST_EXECUTOR=sunhub/gpt-6.2-astra npm run desktop:runtime`|通过|pass|`/tmp/corax-09-desktop-runtime.log` · `80c2f73cd333331cde01e008fe29f887a78b3553d129de2a75ea9213f380cab6`|
|0.9-codex:smoke|真实两轮流式回复|`npm run codex:smoke -- --workspace .`|通过|pass|`/tmp/corax-09-codex-smoke.log` · `07dce499cac2fdfc7cead75a555a086e9189342639c843c83fcf1e2d86ddd0d2`|
|0.9-desktop:smoke|调试窗口交互、冷重启、退出|`npm run desktop:smoke`|通过|pass|`/tmp/corax-09-desktop-smoke.log` · `90d4b21dc40b9f09389dc8f0a210dc37140ff1f09b0d09b652082e28cfef1b31`|

Windows 原生构建、安装、升级、卸载、回滚和进程树验证 blocked；macOS 正式签名、升级与卸载演练 not_run。按 [0015](../../decisions/0015-desktop-release-gates.md) 属发布前硬门禁。
