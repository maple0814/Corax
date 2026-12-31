# Corax 1.1 · 无项目对话实施计划

对应决策：[0194 无项目关联对话](decisions/0194-unassociated-conversations.md)。

## 目标

用户无需先选择项目即可使用已配置的 Agent。产品对话、History、Memory 和 Context 属于独立的无项目 scope，Agent 使用 `.corax` 下专用工作目录。

## 范围

- 在首页空状态增加“开始无项目对话”入口，并在侧栏和对话头部清楚标识该 scope。
- 增加受 Tauri 管理的 Runner 启动入口，使用 `.corax/instances/unassociated-workspace` 作为 Agent cwd；该目录必须经过目录身份与符号链接检查。
- Runner bootstrap 显式返回 `unassociated` scope。连接重启后核对同一工作目录和 Runner identity。
- 使用 Corax 本地会话创建、统一选模、原生/API 适配器、逐回合权限和本地续聊。History 与 Memory 落入 `.corax/data/unassociated` 独立分区。
- 无项目 scope 不运行项目规则、Git 状态、项目工具、项目知识或项目级 Memory，不创建 `open_projects` 项目条目。
- 保留既有卸载行为：普通卸载保留 user data，明确选择清理后由 root manifest 清理。

## 明确不做

- 不把 `.corax` 根或 `.corax/data` 作为 Agent cwd。
- 不迁移、复制或合并任何既有项目对话和 Memory。
- 不改变 Agent 权限、审批、Provider/凭据或原生线程历史合同。
- 不把无项目对话的内容自动保存成全局 Memory。
- 不增加独立 Web、远程 Runner、外部账号登录或系统级 workspace 注册。

## 验收

1. 未选项目时可启动会话，选择已配置的 Codex 与 API Agent 模型，发送、停止、继续发送、恢复旧无项目会话。
2. 无项目数据固定落在用户 Home 的 `.corax/data`，Agent cwd 固定为 `.corax/instances/unassociated-workspace`；任一目录缺失、链接或 identity 不符时 fail closed。
3. 两个项目与无项目 scope 的 History、Context、Memory 和搜索结果互相隔离。
4. 无项目入口不打开目录选择器、不创建项目 slot、不展示实际项目路径、Git 分支或项目设置。
5. 切换真实项目时不移动数据；回到无项目 scope 可恢复先前同一对话组。
6. Runner 关闭、异常退出、重连和卸载选择有测试覆盖。真实 macOS 窗口须实测首轮与冷恢复。发行和 Windows 条件单独记录，不能据本地模拟测试判为通过。
7. 定向测试、Runner/Desktop UI 类型检查、Rust 测试、全仓质量门禁和 `git diff --check` 通过。

## 实施顺序

1. 定义 root 目录登记、无项目身份和 Runner bootstrap scope。
2. 打通 Runner 启动、会话创建、存储与恢复。
3. 接入 UI 入口、状态标识和无项目下的功能边界。
4. 增加隔离、重启、错误路径及生命周期测试，记录验收证据。
