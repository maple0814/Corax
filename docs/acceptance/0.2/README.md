# Corax 0.2 验收与检查点

本目录只记录 0.2 的实际运行证据。源码存在、schema 定义或未运行命令不能记为 `pass`。

## CP-0.2-00：本地质量门禁

- **状态：** `done`
- **唯一目标：** 固定 0.2 的本地质量门禁和 probe 运行前置条件。
- **范围：** 根 `package.json` 的质量脚本和非破坏性源文件扫描。
- **结果：** 加入统一 `quality:check`、官方 registry 依赖审计和敏感字符串扫描入口。扫描只报告路径、行号和规则，不打印匹配值；范围为已跟踪及未忽略工作区文件。
- **实际门禁：** `npm run quality:check` 全部通过，包含 lint、format、82 项测试、typecheck、UI build、敏感信息扫描（117 files，0 findings）和 npm audit（0 vulnerabilities）。最初默认镜像的 audit endpoint 不支持该接口，脚本已固定使用 npm 官方 registry。
- **不涉及：** 没有改变产品的 `read-only` + `on-request` 配置。

## CP-0.2-01：Codex approval contract 和 Runner 状态机

- **状态：** `done`
- **唯一目标：** 将已观察到的 Codex server request 转为有界 Corax approval contract，并以真实 probe 证据为 adapter 契约依据。
- **范围：** `apps/runner/src/codex/`、Runner domain/protocol、配套 fixtures 和测试。
- **明确不做：** 接受/持久策略 amendment、permissions grant、默认 `workspace-write`、`item/permissions/requestApproval`、SQLite、计划审阅或其他 Harness。
- **当前证据：** [真实 probe 记录](./approval-probe-2026-12-22.md)及[决策 0010](../../decisions/0010-codex-approval-contract.md)。真实 file-change/command request 均已观察到拒绝和允许闭环；file-change 与 command cancel 也已观察到 `turn/completed` 的 `interrupted` 终态。过期和 Windows 清理仍未验证。
- **验收条件：** Corax 边界 decoder 保留 method/id/params 后先做受限解码；状态机只在 active thread/turn/item 精确匹配时创建 pending approval；拒绝响应使用相同 JSON-RPC ID；重复、错配、畸形和未知请求都不能扩大权限；测试与适配器证据通过后再进入 UI。

## CP-0.2-02：审批 UI 和断线语义

- **状态：** `done`（自动化与 macOS Tauri smoke）；Windows 原生回归未执行
- **唯一目标：** 把有界 approval event 接入桌面 reducer 和独立审批卡片，并保持结果未知时不伪造批准或拒绝。
- **已完成：** 中英文 approval 文案、命令/文件卡片、一次性允许/拒绝/取消按钮、`canAccept` 安全禁用、重复事件去重、终态关联、发送失败与断线 `unknown` 状态。
- **自动化证据：** `npm test` 覆盖 pending→resolved、不同 turn 过滤、transport failure 和未知字段；`npm run quality:check` 已通过（82 项测试、敏感扫描 0 findings、audit 0 vulnerabilities）。
- **实际证据：** `npm run desktop:smoke` cold/restart 通过；cold 场景在真实 Codex file-change request 上显示审批卡片、点击拒绝、收到 `approval.resolved` 和 `turn.completed`，并核验退出后的进程、listener、manifest 清理。窗口回归包含 320/768/1440px；审批卡片交互在中文开发默认下通过，英文文案由 i18n 测试覆盖。

## 当前检查点：CP-0.2-03

- **状态：** `in_progress`
- **唯一目标：** 完成 0.2 的安全、清理、桌面回归和证据门禁。
- **当前缺口：** 补充重复/过期/断线场景的可审阅证据；在可用的 Windows 环境运行对应构建和清理门禁。默认仍保持 `sandbox=read-only` + `approvalPolicy=on-request`，没有因为协议探针通过而切换到 `workspace-write`。
- **已运行的阶段门禁：** `npm run codex:smoke -- --workspace .`（stdio 两轮流式输出通过）、`npm run rust:check`（offline 通过）、`npm run tauri:build`（macOS release binary 通过）。

### 进度记录

| 日期（UTC） | 状态          | 结果与证据                                                                                                               | 后续唯一目标                                             |
| ----------- | ------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| 2026-12-22  | `done`        | CP-0.2-00 的本地质量门禁通过，结果见上文。                                                                               | 实现并测试真实协议绑定的 Corax approval domain/adapter。 |
| 2026-12-22  | `in_progress` | isolated probe 确认 Codex CLI 0.177.4 的 file-change/command approval request 与拒绝响应；证据见本目录和 decision 0010。 | 实现有界解码和 fail-closed pending approval 状态机。     |
| 2026-12-22  | `done`        | CP-0.2-01 完成：真实 server request 的 method/id/params 保留、同 ID 响应、重复 ID fail-closed、workspace/turn/item 绑定和终态 race 测试通过。 | 完成 UI approval slice 并准备桌面回归。 |
| 2026-12-22  | `done`        | CP-0.2-02 完成：approval reducer/card、i18n、发送失败 unknown 语义、82 项测试和 macOS cold/restart Tauri smoke 通过。 | 补齐重复/过期/断线证据并进行 Windows 回归。 |
