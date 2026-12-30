# 0159 · 原生 Agent 指令与 Corax 指令并列

**状态：Accepted · 2026-12-28**

## 目标与范围

输入框的指令面板同时容纳 Corax 工作台命令和所选 Agent 的原生命令。两类命令使用独立分组；Corax 命令保留 `/corax` 命名空间，Agent 原生命令作为原始文本提交给当前 Agent，由对应运行时解释。选中原生命令只填入输入框，不在 Corax 执行，也不触发编排。

本决策适用于当前已接入的 Codex 原生运行时。API 模型即使按名称分类为 Claude、DeepSeek 等 Agent，也不因此获得相应 CLI 的原生命令语义。Claude Code 尚未接入运行时，当前不展示或承诺其命令目录。

## 行为

1. `/corax` 命令继续由 Corax 解析和执行；无效的 `/corax ...` 必须在发送前拒绝。
2. 输入框开头的 `/` 前缀触发非模态建议层；继续输入时按命令名过滤，输入焦点留在对话框。选择条目只在其所属层处理，原生命令只回填命令文本。
3. 已确认由所选原生 Agent 支持的命令可在面板分组展示。选中后只写入命令文本，后续沿原生 Agent 的权限与审批合同执行。
4. 其他未被 Corax 保留的斜杠命令，在选择 Codex 原生 Agent 时原样透传，由 Codex 接受或拒绝；不转换为计划、委派或编排。
5. `/model` 保留给输入框旁的模型选择器；`/resume` 保留给 Corax 本地 History。二者不得透传到原生 Agent。
6. `/plan` 可继续直接输入并交由受支持的 Codex 原生模式处理，但不作为 Corax 编排入口，也不加入面板按钮。Corax 编排入口仍为 `/corax orchestrate` 等已定义命令。
7. 原生命令目录目前没有跨 Provider 发现协议。菜单只列出 Corax 能够核实的条目；不得根据模型名称猜测原生命令或显示 Claude Code 的虚构能力。

## 不做

- 不修改 Codex、Claude Code 或其他 Agent 的配置、Hook、命令文件和权限。
- 不从普通 API 模型推断 CLI 命令能力。
- 不新增 Provider 命令发现 RPC、结构化参数 schema 或独立命令执行器。
- 不改变原生审批、工作区权限、History 恢复或 Corax 编排授权。

## 验收

**Codex 目录修正**：与模型选择器共用 Agent 分类。原生 Codex 及明确归为 Codex 的 API 模型在 `/` 顶部均看见 `/goal`、`/compact`；API 只展示不可用原因，不借用本机线程。原生 `/goal` 只补全草稿，提交仍走现有文本路径，不表示已建立持续目标；本次不新增 `thread/goal/*`、自动续跑或日志外发。压缩继续以当前组可压缩回执为准。验证 `/go`、`/comp`、`/sta` 各自只匹配对应条目，选择不发送，禁用时不能借前缀发送，切换为其他 Agent 后目录消失。

- `/corax` 仍打开含 Corax 命令与 Agent 原生命令分组的面板；选择 Corax 项执行原有面板行为。
- Codex 原生命令在所选 Agent 支持时可发送原始文本，且 Runner 不将其转换为 Corax 编排。
- `/model`、`/resume`、无效 `/corax` 在发送前拒绝并保留草稿。
- `@` 引用、路径、代码引用和普通文字不被识别成斜杠指令。
- API-only 的 Claude 分类模型不会获得 Codex/Claude CLI 命令权限。

## 依据

该边界落实 [0024](0024-native-agent-workbench.md) 的“原生指令归原生 Agent；Corax 使用独立命名空间”。T3 的 provider 命令菜单按当前 Provider 单独列出原生命令，选择时将命令文本写回输入框；Corax 只借鉴分层呈现和命令归属，不复用其 Provider 运行时或命令目录。
