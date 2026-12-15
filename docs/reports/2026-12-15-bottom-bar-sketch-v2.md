# Tavro 三栏底部交互草图第二版：图 1 + 图 2 结合的无框轻盈底栏

2026 年 12 月 15 日 · R97 · 设计待确认

## 1. 一句话结论

默认主方案融合 Antigravity 的无框左下角账号条、悬浮输入框、低存在感右栏微图标，以及 DeepSeek Harness 输入框正下方居中舒展的轻盈指标行，并彻底取消横贯三栏的灰底条与 1 px 顶线。

## 2. 做完了什么

[打开第二版交互草图](assets/2026-12-15-bottom-bar-sketch/preview-v2.html) 默认深色，可一键切换浅色，并可切换「新版 A 结合体（推荐）」「新版 B 左右轻对齐」「第一版连续底栏」「当前旧版」。上排方案可交互，下方始终保留第一版与当前旧版的静态对照。

对照两张参考图，三栏分别做了以下改动：

- **整体**：三栏各自延续原画布底色（左栏侧边栏色、中栏画布色、右栏卡片色），只保留既有列边界细线，不再切出横向底栏带；三栏内容共享同一条底部基线，底部保留 12 px 呼吸留白，栏高同为 48 px。
- **左栏**：收敛为极简单行账号条，圆形头像 + 用户名 + 供应商品牌单环与剩余百分比 + 上下切换微标；邮箱改为悬停提示与账号菜单内展示。悬停出现极轻圆角胶囊。更新入口平时完全隐身，有可用更新时只显示克制小圆点，下载中显示迷你进度，待重启显示重启微标，失败显示提示微标。
- **中栏**：输入框保持圆角悬浮卡片，下方无底色无顶线，紧贴输入框留 6–8 px 间距放 11.5 px 低视觉重量微信息行。方案 A 居中舒展（主机 / 工作区 / 分支 · 缓存 988.1k (99%) · 18.6 tok/s）；方案 B 左右轻对齐，并与输入框等宽齐平。窄窗自动收起主机名称、命中率简写等次要文本，悬停或点击仍可看完整详情。
- **右栏**：去掉灰底与顶线状态栏盒子，防休眠、资源与终端数、端口插头、MCP 快捷入口、远程主机以约 62% 不透明度的微图标安静浮在右栏底部，悬停或展开时提亮到 100% 并出现轻圆角胶囊。端口仍由插头表示。

## 3. 功能零删减

左栏保留账号切换、5 小时与本周额度、宠物、环境检测、检查更新、设置、关于。中栏保留主机、文件夹复制路径、分支切换与复制、上一轮缓存与速度详情。右栏保留防休眠模式、资源与终端会话、端口、远程主机及其管理入口，并保留右键显隐菜单与可开关的 `/mcp` 快捷入口预览。第一版与当前旧版仅作为对照保留。

## 4. 没做完什么

按本轮范围只交付设计草图，未修改任何 `src/` 应用源码，未打包、未触碰 `/Applications/Tavro.app`、未推送。窗口内容、数据与弹层均为示例；未接入账号、更新、Git、主机或电源服务；插件、恢复、Slack 镜像等条件项仍由现有逻辑决定，草图未穷举组合。

## 5. 证据

两张图由无头 Chromium 以 1440 宽、2 倍像素密度整页渲染，依次展示新版 A、第一版连续底栏和当前旧版；浏览器已关闭，无残留进程。草图文件 85 KB，不使用 `100vh` 固定高度。已验证深色与浅色、A/B 与 v1/旧版切换、五种更新状态、窄窗口收敛、账号与状态栏弹层、右键显隐菜单及悬停提示，页面无脚本报错。

![深色第二版及新旧对照](assets/2026-12-15-bottom-bar-sketch/dark-v2.png)

![浅色第二版及新旧对照](assets/2026-12-15-bottom-bar-sketch/light-v2.png)

## 6. 需要确认的选择

建议采用默认方案 A（图 1 + 图 2 结合）。请一并确认中栏微信息行偏好居中（A）还是左右对齐（B），以及右栏是否保留拟新增的 `/mcp` 快捷入口；如暂不需要，可在右栏右键菜单中关闭预览。

## 7. 怎么自己复核

用浏览器直接打开草图，不需要服务或依赖。在 macOS 的仓库根目录也可运行以下命令。

```sh
open docs/reports/assets/2026-12-15-bottom-bar-sketch/preview-v2.html
```

顶部可切换布局、更新状态、窄窗口、对齐线与明暗外观；点击左上账号、分支、右栏图标查看弹层，右键右栏预览显隐菜单。

## 8. 参考

核对基线为 `e992b8b50`，对应 [R97](../requirements.md#r97-quota-ring-popover-20261208)。第一版草案见 [底部交互草图](2026-12-15-bottom-bar-sketch.md)。尺寸与配色沿用 [Tavro 样式指南](../STYLEGUIDE.md)。视觉方向对照 Antigravity Desktop 与 DeepSeek Harness 两张参考截图；图标沿用仓库资源与 Lucide（许可已内嵌于草图）。

源码可查 [账号及单环](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx)、[条件更新](../../src/renderer/src/components/sidebar/chrome/SidebarUpdateIconButton.tsx)、[工作区与用量](../../src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx)、[输入区留白](../../src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.tsx)、[状态栏](../../src/renderer/src/components/status-bar/StatusBarSurface.tsx) 和 [MCP 面板](../../src/renderer/src/components/native-chat/mcp/NativeChatMcpTray.tsx)。
