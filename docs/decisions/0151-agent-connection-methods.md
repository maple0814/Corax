# 0151 · Agent 连接方式与凭据归属

状态：产品方向已明确；按 [1.1 Agent 连接计划](../PLAN_1.1-agent-connections.md) 分能力实施和验收。替代上一版“品牌选择”新增连接入口设计；旧显示标识可以读取，不能迁移成 Agent 身份。仅对本计划已验证切片扩展 [0021](0021-model-providers.md) 的认证边界；不取消 [0026](0026-1.0-harness-release-boundary.md) 的权限及发布门禁。

- `Agent/Harness` 决定实际执行程序和能力；`authMode` 决定该实例使用官方账号还是显式 API 连接；`connectionId` 决定 API 地址与凭据的归属；显示标识不参与以上决策。每个启用的 Agent 实例只使用一种方式，不自动回退、不自动切换。通用 API 是独立的兼容连接，可直接选用，不需要声明是某个原生 Agent。
- Codex 的官方账号交由 Codex app-server。首切片使用现有受管 0.177.4 app-server 的 `account/read` 和 `account/login/*` 设备授权，不创建额外 listener、CLI 子进程或 Corax OAuth 客户端；登录只允许尚无凭据且需要 OpenAI 账号的运行时。授权只向官方设备验证页出示临时用户码，账号状态不回传邮箱、token 或原始 RPC 错误。退出、主动续期、授权后自动重试模型、无 workspace 的账号管理均不在首切片。官方凭据仍属外部，已登录的其他方式保留，不覆盖。
- 替换 API 地址必须重新输入 Key。通用接口沿用已验证的 OpenAI 兼容模型目录、Chat Completions、系统凭据库与既有权限限制。Agent 自定义 API 必须核对对应运行时的 API 合同（Codex 的 Responses，Claude Code 的 Anthropic Messages / 网关合同），不能假设同一个任意地址兼容所有 Agent。接入 native 自定义地址前必须验证秘密不会被其他 Agent、项目配置、工具子进程或日志继承，启动失败不切回账号或通用接口。
- Claude 原生 OAuth 由官方 `claude auth login` 负责，由 `claude auth status` 核对；授权与使用是两项验收。未完成原生载体、权限、审批、停止、清理及同组历史验收前，不能发布为可使用的 Claude Code Agent。DeepSeek、GLM 等只有在有已验证的官方账号合同与运行时后才开放账号入口；兼容端点现可通过通用 API 配置。
