# 独立扩展设置验收

对应决策 [0208](../../decisions/0208-extension-settings.md)。

## 已完成的开发验证

| 分项 | 命令 | 结果 |
|---|---|---|
| 协议、旧回执与未知字段 | `node --import tsx --test packages/protocol/test/*.test.ts` | pass · 59/59 |
| MCP/Skill 独立启停、临时检查、冷重开 | `node --import tsx --test apps/runner/test/extensions.test.ts apps/runner/test/context-isolation.test.ts apps/runner/test/context-source-f1.test.ts` | pass · 运行专项全通过 |
| 按类别本机发现 | `node --import tsx --test apps/runner/test/studio.test.ts` | pass · 18/18 |
| 设置搜索与偏好解码 | `node --import tsx --test apps/desktop-ui/test/settings-navigation.test.ts apps/desktop-ui/test/preferences.test.ts apps/desktop-ui/test/run-context.test.ts` | pass · 14/14 |
| UI 类型、生产构建与差异检查 | `npm run typecheck`、`npm run build`、`git -c core.safecrlf=false diff --check` | pass |
| 全仓质量门禁 | `npm run quality:check` | pass · lint、格式、测试、类型、构建、敏感扫描和依赖审计完成 |
| Windows 便携包冷启动、退出和 Runner 清理 | `npm run tauri:build`、便携包双次生命周期检查 | pass · 两次退出码 0，监听和 Runner 均清理 |

## 尚未覆盖

- `npm run desktop:smoke -- --settings-ui` 仍由仓库脚本限制为 macOS，本机 Windows 运行结果为 `macos_required`。Windows 便携包已完成进程生命周期检查，设置页面的真实交互仍需在 Windows WebView2 和 macOS 窗口分别走查。
- 真实第三方 Agent 的宿主设置不会被本次开关修改。按类读取只证明 Corax 的元数据发现合同，不能证明对应 CLI 内部会启用或停用这些能力。
