# 0.9 开发态兼容矩阵

|入口|版本和模型|能力|验证边界|
|---|---|---|---|
|Codex app-server|0.177.4 / sunhub/gpt-6.3-astra|对话、只读规划、只读验收意见|包内整链实测通过|
|Codex app-server|0.177.4 / sunhub/gpt-6.2-astra|隔离 JSON 候选|包内审批后实测通过，见 [验收](acceptance/0.9/README.md)|
|Codex 目录|deepseek/deepseek-v4-pro、deepseek/deepseek-v4-flash|上游路由|本机返回 executor_failed，不能视为兼容|
|DeepSeek HTTPS|v1 / deepseek-v4-pro|候选文本、显式授权文件|模拟合约通过；真实凭据缺失，blocked|
|本地校验器|1 / sha256|只读摘要|不是语言模型，不判定语义或测试通过|

只允许后端把候选写到批准的一级新文件；没有默认换模、覆盖、执行命令、删除。切换模型需提交新计划。导出报告保存在对应 workspace 的 history.sqlite 同级，保留用户资产回执。报告只含关联 ID、摘要、依赖、耗时和执行状态。通过 UI 的运行证据序号对照原文。工作区隔离目录及备份见 0.4 说明。
