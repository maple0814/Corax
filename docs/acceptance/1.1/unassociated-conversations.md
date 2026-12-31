# 无项目对话 · 开发验收

对应 [0194](../../decisions/0194-unassociated-conversations.md) 和 [实施计划](../../PLAN_1.1-unassociated-conversations.md)。

首页选择「不关联项目，直接与 Agent 对话」，已在项目中时可从侧栏进入「无项目对话」。从无项目对话添加真实项目会另开项目控制器；通过侧栏可回到原组。当前主项目忙或有草稿、附件时禁止直接替换它。用户选择的真实项目不能是 Corax 的受管数据目录。

| 数据 | 正常桌面路径与语义 |
| --- | --- |
| History | `~/.corax/data/unassociated/history.sqlite`，按 Corax 本地组恢复；不执行项目历史迁移 |
| Memory | `~/.corax/data/unassociated/memory/memory.sqlite`，需确认，范围为无项目对话或执行模型，不写入项目或全局记忆 |
| Provider | `~/.corax/data/providers/settings.sqlite`，沿用全局连接及原有凭据管理 |
| 执行目录 | `~/.corax/instances/unassociated-workspace`，保留供后续启动使用；清理临时实例时排除。它不是权限沙箱，Agent 权限仍由原生合同决定 |

## 已核验

- `node --import tsx --test apps/runner/test/unassociated.test.ts apps/desktop-ui/test/runner-wire.test.ts`：真实 Runner、WebSocket、SQLite，模拟 Codex。发送、中断、重开、同组追问与已确认记忆读回；两个独立项目的历史、记忆、消息搜索未命中无项目标记，项目中未创建 `.corax`。项目规则未进入请求。Git 状态、工作树及跨范围记忆写入被拒绝。客户端拒绝路径相同但 scope 错误的重连。
- macOS arm64，`node scripts/unassociated-smoke.mjs`：专用临时根，真实 Tauri 开发窗口、真实 Runner、模拟 stdio Agent。首次进入、模型选择、发送、显示结果、退出、第二次启动、恢复同组、带上次问答追问均通过。两次窗口均返回 `ready → first → passed`；只读检查同一 conversation ID、完成回合从 1 增至 2，临时实例与端口 4173、4310 已释放。脚本限定使用专用调试构建，成功后移除测试目录。
- `cargo test --offline --manifest-path src-tauri/Cargo.toml`：22 项通过，涵盖受管目录创建、符号链接拒绝、重连目录身份和卸载保留/清理。普通及 `desktop-smoke` 编译检查通过。
- 另行执行真实 Codex CLI 0.177.4 stdio 两轮 smoke，流式文本校验通过。该检查只证明本机 Codex 的基本运行能力。

- `npm run quality:check` 通过：1,536 项通过、0 失败、1 跳过（本地 Claude Code 可选实测）。依赖审计报告 2 个中危项，未触发高危门禁。`git diff --check` 通过。
- `npm run tauri:build` 生成 macOS arm64 本地包，12 项资产预检通过；版本沿用当前工作树的 0.9.0。

## 尚未覆盖

真实模型经无项目桌面入口的完整交互、跨 Agent 切换、真实目录选择器切换、Windows、安装器及发行签名未在此项中验收。macOS 本机构建不代表正式发行。
