# 0154 · 开发与发行统一使用用户 Corax 数据根

状态为已采用。该决策取代 0011 和 0138 中关于开发数据根的部分，同时保留 workspace 隔离。

## 决定

Corax 的持久化数据根统一位于当前系统用户目录下的 `.corax`。

- macOS/Linux 使用 `~/.corax`。
- Windows 使用系统用户目录下的 `.corax`。
- `pnpm run tauri:dev` 与打包版本使用同一数据根。
- 选择的项目路径继续作为独立 workspace 身份，只用于生成 `workspace-<hash>` 隔离目录。
- History 使用 `<user>/.corax/data/workspace-<hash>/history.sqlite`。
- Provider 设置使用 `<user>/.corax/data/providers/settings.sqlite`。
- Runner 实例和启动回执使用 `<user>/.corax/dev` 或 `<user>/.corax/instances`，取决于运行模式。

开发启动不再在项目目录创建 `.corax`。现有项目目录中的旧 `.corax` 不自动迁移、不自动删除，由用户自行处理。

## 实现边界

开发模式仍从仓库加载 Vite、TypeScript 和 Runner 源码。代码加载根与 Corax 数据根分离，Runner 通过显式 `--project-root` 接收用户数据根。workspace 仍由用户选择并单独传入，不能用用户数据根替代 workspace。

打包模式继续使用已有的用户根 manifest、实例清理和卸载合同。开发模式首次创建用户根时也写入同一 ownership manifest，保证退出和卸载路径有一致的资产边界。

本次不实现旧项目 `.corax` 的迁移。若用户需要保留旧数据，应在切换前手动备份或移动。

## 验收条件

1. 从仓库执行 `pnpm run tauri:dev` 后，仓库和所选项目目录均不产生新的 `.corax`。
2. `~/.corax/.root-manifest.json` 存在，且 History 与 Provider 数据位于 `~/.corax/data`。
3. 两个 workspace 生成不同的 History 目录，并且切换、重启和续聊仍保持隔离。
4. 退出后只清理临时 Runner 资产，用户 History 和 Provider 数据保留。
5. 旧项目 `.corax` 不被自动读取、迁移或删除。
