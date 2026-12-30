# 0156 · 本机 Agent 配置联合发现与按 Agent 确认

后续 API 目录读取边界见 [0157](0157-local-api-model-catalog.md)。

状态：已批准实施本机配置发现切片；真实 Claude Code 执行能力仍需单独验收。

## 背景

用户点击“读取本机配置”时，Corax 需要同时检查本机 Codex 与 Claude Code 的配置来源。只有读取 Codex 会漏掉用户已经配置的 Claude 模型，也无法在导入前让用户核对模型属于哪个 Agent。

本决策扩展 [0155](0155-local-provider-discovery.md) 的发现范围，但不把“配置中出现了 Claude 模型”当成 Claude Code 运行时能力证明。

## 决定

1. `provider.manage/discover-local` 同时执行两个只读发现器：
   - Codex：使用已验证的受管 `codex app-server` `initialize` / `model/list` 合同；
   - Claude Code：只读 `~/.claude/settings.json` 的公开模型字段（当前模型、模型选择器选项和模型设置键），并核对本机 `claude --version`。不读取 `history.jsonl`、session 文件、key 文件、token 值或对话内容。
2. 发现结果返回多个候选，每个候选带来源 Agent、版本、可执行文件标识和公开模型列表。模型 ID 经过有界解码后，再使用不区分大小写的关键字匹配生成 Codex、Claude Code、DeepSeek、Kimi、GLM、Gemini、Grok、Qwen 或未分类建议。
3. 发现与导入分开。发现结果先弹窗展示：左侧为 Agent 图标和名称，右侧为按匹配结果分组的模型列表；用户确认后一次性导入选中的候选。未确认不得写入 Provider 数据库。
4. Claude 配置中的模型列表属于配置发现元数据。它不证明 Claude Code 的消息、工具、权限、审批、停止、清理或同组续聊能力；这些能力仍受 [0151](0151-agent-connection-methods.md) 和真实 adapter 验收约束。
5. 读取不到某一个本机配置时，保留另一个成功候选；只有两个来源都没有有效模型时才返回发现失败。任何认证字段只作为外部运行时输入，不进入 discovery 回执、日志、History 或 Corax 数据库。

## 不做

- 不修改 Codex 或 Claude Code 原生配置；不安装 hook、插件或启动项。
- 不读取或持久化 API Key、OAuth token、session key、历史和对话正文。
- 不因为模型被匹配为 `claude-code` 就开放 Claude 原生执行；未完成 adapter、权限、审批、停止、清理和平台实测前保持 blocked。
- 不将多个 Agent 的模型合并成一个无来源的模型列表。

## 验收

- 点击一次读取本机配置后，Codex 与 Claude Code 候选都能独立出现；任一来源失败不会丢弃另一来源。
- 模型按 Agent 图标和名称分组，模型 ID、来源候选和匹配状态可见；未匹配模型显示“未分类”。
- 取消弹窗不改变全局 Provider 数据库；确认后重启仍能读回候选和模型来源。
- 本机真实配置只证明发现切片；Claude Code 真实执行门禁仍单独记录为 `blocked` 或 `not_run`。
