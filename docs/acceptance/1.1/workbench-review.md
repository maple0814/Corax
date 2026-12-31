# CP-01～20 工作台复查

按[工作台计划](../../PLAN_WORKBENCH.md)和 [0191](../../decisions/0191-workbench-review.md)复查 Corax 0.9.0 当前工作树。环境：macOS arm64，Node 24.14.1，Codex CLI 0.177.4，Claude Code 2.1.335。[脱敏日志与测试源码指纹](workbench-review-0191.txt) SHA-256：`792042057ca1b034e7cd104b7ea9b35d8fb0df75447425be0a39b0a9b0ca990a`。下列 pass 只覆盖列出的开发场景。

| 阶段 | 复查操作与实测结果 | 状态 |
| --- | --- | --- |
| CP-01、02 | [窗口夹具](../../../apps/desktop-ui/test/studio-window.tsx)模拟旧附件发送被拒且新草稿已有附件，二者分离，移除新附件后可恢复旧附件。第 33 个对话添加附件显示上限，首个仍保留。删除最后一项时模拟拒写，切到其他对话再回到原组仍为空，可手动重试保存。[写入测试](../../../apps/desktop-ui/test/workbench-recovery.test.ts)验证丢失回执后核对内容和修订，遇其他写入不覆盖。 | pass |
| CP-03、04 | [分支与消息操作](../../../apps/runner/test/workbench-actions.test.ts)验证重启后独立续聊、同序号分叉点、收藏归属、原问题与附件回填且不自动重发。Claude 本机回环另见下文。 | pass |
| CP-05、06 | 临时 Git 仓库验证工作树、暂存范围、过期确认、快进、重启后读取交付记录；窗口夹具验证执行目录选择与逐行引用。没有向真实远端推送或创建 PR。 | pass |
| CP-07 | [终端测试](../../../apps/runner/test/studio.test.ts)使用本机 Shell，首次写入清理记录失败时显示未知，再次停止后补写成功；另一运行中标签随服务结束回收。强制退出保留恢复信息。路径测试覆盖 Windows 盘符、空格、中文、子目录、项目外同名文件和上级路径。 | pass |
| CP-08、09、10、11 | 验证成果来源、版本冲突、恢复与重启；长中文、emoji 和多份来源共享交接预算，保留来源与裁剪提示，超预算拒绝加入。[记忆测试](../../../apps/runner/test/memory.test.ts)验证确认同键新候选后旧候选失效，翻过 128 条仍可管理本作用域记录且其他项目不可见。 | pass |
| CP-12、13、14、15 | 定位失败保留返回入口，同组同线程不重复恢复。模拟清空草稿失败、重新绑定和其他窗口修改，仅补清已知修订。回归最近列表、归档、阅读点、未读、收件箱、过期通知和跨项目定位。系统通知桥使用替身。 | pass |
| CP-16、17 | 验证模型偏好去重、隐藏和限制。模拟用量读取失败，停止加载并允许重试；SQLite 超过 4,096 条事件时按原生线程核对累计基线，子执行者缺失模型时不记到主模型，截断标记不完整。 | pass |
| CP-18、19、20 | 控制时钟并注入首次读取异常，后续检查仍运行；24 条时提示上限并禁用添加。快捷任务只回填命令。临时配置验证带点引号名、MCP 子表去重、排除链接且不回传配置值。 | pass |

## 复测与交付边界

- `npm run quality:check`：1,526 项，1,525 通过、0 失败、1 个本机可选用例跳过。格式、lint、类型、构建、敏感信息扫描通过。`npm audit --audit-level=high` 退出 0，ESLint 工具链的 `minimatch@11.0.20` 仍有 1 条中危报告。首次 lint 的正则转义及扩展测试遗漏独立 Claude 条目的断言已修正并复跑。
- `npm run desktop:smoke -- --local-history-ui` 和 `npm run desktop:smoke -- --continuity`：使用隔离副本和端口，真实 Tauri 窗口中运行受控场景。1024 × 640 下左栏、输入框、模型和发送按钮同时可见；仅调试探针临时放宽最小宽度，覆盖中英文 320、768、1440。重启续聊通过，两次退出均确认子进程消失、端口关闭、临时实例删除，按既有策略保留隔离 History。
- `npm run codex:smoke -- --workspace .` 通过：本机 app-server 两轮各 7 个流式增量，未记录实际模型版本。`CORAX_TEST_CLAUDE_LOCAL=1 node_modules/.bin/tsx --test apps/runner/test/claude-permission.test.ts` 单独通过 2/2，真实 CLI 接本地模拟 Messages，夹具模型名 `claude-sonnet-4-5`。
- `npm run rust:check`、`git diff --check`、`npm run tauri:build` 通过。实读 macOS `Corax.app` 内清单，SHA-256 与预检一致，12 项资产。
- `not_run`：Windows 原生窗口、外部编辑器交接与进程退出，安装版系统通知与目录选择，真实远端 PR 和服务商账单核对，签名、公证、安装升级与卸载。以上开发验证不替代正式发行门禁。
