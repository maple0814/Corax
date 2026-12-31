# Corax 桌面标志 · 0173

## Windows 手写启动动画 · 2026-12-31

已核对原版笔迹与粒子绘制文件，Windows 便携包冷启动和重启都逐笔写出 Corax，随后绘制紫色弧线并淡出。开发窗口复验三档宽度、跳过、减少动效与绘制失败。详见[手写动画复验](windows-signature-0173.txt)，SHA-256 为 `01b216c540c01e592ed7918a88ccecfdc4d723c0732df07b338d77c80f4937c2`。

## Windows 图标启动方案历史记录 · 2026-12-31

Windows 11 x64 实测开发入口、320 / 768 / 1440px 标志居中、启动交互和便携包冷启动与重启。便携包首帧为深色，标志出现前短暂显示深灰底，约 3.4 秒和 2.9 秒进入引导页。全仓格式与 Runner 测试仍有失败。详见[Windows 脱敏记录](windows-startup-0173.txt)，SHA-256 为 `9e100727320015d2da805d02ccc0d4fdb707b6cbf12d79214a5c7653be78a179`。

## macOS 品牌资源验收

环境：macOS arm64，Corax 0.9.0 工作树，Node 24.14.1。对应 [0173](../../decisions/0173-desktop-brand-assets.md)。

- `brand-source` · `pass`：`webpinfo image.png` 为 1024×1024、带 alpha 的无损 WebP；与 `apps/desktop-ui/public/brand/corax.webp`、Vite 构建副本的 SHA-256 均为 `2183fda7d3c0e2436897581eaf97f69536cafd71ad6fffd06146d2ebcaec0db3`。通过 `dwebp` 解码 RGBA PNG，再以项目的 `tauri icon` 输出 ICNS、ICO 及文档用 128px PNG。
- `brand-ui` · `pass`：隔离 Chrome 加载本地 Vite 桌面入口，阻断 Runner 请求。在 1440、768、320px 宽度核对标志中心与窗口中心，分别验证自然退出、Esc、点击；启用系统减少动效时无启动层，阻断图片后启动层退出。浅深主题下侧栏和设置 → 关于均解码到同一张 1024px 图片。截图位于 `~/.codex/visualizations/2026/12/28/01a2ba56-0bac-7f22-9761-5689219df872/`，`corax-logo-startup.png` SHA-256 `7cebc98d803a17f770c5170f4376bfaab72a8b716df241b94b1543d6fbbdb638`，`corax-logo-sidebar-light.png` SHA-256 `289c377daa08d828ffdbddffb074a6733aa4fb93f2fc5c933f5990e16dbe2cab`。
- `brand-mac` · `pass`：`npm run tauri:build` 和 `codesign --verify --deep --strict` 通过。`src-tauri/target/release/bundle/macos/Corax.app/Contents/Info.plist` 中的 `CFBundleIconFile` 为 `icon.icns`；包内与源 ICNS SHA-256 同为 `c401199f4c8139dfcf9ba64b12f1b60c6ed1d9723b98740481ee845b772a2a60`。12 项 `Contents/Resources/asset-manifest.json` SHA-256 `d18ac21545fc7ae7138c76be1099e99dc70ba0dc7dd8817356d27869f29e0ec0`。
- `brand-win` · 资源 `pass`，原生 `not_run`：ICO 目录为 16、24、32、48、64、256px；SHA-256 `ef98580dc46c8f0c50307f7fd6f5487b3939ac16f8a9631a81f0179afbf21ede`。
- `brand-checks` · 类型、Rust、密钥扫描、差异、本次文件格式、打包测试 19/19 通过；审计有一项中危 minimatch。`npm run quality:check` 在其他 17 个文件格式检查处停止；`npm test` 1468/1473，5 个 Runner 进程测试用 `tsx --test --test-concurrency=1` 按失败名串行复跑 5/5。`npm run desktop:smoke` 因 4173 / 4310 在用而 `blocked`。`npm run codex:smoke -- --workspace .` 清理阶段 `fail`，核对仅含该次测试清单的受管目录、确认父子进程及进程组已退出后，使用 `cleanupDevInstance` 复核清理，返回 `removed: true`、无保留项。此记录不代表原生窗口或正式发布通过。
