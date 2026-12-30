# 0173 · Corax 桌面品牌资源

按用户要求全量更换 Corax 标志。以 `apps/desktop-ui/public/brand/corax.webp` 保存提供的原始字节，界面不再绘制旧 SVG 或旧手写字标。启动动画只渲染本地标志，图片加载失败时直接结束，仍支持跳过、减少动效、超时退出及卸载清理。

桌面包资源单独核对：`bundle.icon` 显式声明 PNG、ICNS、ICO。按 [0125](0125-package-asset-preflight.md) 的固定资产集合，将 macOS 的 `Contents/Resources/icon.icns` 登记为签名前后校验内容的普通文件；Windows 图标嵌入已校验的可执行文件。旧的无图标 macOS 验收包需要重建才能使用新的包预检。沿用原有缺失、无效和摘要不匹配错误，不扩展签名前豁免。无新依赖、网络、系统写入、安装行为或权限。

验收：在开发窗口检查侧栏、关于、启动跳过与图片异常，核对图标容器及 macOS 构建产物的 Info.plist、清单与签名。开发包验证不代表双平台发行验收。

## 补充：macOS Dock 底色

按用户要求，macOS 的 ICNS 使用默认靛蓝实底，圆角之外保留系统图标边距。运行时仅受信任的主窗口在首次应用外观和配色变更时调用 `set_dock_palette`。原生端只解码六种内置配色名称，在主线程用 AppKit 设置本进程的应用图标。未知配色在反序列化时拒绝；来源、线程或图片异常返回 `dock_icon_unavailable`，保留现有图标。复用 Tauri 已锁定的 macOS 绑定，不开放图片、路径或任意颜色输入，不写入签名包、系统偏好或图标缓存。

在仓库根目录执行 `swift scripts/macos-dock-icons.swift` 可从已有的透明 PNG 与外观色板重建 ICNS 和运行时资源。核对六种底色、默认图标各分辨率、原生应用图标回读和签名包清单。原生 API 回读与实际 Dock 截图分别记录。
