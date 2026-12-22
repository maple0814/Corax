# 0007：开发窗口验收、协议版本与失败语义

**状态：** 0.1 采用，0.2 复核拒绝策略，0.4 复核打包态窗口驱动。

## 范围和原因

未打包的开发进程没有可供外部辅助功能工具稳定识别的应用身份。采用 Tauri 开发窗口内的固定测试驱动，走真实 React 控件和现有 Runner。另修正未版本化请求、退出后重复清理、陈旧进程组及 RPC 误配。保持一个只读 Codex，不加入授权 UI、第二种宿主、全局插件、浏览器产品或打包交付。

## 决策与回退

1. `desktop-smoke` 默认关闭且仅在 debug 构建编译。只允许固定 Vite 页面、指定的隔离空目录和固定交互。窗口通过固定枚举上报进度、请求预设宽度与关闭；不接受脚本参数，不增加生产 IPC 或系统权限。另一个只读观察者核验 session/thread、增量和停止顺序，外层复核 PID/PGID、listener、manifest。计时超限为失败。后续可用平台原生测试驱动替换，不改变业务协议。
2. 同仓 UI/Runner 同步切换 `version: 1` 的 request/result/error；之前缺少版本的开发客户端需一起重启，无已发行旧客户端或持久记录需迁移。无有效 requestId 的解析失败用独立 error envelope。拒绝版本不匹配、非法大小、非法路由；额外可选字段允许。命令哈希只覆盖业务字段。
3. 区分 `codex_not_found`、`codex_spawn_failed`、`codex_initialize_failed`、`codex_timeout`、`codex_auth_required`、`codex_protocol_error`、`codex_process_exited`。业务层保留 `turn_start_uncertain` 等不确定态，认证拒绝由隔离 fixture 注入，不更改用户登录。只显示本地翻译，不显示供应商原始错误。0.2 再对已支持的审批类型引入人工决策；0.1 对服务器请求返回不支持。
4. 优先关闭 stdin；监督器记录 spawn 时可执行文件、PID/PGID、父进程和启动时间。只允许有直接活跃子进程或已连续核验组成员身份的进程组接收信号；不确定时保留现场。强杀、未确认关闭或清单更新失败写脱敏失败状态。Tauri 回退只针对仍存活的直接 Child，不尝试猜测 detached 子进程。

## 验收

`06-A` 负向桥接和只读参数；`06-B` 启动真实 WebView，检查 320/768/1440、双语、同线程两轮增量和先请求后确认；`06-C` 关窗、重启、退出前后独立核验及后代进程失败回归；`06-D` 网络协议和隔离错误矩阵、日志扫描。证据均存入 [0.1 索引](../acceptance/0.1/README.md)，不可用 CLI 或 browser smoke 替代窗口结果。
