# Corax 开发入口

开始任何开发前，必须阅读：

1. [ENGINEERING_STANDARDS.md](./docs/ENGINEERING_STANDARDS.md)
2. [spec/SPEC.md](./docs/spec/SPEC.md)
3. [PHASE_PLAN.md](./docs/PHASE_PLAN.md) 中的版本边界和前置条件
4. 当前版本计划，例如 [PLAN_0.1.md](./docs/PLAN_0.1.md) 或 [PLAN_0.2.md](./docs/PLAN_0.2.md)
5. 受影响模块下的决策记录和现有代码

开发规则：

- 先写范围、不做项和验收条件，再改代码；
- 先定义边界类型、状态和错误码，再写 UI 或传输实现；
- 不在巨型组件、全局 `utils`、全局可变状态或跨层 import 中追加业务逻辑；
- 所有外部输入都必须解码，所有副作用都必须登记和可清理；
- 所有用户可见文案和无障碍文案都必须走 i18n，开发默认中文；
- 不能调用或依赖 OMO，只交付 macOS/Windows 桌面端，不能增加独立 Web 或移动端实现；
- 项目说明、规范、计划、决策和文档图片统一放在 `docs/`，根目录保留本开发入口；
- 功能完成前必须运行仓库规范要求的质量门禁并报告结果。

如果实现与规范冲突，停止编码，写入 `docs/decisions/` 决策记录后再继续。未经明确批准，不得把局部便利当成规范例外。
