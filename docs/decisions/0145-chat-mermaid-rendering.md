# 0145 · 聊天中的 Mermaid 图表渲染

- **状态：Accepted**
- **日期：2026-12-28**
- **范围：** Corax 1.0 CP10-7 的助手消息正文
- **关联：** [SPEC §6.3](../spec/SPEC.md)、[PLAN_1.0 CP10-7](../PLAN_1.0.md#cp10-7-总结实现图与用户核验)、[0025](0025-workbench-boundaries.md)

## 背景

聊天消息已经按 Markdown 显示，但没有处理 `language-mermaid` 代码围栏。助手输出中的 `flowchart TD` 因此仍以源代码形式出现。工作台实现图使用受限的结构化数据和独立导出路径，无法处理聊天正文中的图表。

## 决定

1. 仅在助手消息中渲染显式的 ` ```mermaid ` 代码围栏。流式消息在本轮结束前保留源码显示，完成后再开始渲染。用户消息、搜索高亮和进度行不启用该渲染器。
2. 使用随桌面应用本地打包的 Mermaid 13.0.0，并通过动态导入延迟加载。渲染使用 `securityLevel: "stricter"` 和纯 SVG 标签，禁用用户提供的图片标签，配置和源码都不能降低这些限制；C4 仅允许 Mermaid 生成的有界内嵌 raster data URI。
3. 源码、行数和渲染结果设置固定上限。SVG 只接受 Mermaid 生成的本地结果，并校验根元素、尺寸、活动标签、事件属性和外部引用。图表以非交互图像显示，不允许远程加载、脚本、外链点击、嵌入 HTML 或任意文件跳转。
4. 渲染成功时显示图表，并可展开查看源码。语法错误、资源上限或输出校验失败时保留源码并显示本地化说明，不影响同一条消息中的其他 Markdown。
5. 普通代码围栏继续显示源码。该能力不改变 Runner 协议、对话历史、实现图生成、工作区读取、权限和审批，也不把模型文字转换为运行事实。

## 范围与明确不做

- 验证 Mermaid 13.0.0 常见图表语法，包括 flowchart、sequence、class、state、ER、Gantt、pie、journey、git graph、mindmap、timeline、quadrant、requirement、C4、XY、block、packet、architecture、radar、kanban、Sankey、treemap、venn、treeview、ishikawa、cynefin、wardley、JSON、usecase、zenuml、agentflow、eventmodeling、railroad 和 info。
- 不自动识别普通代码或自然语言中的图表；必须使用 Mermaid 围栏。
- 不渲染 Mermaid 初始化指令，不执行其点击回调，不加载远程图标、图片、字体或其他内容；C4 自带的有界 raster data URI 图标可以内嵌显示。
- 不增加缩放、编辑、导出、交互式图节点或与工作台实现图的互链。

## 验收

- 完成态助手消息中的有效 `flowchart TD` 及检查矩阵内图类型都生成可见 SVG 图像。
- 普通 TypeScript 代码、用户消息、搜索结果和公开进度不进入 Mermaid 渲染。
- 流式未完成图保持源码，完成后仅渲染该轮最终源码。
- 无效语法、超限源码、被拒绝的 SVG 结构及缺少运行时均保留源码并给出中文和英文状态文案。
- 测试覆盖源码上限、配置和 click 指令拒绝、多图唯一 ID、同一消息内 Markdown 连续内容、动态加载失败和组件卸载后的迟到结果。
- 本地浏览器实际渲染检查覆盖全部内置图类型的节点/标签可见性、非零且有界尺寸、消息内滚动、SVG 安全负向用例和零外部资源请求。
