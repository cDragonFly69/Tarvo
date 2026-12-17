# TCode 顶栏前进与后退

2026-12-17 · R97。TCode 和 Tavro 现在共用侧栏按钮、前进后退按钮与 24px 模式切换。TCode 原先显式隐藏历史按钮，且外框下边框占用一像素。改用同一顶栏样式后，四组对比的最大偏差为 0px。

## 导航行为

TCode 每个项目会话保留最近 50 次文件访问。切换标签或打开文件会记录路径，后退后打开新文件会清除前进分支。已替换的预览可重新打开，未保存内容由原编辑器继续管理。切回 Tavro 后沿用工作区历史。

按钮、快捷键和菜单 IPC 共用当前可见项目的导航状态。Zustand 订阅读取稳定快照，只有导航能力或项目变化才更新。按钮复用原有 tooltip、aria-label、快捷键与翻译键，无新增文案。

## 顶栏对比

无头 Chromium 使用 1280 × 800 视口、缩放 1。在 TitlebarSpacing 夹具内挂载 CodeModeHost 和 AppShellLeftColumn，每轮清空夹具布局，切换可见模式并读取九个元素的矩形。下图裁取左侧 280px，原生红黄绿灯仅验证 84px 预留区。

| 主题与侧栏 | Tavro                                                                                  | TCode                                                                                  |
| ---------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 浅色展开   | ![Tavro](assets/2026-12-17-tcode-header-back-forward-parity/light-sidebar-tavro.png)   | ![TCode](assets/2026-12-17-tcode-header-back-forward-parity/light-sidebar-tcode.png)   |
| 浅色折叠   | ![Tavro](assets/2026-12-17-tcode-header-back-forward-parity/light-collapsed-tavro.png) | ![TCode](assets/2026-12-17-tcode-header-back-forward-parity/light-collapsed-tcode.png) |
| 深色展开   | ![Tavro](assets/2026-12-17-tcode-header-back-forward-parity/dark-sidebar-tavro.png)    | ![TCode](assets/2026-12-17-tcode-header-back-forward-parity/dark-sidebar-tcode.png)    |
| 深色折叠   | ![Tavro](assets/2026-12-17-tcode-header-back-forward-parity/dark-collapsed-tavro.png)  | ![TCode](assets/2026-12-17-tcode-header-back-forward-parity/dark-collapsed-tcode.png)  |

[测量数据](assets/2026-12-17-tcode-header-back-forward-parity/geometry.json)按 DOM 顺序列出 x、y、宽、高。折叠、后退、前进和切换组相对左缘分别为 84、108、132、160px，均为 no-drag。通过最近变更按钮依次打开两个夹具路径，点击后退和前进验证禁用态互换。另见[浅色悬停](assets/2026-12-17-tcode-header-back-forward-parity/light-hover.png)和[深色悬停](assets/2026-12-17-tcode-header-back-forward-parity/dark-hover.png)。

## 验证范围

Node 24.24.0 下通过本机 pnpm 12.18.0 的 pnpm.mjs 入口绕过启动器 ENOEXEC。pnpm tc:web、npx oxfmt --check 和 npx oxlint --deny-warnings 均通过。Vitest 的 TitlebarLeftControls、WindowsActionBar、SidebarModeChrome、openidea-documents、workbench-render-smoke 共 16 项通过。

直接执行 `npx tsc -p config/tsconfig.web.json --noEmit` 与基线 f4524b0c8 均有 45 条 TS6307，涉及未列入项目的文件。额外的 app-command-handlers.rail-page 测试预期旧导航栏仍启用，当前 selectAppRailVisible 固定返回 false。未改动无关配置和侧栏行为。

`timeout 900 pnpm check:changed --base=HEAD` 用时 247 秒，33 项中 21 项通过。唯一失败的单测在 f4524b0c8 上同样失败。其余 11 项涉及焦点读取、布局写入、定时器、渲染路径翻译、主进程阻塞、工作区记录读取、React 编译器、导入边界和三项本地化检查，诊断未指向本次修改的文件。

本次未启动原生窗口，未实测系统快捷键或远程文件服务，未打包、安装或推送。
