# CP-07～20 · 项目工作台开发验收

环境：macOS arm64、Corax 0.9.0 当前工作树、Node 24.14.1、Codex CLI 0.177.4、Claude Code 2.1.335。范围见[工作台计划](../../PLAN_WORKBENCH.md)、[0188](../../decisions/0188-project-tools.md)及[0189](../../decisions/0189-studio-preferences.md)。[脱敏结果和测试源指纹](project-tools-0188.txt)，SHA-256 `3f18f56381a3c061cc1f63d353a0a49e094e4ea77f5afbaeff86e17b8d9171a4`。这里的 pass 仅指表中实际验证的开发合同。

## 操作和结果

| 范围 | 夹具、操作、预期及实测 | 状态 |
| --- | --- | --- |
| CP-07 | `node_modules/.bin/tsx --test apps/runner/test/studio.test.ts`，临时项目、真实本机 Shell、受控 Agent、SQLite 与实例清单。经 SessionService 预览时标签为空，确认后读取第一条输出，重复确认拒绝；第二标签运行长命令且输出隔离，清屏后关闭服务，进程和清单回收。拒绝越界路径、非本机地址、多行提案与 Agent 忙时的命令。 | pass |
| CP-08 / 09 / 10 | 同一[Runner 专项](../../../apps/runner/test/studio.test.ts)从已结束回合创建成果，错误线程被拒；修订、旧请求冲突、恢复为第三版，关闭并重新打开 SQLite 后三版顺序与正文一致；删除成功。知识候选保留消息来源，错误序号拒绝；首次提议没有直接激活。 | pass |
| CP-11 | `npm run desktop:smoke -- --local-history-ui`，隔离副本和端口，真实 Tauri 内[受控工具面板](../../../apps/desktop-ui/test/studio-window.tsx)。切到交接，确认待发问题不可选、长中文及 emoji 按预算裁剪并提示；取消长消息，仅选择 v2 成果，输入材料含 v2 内容且不含原问题，不派发命令。 | pass |
| CP-12～15 | 文件与成果匹配忽略大小写，嵌套文件命中，敏感名称排除，结果无正文。上面的窗口测试还覆盖两个同 ID 项目的草稿、收藏、后台通知和待处理跳转、失效点击。`npm run desktop:smoke -- --continuity` 验证续聊、重启和组织状态。中英文 320、768、1440 宽度均通过；两组退出均确认子进程消失、端口关闭、临时实例删除，按既有策略保留隔离 History。系统通知桥由夹具替代。 | pass |
| CP-16 / 17 | [偏好测试](../../../apps/desktop-ui/test/preferences.test.ts)确认原名和非法指纹不落盘、去重并限 12 项。窗口显示模型及模拟用量。SQLite 专项对同线程递增、重复、倒退回执和 API 重放去重，已知总量 35；无用量的 Claude 轮次保留未知，其他项目查询为空。 | pass |
| CP-18 / 19 | 桌面取消预览并选择类型检查，命令只回填；没有执行或创建定时项。Runner 可控时钟向前跨多个周期，仅产生一次待处理，标记处理不改变下次触发；过期请求拒绝、暂停跨重启保留、删除后列表为空。非 Git 项目两个只读检查均记录错误。 | pass |
| CP-20 | 在临时主目录放入 Codex/Claude 的 TOML、JSON、Skill 和链接。发现四个元数据条目，结果不含配置命令或参数，链接不跟随。破损 JSON 标记部分结果，其他来源仍可用。窗口显示受控 Skill。 | pass |
| 质量 | `npm run quality:check`：1,519 项中 1,518 通过，0 失败，1 跳过；lint、格式、类型、构建和敏感扫描通过。`npm audit --audit-level=high` 报 minimatch 中危 1 项，未达到阻断阈值。`npm run rust:check` 和 `git diff --check` 退出 0。 | pass |
| 运行时 | `npm run codex:smoke -- --workspace .`：原生 app-server 两轮流式输出，各 6 个增量，未记录实际模型版本。默认跳过的 Claude 用例另跑 `CORAX_TEST_CLAUDE_LOCAL=1 node_modules/.bin/tsx --test apps/runner/test/claude-permission.test.ts`，2/2 通过，使用本机 CLI 和模拟 Messages；不证明远程 Provider 可用。 | pass |
| 打包 | `npm run tauri:build`：本地 macOS arm64 `Corax.app`，预检 12 项资产，实读包内清单 SHA-256 与预检一致。 | pass |

## 保留的失败与复验

- `fail`：开发中交接详情直接使用语义标签被 lint 拒绝，改用共享 Disclosure；记忆时间戳按字符串处理被类型检查拒绝，已改为数字。最终 `quality:check` 为 `pass`。
- `fail`：两次并行执行其他检查时，隔离窗口均报 `timeout_notice_target_notice_target`，退出清理成功。诊断副本复跑和随后未修改断言的单独复跑均为 `pass`。未证实超时根因，仍有焦点时序风险；复查时关注通知关闭、目标项目就绪以及问题卡片是否成为 `document.activeElement`。

## 范围与未实测项

- 终端是最多六个标签的行式 Shell，每条命令由用户单独确认，输出尾部仅留内存。定时任务限项目 Runner 存活期间，最近 20 条记录；不能在退出后定时运行脚本或模型。成果上限 64 份、每份 32 版、合计 380 KiB。交接仅从当前已加载历史和用户选择的项目成果取材，作为可见参考材料补充既有交接。用量最多读取最近 4,096 条相关事件、返回 512 条，并在不完整时提示。
- `not_run`：Windows 原生构建和进程回收、安装版系统通知及真实编辑器行号跳转、真实外部扩展调用和权限验证、远端账单核对、完整安装升级回退卸载及签名公证。可用临时项目在安装版单独验证外部编辑器、通知和清理；本次没有安装、改写或删除第三方扩展。
- `not_in_scope`：交互式 PTY、系统常驻调度器、自动同意授权、第三方扩展安装和自动将摘录写入长期记忆。工作台截至 CP-20；不据此调整 CP10 发行矩阵，不发布应用。
