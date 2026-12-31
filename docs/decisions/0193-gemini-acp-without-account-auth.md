# 0193 · Gemini ACP 作为显式 API Key 原生运行时

状态：实施中

## 背景

Corax 已支持 Google Gemini 的 OpenAI 兼容 API 与 Gemini CLI 本机模型元数据导入，但后者不能作为执行目标。用户要求暂缓官方社交账号登录，同时继续补齐其他 Agent 接入。T3 的通用 ACP provider 和 Alma 的 Gemini CLI ACP launch/session 结构可作参考，实际协议与权限必须以固定 Gemini CLI 版本为准。

## 决策

1. Corax 将 Gemini CLI ACP 作为独立原生 runtime。模型提供方连接、模型、运行时版本、workspace、permission 和进程实例共同确定 dispatch 身份，不按品牌图标或模型名推断。
2. 运行时只允许使用用户在 Corax 保存的 Gemini API Key。Runner 启动独立 CLI 时使用隔离的临时 HOME，显式传入此 Key，并通过 CLI 参数禁用 MCP 与扩展，不传入本机账号认证或历史。缺少 Key 或所选连接并非 Gemini transport 时 fail closed。
3. ACP 工具和权限更新按 ACP 公开合同解码。用户审批走 Corax 原生权限卡片，拒绝和未识别请求均 fail closed。Agent 输出、工具活动、权限请求、消息终态与用量必须保留其事实来源。
4. Runner 以 manifest 登记进程和临时目录，shutdown、interrupt、超时和 IPC 断开时向 ACP 请求取消，然后确认已登记进程树结束并清理自身临时目录。任何身份错配或终态不确定均不得自动重启或重发。
5. 本决策不提供 Google 账号 OAuth、设备码、浏览器登录、凭据拷贝或原生 Gemini History。Corax History 是唯一续聊和恢复来源。
6. Grok API 继续作为远程 xAI transport。Grok Build SDK 依赖 Cursor 账号时不得在本决策下接入，避免把账号登录与 xAI 模型 API 混为一体。

## 验收

测试以固定 macOS Gemini CLI 版本为主。协议替身需覆盖 ACP initialize/session/new/prompt/update/request_permission/cancel、无效 JSON-RPC、缺失消息 ID、重复请求、超限、断管和退出清理。另用真实 Gemini CLI 做无模型请求握手，再用用户已配置的 Gemini API Key 完成两轮真实模型回合，并在受控 workspace 验证权限批准、拒绝、停止、冷恢复与同组交接。真实服务的模型名、CLI 版本、平台、脱敏回执与测试源码指纹写入验收记录。未执行场景保持 `not_run`。
