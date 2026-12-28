# 0128 · 实现报告的来源完整性

状态：Accepted · 2026-12-27

## 背景

CP10-6/7 要求实现图和总结可以回溯到持久化工作流事实。此前 Desktop 只验证
`Implementation.files` 中已经出现的文件：如果报告漏掉一个已确认的可静态分析产物，
`reportEvidence()` 仍可能接受它。这样会把不完整的报告呈现为完整报告。

## 决定

1. Workflow 实现报告把工作流中可由静态分析器处理的已确认产物视为来源集合。
2. 没有 `source_partial` 时，报告必须包含该集合中的每个文件；缺少任何一个文件都拒绝
   Desktop 证据绑定。
3. 用户显式选择源码子集，或静态分析器报告部分解析时，Runner 在报告中保留
   `source_partial`。带有该 gap 的报告可以只包含子集，但每个已列文件仍必须逐项绑定
   产物的 step、evidence 和 digest；未绑定的手工源码文件只能保持 `step: null`、
   `evidence: null`。
4. 非源码产物不要求出现在实现图文件列表中；它们仍由 workflow graph 和变更计数保留。

## 不做项

- 不把用户主动选择的源码子集扩展成全量读取。
- 不把 `source_partial` 当成真实测试通过或完整 F2 证据。
- 不改变工作流 artifact、计划批准、文件写入权限或真实 Harness 验收边界。

## 验收条件

- Runner 显式选择少于全部可分析产物时，报告包含 `source_partial`；选择全量时不因选择本身产生该 gap。
- Desktop 对无 `source_partial` 且遗漏可分析产物的报告返回无效；带 `source_partial` 的同一子集报告仍可绑定。
- 报告中已有文件的 step、evidence、digest 校验保持原有 fail-closed 行为。
- 定向 Runner/Desktop 测试通过，随后运行仓库质量门禁；证据只标为本地合同。
