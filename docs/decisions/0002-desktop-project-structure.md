# 0002 桌面项目结构与文档归档

## 状态

根据用户明确要求执行，适用于 Corax 0.1 和后续开发。工程规范修订为 0.2，应用版本保持 0.1.0。

## 目标和范围

统一桌面源码和文档的位置，移除独立 Web 产品的命名、启动命令和路线描述。本次只迁移目录、修正引用和更新构建配置，不引入新功能。

## 决策

- `apps/desktop-ui/` 承载 Tauri WebView 的 React/Vite 界面，workspace 名为 `@corax/desktop-ui`。
- UI 按 `app/`、`i18n/`、`runner/`、`styles/` 归位，`main.tsx` 保留为挂载入口。
- `apps/runner/` 保留 Node.js/TypeScript 执行服务，配置和服务入口归入 `config/index.ts`、`server/index.ts`。
- `src-tauri/` 保留在根目录，负责桌面窗口和 Runner 进程生命周期。
- `scripts/` 保留探针和验证脚本，移除独立浏览器开发编排脚本。
- 产品说明、工程规范、阶段计划全部归入 `docs/`，严格规范放在 `docs/spec/`，决策放在 `docs/decisions/`，图片放在 `docs/assets/`。
- 根目录保留 `AGENTS.md`，作为自动发现的开发入口，内容指向 `docs/` 中的规范。
- `npm run tauri:dev` 是桌面开发入口。`desktop-ui:dev` 仅供 Tauri 的 `beforeDevCommand` 使用，`npm run build` 生成桌面 WebView 资源。
- Corax 不提供独立 Web 部署、浏览器产品或 Web 发布路线。Tauri WebView、Vite 开发服务器和 UI 到 Runner 的本地桥接继续作为桌面内部实现。

## 明确不做

- 不改变 Codex 协议、sandbox、审批策略、Runner 认证或资源清理行为。
- 不开始 0.2 审批功能和领域模块重构。
- 不创建空模块目录，不移动或清除用户运行数据。
- 不引入安装器、自包含 sidecar、移动端或其他发布平台。

## 验收条件

- 文档统一位于 `docs/`，根目录只保留必要的开发入口和工程文件。
- workspace、TypeScript import、Tauri 配置和 npm lockfile 指向迁移后的目录。
- 源码、脚本和当前文档没有失效路径或独立 Web 产品入口。
- 类型检查、桌面 UI 构建、Codex smoke、Rust 检查和 Tauri 构建通过。
- 桌面开发命令能启动新目录中的 UI 和 Runner，退出后本次进程和临时实例目录完成清理。

## 后续影响

App 和服务入口中的领域逻辑继续按 0.2 计划拆分。本次目录归位只确立位置和职责，现有 0.1 开发态交付限制保持有效。Windows 原生构建和退出验证仍需在 Windows 环境执行。

## 本次验证

2026-12-21 在 macOS 本地完成以下验证。

- `npm install --ignore-scripts --offline` 完成，workspace lockfile 和安装链接均指向新目录，第三方依赖版本未改变。
- 检查 `AGENTS.md` 与 `docs/` 中的本地 Markdown 链接，目标均存在。旧应用目录、旧 npm workspace 名和独立 Web 启动命令均无残留引用。
- `npm run typecheck`、`npm run build`、`npm run codex:smoke -- --workspace .`、`cargo check --offline --manifest-path src-tauri/Cargo.toml`、`npm run tauri:build` 全部通过。
- `npm run tauri:dev` 从新目录启动 Vite 和桌面进程，桌面 UI 入口可读取，Runner `/health` 返回 Corax 0.1.0。
- 向本次开发会话发送 Ctrl+C 后，核验本次 Vite、桌面进程、Runner 和 Codex app-server 均已退出，4173/4310 无遗留 listener，`.corax/dev/` 无遗留实例。

本次运行检查覆盖开发命令启动与 Ctrl+C 退出清理，没有重新执行原生窗口关闭按钮、完整交互、安装器或 Windows 验证。Tauri 构建产物仍为未打包的 macOS binary，未包含自包含 Runner sidecar。
