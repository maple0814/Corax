# 0198 · 按本机 Agent 实测能力提供中转权限

## 范围与不做项

延续 0174、0193、0196、0197。对 Corax 项目内用户显式选择的 Claude Code 和 Gemini CLI 中转目标开放经固定版本验证的原生权限。复用本机 CLI、按站点转发、单次审批、对话默认与持久偏好。范围排除新增 Agent、外部 SDK、账号登录、更改系统配置、会话级工具授权、无项目的工具权限、编排和候选任务授权。

## 参考和合同

T3 的 runtimeModeConfig 按实例能力过滤。ClaudeAdapter 按模式选择 default、acceptEdits、auto、bypassPermissions，并处理权限收紧及回调。Copilot 通过工具类别决策，OpenCode 通过工具规则，Cursor 按沙箱和审核策略执行，Pi 和 Muse 只声明子集。此版 T3 Google 适配器是 Antigravity，Gemini CLI 以自身 ACP 协议为准。Corax 按明确的 CLI 引用和连接实时能力选择模式，未知能力关闭。遇到当前实例缺失的已保存档位，显示和发送请求批准，保留原偏好。无法确认的执行身份或支持档位报 binding_changed 或 capability_unavailable。Plan 单独核验，只读执行。中转协议沿用 v1，能力视图只在 Runner 内生成。

## 验收

Windows 真实固定 CLI 经隔离目录和受控端点验证批准前后写入、拒绝、停止、Plan、各自支持的模式和回执。审批只能命中对应 Agent、进程、会话和轮次，Gemini 仅可转发 allow_once。检查切换同名目标、重开、失配与无 Codex 的审批卡，回归 Codex。按工程规范记录门禁与未验收范围。

## Gemini 项目权限

0.73.0 的 ACP 支持 default、autoEdit、yolo 和独立的 plan。高权限模式要求信任当前项目。用户在 Gemini 菜单中明确选择自动接受编辑或完全访问权限，即同意该对话中此目标按所选档位使用项目。菜单披露范围，只在该 CLI 子进程内传递信任状态。继承自其他 Agent 或通用默认的高权限偏好不能赋予 Gemini 项目信任。用户明确设置的受限环境优先。切换项目、连接身份变化或重启 Runner 后需重新选择。Plan 及文本任务只用受限进程。使用 ACP 返回的模式、版本和会话 ID 校验派发，单次拒绝不能扩展为始终拒绝。

## Windows 分支续聊

覆盖已打开和冷恢复的本地历史。交接预览与发送按存储层已校验的同一项目路径计算摘要，继续核验会话、线程、目标、历史边界与绑定。验收要求分支仅包含锚点以前的历史，后续继续对话仍需重新预览，错误工作区及过期摘要继续拒绝。
