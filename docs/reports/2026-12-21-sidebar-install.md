# 侧栏双入口与 macOS 覆盖安装

已将 ccde2bc177b7 构建为 Apple Silicon 本地开发签名版 1.4.217-local.1797816673667.ccde2bc177b7，覆盖 /Applications/Tavro.app。未公证、未发布。安装时保留了旧进程，完全退出再打开才会加载新版。

## 交互与实测

头像打开个人菜单，齿轮打开设置，添加 AI 账号仍可从设置进入。额度区把套餐与邮箱分行，分别使用明暗 Codex 图标。头像优先使用服务商图片，也可复用邮箱匹配的 Tavro 或 Google 账号图片，缺失时显示首字。

以下为无头 Chromium 实际组件截图，侧栏宽 280 像素，使用示例账号。已点击验证两个菜单及额度切换入口并关闭浏览器。

![浅色](assets/2026-12-21-sidebar-install/footer-light.png)
![深色](assets/2026-12-21-sidebar-install/footer-dark.png)

![账号](assets/2026-12-21-sidebar-install/split-accountlight.png)
![设置](assets/2026-12-21-sidebar-install/split-settingsdark.png)

## 验证与清理

本轮侧栏增量检查 33 项通过。前一轮的两项同步进程检查不在本轮范围内。执行 pnpm run build:mac --dir --arm64 --publish never，验证开发签名、三个 Node 目标、109 项 Rust 能力、双入口及两套图标，安装归档与产物逐字节相同。

清除了三份废纸篓中的旧应用、旧备份、被替换版本和 dist 副本。残缺的旧安装缓存移入废纸篓。保留指向正式安装位置的桌面链接。Spotlight 和 NSWorkspace 按应用标识查询均只返回正式安装位置。未重置系统数据库或清空废纸篓。
