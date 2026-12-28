# F1 同会话工作区来源组合

## 范围

在一组隔离的 A/B 工作区和 Runner/SQLite 场景中，把规则、已确认记忆、Skill/MCP、同名文件、工具回执、实现输入快照、交接摘要和冷重开放在同一验收序列。A、B 分别使用唯一标记，使用相同文件名承载不同内容。A 的记忆撤销后，继续向原会话发送请求并核对实际输入。重开前的事件、文件回执和来源摘要必须保持原样。

## 不做项

本项不证明完整桌面 F1、真实模型生成、第二种真实工具运行时、真实人机审批或 1.0 发行门禁。它也不扩大 Skills、MCP、文件读取或工具执行的权限合同。原生端和 Corax 本地续聊分别运行受控 Runner 场景并单独记录。

## 验收条件

- A、B 的规则、记忆、Skill/MCP 结果、文件内容和交接标记均可独立识别，B 的运行输入和事件不含 A 的私有标记，反向同样成立。
- 两边各自的同名文件只按当前工作区读取。派发事实记录对应文件名、UTF-8 字节数与 SHA-256，工具输出不成为文件输入或交接正文。
- 事件中的上下文审计记录规则、Skill、Memory 和 history 的来源、状态与范围。用户撤销 A 的记忆后，A 的新请求不再包含该记忆，B 的活动记忆保持可见。
- 每个轮次都记录 history fragment 的 `session.events` provenance 和 `run` scope。Corax 本地 history 游标按会话顺序不回退，冷重开后旧轮审计保持不变；native 续聊不继承 Corax 本地 history。
- 冷重开复用原 Corax 会话。重开前的事件、实现图与文件回执不变，跨工作区打开与撤销均被拒绝。
- 定向测试覆盖 `native` 与 `corax` 两种本地续聊合同。报告清楚标注 Runner/SQLite 证据不等于桌面 F1 完整验收。

## 验证命令

```sh
node --import tsx --test apps/runner/test/context-source-f1.test.ts
node --import tsx --test apps/runner/test/context-files.test.ts apps/runner/test/context-isolation.test.ts
```
