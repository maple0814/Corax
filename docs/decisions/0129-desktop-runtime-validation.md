# 0129 · 桌面壳复用 v1 启动回执条件

2026-12-27 · CP10-8，按 [0015](0015-desktop-release-gates.md)、[0125](0125-package-asset-preflight.md) 与已有 [v1 bootstrap](../../packages/protocol/src/index.ts) 实施。

**范围。** 发行构建的壳接到 Runner 就绪帧后，只有实例、子 PID、状态、模式、产品和协议版本、端口符合原约定，且 `codexVersion` 为 `unknown` 或三个以点分隔的非空 ASCII 数字段，`retained` 为 JavaScript 非负安全整数，才能保存 bootstrap。之前只检查字符串和 u64，可能交给界面后才被拒绝。错误仍走 `unsupported_protocol_version` 和原有停止路径，不转发回执正文。清单不匹配、无法解析或运行文件摘要不符仍为 `runtime_invalid`。

**不做项。** 不改变协议字段、CLI 能力表、权限、实例登记与清理、编译期清单来源、签名和包级 preflight。调试启动不依赖构建输出。验证用已有只读输入及内存值，不引入新持久资产。

**验收。** 默认离线 Rust 测试能发现并实际运行校验；分别覆盖清单字节和元数据、文件类型与摘要、正确回执、身份错配、版本格式、计数边界。用真实 macOS 开发包核实打包与生命周期；Windows、正式签名与跨版本升级保留独立门禁。

## Windows 便携包入口

Tauri 规范化资源路径会带上 Windows 扩展路径前缀。Node 24.10.0 加载该形式的脚本入口时在解析盘符处返回 `EISDIR`，Runner 无法发送就绪帧。Windows 在原始路径完成资源校验后，复用 Tauri 的路径转换，只将指向同一文件的入口传给 Node。身份核验失败沿用 `runtime_invalid`。沿用原有工作目录、私有管道、Job 绑定和就绪帧校验。
