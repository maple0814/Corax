# 0197 · 中转 Codex 普通对话权限

## 范围

[0196](0196-cli-model-routing.md) 的 Responses 连接以本机 Codex 执行。普通 Corax 项目对话按 [0174](0174-runtime-permissions.md) 展示和记忆四档权限，每轮只向该轮新建的实例传送所选策略。先在 Windows 0.180.0 受控端点实测，再按版本公布运行时能力。模型通过接口检测与 CLI 权限验证分别判定。

## 不做项

禁止通过中转名或模型名授权，禁止跨进程复用审批。无项目、纯文本旧请求、任务候选、技能、规划、重试及编排沿用原权限边界。单次同意由用户决定，保持原生额外授权及编排的独立批准检查。保持用户配置与实际服务密钥隔离。

## 边界与验收

- Runner 运行时视图发布针对连接和工作区的 Codex 实例身份。桌面发送普通本地组、目标、消息 ID、模式和实例。未知值在解码时拒绝，无能力返回 `capability_unavailable`，过期身份返回 `binding_changed`。派发前核对实际二进制、版本、目录、目标和绑定。
- 验收覆盖同名站点、旧引用、错误实例、非对话路径、四档参数、会话偏好和重开、真实工具回合、同意、拒绝及中断。原生请求按本次线程与原生轮次解码，Corax 审批绑定当前组与回合，终态清空回调。交接使用原有确认，站点间零自动重试。
- Windows 受控 CLI、开发界面和发行验收分开记录。

## 参考实现

本地 t3code-main 的 ComposerContextPermissions.tsx 按目标实例可用档位展示，RuntimePolicy.ts 从对话读取运行模式，CodexAdapter.ts 的 codexRuntimeModeTurnDefaults 和 codexTurnPermissions 在每轮传递审批策略、审核方和沙箱。Corax 复用 0174 的四档映射。新建进程在初始化时声明 experimentalApi 以使用 granular，按实例校验版本后才提交 turn/start。审批可选项按 CLI 返回值过滤，单次同意或取消只回写该进程的请求。自动审核使用所选站点。
