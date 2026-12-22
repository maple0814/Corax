# 0008：工作区选择绑定会话并重启本地 Runner

- **状态：** Accepted for 0.1 desktop workspace selection
- **日期：** 2026-12-22
- **关联规范：** [SPEC.md](../spec/SPEC.md)
- **关联计划：** [PLAN_0.1.md](../PLAN_0.1.md)

## 背景

Corax 当前开发窗口在启动时从 `CORAX_WORKSPACE` 取得一个固定工作区。用户需要像 OmO 的项目入口一样，先从左侧选择一个本地目录，再在这个目录上下文中开始对话。Codex app-server 的工作目录在进程启动时固定，不能通过 UI 只修改显示文本来切换；继续使用旧 Runner 会让新对话错误地复用旧目录下的 thread。

## 决策

1. 桌面 UI 首次启动不预设项目目录。用户必须通过左侧“选择工作区”打开 macOS/Windows 原生目录选择器。
2. Tauri shell 通过受限 `choose_workspace` command 调用原生目录选择器，返回已规范化且确实为目录的路径；不读取目录内容，也不把路径写入全局配置或长期凭据。
3. 选择目录后，Tauri 先关闭当前 Corax-owned Runner，再以该 canonical workspace 重新启动 Runner。Runner 仍使用显式 `--workspace`、只读 sandbox 和 on-request approval policy。
4. UI 只有在 Runner 已使用所选目录重新连接后才允许创建 session 或发送消息。切换目录会清除当前未持久化会话和消息；不会把旧 workspace 的 Codex thread 迁移到新目录。
5. Runner 的每次重启仍使用独立 manifest 和资产 identity。旧 Runner 清理无法确认时，选择操作失败并保留旧 manifest，不启动第二个 Runner。
6. `CORAX_WORKSPACE` 仅保留给原生 debug smoke 的隔离测试；普通桌面开发启动不再回退到项目根目录。

## 不采用

- 不用 HTML 文件输入伪装目录选择，也不从浏览器 `File` 对象推断本地路径；
- 不在 Runner 协议中增加未经验证的动态 `workspace.set` command；Codex app-server 的 cwd 绑定要求进程级切换；
- 不保存最近目录、项目历史或跨重启 workspace 状态；这些属于后续持久化阶段；
- 不读取、修改或删除用户选择目录中的文件。

## 验收

- 空启动时左侧显示选择工作区入口，未选择目录时输入框和发送按钮不可用；
- 选择目录后，Runner bootstrap、会话事件和 Codex `thread/start.cwd` 都使用该 canonical 目录；
- 切换到第二个目录后，旧会话被关闭，新会话使用第二个目录，消息不会串线；
- 选择取消、非法目录、Runner 重启失败时，UI 保持安全的未就绪状态并显示可理解错误；
- macOS 和 Windows 代码路径共用同一个原生目录选择 command；不增加 Web 或移动端实现。
