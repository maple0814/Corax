# Corax 开发入口

开始任何开发前，必须阅读：

1. [ENGINEERING_STANDARDS.md](./docs/ENGINEERING_STANDARDS.md)
2. [spec/SPEC.md](./docs/spec/SPEC.md)
3. [DEVELOPMENT_PLAN.md](./docs/DEVELOPMENT_PLAN.md) 中的产品内核、目标架构和阶段门禁
4. [PHASE_PLAN.md](./docs/PHASE_PLAN.md) 中的版本边界和前置条件
5. 当前版本计划和验收矩阵：[PLAN_1.0.md](./docs/PLAN_1.0.md)、[1.0 验收](./docs/acceptance/1.0/README.md)
6. 受影响模块下的决策记录（至少查看 [0003](./docs/decisions/0003-first-codex-version-scope.md)）和现有代码

开发规则：

- 先写范围、不做项和验收条件，再改代码；
- 先定义边界类型、状态和错误码，再写 UI 或传输实现；
- 不在巨型组件、全局 `utils`、全局可变状态或跨层 import 中追加业务逻辑；
- 所有外部输入都必须解码，所有副作用都必须登记和可清理；
- 所有用户可见文案和无障碍文案都必须走 i18n，开发默认中文；
- 不能调用或依赖 OMO，只交付 macOS/Windows 桌面端，不能增加独立 Web 或移动端实现；
- 0.x 沿用各版本已验收的只读与计划门禁。1.0 按 [0024](./docs/decisions/0024-native-agent-workbench.md) 和 [0025](./docs/decisions/0025-workbench-boundaries.md) 实施：用户选主 Agent，原生权限须逐版本实测，原生审批由用户明确决定，编排可选；
- Corax 派发的任何工作区副作用（含编排中主 Agent 自行实现）必须由后端确认不可变修订已批准，且执行身份、能力与批准范围一致后才可 dispatch。编排拒绝的步骤不得改走原生路径；独立原生对话继续沿其原生权限与审批合同运行；
- Context、History 和 Memory 必须保持不同的数据与生命周期语义，Memory 写入需要 provenance 和验证策略；
- 编排图取自持久化修订和真实事件，原生图取自已记录事实，实现图须引用版本化源码与证据，UI 不得自行猜测；
- 项目说明、规范、计划、决策和文档图片统一放在 `docs/`，根目录保留本开发入口；
- 功能完成前必须运行仓库规范要求的质量门禁并报告结果；
- 每项产生仓库变更的需求完成后，必须按 [SPEC 第 14 节](./docs/spec/SPEC.md#14-需求完成与本地提交) 将相关变更提交到本地 Git，使用英文提交信息，并在交付时报告提交号。

如果实现与规范冲突，停止编码，写入 `docs/decisions/` 决策记录后再继续。未经明确批准，不得把局部便利当成规范例外。
