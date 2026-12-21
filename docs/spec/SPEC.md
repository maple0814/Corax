# Corax 严格安装、探针、插件与卸载规范

<!-- Canonical specification path: ./docs/spec/SPEC.md -->

**状态：Normative / 强制规范**

本文中的 `MUST`、`MUST NOT`、`SHOULD`、`SHOULD NOT` 和 `MAY` 具有规范含义。任何安装器、探针、Runner、插件、桌面壳、更新器或未来的远程组件，都必须遵守本文。

本文为整个 Corax 项目及其后续组件制定长期约束，不表示下列所有资产类型或卸载机制都已在 Corax 0.1 中实现。Corax 的发布平台范围是 macOS 和 Windows 桌面端。移动端不属于当前或已排期范围，未来若支持移动端，只能作为远程调用入口。0.1 仅提供 macOS 开发态桌面 GUI 和本次运行的本地 Runner/Codex app-server/listener 生命周期；其退出清理不等同于完整卸载，也不得将运行实例清理报告为卸载终态 `clean`。0.1 的具体交付范围见 [PLAN_0.1.md](../PLAN_0.1.md)。

## 1. 核心不变量

Corax 的所有具有系统侵入性的动作都必须可登记、可停止、可撤销、可验证。

卸载完成后，Corax MUST 不再：

- 运行任何 Corax UI、Runner、sidecar、探针、插件 worker 或 app-server 子进程；
- 注册或保持任何 Corax 启动项、服务、计划任务、shell hook、URL scheme、文件关联或宿主插件；
- 监听或持有任何 Corax 创建的端口、socket、pipe、lock 或临时通道；
- 修改用户的 PATH、环境变量、shell 配置、Codex 配置或第三方配置；
- 持有仍有效的 Corax 专属 token、密钥、证书、凭据或远程租约；
- 在用户工作区继续执行任务、恢复任务或写入文件；
- 在重启、重新登录、宿主启动、定时唤醒或按需唤醒后重新出现。

“卸载成功”不是“应用包被删除”。只有所有必需的 Corax-owned 侵入性资产均已停止、删除或撤销，并且验证没有未知残留时，结果才可以标记为 `clean`。

## 2. 独立性和外部边界

Corax 是独立项目。Corax MUST NOT 调用、依赖或复用 `oh-my-openagent` 的运行时、包、配置、状态目录、socket、进程协议或内部数据格式。

Corax 仅交付 macOS 和 Windows 桌面应用，不提供独立 Web 产品。Tauri WebView 和仅用于桌面开发的 Vite 服务器属于桌面实现。

Codex CLI 是外部依赖。Corax MUST NOT 把 Codex 的安装、认证、全局配置、历史状态或用户独立启动的进程登记为 Corax-owned，也 MUST NOT 在普通卸载中删除它们。

工作区是用户数据边界。Corax 创建的应用状态、诊断文件和临时文件可以登记；项目源代码、Git 工作树、用户手工修改和 Codex 产生的结果默认都是 `external` 或 `user_data`，不得因卸载而删除或回滚。

## 3. 资产清单是强制真相

Corax MUST 维护版本化的 `Asset Manifest`。资产清单必须在任何实际系统修改之前持久化并 flush 成功，不能在动作完成后凭记忆补登记。

每项资产至少包含：

```text
asset_id
asset_type
scope                  # app | user | workspace | system | remote
locator                # 规范绝对路径、注册 ID、PID identity 或远端 resource ID
created_by             # Corax component + version
created_at
owner                  # corax_owned | shared | external | user_data
creation_intent_id
expected_identity      # hash / inode / PID start time / remote version
permissions
dependencies
cleanup_policy
user_data              # true | false
secret_bearing         # true | false
status
```

资产类型至少包括：

- 应用包、Tauri sidecar、Runner、探针和插件代码；
- 插件依赖、下载包、更新包、编译产物和缓存；
- UI、Runner、probe、plugin worker、Codex app-server 进程；
- PID、lock、Unix socket、named pipe、loopback listener；
- launchd、systemd、Windows Service、Task Scheduler、桌面 autostart；
- shell rc 修改、PATH/environment 修改、URL scheme 和文件关联；
- SQLite、`-wal`、`-shm`、snapshot、日志、crash dump、诊断包；
- Keychain、Credential Manager、Secret Service、证书、私钥和 token；
- workspace 创建、修改、删除、重命名和恢复点；
- 未来的远程 Runner、设备注册、租约、订阅、队列、对象和 workload token。

### 3.1 归属规则

- `corax_owned`：由 Corax 本次安装明确创建，且 identity 可验证。卸载器可以按规范自动删除或撤销。
- `shared`：Corax 修改了已有的共享资源。卸载器只能撤销 Corax 的精确增量，并保留其他修改；无法区分时必须停止并请求确认。
- `external`：Codex、系统、用户或第三方创建。卸载器不得删除。
- `user_data`：会话、工作区结果、日志、诊断包和用户选择保留的数据。默认保留，只有用户选择“删除本地数据”时才处理。

资产的归属不能只依赖文件名、目录名、进程名、端口号、扩展名或模糊 glob。自动删除至少需要同时满足：Corax 专属标识、预期路径/资源 ID、manifest identity 匹配、创建记录匹配，以及没有外部所有者冲突。

### 3.2 未登记资产门禁

任何未登记的 Corax 资产都视为实现缺陷。卸载器发现“系统中有 Corax 迹象但 manifest 中没有对应项”时，MUST：

1. 将结果标记为 `unknown`；
2. 停止自动删除该项；
3. 生成可审阅的路径/资源报告；
4. 使最终状态不能为 `clean`。

## 4. 探针和插件的侵入性等级

### 4.1 探针模式

探针必须声明 `probe_id`、版本、作用域、工作目录、环境变量、网络需求、预期输出和资产清单。

- **isolated probe**：只能在 Corax 项目临时目录或用户明确选择的测试目录内运行；不得安装全局组件、改 shell、注册启动项、写入用户配置、创建长期凭据或打开非 loopback 监听。该模式可在没有卸载器的情况下运行。
- **invasive probe**：任何触及系统目录、用户配置、宿主插件、PATH、启动项、密钥库、外部服务或长期 socket 的探针。运行前必须创建 asset intent、写入 manifest、展示准确变更清单并获得明确确认。

探针在没有成功写入 manifest 和恢复依据时，MUST NOT 执行侵入性动作。探针中途崩溃时，卸载器必须能够仅凭 intent journal 找到并清理已创建资产。

### 4.2 插件安装

插件必须安装在 Corax 专属目录，并拥有独立 `plugin_id`、版本、依赖和清理记录。插件安装前必须登记：

- 插件代码、依赖和缓存路径；
- 宿主注册点、hook、命令、菜单、URL scheme 或文件关联；
- 插件进程、socket、权限和临时目录；
- 插件创建的用户数据和 workspace 修改；
- 卸载顺序和恢复依据。

插件卸载必须先停止插件任务和进程，再撤销注册、权限和 socket，最后删除代码与依赖。插件创建的用户数据和外部资源不得被当作插件代码自动删除。

Corax 0.1 暂不安装 IDE、Shell 或第三方宿主插件；如果未来引入，必须先扩展本文和对应的资产测试矩阵。

## 5. 卸载模式和状态机

卸载器 MUST 支持 `plan`、`execute`、`verify` 三个阶段。默认先生成计划，不能把发现资产直接当成删除授权。

至少提供以下范围：

1. **应用包**：停止并删除 Corax 应用包和启动器；保留运行时、配置和用户数据；
2. **应用与运行时**：增加 Runner、sidecar、探针、插件、socket、缓存和 Corax-owned 启动项；
3. **应用与本地数据**：增加 Corax-owned 配置、SQLite、日志和诊断包；
4. **彻底清理**：在用户逐项确认后增加 Corax-owned 凭据、证书、workspace 回滚和远程撤销。

默认卸载至少必须清理所有侵入性运行时资产。会话数据、日志、诊断包和 workspace 内容必须单独显示为“保留”或“删除”，不能隐藏在同一个确认按钮中。

卸载状态为：

```text
DISCOVERED
  → PLANNED
  → DRAINING
  → STOPPED
  → REMOVING
  → VERIFYING
  → CLEAN

任何阶段都可能进入：
  PARTIAL
  BLOCKED
  ROLLBACK_INCOMPLETE
```

卸载操作必须幂等。资产不存在、进程已经退出或资源已经撤销可以作为成功；重试不得扩大删除范围或创建新资产。每个动作必须记录 `planned/running/succeeded/skipped/failed/rolled_back`、时间、证据和错误。

## 6. 停止、清理和删除顺序

### 6.1 Drain

卸载开始后，Corax MUST 先阻止新会话、新 turn、新审批、新插件加载和新远程连接。UI、Runner、app-server、探针和插件 worker 进入 `draining`。

正在运行的 Codex turn 必须先发送 interrupt，并等待明确的终态事件。仅收到“取消请求已发送”不能标记为已停止。超时后应标记 `interrupted`，再按已验证的进程 identity 处理子进程。

### 6.2 进程 identity

Corax 只能清理由自己创建且能证明归属的进程。manifest 至少记录 PID、启动时间、可执行文件规范路径、版本、父进程关系、实例 ID 和工作目录。

卸载器 MUST NOT 按 `node`、`codex`、`runner` 或应用名称杀死所有同名进程。发现同名但 identity 不匹配的进程时，必须保留并报告。

停止顺序：

1. Corax UI/Tauri；
2. Corax Runner；
3. Corax 插件 worker 和探针；
4. Corax 创建的 Codex app-server；
5. 已关闭且 owner/identity 校验通过的 socket、pipe、PID 和 lock 文件。

协议退出优先，其次温和信号，最后才允许对 identity 已验证的 Corax 进程强制终止。活动 socket、监听器、未知 owner 或无法验证的孤儿进程不得盲删，相关项必须 `BLOCKED` 或 `PARTIAL`。

## 7. 平台资产清理

### macOS

- `launchd` Agent/Daemon、登录项、桌面 autostart、URL scheme、LaunchServices 注册必须逐项登记；
- 只能删除 Corax 创建且 identity 匹配的 plist/注册；
- 删除前必须执行对应的 unload/bootout，并验证重启和重新登录不会恢复；
- Keychain 项必须使用 Corax 专属 label 和创建记录，不能按通用 issuer 或名称批量删除。

### Windows

- Services、Task Scheduler、Run/RunOnce、启动目录、URL Protocol、文件关联、Environment Path 和 Credential Manager 必须逐项登记；
- 只能删除作者、路径、标识和创建记录都匹配的 Corax 项；
- 不能删除用户已有的 Codex、Node、Git 或系统环境变量；
- named pipe、端口和进程必须通过 owner/实例校验清理。

Corax 不发布 Linux 客户端。Linux 资产清理不属于当前产品支持范围，未来若改变平台策略，必须先补充独立的平台规范和验收方案。

### 共享配置和环境变量

Corax 只能删除自己追加的精确路径、精确变量或带边界标记的配置块。共享文件必须保存原始 hash 和 Corax 增量；如果用户在安装后继续修改，卸载器不得覆盖用户修改，只能跳过并报告。

## 8. SQLite、日志、缓存和凭据

- SQLite 删除前必须停止所有连接，完成 checkpoint、`integrity_check`、备份校验，并确认没有活动 WAL 写入；不能只删除 `.db` 而留下 `-wal`/`-shm`；
- 默认卸载保留会话、事件、快照、日志和诊断包，并明确展示保存位置；彻底清理才允许删除；
- 日志和诊断包可能包含路径、命令、stderr、prompt 和代码，删除或导出必须遵守脱敏策略；
- Corax-owned token、refresh token、workload token、私钥和证书在“彻底清理”中必须删除并尽可能调用远端 revoke；
- Codex 的登录 token、全局配置和历史状态默认保留；删除 Codex 资产不属于 Corax 卸载；
- 凭据删除失败、远端撤销不可达或状态未知时，卸载结果必须为 `PARTIAL` 或 `pending_revocation`，不能报告 `CLEAN`；
- 备份是独立资产，除非用户明确选择销毁，不得随卸载自动删除。

## 9. Workspace 修改

Corax 必须记录 workspace 中由自己产生的创建、修改、删除和重命名，至少包含路径、原始 hash/内容引用、当前 hash、session/turn 和是否用户确认。

卸载默认保留 workspace。若提供“撤销 Corax 修改”：

1. 先生成 diff 和恢复计划；
2. 仅在当前 hash 仍等于 Corax 最后写入 hash 时自动恢复；
3. 用户后续修改、symlink 变化、路径替换或冲突时跳过；
4. 所有恢复都有备份或 patch；
5. 无法建立恢复点时禁止执行。

Corax 不得把工作目录、Git 仓库或 Codex 工作树当作 Corax-owned，也不得因为卸载而递归删除工作区。

## 10. 远程资产预留

Corax 0.1 没有远程 Runner、云账号或多端同步。未来加入后，远程 Runner、设备注册、租约、token、队列、订阅、对象存储和 gateway 都必须记录远端 resource ID、endpoint、region、创建者和撤销操作。

远程清理顺序必须是：停止调度 → 撤销租约/设备/token → 停止 Runner → 删除 Corax-owned 远程资源 → 查询验证。网络不可达或返回未知状态时，不能假定删除成功，最终状态必须是 `pending_remote_verification` 或 `PARTIAL`。

## 11. 验证、证据和失败关闭

卸载器必须支持独立的验证器，不能只读取卸载器自身的“成功计数”。验证至少覆盖：

- Corax UI、Runner、sidecar、probe、plugin worker 和 Corax app-server 无存活进程；
- Corax-owned listener、socket、pipe、lock、PID 和启动项不存在；
- 已选择的配置、缓存、日志、数据库和凭据达到预期状态；
- Codex 外部认证、用户工作区和第三方资源未被误删；
- 重启、重新登录、宿主启动、定时触发和按需唤醒后没有 Corax 复活；
- manifest、intent journal 和清理报告与实际资产一致。

最终报告按资产列出：

```text
removed
retained
external
skipped
failed
unknown
```

只有在所有必需侵入性资产已核验，且 `failed`、`unknown` 和未解释变更均为零时，最终状态才可以是 `clean`。权限不足、owner 不匹配、hash 不符、数据库锁、活动进程、路径解析异常、manifest 损坏和远程未知状态都必须 fail closed。

### 11.1 测试状态链

卸载测试使用独立测试机或可回滚环境，采集器和证据放在安装目录之外：

```text
S0  安装前基线
S1  安装但未启动
S2  启用功能并运行探针/会话/插件
S3  卸载器退出后
S4  注销、冷重启并启动相关宿主后
```

每个支持的 OS、安装渠道和安装作用域必须验证：

- 自有资源残留为零；
- 未解释变更为零；
- 受保护资源误删或误改为零；
- 重启后无复活；
- 取消、崩溃、文件占用、权限拒绝、凭据库不可用、清单缺失、升级中断后都能重试到同一终态；
- 重复卸载不会新增变更；
- 注入一个未登记残留和一个延迟启动项时，独立验证器会判定失败。

卸载清理失败的测试必须保留失败现场、清理清单和下一步说明，不能通过隐藏错误、扩大删除范围或把 `PARTIAL` 改成 `CLEAN` 来通过验收。

## 12. 实现门禁

在以下内容完成前，Corax 不得实现任何侵入性安装器、插件安装器、全局探针、系统启动项或自动更新器：

1. `Asset Manifest` 和 intent journal 数据模型；
2. `plan → execute → verify` 卸载状态机；
3. 进程/socket/启动项/配置/凭据/workspace 的归属判定；
4. 幂等卸载和 fail-closed 错误语义；
5. 独立验证器和 S0–S4 验收方案；
6. 不影响 Codex 外部认证和用户工作区的回归测试。

Phase 0 的 `codex exec --json` 和 `codex app-server --listen stdio://` 探针默认只能运行在 isolated probe 模式。它们在项目专属临时目录内运行，不写全局配置、不注册启动项、不安装插件、不创建长期凭据。任何需要突破此边界的探针，必须先扩展 manifest、卸载计划和用户确认流程。
