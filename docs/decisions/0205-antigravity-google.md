# 0205 · Google 双运行时与项目对话准入

## 范围

Windows Antigravity CLI 1.6.7 通过独占 agy acp 会话和临时 API Key 接入 Gemini 协议。站点模型 gemini-4-neon 对应原生 gemini-4-neon-high，逐请求验证 HIGH 推理档和本轮标记。Google 组显示实际驱动，独立保留 Gemini CLI 引用。只对用户勾选的精确模型做兼容检测。Grok 与 Antigravity 仅开放实测过的项目对话，桌面前置拦截与 Runner 复核覆盖主 Agent、编排候选和第二执行器。

## 边界与验收

排除代登录、辅助推理外发、自动审批、跨协议转换、无项目发送和未核验的原生工具。未知版本或未验证能力返回 capability_unavailable，身份变化返回 binding_changed，异常响应返回 provider_response，回收失败返回 provider_cleanup。实测隔离认证、精确模型与档位、三次 prompt、停止、冷重建、工具请求及资源清理。原生写入须实测 ACP 明确单次批准、拒绝、等待审批时停止和目标校验，缺少证明时只允许纯文本。

实测 1.6.7 default 在空目录写文件未发出 ACP 审批。项目对话使用独立空目录，剥离工具声明并重建仅含文本的同协议流。沿用 v1 的 approval-required 发送上限绑定实例，实际回执固定 read-only，权限选项隐藏。Gemini CLI 与 Antigravity 共用一次所选站点模型的 GenerateContent 探测，按显式模型映射和本机实例发布独立目标。
