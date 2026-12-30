# 0167 · 桌面机器人渠道

范围与退出条件见 [1.1 渠道计划](../PLAN_1.1-channels.md)。桌面 UI → v1 受鉴权桥 `channel.manage` → Runner 渠道服务。独立 v1 数据结构；旧端不支持时拒绝。每个平台仅一个应用级配置。用户显式启用后在桌面启动时恢复，退出、断开和换配置取消旧请求并关闭连接。无工作区依赖。仅选定的已配置 API 文本模型可收到通过访问检查的文本；不调用工具，不读取本地历史、源码或记忆。默认仅允许白名单，群和私聊分别判定，空列表拒绝。开启全部访问须显式选择。机器人消息、旧消息、无效载荷和重复投递不处理。无跨聊天上下文，重连不重放失败回复。

沿用应用设置数据库与系统凭据库，渠道账号以独立命名空间、库路径、品牌、应用 ID 和随机 UUID 绑定。先登记 planned 再写密钥，读回验证后事务激活，旧项 removing 后逐一核验删除，失败可重试；卸载删除数据前必须先断开渠道、处理未清理项。运行期出站订阅以数据库意图和控制器登记，取消后释放，故障仅报告稳定码。二维码按 [官方应用注册流程](https://github.com/larksuite/cli/blob/main/internal/auth/app_registration.go) 发起，短期设备码限 Runner，用户码仅在显示时经桥返回，过期销毁；不写入请求回放。注册后不自动允许模型外发。

端点：[飞书](https://open.feishu.cn/document/client-docs/bot-v3/obtain-bot-info) / Lark 分别固定 open.feishu.cn、open.larksuite.com；长连接协议按官方 Node SDK 1.78.0 的 Frame。钉钉使用 [企业内部应用](https://open.dingtalk.com/document/development/obtain-the-access-token-of-an-internal-app) 和 Stream CALLBACK。按 [Telegram Bot API](https://core.telegram.org/bots/api) 的强制认证格式，仅在该主机的原生 HTTPS 请求 path 内存中传输外部机器人令牌，不构造含密钥的 URL 对象，不入桥 URL、回执、日志或重定向。外部服务签发的临时 WSS 地址只允许对应平台域名，不接受用户指定地址。严禁暴露 Corax 令牌。所有端点有大小、时限、取消和错误归一化。真实平台可用性以独立联调为准。
