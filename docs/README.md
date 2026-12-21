# Corax 0.1

Corax 的远期愿景是成为独立的 AI 集成中心。Corax 只发布 macOS 和 Windows 桌面版本，不提供独立 Web 产品。移动端不属于当前或已排期范围，未来如果需要移动端，只考虑作为远程调用入口。Corax 0.1 提供 macOS 开发态桌面 GUI，以对话工作台接管本机 Codex CLI；参考 OMO 的交互方向，但运行时、协议、配置和清理边界都由 Corax 自己实现。

当前版本仍以 0.1 的验收为准。完整的产品和工程开发计划见 [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md)；当前版本计划见 [PLAN_0.1.md](./PLAN_0.1.md) 和 [PLAN_0.2.md](./PLAN_0.2.md)，阶段路线见 [PHASE_PLAN.md](./PHASE_PLAN.md)。后续开发必须遵守 [ENGINEERING_STANDARDS.md](./ENGINEERING_STANDARDS.md) 和根目录 [AGENTS.md](../AGENTS.md) 中的工程入口规则。

当前界面支持连续对话、增量回复、停止运行、连接状态和实时活动记录。0.1 把 Codex thread 固定在 `read-only` sandbox 与 `on-request` approval policy，避免没有审批界面时改写工作区。它使用 `codex app-server` 的 stdio JSON-RPC，不解析 TUI 文本，也不安装 OMO 或其他全局插件。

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
│   ├── spec/            # 严格规范
│   ├── decisions/       # 决策记录
│   ├── acceptance/      # 各版本脱敏验收证据索引
│   └── assets/          # 文档图片
├── package.json         # workspace 和桌面开发命令
└── tsconfig.base.json   # 共享 TypeScript 编译选项
```

UI 内部按 `app/`、`i18n/`、`runner/`、`styles/` 组织。Runner 内部按 `config/`、`server/`、`codex/`、`protocol/`、`isolation/` 组织。后续领域拆分按工程规范逐步引入，目录中只保留实际使用的模块。

## 文档索引

| 文档 | 用途 |
|---|---|
| [工程规范](./ENGINEERING_STANDARDS.md) | 模块职责、依赖方向、编码约束和质量门禁 |
| [严格规范](./spec/SPEC.md) | 安装、探针、插件、资产和卸载约束 |
| [阶段路线](./PHASE_PLAN.md) | 各版本边界、依赖和交付定义 |
| [完整开发计划](./DEVELOPMENT_PLAN.md) | Corax 的产品内核、Context、Memory、Harness、编排、扩展和 0.x 版本执行计划 |
| [0.1 实施计划](./PLAN_0.1.md) | 第一版桌面对话闭环和验收 |
| [0.2 开发计划](./PLAN_0.2.md) | 工具活动、审批和安全边界 |
| [0.1 验收记录](./acceptance/0.1/README.md) | 0.1 验收矩阵状态与可复现证据索引 |
| [Codex 传输决策](./decisions/0001-codex-transport.md) | 已验证的 stdio 接入方式 |
| [桌面目录决策](./decisions/0002-desktop-project-structure.md) | 桌面产品边界和文档归档规则 |
| [首版 Codex 范围决策](./decisions/0003-first-codex-version-scope.md) | 单一 Codex Harness 基线和后续 Planner/Executor 拆分选项 |
| [共享协议包决策](./decisions/0004-shared-protocol-package.md) | command/event 契约由 UI 和 Runner 共用单一类型定义 |
| [requestId 幂等决策](./decisions/0005-runner-request-idempotency.md) | Runner 对重放 command 的去重窗口和冲突处理 |

## 启动桌面工作台

以下命令均在项目根目录执行。

需要 Node.js、Rust toolchain 和已安装并可认证的 Codex CLI。

```bash
npm install --ignore-scripts
npm run tauri:dev
```

默认工作区是 Corax 项目目录。可以通过环境变量指定工作区：

```bash
CORAX_WORKSPACE=/absolute/path/to/workspace npm run tauri:dev
```

Tauri 开发窗口由 Rust shell 启动并监督本次 Runner；关闭桌面应用时会向 Runner 发出终止信号并等待其清理 Codex app-server。桌面 UI 的 Vite 服务器只服务 Tauri 开发窗口，不构成独立 Web 产品。Runner 默认监听 `127.0.0.1:4310`，启动时生成随机会话 token，只接受固定 UI/Tauri origin，并仅绑定 loopback。

`npm run tauri:build` 会编译未打包的 Tauri desktop binary。目前不包含自包含 Node Runner sidecar、Codex CLI 或安装器，因此可分发桌面包仍不属于 0.1 的交付范围。

## 检查

```bash
npm run typecheck
npm run build
npm run codex:smoke -- --workspace .
cargo check --offline --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

严格的侵入性资产和卸载约束见 [spec/SPEC.md](./spec/SPEC.md)，0.1 的实施边界见 [PLAN_0.1.md](./PLAN_0.1.md)。本版的“清理完成”只表示本次运行登记的 Runner 子进程、loopback listener 和临时实例目录已清理；它不代表完整卸载验证状态 `clean`，因为 0.1 不提供安装器或卸载器。正常退出时先停止 Corax 创建的 Codex app-server，再删除本次 `.corax/dev/<instanceId>`。Corax 不删除用户数据、Codex 凭据或外部 Codex daemon。
