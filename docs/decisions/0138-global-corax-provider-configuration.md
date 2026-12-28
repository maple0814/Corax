# 0138 · Provider 配置属于 Corax 应用范围

状态：accepted
日期：2026-12-28
范围：Corax Runner、桌面设置、Provider 凭据和模型/角色目录

## 背景

Corax 当前从 workspace History 的路径推导 Provider SQLite。这样会让模型服务商、模型目录、主 Agent、Planner/Executor 角色和 Agent 策略随 workspace 分开保存。系统凭据的 account 也包含这个 SQLite 路径，因此同一个 Provider 在不同 workspace 中会得到不同的凭据身份。

这与 Corax 的产品边界不符。workspace 决定对话、History、Memory 和工作区副作用的范围。Provider 是 Corax 自身连接模型服务的应用配置，不能因为用户切换项目而消失或换成另一套配置。

## 决策

1. Provider 连接、模型目录、主 Agent、Planner/Executor 角色和 Agent 策略属于 `scope=corax` 的应用级配置。
2. Provider SQLite 位于 Corax 数据根下的 `data/providers/settings.sqlite`。发行根为 `~/.corax` 时使用 `~/.corax/data/providers/settings.sqlite`。开发根为仓库时使用 `<repo>/.corax/data/providers/settings.sqlite`。
3. 系统凭据 account 只使用这个稳定的应用级 Provider 数据库身份、Provider ID 和 base URL。切换 workspace 不改变凭据身份。
4. workspace History、Context、Memory、Extensions、会话和工作区副作用继续按 workspace 的数据域保存。Provider 全局化不能改变这些数据域，也不能让普通 resume 读取原生 History。
5. Runner 必须通过独立的 `providerSettingsPath` 传入 Provider 数据库路径。Provider 代码不得再从 workspace History 路径推导应用级配置。
6. Provider 设置页显示 Corax 应用范围，不显示当前 workspace 选择器。workspace 切换可以重新向新的 Runner 读取同一个应用级 Provider 库，但不得清空或替换应用配置。
7. 旧版本已经存在的 workspace Provider 库保留为用户数据。首次升级不自动从多个 workspace 合并、覆盖或选择一份配置。显式迁移能力另行设计，在没有迁移确认前，新应用级库保持独立。

## 不变量

- workspace A 和 workspace B 在同一个 Corax 数据根下读取同一 Provider 列表、模型目录、角色和策略。
- A 的 History 和 Memory 不会出现在 B，B 的工作区副作用不会写入 A 的 History。
- Provider 凭据不会因为 workspace 切换生成第二个路径身份。
- Provider 数据库路径变化、损坏或凭据缺失时，Runner 返回稳定错误并停止使用，不会从另一个 workspace 静默回退。
- Corax 不从 workspace `.env`、对话正文或原生 Agent History 读取 Provider 配置。

## 验收

- 在同一 Corax root 下分别启动 workspace A 和 B，在 A 保存 Provider 后，B 的 `provider.manage/list` 返回同一 Provider、模型和角色配置。
- 两个 Runner 使用同一个 Provider 数据库路径和同一个凭据 account 身份。
- History、Memory 和 workspace 资产的路径仍然不同并保持隔离。
- 旧 workspace Provider 文件没有被静默删除、合并或覆盖。
- 设置页的 Provider/roles/orchestration 范围显示为 Corax 应用级。
