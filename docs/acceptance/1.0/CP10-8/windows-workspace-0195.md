# 0195 · Windows 打开和切换项目

2026-12-31，Windows 11 Pro 10.0.26200 x64，Corax 0.9.0，基线 4f748ec 加本次工作树，协议 v1，Node 24.10.0，Rust 1.101.0，Codex CLI 0.180.0。对应 01-C 与 08-A 的项目选择分项。

## 真实窗口

使用本机原生文件夹选择器和两个全新空目录。测试窗口只打开和切换项目，零业务轮。便携版初次进入时选择稍后设置。

| 状态 | 操作与预期 | 实际结果 |
| --- | --- | --- |
| fail | 修改前在开发窗口先选 A 再选 B，应连接所选目录 | A 报 runner_start_failed，桥接不可用。选 B 后显示「旧工作区仍在关闭，请稍后重试」。旧便携包选择 A 提示 Codex 启动失败。独立对照中 Node 的 realpathSync 对扩展盘符路径报 EISDIR，普通路径的两个 Runner 均正常启动和退出。 |
| pass | 用 npm run tauri:dev -- --no-watch 打开「甲 项目」，在项目设置切换至「乙 项目」，再从侧栏切回甲 | 三次标题均与目标一致，本地桥接已连接，主监听端口 4310 依次由三代 Runner 独占，前两代及各自登记的 Codex 进程退出。 |
| pass | 侧栏添加乙，再单独关闭乙 | 同窗显示两个目录，两个实例分别监听 4310、4311，乙的输入可用。关闭乙后回到已连接的甲。退出窗口后两个实例、对应 Codex 进程及监听均已释放。 |
| pass | 启动新便携包，使用系统选择器执行甲 → 乙 → 甲，再添加乙，双项目同时打开时退出 | 每次标题和连接状态正确。退出后两组已登记进程、两个监听及临时实例清单均消失。 |
| pass | 按两个测试路径分别计算 History 库位置，只读检查 runner_process 和 PRAGMA quick_check | 两库路径不同，各自有两次 dev 和两次 app 实例记录，均为 exited。两库检查均为 ok，项目内文件数均为零。 |

## 命令和证据

- pass · cargo test --offline --manifest-path src-tauri/Cargo.toml 共 25/25。首次编译的测试闭包缺少参数类型，补齐后全通过。包括中文和空格目录、UNC 字符串转换、目录替换拒绝、重连及非零退出。
- pass · node --disable-warning=ExperimentalWarning --import tsx --test apps/desktop-ui/test/window-selection.test.ts apps/desktop-ui/test/project-slots.test.ts apps/desktop-ui/test/i18n.test.ts apps/desktop-ui/test/runner-wire.test.ts apps/runner/test/desktop-runtime.test.ts apps/runner/test/unassociated.test.ts apps/runner/test/runner-drain.test.ts 共 29/29，包含无项目对话隔离、会话恢复、关闭与桥接校验。
- pass · npm run rust:check、npm run typecheck、npm run build、npm run security:secrets、git diff --check。npm run security:audit 按 high 阈值通过，报告两项 moderate。
- pass · npm run codex:smoke -- --workspace .，真实临时只读双轮，使用 CLI 默认模型，脚本未报告模型名。两轮分别收到 6、6 段流式文本，结果核对成功。
- pass · npm run tauri:build，10 个包内资产预检通过。本机 src-tauri/target/release/Corax-portable-xtSCnc/Corax.exe 的 SHA-256 为 4b61b2b3940dece4f7fb6a1265fdf968ca652a6c83bd200dec6c4a20d867e41a。asset-manifest.json 的 SHA-256 为 146f9174e22a75c3e2ed663648b137c8da3db19af43a5d2facde9d6a8f9698ef。
- fail · npm run quality:check 通过 lint 后停在格式检查。当前 Git 自动转换 CRLF，Prettier 报 1,096 个文件。用 git -c core.autocrlf=false checkout-index --all --prefix=.corax/verify-switch-lf/ 导出后叠加本次改动的 LF 内容，npm run format:check 通过。
- fail · npm test 共 1,527 项，通过 1,199，失败 290，跳过 38。用同一依赖在独立导出的 4f748ec 源码上运行 npm test，计数及失败文件与行列号逐项相同，均位于 apps/runner/test。本轮 225 项报 EPERM。失败清单按原策略保留。
- not_run · 真实网络共享、macOS 窗口及双平台发行验证。
