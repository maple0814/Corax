# 0158 · Codex 单轮服务速度

桌面选择器分开展示推理强度与本轮速度。推理强度沿用 Codex 的取值和大小写。速度只在当前 Codex 模型公布了可选档位时出现。

- 对照本机 Codex CLI 0.177.4 生成的 `ModelListResponse` 和 `TurnStartParams`。优先解码 `serviceTiers` 的 ID、名称和描述。旧目录只有 `additionalSpeedTiers` 时沿用其 ID，把 `fast` 显示为 Fast。模型切换时采用目标模型公布的 `defaultServiceTier`，否则采用标准速度。
- 未指定速度的请求继承 Codex 线程设置。显式标准速度发送 `serviceTierForTurn: "default"`，其余使用该模型公布的 ID。协议门禁、请求去重和发送回执都包含该选择。回放保留本轮记录，后续草稿继续跟随线程设置。
- 验收覆盖目录兼容、版本门禁、非法组合、重复请求、真实 stdio 请求字段、单轮作用域、键盘选择与半屏滚动。服务端是否给予加速取决于模型与账户。

参考 [T3 的 Codex 能力映射](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/provider/CodexProvider.ts)、[模型选择器计划](../PLAN_1.1-workbench-ui.md)。
