# CP-06 · 变更审阅与交付开发验收

macOS arm64，Corax 0.9.0 工作树，Node 24.14.1，Codex CLI 0.177.4。[设计与限制](../../decisions/0187-change-review-delivery.md) · [脱敏输出](change-review-0187.txt)，SHA-256 `d4a65db0fbc9952aeecadc9d1f0f3953f8f3f9e75f03b763090153af2a30895e`。

| 范围 | 步骤、预期与结果 | 状态 |
| --- | --- | --- |
| A / B / C | `node_modules/.bin/tsx --test apps/runner/test/workbench-actions.test.ts`。一次性 Git 库、SQLite、裸库、模拟 Agent、记录参数的 gh；7/7。首轮发送前未打开面板，完成后有独立差异；重启按线程读取提交回执和旧轮；变更过期、工作区原有或后续修改、混合状态均不能被直接撤销。分别核对暂存层、实际提交路径和其余索引。分叉停止，干净快进成功。推送核对裸库 SHA；PR 成功及回执丢失不重放；额外构造被过滤的冲突文件，确认阻止写入。 | pass |
| 桌面 | 隔离副本、独立端口，依次运行 `npm run desktop:smoke -- --local-history-ui` 和 `--continuity`。真实 Tauri 窗口使用[受控审阅回执](../../../apps/desktop-ui/test/review-window.tsx)，验证回答统计→指定轮文件→双栏配对→选两行引用，排除相邻行；检查暂存切换、可编辑建议、分支比较及交付回执，未发写命令。工作台整体 320/768/1440、重启、进程/端口/临时资产清理通过，按策略保留测试 History。 | pass |
| 运行时 | `npm run codex:smoke -- --workspace .`，原生 app-server 两轮，各 6 个流式增量；仅验证对话回归，不代表真实模型执行 Git 操作。 | pass |
| 质量 | `npm run quality:check` 1,513 项，1,512 通过、0 失败、1 可选 Claude 本机测试跳过。minimatch 中危一项未达 high 阈值。末次隐藏冲突、回执丢失补充后另跑工作台专项、lint、typecheck、`git diff --check`。 | pass |
| 打包 | `npm run rust:check`、`npm run tauri:build`；macOS 开发包 12 项资产预检通过，清单哈希见输出。 | pass |
| 外部环境 | 真实托管平台推送及 PR 创建、Windows 实机未执行；不属于此轮临时仓库写入验收。未向用户项目发布或提交。本记录不改变 1.0 发行状态。 | not_run |
