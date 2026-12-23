# Corax 桌面工作台

Corax 的远期愿景是成为独立的 AI 集成中心。Corax 只发布 macOS 和 Windows 桌面版本，不提供独立 Web 产品。移动端不属于当前或已排期范围，未来如果需要移动端，只考虑作为远程调用入口。Corax 0.1 提供 macOS 开发态桌面 GUI，以对话工作台接管本机 Codex CLI；参考 OMO 的交互方向，但运行时、协议、配置和清理边界都由 Corax 自己实现。

当前开发版本 `0.9.0`。输入框选择规划模型，设置 → 执行模型指定实现模型；通过 `/plan` 审阅、启动，查看实现流程图并导出脱敏报告。见 [0.9 计划](PLAN_0.9.md)、[支持矩阵](COMPATIBILITY.md) 和 [验收](acceptance/0.9/README.md)。设置 → 扩展 → 启用后使用 `/skill review 内容`。见 [扩展](PLAN_0.8.md) 和 [验收](acceptance/0.8/README.md)。在设置 → 记忆中添加、确认和撤销偏好，检查来源和有效期。见 [记忆](PLAN_0.7.md) 和 [验收](acceptance/0.7/README.md)。批准后点击「开始执行」，可按依赖调度 Codex、可选 DeepSeek（Runner 环境变量 `DEEPSEEK_API_KEY`）及本地 SHA-256 校验器；只允许读取明确文件和独占新建工作区根目录文件。[执行范围](PLAN_0.6.md) · [验收](acceptance/0.6/README.md)。输入 `/plan 任务` 生成计划，审阅文件范围、风险和验收条件后可批准、拒绝或要求修改。审批不会自动执行。见 [计划审阅](PLAN_0.5.md) 和 [验收](acceptance/0.5/README.md)。见 [桌面交付](./PLAN_0.4.md) 与 [0.4 验收](./acceptance/0.4/README.md)。0.1 的 macOS 开发态验收已完成；0.2 审批反馈和 0.3 本地历史已实现开发态功能，尚缺 Windows 原生证据。详见 [0.3 验收记录](./acceptance/0.3/README.md)、[完整开发计划](./DEVELOPMENT_PLAN.md) 和 [阶段路线](./PHASE_PLAN.md)。后续开发必须遵守 [工程规范](./ENGINEERING_STANDARDS.md) 和根目录 [AGENTS.md](../AGENTS.md) 中的工程入口规则。

当前界面支持按目录对话、模型选择、增量回复、停止运行、活动与审批、历史筛选、上下文来源和诊断摘要。Codex 仍使用临时 thread、`read-only` sandbox 与 `on-request` 审批策略。Runner 通过 `codex app-server` 的 stdio JSON-RPC 通信，不解析 TUI 文本，也不安装 OMO 或其他全局插件。

## 目录结构

以下路径相对于项目根目录。

```text
Corax/
├── AGENTS.md            # 开发入口
├── apps/
│   ├── desktop-ui/      # Tauri WebView 界面，React + TypeScript
│   └── runner/          # 本地执行服务，Node.js + TypeScript
├── packages/
│   └── protocol/        # UI/Runner 共用 Corax 协议
├── src-tauri/           # 桌面窗口和 Runner 进程监督
├── scripts/             # 开发和验证脚本
├── docs/                # 项目文档的统一入口
│   ├── README.md
│   ├── ENGINEERING_STANDARDS.md
│   ├── PHASE_PLAN.md
│   ├── DEVELOPMENT_PLAN.md
│   ├── PLAN_0.1.md
│   ├── PLAN_0.2.md
│   ├── PLAN_0.3.md
│   ├── PLAN_0.4.md
│   ├── PLAN_0.9.md
│   ├── PLAN_0.8.md
│   ├── PLAN_0.7.md
│   ├── PLAN_0.6.md
│   ├── PLAN_0.5.md
│   ├── spec/            # 严格规范
│   ├── decisions/       # 决策记录
│   ├── acceptance/      # 各版本脱敏验收证据索引
│   └── assets/          # 文档图片
├── package.json         # workspace 和桌面开发命令
└── tsconfig.base.json   # 共享 TypeScript 编译选项
```

UI 内部按 `app/`、`components/`、`i18n/`、`runner/`、`styles/` 组织。Runner 在 `server/` 组合服务，`codex/` 对接 CLI，`context/` 装配每轮输入，`persistence/` 管理历史，`isolation/` 和 `security/` 负责资产、清理与脱敏。

## 文档索引

| 文档                                                                 | 用途                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [工程规范](./ENGINEERING_STANDARDS.md)                               | 模块职责、依赖方向、编码约束和质量门禁                                    |
| [严格规范](./spec/SPEC.md)                                           | 安装、探针、插件、资产和卸载约束                                          |
| [阶段路线](./PHASE_PLAN.md)                                          | 各版本边界、依赖和交付定义                                                |
| [完整开发计划](./DEVELOPMENT_PLAN.md)                                | Corax 的产品内核、Context、Memory、Harness、编排、扩展和 0.x 版本执行计划 |
| [0.1 实施计划](./PLAN_0.1.md)                                        | 第一版桌面对话闭环和验收                                                  |
| [0.2 开发计划](./PLAN_0.2.md)                                        | 工具活动、审批和安全边界                                                  |
| [0.3 开发计划](./PLAN_0.3.md)                                        | 本地 SQLite 持久化、事件回放和恢复                                        |
| [0.1 验收记录](./acceptance/0.1/README.md)                           | 0.1 验收矩阵状态与可复现证据索引                                          |
| [0.2 验收记录](./acceptance/0.2/README.md)                           | 0.2 审批、安全和平台门禁状态                                              |
| [0.3 验收记录](./acceptance/0.3/README.md)                           | 0.3 持久化切片和恢复门禁状态                                              |
| [Codex 传输决策](./decisions/0001-codex-transport.md)                | 已验证的 stdio 接入方式                                                   |
| [桌面目录决策](./decisions/0002-desktop-project-structure.md)        | 桌面产品边界和文档归档规则                                                |
| [首版 Codex 范围决策](./decisions/0003-first-codex-version-scope.md) | 单一 Codex Harness 基线和后续 Planner/Executor 拆分选项                   |
| [共享协议包决策](./decisions/0004-shared-protocol-package.md)        | command/event 契约由 UI 和 Runner 共用单一类型定义                        |
| [requestId 幂等决策](./decisions/0005-runner-request-idempotency.md) | Runner 对重放 command 的去重窗口和冲突处理                                |
| [Codex 审批决策](./decisions/0010-codex-approval-contract.md)        | 审批绑定、有效期和单次响应                                                |
| [本地历史决策](./decisions/0011-local-sqlite-runtime.md)             | SQLite、数据归属、审批发送意图及恢复                                      |
| [Runner 迟到响应决策](./decisions/0012-runner-late-results.md)       | 进程退出、正常关窗和写入失败期间的回合状态与启动回滚                      |
| [执行活动投影](./decisions/0013-activity-projection.md)              | 命令、文件与增量输出的归属、脱敏、截断和历史兼容                          |
| [上下文预算与逐轮来源](./decisions/0014-context-budget.md)           | 历史配对、JSON 字节预算和逐轮审计                                         |

## 启动桌面工作台

以下命令均在项目根目录执行。

需要 Node.js `^22.18.0 || >=24.0.0`、Rust toolchain、Tauri 平台构建依赖和已安装并可认证的 Codex CLI。Windows 需要 PATH 中可直接执行的 `codex.exe`。

```bash
npm ci --ignore-scripts
npm run tauri:dev
```

从左侧选择目录后才会启动对应的 Runner。再次选择相同目录可打开本地历史；已关闭或上次运行的会话为只读。要继续工作，请新建对话并显式发送请求。切换目录时会先关闭旧 Runner，取消目录选择不会关闭现有对话。

Tauri 开发窗口由 Rust shell 启动并监督本次 Runner；关闭桌面应用时会向 Runner 发出终止信号并等待其清理 Codex app-server。桌面 UI 的 Vite 服务器只服务 Tauri 开发窗口，不构成独立 Web 产品。Runner 默认监听 `127.0.0.1:4310`，启动时生成随机会话 token，只接受固定 UI/Tauri origin，并仅绑定 loopback。

Runner 把历史存放在 Corax 工程的 `.corax/data/workspace-<sha256-prefix>/`，按工作区隔离。正常退出保留这些用户数据及其资产清单。`npm run tauri:build` 生成 macOS `src-tauri/target/release/bundle/macos/Corax.app` 或 Windows 便携目录，内含 Node 和 Runner；Codex CLI 由用户管理。打包版历史保存在应用本地数据目录 `ai.corax.desktop/.corax/data/workspace-<sha256-prefix>/`。在设置中创建备份，退出后可替换应用包，保留本地数据；禁止用旧版直接打开更高版本数据库。用 `npm run desktop:runtime` 验收包内运行时，Windows 需在 `--` 后指定便携包 runtime 目录。

## 检查

```bash
npm run quality:check
npm run codex:smoke -- --workspace .
npm run rust:check
```

分别在对应系统执行 `npm run desktop:native -- macos` 或 `npm run desktop:native -- windows`。macOS 的调试窗口验收为 `npm run desktop:smoke`，真实五分钟审批过期另跑 `npm run desktop:smoke -- --expiry`。复现条件与平台缺口见 [验收索引](./acceptance/0.3/README.md)。

严格的侵入性资产和卸载约束见 [spec/SPEC.md](./spec/SPEC.md)，0.1 的实施边界见 [PLAN_0.1.md](./PLAN_0.1.md)。本版的“清理完成”只表示本次运行登记的 Runner 子进程、loopback listener 和临时实例目录已清理；它不代表完整卸载验证状态 `clean`，因为 0.1 不提供安装器或卸载器。正常退出时先停止 Corax 创建的 Codex app-server，再删除本次 `.corax/dev/<instanceId>`。Corax 不删除用户数据、Codex 凭据或外部 Codex daemon。
