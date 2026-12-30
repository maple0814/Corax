# 0163 · 对话增量输出开发复验

macOS 27.0.1 arm64，工作树基线 5bd545d，Corax 0.9.0 / 协议 v1，Node 24.14.1，Codex CLI 0.177.4。目标与边界见 [0163](../../../decisions/0163-api-chat-stream.md)。

- pass · node --import tsx --test apps/runner/test/api-stream.test.ts：8/8。使用受控 SSE Response、临时 SQLite、内存凭据。中文首段跨 UTF-8 分片，在服务发出下段前已可从 transcript 读到生成中内容；只读交接在服务继续输出前通过真实本机 WebSocket 收到英文首段。终态同一 item、无重复正文、缓存细项与回执、重开与去重均符合预期。取消、换凭据、断流、非法元数据、跨片段凭据及超限被拦截。测试模型 requested-alias / helper。
- pass · node --import tsx scripts/provider-tool-smoke.ts：旧 JSON 响应替身，工具及终答共 2 POST，16 个事件回放一致，清理通过。
- pass · npm run codex:smoke -- --workspace .：本机 app-server 两轮各 2 个增量，原生流验证成功，未记录模型名。
- pass · npm run quality:check：1424/1424，lint、格式、类型、构建、敏感扫描、审计通过。cargo check --offline --manifest-path src-tauri/Cargo.toml 通过。npm run tauri:build 通过，本地 Corax.app 包清单 SHA-256 ece8f181bb062d118acd34e2828b2d67f3a38ee5e7ca8cc47bec035125b99093。
- fail → pass · npm run desktop:smoke -- --f1-window --synthetic：初次 timeout_selected，0 轮，退出时 gone=false，事后核实 3 个登记进程均不在。修正测试用例的选模标签定位后，实际 Tauri 窗口 + 合成原生端复验 5 轮、3 载体、44 条会话事件、49 条全局事件，流式停止、切组、重启重开与回放通过。两次窗口退出均 gone、portsClosed、removed 为 true。
- not_run · 第三方真实兼容 API、Windows、正式发行；上述模拟流不证明任何特定供应商的实时计量频率或桌面直连效果。
