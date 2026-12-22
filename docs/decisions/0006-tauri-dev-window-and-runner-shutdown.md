# 0006：0.1 Tauri 开发窗口与 Runner 退出契约

## 状态

Accepted for Corax 0.1; revisit before the 0.4 desktop delivery milestone.

## 背景

Corax 0.1 的计划要求 macOS 原生 Tauri 窗口完成两轮 Codex 对话、流式渲染、停止和退出清理。现有共享 UI 浏览器 smoke 不能代替该验收。Tauri 开发窗口加载 Vite 页面，UI 经 Vite `/corax` 同源代理访问 Runner；静态资源/custom protocol 路径目前没有同等 bootstrap 通路，Runner 也仅在 debug build 中由 Rust shell 启动。

Runner 与 Codex app-server 使用不同 Unix 进程组。Tauri 只观察直接 Runner 子进程，Runner 只观察 app-server 的直接子进程，因此直接 child 退出不能证明其进程组已清理。真实桌面验收之前必须强化 shutdown 终态判定。

## 决策

1. 0.1 的原生桌面验收只通过 `npm run tauri:dev` 运行；窗口加载项目内 Vite dev server，bootstrap 经同源 `/corax` 代理，WebSocket 按 bootstrap 返回的 loopback port 直连 Runner。裸浏览器测试只作为共享 UI 辅助证据。
2. 0.1 不启用 Tauri bundler，不要求静态 custom-protocol bootstrap、不加 native token command、不创建安装器或自包含 Runner sidecar。需要这些行为的可分发路径保留到 0.4 重新设计。
3. Vite proxy 只在同源 bootstrap 请求没有 Origin 时补写固定 `http://127.0.0.1:4173`；其他 Origin 原样交给 Runner 拒绝。Runner 保持 loopback bind、精确 Origin allowlist、随机 token subprotocol、无 URL token 与 no-store bootstrap；禁止 wildcard CORS。
4. 安全测试必须验证有效连接和拒绝路径，包括缺失/未登记 Origin、错误 token，并直接断言 Codex `thread/start` 使用显式 workspace、`read-only` sandbox 和 `on-request` approval policy。
5. Runner 只有在 WebSocket/HTTP 传输关闭、Codex app-server 整个已登记进程组消失、manifest 资产终态更新、managed instance 目录清理完成后才可以退出成功。Unix app-server 使用隔离进程组；停止逻辑必须在直接 child 退出后继续核实进程组，若后代仍存活则按原 group identity 终止并等待消失。
6. 若清理达到上限仍无法证明成功，Runner 返回非零退出、保留 manifest 并输出脱敏失败诊断。Tauri 的进程组强制终止仅用于 Runner 自身的最后回退，不得把它当成 detached Codex group 已清理的证明。
7. 0.1 的桌面退出验收需在实际 Tauri 窗口关闭前后核验本次 Runner PID、Codex app-server PID/进程组、Runner listener 和 manifest。对照组中的其他 Codex/Node 进程保持不变。

## 备选方案

- **在静态 custom-protocol 窗口直连 Runner。** 需要打包态 Runner 启动、CSP/Origin 变化和 token bootstrap 设计。0.1 不交付该路径，延后到 0.4。
- **只以 Runner direct child exit 作为成功。** 不能发现 Codex app-server 后代留在独立进程组，拒绝。
- **Tauri 退出时按进程名或端口杀残留。** 可能命中用户独立启动的 Codex 或其他服务，违反 identity-scoped cleanup，拒绝。

## 影响

- 现有 `tauri-build` 和 browser smoke 保持辅助证据，不再暗示原生 GUI 验收已通过。
- `01-SECURITY` 在负向 Origin/token 与 read-only 参数断言完成前为 `not_run`。
- `01-INTERRUPT`、`01-CLEANUP`、`01-DESKTOP` 继续等待实际窗口证据；若出现清理失败，manifest 保留且该验收为 fail/blocked。
- 0.4 可以用独立设计替换开发代理，但必须维持 Corax protocol、manifest 归属、identity 核验和卸载不误删的约束。

## 验收

- 自动化测试证明 Origin/token 拒绝、read-only 请求参数、transport shutdown 和完整 app-server 进程组清理。
- macOS Tauri 开发窗口中同一 thread 完成两轮增量输出；停止过程先显示请求态，再由 Codex 终态确认。
- 关闭原生窗口后，本次 Runner、app-server 进程组和 listener 均不存在，manifest 已按成功路径移除；若失败则 manifest 和失败诊断保留。
