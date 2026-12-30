# 0157 · 使用本机 Provider API 临时读取模型目录

状态：已批准实施只读模型目录切片；真实 Agent 执行能力仍按各自 adapter 门禁验收。

## 背景

Codex 和 Claude Code 的本机配置已经指向可用的本地 Provider 网关，并包含由本机运行时管理的认证字段。只读取配置里的静态模型选择项会漏掉网关实际提供的新模型，也会让 Codex 和 Claude 的目录来源不一致。

## 决定

1. 点击“读取本机配置”时，Provider-only Runner 优先从本机 Codex `model_providers` 和 Claude Code `settings.env` 取得 API 地址及认证字段，在 Runner 内存中执行只读 `GET /models`。
2. Codex 配置的 `base_url` 与 Claude 配置的 `ANTHROPIC_BASE_URL` 只用于请求构造；认证值只放在当前 HTTP 请求头中，不写入 discovery 回执、Provider SQLite、系统凭据库、日志、History 或 manifest。
3. 请求必须沿用受控目录边界：只允许 HTTPS 或 loopback HTTP、禁止重定向、15 秒超时、1 MiB 响应上限、最多 1000 个模型、拒绝空目录和凭据回显；返回的模型 ID 使用原生模型边界并执行关键字 Agent 匹配。
4. API 目录成功时不启动额外 CLI 进程。Codex API 失败时回退已验证的受管 app-server `model/list`；Claude API 失败时回退公开配置中的模型字段。两个来源都失败才返回 discovery failure。
5. 发现结果继续与显式导入分离。前端只收到来源、版本、模型 ID 和分类建议，不收到 endpoint、认证字段或原始 API 响应。

## 不做

- 不把 API Key、Bearer token 或 OAuth token 保存到 Corax Provider 数据库；用户显式配置的通用 API 仍按原有 keyring 流程保存。
- 不把 API `/models` 成功当成 Claude Code 或 Codex 的工具、权限、审批、停止、清理或同组续聊能力证明。
- 不用 Codex Responses 或 Claude Anthropic Messages 的模型目录结果推断执行协议兼容性。

## 验收

- 本机 Codex 和 Claude 配置都能通过 API 目录请求返回模型；模型 ID 经边界校验并按 Agent 关键字分组。
- 认证字段只在 Runner 进程内存中存在，前端 discovery 回执和 SQLite 不含凭据。
- API 失败时分别验证 Codex app-server 和 Claude 配置回退；完全没有有效目录时 fail closed。
- 确认导入与重启恢复只保留来源、模型和分类，不复制原始配置或 API 响应。
