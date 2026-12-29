# 0136 · 全局 Corax 根目录与卸载生命周期

- **状态：** Accepted for 1.0 implementation
- **日期：** 2026-12-26
- **关联规范：** [SPEC.md](../spec/SPEC.md)
- **关联决策：** [0011](0011-local-sqlite-runtime.md)、[0015](0015-desktop-release-gates.md)、[0025](0025-workbench-boundaries.md)、[0039](0039-storage-settings.md)、[0149](0149-agent-hook-ownership-and-removal.md)
- **关联验收：** [1.0 CP10-8](../acceptance/1.0/README.md)

## 背景

Corax 的发行 Runner 目前把运行根目录放在 Tauri 的 app-local data 路径中。用户需要一个稳定、可解释的 Corax 全局目录，并需要在设置中完成应用卸载和本地数据清理选择。现有规范要求普通卸载保留用户数据、彻底清理必须由用户明确选择、未知资产必须 fail-closed，且 workspace、Codex CLI、认证、外部配置和用户独立进程不能因为 Corax 卸载而被删除。

## 决策

1. 发行桌面的 Corax 全局根目录是当前用户 Home 下的 `~/.corax`。这里的“系统根目录”指用户 Home 根目录，避免在 macOS 或 Windows 的文件系统 `/` 根下写入需要提升权限的目录。Debug desktop-smoke 继续使用源码工作树，不改变其既有夹具边界。
2. `~/.corax` 必须是真实目录，不能是符号链接。目录内由 `.root-manifest.json` 登记 Corax 的 schema、identifier、版本、所有者和受管路径。首次启动可把旧的 Tauri app-local data 目录整体迁移到新根目录。新旧目录同时存在、旧目录不是可验证的真实目录或迁移无法核验时，启动 fail-closed，不合并、不覆盖、不静默丢弃数据。
3. 发行 Runner 的 `projectRoot` 直接指向 `~/.corax`。desktop instance、launch intent、history、provider 和 extension 数据按这一根目录解析。开发 Runner 也使用同一用户根，代码加载根仍是仓库。workspace 内的 `<workspace>/.corax` 不属于当前数据根，不会被开发模式自动读取、迁移或删除。Runner 不能产生 `.corax/.corax`。
4. 设置提供“卸载 Corax”入口。入口先显示计划和数据范围，再让用户明确选择“保留本地数据”或“清理 `~/.corax` 中已登记的 Corax 数据”。无论选择哪种数据策略，卸载都必须先停止受管工作、撤销所有已登记的 Corax runtime 集成，并删除其不再被引用的受管执行文件；session-local callback 必须随对应 Agent query/session 停止而解绑。未来若支持 host-config hook，这一步必须移除共享 Agent 配置中的精确 Corax 注册增量并验证注册已不存在。共享配置不能整体标为 Corax-owned。选择保留数据时保留对话、Provider 配置等用户数据；选择清理时再删除 root manifest 登记的 `instances`、`data` 和通过 Corax ownership receipt 核验的 launch intent。当前 root manifest 和卸载器尚不支持逐 hook 资产与共享配置增量，因此在该支持完成并通过卸载验收前，任何 adapter 都不得向 Agent 配置安装 host-config hook。根目录中的未知文件、符号链接、身份不明资产和 workspace 文件均保留并报告 `partial` 或 `blocked`。
5. 卸载顺序固定为 `drain/stop → verify → plan → execute → verify`。Runner 未确认退出、listener 或受管进程仍存在、manifest 缺失或被修改时不得删除数据。重复执行必须幂等，不能扩大范围。卸载命令返回 `clean`、`retained`、`partial` 或 `blocked` 以及 `removed` 和 `retained` 回执。
6. Corax 不能通过设置命令删除应用 bundle、`.app` 或 `.exe` 本身。第一阶段由命令停止受管运行时并返回卸载回执，UI 退出窗口，应用包删除由系统安装器或用户完成。未完成 macOS/Windows 真实安装器、升级、回滚和卸载实测前，不能声明正式发行。

## 不做

- 不删除 `~/.codex`、Codex CLI、登录凭据、全局配置、原生历史或用户独立进程。
- 不递归删除 workspace、workspace 内 `.corax`、Git 工作树、源代码、用户产物或未知 root 资产。
- 不使用宽泛 glob、进程名或 PID 猜测删除资产，不把清理缓存命令扩展成卸载命令。
- 不在没有 manifest 和 ownership receipt 的情况下把现有文件推断为 Corax-owned。
- 不在全局 manifest、intent journal、卸载执行器和独立验证器支持逐项 hook 资产前安装 Agent host-config hook；session-local callback 仍须满足 0149 的适配器合同和 query/session 释放门禁。策略许可不能绕过相应生命周期门禁。

## 验收

- 发行启动使用 Home 下 `~/.corax`，root manifest 缺失、篡改、符号链接和新旧目录冲突均有稳定拒绝语义。
- desktop Runner 的 instance、reconcile、cleanup、history 和 provider 路径不产生双层 `.corax`，普通 dev 根目录行为保持不变。
- 设置确认对话框明确区分保留数据和清理数据，所有可见文案经过 i18n，清理结果显示 removed、retained、partial 或 blocked。
- Runner 未退出时清理被阻止。已登记资产可清理，未知文件和外部资产保留，重复卸载不扩大删除范围。
- Agent host-config hook 开放安装前，必须实测保留数据与清理数据两种卸载选择都会撤销精确共享配置增量，并在无存活引用后删除 Corax hook 文件；用户改动必须安全保留，重复/中断清理须返回 `partial` 或 `blocked` 而不误删。Session-local callback 则须实测正常结束、停止、崩溃和卸载均释放绑定，不残留可继续调用的 callback。
- 证据记录区分开发完成与正式发行。双平台安装、升级、卸载、回滚和签名门禁未实测时，CP10-8 仍保持 blocked。
