# 0192 · 服务协议、模型分类与本机执行分离

参照 T3 Code 的实例隔离及 Alma 的按协议创建客户端，沿用 0151、0174、0024、0025。协议仅在新增连接或显式更换连接时指定，不从模型名或显示标识推断。`ProviderInfo` 和 `probe/save` 可选 `transport`（anthropic / gemini / xai），省略仍是原 Chat Completions，旧库无需迁移。连接地址包含版本路径。Google 与 xAI 使用官方兼容入口，Anthropic 使用版本化 Messages；自定义代理可选相同协议。切换预设清除输入密钥与预览；修改协议或地址沿用更换 Key、新 UUID 与受绑定角色保护。配置、系统凭据库、撤销和卸载的所有权不变。

API 仅收文本，不把分类当成原生权限。Claude Code 通过用户已有的明确运行时开关、版本与权限绑定启用；Gemini、xAI 专用连接不允许转发到 Claude Code。Messages 不支持本轮的 Chat Completions 工具交接或推理参数，UI 不提供，Runner 在发出请求前拒绝。沿用 capability_unavailable、provider_key_required、provider_auth、provider_rejected、provider_response 等错误。只接收有界文本和明确成功终态，错误、凭据回显和中断不切换协议、不自动重发。没有新增本地进程、端口或数据文件。按 D-1 / E-1 的隔离回归、桌面与实机矩阵验收。

发现补充：仅用户点击读取本机配置时，允许从用户目录 `.gemini/settings.json` 有界提取 `model.name`。只接收可辨认的 Gemini 模型名，检查文件、链接和 CLI 路径，不执行 CLI，不读项目配置、认证文件或历史。与 Claude 本机目录一样，只作元数据预览和确认导入，不能将目录直接选为运行时。未发现的来源保留已有导入项，坏配置不影响其他来源。验收包括无项目和有项目入口、坏文件和链接拒绝。
