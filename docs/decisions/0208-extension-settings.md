# 0208 · 独立扩展设置与内置审阅资源

用户要求参考 T3 将 MCP、Skills 等独立控制。参考本地 T3 的 ToolsSettingsPanel（受管服务、本机来源、Agent 筛选、重试）及 SettingsPanels（技能入口单列），沿用 Corax 的 [0019](0019-extensions.md)、[0188](0188-project-tools.md) 和 [0149](0149-agent-hook-ownership-and-removal.md)。只参考交互组织，运行时与权限仍由各自合同决定。

## 范围

- 设置的扩展分组提供 MCP 服务器、技能、Hooks、Computer Use 四个入口。每类独立选择是否在此设备的设置和项目工具中发现，支持搜索、来源筛选与刷新。沿用桌面偏好 v1 保存至多四个关闭的类别枚举，旧数据默认沿用现有发现行为。工作台按选择请求，全部关闭时跳过请求。desk.action 的 discover 可带非空、无重复的 types 子集。缺省沿用原调用。Runner 仅读对应元数据，按类型过滤后计数，跳过无关目录。共享配置文件仅提取所需名称，保留原有链接、体积、条数和脱敏约束。
- Corax 内置 review 的技能与 MCP 按项目分别控制。extension.manage 在 v1 信封增加单项启停和 check-mcp。旧 enable / disable 继续同时设置两项。ExtensionReport.controls 为两个布尔值，active 表示任一项启用，absent 和 disabled 都为双关。旧回执可读，缺少明确控制状态时新版界面禁止写入。沿用 blocked / failed / unknown 和 skill_unavailable，失败后可主动刷新。测试连接仅在 MCP 启用时启动一个隔离的临时会话，校验固定只读资源并回收，成功结果为 checked。
- 仍在原项目扩展注册表的 review 行内，复用原 marker、policy、intent、receipt 和审计。双开和双关保留原字节表达，单开时增加 only 枚举。拒绝额外字段、未知身份及陈旧卸载票据。重载保持当前设置。关闭 MCP、重载或卸载先停止并验证受管连接。停用技能禁止后续 /skill review。卸载预览列清对两项的影响，确认时重验完整配置摘要。保留原审计和卸载范围。
- 技能开启且 MCP 关闭时明确使用包内同一份准则，ContextAudit v1 的 skill 来源记录 review:builtin，双开仍记录 review:resources/read。旧历史按原来源展示。已开 MCP 读取失败仍拒绝本轮。技能关闭时拒绝使用，单开 MCP 可以检查连接。无后台常驻或自动调用。

## 排除与验收

不写宿主配置、导入密钥、执行发现的扩展或授予原生权限。原生会话、编排批准和模型路由沿用原合同。发现开关只控制 Corax 的列表与读取，不能代替 CLI 内部能力控制。验收覆盖四种组合、旧库与冷重启、卸载变更与身份异常、临时 MCP 清理、审计来源、按类发现和禁用、双语搜索、工作台跳转、换项目与窄窗交互。
