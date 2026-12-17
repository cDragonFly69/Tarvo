# R97 macOS 顶栏交通灯与左侧按钮垂直对齐

Tavro 和 TCode 顶栏在默认缩放下共用距顶部 24px 的中线。四个离屏场景中，左侧控件中心与原生交通灯的目标中心偏差均为 0px。

## 做完了什么

主进程原先把中线固定在 18px，实际桌面顶栏已高 48px。现在窗口创建与缩放同步共用[同一公式](../../src/shared/app-lifecycle/windows/mac-titlebar-metrics.ts)，默认坐标由 (16, 12) 调整为 (16, 18)。原生按钮直径保持 12 DIP。

带交通灯占位的整行顶栏改用与侧栏一致的内阴影分隔线，消除底边框造成的 0.5px 上移。保持原有拖动区域和控件 no-drag 设置。TCode 沿用原有控件集合，不新增历史导航。

未新增或改写 Zustand 和 useSyncExternalStore 订阅。布局开关、历史可用性和模式选择器返回布尔值，侧栏操作直接取已有函数引用。截图在挂载前设置模式，渲染期间不写入状态。

## 验证边界

仓库增量检查 42 项中 26 项通过，包括关联单测。16 项失败涉及阻塞调用、布局写入、导入边界、本地化和 React 编译器等既有基线问题。窗口创建文件被标出的 getAppIconPath、recordAgentSessionRuntimeEnd 和 rectHasVisibleAreaOnAnyDisplay 在基线 f4524b0c8 均已存在，本次没有修改这些调用或放宽检查。

离屏 Chromium 不绘制 macOS 原生交通灯，左侧留白是系统按钮预留区。未实测系统窗口拖动或原生按钮像素。TCode 场景复用实际左侧控件和顶栏样式，切换侧栏状态时未启动完整编辑器。

## 证据

1000px 宽的组件场景通过浏览器测量，检查了按钮及滑块中心、24px 点击区与拖动排除样式。两种模式分别见 [Tavro 展开](assets/2026-12-17-titlebar-traffic-light-vertical-align/app-shell__chrome__TitlebarSpacing--sidebar.light.png)、[Tavro 折叠](assets/2026-12-17-titlebar-traffic-light-vertical-align/app-shell__chrome__TitlebarSpacing--collapsed.light.png)、[TCode 展开](assets/2026-12-17-titlebar-traffic-light-vertical-align/app-shell__chrome__TitlebarSpacing--codeSidebar.light.png) 和 [TCode 折叠](assets/2026-12-17-titlebar-traffic-light-vertical-align/app-shell__chrome__TitlebarSpacing--codeCollapsed.light.png)。

Vitest 5 个文件共 16 项通过。[坐标测试](../../src/shared/app-lifecycle/windows/mac-titlebar-metrics.test.ts)覆盖全部 17 档缩放，取整误差不超过 0.5 DIP。[布局测试](../../src/renderer/src/app-shell/chrome/TitlebarLeftControls.test.tsx)覆盖两种模式与浮动状态。独立 Node、Web 类型检查及改动源码格式和静态检查均通过。

## 如何复核

在 macOS 使用 Node 24.24.0、pnpm 12.18.0 和已安装依赖的工作区，执行以下命令。截图结束时关闭本次启动的服务。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 mac-titlebar-metrics.test TitlebarLeftControls.test SidebarModeChrome.test WindowsActionBar.test WindowsTitleBar.test
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 900 pnpm exec oxfmt --check $(git diff --name-only HEAD^ HEAD -- src)
timeout 900 pnpm exec oxlint --deny-warnings $(git diff --name-only HEAD^ HEAD -- src | grep -E '\.tsx?$')
trap 'pnpm fixtures:shot --stop' EXIT; timeout 900 pnpm fixtures:shot app-shell/chrome/TitlebarSpacing:{sidebar,collapsed,codeSidebar,codeCollapsed} --theme light --out docs/reports/assets/2026-12-17-titlebar-traffic-light-vertical-align
timeout 900 pnpm check:changed --base=HEAD^ --maxWorkers=2
```
