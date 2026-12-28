# Corax 0.9 · CP09-4 提供方与模型分配验收

环境：macOS arm64、Node 24.14.1、Codex app-server 0.177.4。范围见 [0021](../../decisions/0021-model-providers.md)。以下日志仅保存在本次开发机的临时目录，摘要用于核验。版本仍为 0.9.0。

- `apps/runner/test/providers.test.ts`：隔离的 WebSocket 桥、SQLite 和工作区，注入两个模拟 API 与内存凭据库。验证目录、先规划后审批、改配后依然按原绑定执行和验收、审批前零写入、专属记忆隔离、取消、目录异常、凭据不回传、替换及删除失败后的重试。模拟 API 不是第三方可用性证明。
- 独立本机验证：以随机值经打包的 `keyring.node` 写入系统凭据库，环回 HTTP 服务校验 Bearer，实测 `GET /models`、重开后读取与刷新、`POST /chat/completions`、401 和拒绝跟随重定向。核对配置库不含测试值，移除并读回确认，关闭已登记的临时监听，删除测试实例。复现时可使用本机 OpenAI 兼容测试服务，按 [配置步骤](../../README.md#配置-plan-和-exec) 操作。未使用用户第三方 API Key。
- 真实 Codex 窗口检查覆盖 320 / 768 / 1440 宽度、设置表单打开与取消、Key 遮蔽、拒绝非本机明文 HTTP、Plan 和 Exec 选择及切回、双语与记忆表单切换。真实 Codex 包内验收通过工作区角色命令设置 Exec，不依赖 `turn.send.executor` 覆盖。
- 修复构建入口 `createRequire` 重复声明后，增加打包时语法校验。验证过程中调试窗口出现重启等待超时、首轮检查未完成、流式断言失败，另有一次真实规划未获得有效计划，均按原断言保留失败，未放宽审批、输出或时间要求。检查对应的隔离库可见首轮完成事件；窗口失败后进程、端口和实例目录均已清理。仅调试测试窗口置顶并使用 `backgroundThrottling: disabled`，流式断言分项记录失败原因。一次短回复的 26 个增量在 13 ms 内到达，窗口未能观察到多次绘制；将流式测试的连续数字从 25 增至 120，并同步增加预期结果长度，Codex 另一次返回独立空白项后才返回完整文本，检查按非空回答定位，仍要求增量事件、DOM 多次更新及逐字匹配。Windows 原生验证、正式发行与真实第三方兼容性仍待实测。

|命令|覆盖|结论|本机日志及 SHA-256|
|---|---|---|---|
|`npm run quality:check`|177 项测试、静态检查、构建、敏感信息扫描和依赖审计|通过|`/tmp/corax-provider-quality-check.log` · `b98409721115c1799c2b1dd8e0360a19246774c7954992822a90e503cef1b0a7`|
|`npm run rust:check`|桌面壳离线检查|通过|`/tmp/corax-provider-rust-check.log` · `79b65ceff3c4866f21bc0d6f9eeac2bc5bcc1895826a99c18065a3c355972ab4`|
|`npm run tauri:build`|打包、包内 Runner 语法检查及本地签名校验|通过|`/tmp/corax-provider-tauri-build.log` · `2627cb4e58536524b44427edd6b13082253925f1e813ff15ea872f8568215ec4`|
|`node --import tsx /tmp/corax-provider-loop.mjs`|本地 HTTP 服务、包内原生模块与 macOS 钥匙串|通过|`/tmp/corax-provider-loop.log` · `9d911653bffd8545bda2ec1548d695e96a36dfa0da37ab4a6b46c1e3e15da0b0`|
|`CORAX_TEST_EXECUTOR=sunhub/gpt-6.2-astra npm run desktop:runtime`|包内 Codex、角色保存、跨工作区隔离、重启、执行与验收|通过|`/tmp/corax-provider-desktop-runtime.log` · `dd1b984d0f450cbe738af65463411770e7aa803efca49ba4d59afe248964d539`|
|`npm run codex:smoke -- --workspace .`|Codex 两轮真实流式回复|通过|`/tmp/corax-provider-codex-smoke.log` · `4b644b3fc48df2cd2a02a02364f4752da32bccdd21d1e78908657766dda8417e`|
|`caffeinate -di npm run desktop:smoke`|原生窗口设置、中英文、审批、重启和清理|通过|`/tmp/corax-provider-desktop-smoke.log` · `5c8de93730deed3c89e79fbd0b6885581d86b7303a468199428044ffb4c1b0e9`|

失败记录：

- `/tmp/corax-provider-desktop-runtime.first-failure.log` · `2834bdfb4a8e502a6155db1d052ced9a53a7dcaa2d4e7adf066b521cef5da4e3`
- `/tmp/corax-provider-desktop-smoke.first-failure.log` · `7df52b716c92bd1be742c2da6c5650aa317bb9d2f7614d94132724bd114895f1`
- `/tmp/corax-provider-desktop-smoke.second-failure.log` · `58db4ac70e06a76a3b1ae025ce6abb23f2444d6cc441cb5def6e347c97492c1e`
- `/tmp/corax-provider-desktop-smoke.third-failure.log` · `5f143e68d79f8f01c307667c7b1343ff42da26a8b75c8c410d4d055290ec4f3d`
- `/tmp/corax-provider-desktop-smoke.fourth-failure.log` · `7566b0b4794db8e6d8c80ecb57891a940abbaf5cab10116af6a9d94f69591d80`
- `/tmp/corax-provider-desktop-smoke.fifth-failure.log` · `e87fb315cefb723986e9c4cb92e7d029ecb5e98fb242d26afced85a4bbcfb21d`
- `/tmp/corax-provider-desktop-smoke.sixth-failure.log` · `86a5e1cbc6e31f8de5e90552cd141711c734381e466fefc8b9feea437847e5fa`
- `/tmp/corax-provider-desktop-smoke.seventh-failure.log` · `a5a48a53584e0252e3da85f865bde5e42cfd0f61164ba50d3be12de59e038fe2`
