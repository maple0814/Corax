# 0125 · 发布包资产清单与只读 preflight

**状态：已批准用于 1.0 CP10-8 开发门禁；不等同正式发行。**

## 范围

Corax 的桌面打包流程在签名或输出便携目录前生成受控的
`asset-manifest.json`（macOS 位于 `Contents/Resources/`，Windows portable
位于包根），记录产品标识、协议版本、平台、架构以及发布包中
必须存在的入口和 runtime 资产的相对路径、字节数和 SHA-256。preflight
随后只读重新核对清单、版本元数据、普通单链接文件、路径边界、字节数和摘要。

macOS 清单覆盖 `Corax.app` 的 `Info.plist`、主可执行文件和 runtime 目录；
Windows 清单覆盖便携目录的 `Corax.exe` 和同一 runtime 目录。清单在 macOS
签名之前写入。主 Mach-O 的摘要标记为 `pre-sign`，因为 codesign 会向
可执行文件写入签名；签名后的主程序完整性由 `codesign --verify --deep --strict`
负责，其他清单资产在签名后再次进行摘要复核。签名校验在最后完成，因此不会在
签名后修改包内容。

## 不做的事

- 不统一或修改现有版本源；preflight 只比较当前 `CORAX_VERSION`、协议版本和
  包内元数据。
- 不实现签名、公证、安装器、升级、回退、卸载、Windows 实机验证或自动更新。
- 不把 Runner 实例生命周期 manifest 或 `runtime.json` 当作发布包清单。
- 不读取 `.env`，不调用模型，不开放 restore 或新的公开协议命令。

## 验收条件

1. manifest 资产路径稳定排序且拒绝绝对路径、路径穿越、重复项和非普通单链接文件。
2. 缺失资产、字节数或 SHA-256 不匹配、版本/平台/架构不匹配均以稳定错误码失败。
3. macOS 和 Windows 的必需入口、`Info.plist`（macOS）及 runtime 资产均被覆盖；
   测试不需要启动 Tauri 或真实 Agent。
4. preflight 在 `tauri:build` 产物上执行，失败返回非零；macOS 签名验证仍是最后一步。
5. 证据记录清单路径、资产数量、摘要和本次命令，并明确这只是开发包资产证据，
   不关闭 CP10-8 的冻结候选、双平台、正式签名或安装生命周期门禁。

## 运行时生命周期消费

开发验证脚本在复制 macOS bundle runtime 之前消费同一清单，生产桌面启动合同不变。
打包与消费共用固定资产集合。逻辑资产路径统一使用 `/`，实际文件路径由平台路径库解析。
源目录按输入路径和真实路径识别 `.app/Contents/Resources/runtime`，指向该目录的别名不能
跳过验证。校验后从源目录的真实路径复制，避免将目录别名作为符号链接保留在临时 runtime 中。
清单自身也必须是包内普通单链接文件，并受 64 KiB 字节上限约束。

缺少清单返回 `package_manifest_missing`，无效 JSON 或超限返回
`package_manifest_invalid`，读取失败返回 `package_manifest_unreadable`，链接等资产异常
沿用 `package_asset_invalid`。清单校验和
`runtime.json` 交叉核对都在复制与启动之前完成。签名后仍只豁免主 Mach-O 的摘要比较，
不据此声称完成签名真实性核验。此项不新增 Provider、网络、生产权限或清理范围。

验收补充为合法 bundle、缺失条目、同长度摘要篡改、元数据不一致、坏 JSON、链接清单、
指向 bundle runtime 的别名及 portable runtime 兼容。离线夹具和现有包的零业务轮生命周期
分别记录，不将 macOS 结果记作 Windows 实机或正式发行通过。
