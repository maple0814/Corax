# 0155 · 本机 Provider 发现与显式导入

状态：Codex 发现已实施；Claude Code 配置发现范围由 [0156](0156-local-agent-config-discovery.md) 扩展。Claude Code 真实执行仍阻塞。

## 决定

Corax 的“读取本机已有 Provider”首先只使用仓库已经验证的 Codex app-server 合同：在全局 Provider Runner 中，以受控环境和固定参数启动一次临时 `codex app-server`，读取初始化返回的版本和公开 `model/list` 目录，经过现有模型边界解码后生成发现预览。Corax 不读取 `CODEX_HOME`、`auth.json`、token、API Key、原生 History 或其他未知配置文件，也不修改 Codex 原生配置。

发现和导入严格分开。`provider.manage/discover-local` 只返回带短期 discovery ID 的脱敏预览，不写 Provider 数据库和系统凭据库；用户明确确认后，`provider.manage/import-local` 才把本机 Codex 的版本、可执行文件审计标识、公开模型目录和分类建议保存到 Corax 全局 Provider 设置。保存的是外部运行时的引用和模型目录，不复制外部凭据。发现 ID 只在 Runner 内存中保留五分钟，过期或 Runner 重启后必须重新发现。

发现进程由 Corax 创建，启动前登记到当前实例 manifest，退出后标记为 removed；停止失败时保留 failed manifest，禁止静默重建、重发或把进程当成用户资产清理。外部已经运行的 Codex 或其他 CLI 不会被扫描、接管或卸载。

模型名称分类仍然只是建议或用户确认，不能证明 Agent 的工具、权限、审批或编排能力。发现到的 Codex 模型只作为全局配置元数据；实际对话仍由固定版本的 Codex adapter 和当前 workspace Runner 负责。

Claude Code 没有在仓库中验证的官方 discovery 命令、配置 schema 或跨平台路径，因此本切片不扫描 `claude` 配置、不把静态卡片当作可用 Agent，也不自动导入 Claude。支持 Claude 前必须先补充固定版本的公开 discovery 合同、权限边界和退出清理验收。

## 验收边界

- 无 workspace 时可以从 Provider-only Runner 读取 Codex 版本和公开模型目录。
- 预览不会改变 Provider 设置；只有显式导入后全局设置才出现 `local.codex` 元数据。
- Provider 设置在 workspace A、workspace B 和 Runner 重启后保持同一份全局数据。
- discovery 失败、目录为空、回执过期和进程停止失败都返回稳定错误或保留 manifest，不自动回退到未知配置。
- 返回、日志、History、manifest 和凭据库不包含 token、API Key、邮箱或原始 RPC 响应。
