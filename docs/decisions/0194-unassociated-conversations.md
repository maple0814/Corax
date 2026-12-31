# 0194 · 无项目关联对话

状态：accepted\
范围：Corax 桌面主 Runner、原生 Agent 工作目录、History 与 Memory

## 背景

Provider 和模型目录属于 Corax 应用范围，无需先选择项目即可配置。用户也需要先与 Agent 讨论问题，再决定是否打开一个实际项目。现有 Runner 把会话数据分区和 Agent 工作目录绑定到同一 workspace，因此不能把 `.corax` 根目录直接当成无项目会话的工作目录。

## 决策

1. 桌面提供明确的“无项目对话”入口。它沿用统一模型菜单、原生 Agent、Provider 和 Corax 本地续聊能力，不要求选择项目。
2. 无项目对话属于独立的 `unassociated` scope。Corax History、Memory、Context、附件索引和其他会话数据都留在用户目录 `.corax` 下，使用稳定的无项目数据身份，与每个真实 workspace 隔离。
3. Agent 执行目录为 `.corax/instances/unassociated-workspace`。复用现有根清单登记的 `instances`，该固定目录不参与临时实例回收；无需扩大卸载范围。它与 `.corax/data/unassociated` 下的历史与记忆分离，绝不把 `.corax` 根、History、Memory 或 Provider 配置目录传给 Agent 作为 cwd。对该目录的访问继续服从当前 Agent 的原生权限合同。
4. 打开无项目对话不创建项目记录、不修改最近打开项目列表、不设置 Git 分支或项目规则。UI 将其标识为“无项目对话”，不把内部执行目录展示为用户项目。
5. 无项目对话可以恢复和续聊。创建的对话、模型选择与普通本地 Corax History 一致，切换到实际项目时不移动或合并数据。用户需显式打开项目后，才在该项目开始新对话或切换项目会话。
6. 卸载按现有 `.corax` user-data 生命周期处理该数据。普通卸载保留；用户明确选择清理时，按受管 manifest 清理。不得扫描或删除项目中的旧 `.corax`。

## 不做

- 不把无项目数据写入当前目录、仓库目录或系统临时目录。
- 不将无项目对话伪装为普通项目，不读项目级规则、Git 信息、项目 Memory 或项目历史。
- 不改变 Provider、凭据、全局偏好、原生权限或审批语义。
- 不把无项目对话的 Memory 自动升级为 `global` Memory；仍遵守 0018 的来源、验证、脱敏和用户确认要求。
- 不迁移既有项目数据，不合并无项目与项目历史。

## 验收

- 首次打开应用时可直接启动无项目对话，未选择项目也可选模型并发送、停止、续聊和恢复。
- 无项目对话的 History 和 Memory 位于用户目录 `.corax`，且与两个真实 workspace 的 History、Context 和 Memory 互相隔离。
- Agent cwd 精确指向 `.corax/instances/unassociated-workspace`，从不指向 `.corax` 根或 `.corax/data`。无效路径、符号链接或目录身份变化时拒绝启动。
- 无项目入口不触发项目选择器、不创建 `open_projects` 项、不显示伪造 Git 分支或项目配置。
- 重启后仍可恢复同一无项目对话组；切换真实 workspace 后回到无项目 scope 仍能找到该组。
- Runner、Agent 子进程和监听端口按正常生命周期关闭，历史按卸载选择保留或清理。
- 覆盖 macOS 开发桌面与 Runner 协议/存储测试。未实测的发行安装器、Windows 和原生权限组合不得记为通过。
