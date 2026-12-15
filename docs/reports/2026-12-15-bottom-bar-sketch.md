# Tavro 三栏底部交互草图

2026 年 12 月 15 日 · R97 · 设计待确认

## 1. 一句话结论

建议三栏统一为 **40 px 高**，让账号、工作区信息和工具共用一条连续的顶线与同一条中心线。

## 2. 做完了什么

[打开交互草图](assets/2026-12-15-bottom-bar-sketch/preview.html) 可在同一宽度下比较新旧布局。旧版左侧账号行至少 48 px，加上下留白和边线共 61 px。中栏信息行高 22 px，下方留白 16 px，右栏高 45 px，三处各自排版。

新版把输入框留白放在底栏上方。三栏共用浅底色和 1 px 顶线，两处短竖线延续列边界。桌面点击区高 36 px，触控时底栏和点击区分别增至 48 px、44 px。

**左栏**保留头像、姓名、邮箱、供应商品牌单环及剩余百分比。更新入口按状态出现，支持预览无更新、可更新、下载进度、重启和失败。

**中栏**按执行主机、文件夹和分支分组，缓存读取、命中率和 tok/s 靠右。窄窗先减小间距，再收起标签，悬停或点开可查看详情。

**右栏**保留防休眠、资源与终端会话数、端口和远程主机。插头仍表示端口。右键可预览状态项显隐。

## 3. 没做完什么

按本轮范围只交付草图。窗口内容、数据和弹层使用示例，复制操作会写入示例路径或分支名。未连接账号、更新、Git、主机或电源服务，未修改应用、打包或推送。插件、恢复、更新、Slack 镜像和授权等条件项仍由现有逻辑控制，草图没有穷举这些组合。

## 4. 证据

两张图由 Playwright 在无头 Chromium 中以 1440 × 704、1 倍像素密度渲染。上方是方案，下方按当前分支默认样式重建，均为 HTML 草图。

![浅色底栏及旧版对照](assets/2026-12-15-bottom-bar-sketch/light.png)

![深色底栏及旧版对照](assets/2026-12-15-bottom-bar-sketch/dark.png)

明暗两种外观、常规与窄窗、五种更新状态共 20 组，三栏顶边与控件中心的纵向偏差均为 0 px。底栏次要文字与底色的对比度分别为 5.87∶1 和 7.13∶1。已试用示例账号与分支切换、状态菜单、键盘退出及焦点返回。浏览器已关闭。

## 5. 需要确认的选择

建议采用统一底栏。另请确认是否保留右侧的 **MCP 快捷入口**。当前分支通过输入框上方的 `/mcp` 面板访问 MCP，草图提议增加直达图标。若只调整布局，可在右侧右键菜单中关闭该图标查看效果。

## 6. 怎么自己复核

用浏览器直接打开草图，不需要服务或依赖。在 macOS 的仓库根目录也可运行以下命令。

```sh
open docs/reports/assets/2026-12-15-bottom-bar-sketch/preview.html
```

打开“对齐线”，切换“窄窗口”和更新状态。对照两排顶线与中心线，点击上排账号、分支或右侧工具，用 Esc 退出。

## 7. 参考

核对基线为 `e992b8b50`，对应 [R97](../requirements.md#r97-quota-ring-popover-20261208) 和 [OT 桌面阶段](../milestones/OT-desktop.md)。尺寸沿用 [Tavro 样式指南](../STYLEGUIDE.md)。分组和图标视觉重量参考 Apple HIG 的 `layout.md › Visual hierarchy` 与 `icons.md › Best practices`。

源码可查 [账号及单环](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx)、[条件更新](../../src/renderer/src/components/sidebar/chrome/SidebarUpdateIconButton.tsx)、[工作区与用量](../../src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx)、[输入区留白](../../src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.tsx)、[状态栏](../../src/renderer/src/components/status-bar/StatusBarSurface.tsx) 和 [MCP 面板](../../src/renderer/src/components/native-chat/mcp/NativeChatMcpTray.tsx)。草图沿用仓库图标，Lucide 的许可已内嵌。
