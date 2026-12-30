# 0173 · Corax 桌面品牌资源

按用户要求全量更换 Corax 标志。以 `apps/desktop-ui/public/brand/corax.webp` 保存提供的原始字节，界面不再绘制旧 SVG 或旧手写字标。启动动画只渲染本地标志，图片加载失败时直接结束，仍支持跳过、减少动效、超时退出及卸载清理。

桌面包资源单独核对：`bundle.icon` 显式声明 PNG、ICNS、ICO。按 [0125](0125-package-asset-preflight.md) 的固定资产集合，将 macOS 的 `Contents/Resources/icon.icns` 登记为签名前后校验内容的普通文件；Windows 图标嵌入已校验的可执行文件。旧的无图标 macOS 验收包需要重建才能使用新的包预检。沿用原有缺失、无效和摘要不匹配错误，不扩展签名前豁免。无新依赖、网络、系统写入、安装行为或权限。

验收：在开发窗口检查侧栏、关于、启动跳过与图片异常，核对图标容器及 macOS 构建产物的 Info.plist、清单与签名。开发包验证不代表双平台发行验收。
