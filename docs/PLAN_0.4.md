# Corax 0.4 · 桌面交付

依据 [0015](decisions/0015-desktop-release-gates.md)。范围：静态资源、Runner 监管、崩溃对账、版本诊断、历史备份和应用包替换升级。明确不做：全局安装、自动更新、远程服务、自动恢复执行、插件或新工作区写权限。每块至多三小时。

| 检查点 | 范围与验收 |
| --- | --- |
| CP-0.4-00 | 定义 desktop 启动帧、bootstrap、错误和版本边界；不兼容拒绝，无 token 落盘。 |
| CP-0.4-01 | `npm run tauri:build` 和 `desktop:native` 生成同架构资源；中文空格路径、不依赖 tsx，错误包不启动。 |
| CP-0.4-02 | 桌面壳仅允许主窗口切换和连接，关闭等待 EOF；Windows Job，macOS 进程组；`desktop-runtime` 测试拒绝错误来源和令牌。 |
| CP-0.4-03 | 崩溃重开只回收身份可证且进程已消失的临时资产；未知项保留。备份能读，替换应用保留历史。 |
| CP-0.4-04 | `quality:check`、`rust:check`、`codex:smoke`、`desktop:smoke`、原生包和签名检查；复核目录切换、对话、退出、备份，进入 0.5 前覆盖 plan gate 与 DAG 领域拒绝路径。 |

证据：[验收索引](acceptance/0.4/README.md)。同修订 Windows 原生安装、启动、中文路径、进程树、升级、回滚和卸载独立验收；环境缺失时只允许开发提交。

CP-0.4-00 至 04：macOS 开发检查已执行，见 04-Q/R/N/C/D/P；04-F/W 仍是独立发行门禁。无法证明身份的部分清单保留，不自动结束旧 PID。
