# 0152 · 原生 Computer Use 活动观察与呈现

**状态：按用户要求采用，限于观察与呈现。** 本决策不授予 Agent 新的系统权限，不启用或配置 Computer Use，不把能力展示视为批准。

## 背景

T3 将 Codex MCP 工具的 `codex/toolSurface.kind === "computerUse"` 识别为 computer surface，并从 `appContext` 等结构化字段提供应用标签；其桌面浏览器另有独立的 CDP/pointer 通道。Computer Use 工具分类、浏览器预览和系统级设备控制是不同合同。

本机 Codex `codex-cli 0.177.4` 的 `app-server generate-ts --experimental` schema 将 MCP 调用表示为 `mcpToolCall`，结果 `_meta` 是 JSON 值；`appContext.appName` 是结构化字段。Corax 当前活动协议只有 command、file、output 和 diagnostic，不能显示这种工具活动。

## 决定

1. 第一阶段仅把 Codex 原生 app-server 明确报告的 MCP 工具调用作为活动投影。对完成项，只有 `result._meta["codex/toolSurface"].kind === "computerUse"` 才可标为 computer；不得从模型名、`server`、`tool`、参数文本、普通 app 名或用户输出推断。
2. 同一 `itemId` 的开始和终态沿用已有 activity event 与 turn/session/thread 绑定。开始阶段没有 surface 元数据时显示通用 Agent 工具活动；完成阶段收到准确的 computerUse 元数据后更新同一条记录。未知或不完整 metadata 保持通用来源。
3. computer 活动只保留状态和经过边界清理的应用显示名。不得保存或向 UI 发送 MCP arguments、result content、图片/截图 URL、原始 metadata 或不受限进度文本。
4. Codex 原生权限和 Computer Use 的 OS 权限仍由受支持的 Codex 版本处理。Corax 不代答权限、不创建新授权、不写 Codex config.toml、不安装 hook、不生成点击或键盘动作，也不启动浏览器或设备控制进程。
5. 原生工具活动、Agent 的 user_input、原生 permission approval 和 Corax 编排修订审批继续使用各自的状态及 UI 卡片。未知、失败或断线结果不升级为成功、不自动重放。
6. T3 的 `DesktopBrowserChannel` 仅作为独立浏览器通道的架构参考，本阶段不接入 CDP、pointer、屏幕录制或系统级设备控制。任何此类能力需要单独的能力声明、权限合同、资产生命周期与平台决策。

## 范围与不做

- 目标是让用户在 Corax 对话时间线中看到已由 Codex 原生工具完成确认的 Computer Use 活动及其状态。
- 支持的 wire contract 当前限固定 Codex 0.177.4 的 app-server `mcpToolCall` item 和 T3 对照过的 `codex/toolSurface` 元数据约定；未核实版本保持通用活动或不显示 computer 标签。
- 本功能不声明 Corax 能直接操控桌面，不改变 Provider 全局配置、sandbox、approval、workspace、Agent capability 授权或 F1 历史合同。

## 验收

- 0.177.4 fixture 中准确的 computerUse metadata 将同一 MCP item 从运行中通用活动更新为 computer 活动，并保留 item、turn、thread 归属；重复终态与回放只显示一条。
- 仅工具名、server 名、appContext、参数或普通文本相似时不标为 computer；缺少、错类型、超长或畸形 metadata fail closed。
- arguments、结果正文、图片内容、截图 URL、token 和原始 `_meta` 不进入 Corax 活动协议、History 或 UI。
- 中英文标签、应用显示名、运行/完成/失败状态、键盘和无障碍名称通过桌面测试。
- 不新增 Codex 配置写入、hook、系统权限请求、子进程、端口或持久资产；现有原生审批仍由既有合同处理。
- 受控 fixture 只证明解码和投影；真实 Codex computerUse 事件及 macOS/Windows 系统权限行为在对应实测之前不得标为通过或宣称支持。
