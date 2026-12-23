# Corax 0.4 · 开发验收

环境：macOS 27 arm64，Node 24.14.1，Rust 1.93.1，Codex 0.177.4。按 [0015](../../decisions/0015-desktop-release-gates.md) 记录开发结果。下列每行即脱敏证据；不保留原始对话、连接参数或终端环境。

| ID | 要求、复现命令 | 预期与实测 | 状态 |
|---|---|---|---|
|04-Q|`npm run quality:check`|147/147，类型、格式、构建、扫描通过，审计 0 漏洞；含 `plan-admission.test.ts` 和 `desktop-runtime.test.ts`。日志摘要 SHA-256 `f6b52f2608103054211b23df771e85ac2f6a5d9181676adfaee178a34ae0428e`，本机 `/tmp/corax-04-quality.log`|pass|
|04-R|`npm run rust:check`、`cargo test --offline --manifest-path src-tauri/Cargo.toml`|检查通过，1 项诊断测试通过|pass|
|04-N|`npm run desktop:native -- macos`、`npm run tauri:build`|arm64 Mach-O `bf0ec1a4f02985a8c140f5bac1c8c40f76a1c93e2191cb3e25d3f65a3d047047`；应用包约 128 MiB，ad hoc 严格验签通过；启动可见 tauri://localhost 的选择工作区页|pass|
|04-C|`npm run codex:smoke -- --workspace .`|真实 stdio 两轮，增量 6/6，stderr 空|pass|
|04-D|`caffeinate -di npm run desktop:smoke`|调试窗口三种宽度、两轮、停止、审批、历史重启通过，两次退出码 0，进程组、端口、临时目录已清理|pass|
|04-P|`npm run desktop:runtime`|仅复制包内 runtime 到中文空格路径；拒绝开发来源及错误凭证、HTTP bootstrap 404；两轮真实对话，备份内容和摘要一致，切换 B 不见 A，强杀后回到 A 清旧实例且保留未知文件|pass|
|04-F|正式签名、公证、干净主机完整 GUI 对话、升级/回滚及卸载|尚未进行完整发行演练；上述组件验收不能替代|not_run|
|04-W|Windows 原生构建与 Job、安装、升级、退出、卸载|本机无 Windows 环境，发行前必须实测|blocked|
