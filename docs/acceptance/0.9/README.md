# Corax 0.9 开发态验收

后续 CP09-4 的设置、模型路由与凭据证据见 [提供方验收](providers.md)。

## CP09-7 · 桌面设置与偏好

界面实景：[通用 · 浅色](../../assets/corax-settings-general.png) · [外观 · 深色海洋](../../assets/corax-settings-appearance.png)。布局与设置项参考 [T3 Code 设置组件](https://github.com/pingdotgg/t3code/tree/a8f9f9d06a87434942f11057fcb93f11d503d659/apps/web/src/components/settings)，本机偏好与清理边界见 [0023](../../decisions/0023-desktop-preferences-and-settings.md)。

- `npm run quality:check` 通过：182 项测试、格式、lint、类型、构建与敏感扫描通过，依赖审计 0 个漏洞。新增用例覆盖偏好读回与字段白名单、损坏或过大的数据、拒绝存储、输入法与发送快捷键、12/24 小时时间。日志 `/tmp/corax-settings-09-quality.log`，SHA-256 `a89c0efe505f957a7f63f291af3b88773007b96d03e95318df5c2a122276e1bd`。
- macOS `npm run desktop:smoke` 冷启动和重启均通过。原生窗口验证设置覆盖保留的工作台，导航宽度 240px；搜索「字号」得到四个选项，「代码字号」定位到对应滑块；切换中英文、系统和固定明暗模式、对话宽度、配色和代码换行，检查实际控件的样式与恢复结果。真实 Codex 对话、停止、审批、历史回放以及退出后进程、端口和临时目录清理通过。
- 隔离桌面 UI 预览：浅色、深色各检查六套主题，工作台背景和发送按钮颜色随主题变化；系统模式响应系统明暗变化。1280×840 下三档输入区宽度为 680、880、987px。界面和输入字号能调至 20px，代码能调至 18px。100% 不透明关闭模糊，减少动效关闭过渡，关闭换行后代码区域使用 `pre`。320、768、1440px 窗口检查中英文排版，320px 英文大字号的恢复按钮修正后无横向溢出。
- 隔离预览重新加载后保留深色和海洋主题，恢复外观后保留英文及 24 小时制。原生自动化窗口使用内存偏好，避免改动用户数据；该重启用例只验证会话恢复，未以正式用户配置实测跨进程偏好恢复。
- `npm run codex:smoke -- --workspace .` 两轮流式回复通过，`npm run rust:check` 和 `npm run tauri:build` 通过。产物为 macOS 本地签名的 `Corax.app`，未验证 Windows 原生窗口和正式签名。

## CP09-1 至 CP09-3 · 初次开发态验收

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
