# Windows 端专用顶部标题栏与操作栏适配报告

日期：2026-12-16
范围：Windows 桌面端顶部 34px 标题栏与 44px 应用操作栏，Tavro 与 TCode 两种模式，浅色与深色主题
结论：Windows 端已按确认草图完成顶栏分层适配，macOS 与 Linux 布局保持原样；类型检查、格式检查、lint 与 23 项相关单元测试全部通过，但本机为 macOS，尚未在真机 Windows 上截取窗口画面。

## 1. 一句话结论

Windows 端现在有一层独立的 34px 顶部标题栏，左侧放侧栏开关、后退前进和文件编辑查看帮助菜单，中间整段可拖拽，右侧 138px 留给系统最小化、最大化、关闭按钮；品牌、模式滑块、搜索、会话标签、命令与右侧栏开关全部落在下方 44px 应用操作栏里，不再与系统按钮争同一行。该布局只对 Windows 桌面窗口生效，macOS 的红绿灯避让、两层顶栏和 TCode 顶栏结构没有改动。代码和自动化验证已经完成，但本机无法启动 Windows 窗口，真机像素与原生按钮点击仍需在 Windows 上复核。

## 2. 做完了什么

**Windows 独立 34px 标题栏。** 主进程为 Windows 窗口配置了高度 34px 的 `titleBarOverlay`，浅色主题底色为 `#f5f5f5`、符号色为 `#0a0a0a`，深色主题底色为 `#141419`、符号色为 `#f2f2f7`；主进程监听 `nativeTheme` 变化并调用 `setTitleBarOverlay` 同步这套颜色。渲染层在应用最顶部渲染同高的标题栏：左侧是侧栏开关、后退、前进以及 File、Edit、View、Help 四个菜单按钮，点击菜单按钮会弹出应用菜单中对应的子菜单；中间是可拖拽区域，Windows 原生拖拽区同时支持双击最大化与还原；右侧是空白的系统按钮避让区，宽度按 `env(titlebar-area-width)` 计算并以 138px 兜底，区域内不放置任何应用按钮。旧的自绘窗口控制按钮在 Windows 上不再渲染。相关代码在 `src/main/window/createMainWindow.ts`、`src/main/window/presentation/windows-titlebar-overlay.ts`、`src/renderer/src/app-shell/chrome/WindowsTitleBar.tsx` 和 `src/renderer/src/assets/main.css`。

**Windows 44px 应用操作栏（Tavro 模式）。** Windows 桌面窗口的应用顶栏高度统一为 44px，紧贴 34px 标题栏下方。左侧栏顶部由原来的导航控件位置改为显示 Tavro 品牌、模式切换滑块和搜索按钮，侧边栏列表里重复的品牌行在 Windows 上隐藏；侧边栏收起时，品牌和模式切换仍以浮动顶栏形式显示在主区域最左侧，并带一段轻量淡入动画。主区域顶部继续使用会话标签栏、加号、命令入口和右侧栏开关，这些控件位于 34px 标题栏下方，不再需要为系统按钮预留横向内边距。相关代码在 `src/renderer/src/app-shell/chrome/TitlebarLeftControls.tsx`、`src/renderer/src/app-shell/chrome/WindowsTitlebarBrandControls.tsx`、`src/renderer/src/App.tsx` 和 `src/renderer/src/assets/main.css`。

**Windows 44px 应用操作栏（TCode 模式）。** TCode 顶栏同样位于 34px 标题栏正下方，高度 44px。左侧复用与 Tavro 相同的品牌组件，显示 TCode 品牌与模式切换滑块，左内边距同为 12px，因此与 Tavro 模式的品牌起点对齐；标题栏第一行的侧栏开关在 TCode 模式下会切换代码项目侧栏。中间保留项目路径与分支信息，右侧的刷新和智能体会话按钮在 Windows 上显示文字标签。相关代码在 `src/renderer/src/components/code-mode/CodeModeHost.tsx`、`src/renderer/src/components/code-mode/EditorTabs.tsx` 和 `src/renderer/src/components/code-mode/code-project-sidebar-toggle.ts`。

**macOS 与 Linux 边界。** 新增能力由 `resolveDesktopWindowChromeMetrics` 根据平台返回的 `windowsNativeTitleBar` 单独控制，只有 Windows 本地桌面窗口为真，配对网页客户端不会触发。`.windows-titlebar`、`.windows-titlebar-left`、`.windows-titlebar-btn`、`.windows-titlebar-sep`、`.windows-titlebar-drag` 与 `.windows-titlebar-captions` 这些专属类只由仅 Windows 挂载的 `WindowsTitleBar` 组件使用；其余针对既有壳层的 CSS 覆盖全部限定在 `.app-layout[data-windows-native-titlebar]` 下。macOS 继续使用原有的红绿灯占位、侧栏折叠与历史按钮结构，Linux 继续使用原有 138px 窗口控制按钮与 36px 顶栏偏移。相关代码在 `src/renderer/src/app-shell/chrome/desktop-window-chrome.ts` 和 `src/renderer/src/app-shell/chrome/app-window-chrome.ts`。

## 3. 没做完什么

**没有在真机 Windows 上运行和截图。** 本机执行环境是 macOS，无法启动 Windows 原生 `titleBarOverlay` 窗口，因此没有真机画面、真实系统按钮点击、真实拖拽与双击最大化验证。需要用户在有 Windows 环境时启动应用检查实际像素效果与交互，现有自动化只能证明平台分支、DOM 结构与常量几何关系正确。

**没有推送、打包或替换本机应用。** 按任务要求只做当前隔离分支的本地提交，没有推远端、没有执行打包，也没有改动 `/Applications/Tavro.app`。

## 4. 证据

### 测试

相关 Vitest 测试共 7 个文件、23 项全部通过，覆盖主进程 `titleBarOverlay` 的 34px 高度与浅深色对比度、真实平台模块在 win32 与 darwin 下的分支差异、Windows 标题栏左侧按钮与菜单调用、右侧避让区与下层操作栏的无头几何关系、Tavro 与 TCode 品牌栏结构，以及 macOS 原有顶栏控件回归。**这组测试证明平台隔离与 DOM 结构，不证明真实 Windows 窗口的像素渲染。**

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/window/presentation/windows-titlebar-overlay.test.ts \
  src/renderer/src/app-shell/chrome/window-chrome-platform.test.ts \
  src/renderer/src/app-shell/chrome/WindowsTitleBar.test.tsx \
  src/renderer/src/app-shell/chrome/WindowsActionBar.test.tsx \
  src/renderer/src/app-shell/chrome/TitlebarLeftControls.test.tsx \
  src/renderer/src/app-shell/chrome/SidebarModeChrome.test.tsx \
  src/renderer/src/components/sidebar/chrome/sidebar-nav-header-layout.test.tsx
```

结果为 `Test Files 7 passed (7)`，`Tests 23 passed (23)`，耗时约 6 秒。

### 类型、格式与 lint

Web 侧使用仓库类型检查脚本通过，Node 侧使用 `config/tsconfig.node.json` 直接通过；改动文件全部通过 `oxfmt --check` 与 `oxlint --deny-warnings`。直接以 `config/tsconfig.web.json` 运行 `tsc --noEmit` 会报该配置本身未列全引用文件的 `TS6307`，以及既有 OpenIDEA 编辑器 vendor 文件的 `TS4094`，与本次改动无关，仓库实际使用的是 `config/tsconfig.tc.web.json`。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node node_modules/typescript/bin/tsc -p config/tsconfig.node.json --noEmit
node node_modules/oxfmt/bin/oxfmt --check <改动文件>
node node_modules/oxlint/bin/oxlint --deny-warnings <改动文件>
```

两项类型检查退出码均为 0；格式检查输出 `All matched files use the correct format.`；lint 退出码为 0。

### 无头几何验证

单元测试中按共享常量 `WINDOWS_TITLEBAR_HEIGHT = 34`、`WINDOWS_APP_ACTION_BAR_HEIGHT = 44`、`WINDOWS_CAPTION_CONTROLS_WIDTH = 138` 断言：系统按钮区位于第一行 `[0, 34)` 的右侧 138px，应用操作栏位于 `[34, 78)`，两者纵轴不重叠；同时断言标题栏右侧避让区与拖拽区内部没有应用按钮，所有应用操作栏按钮都渲染在标题栏之外。标题栏与避让区的宽度公式也在 CSS 中断言包含 `env(titlebar-area-width)` 与 138px 兜底。

## 5. 怎么自己复核

在仓库根目录执行，先确认当前分支为 `cDragonFly69/ui-windows-titlebar-layout`。由于本机 `pnpm` shim 报 `ENOEXEC`，以下命令直接使用 `node` 调用仓库内工具入口。

```sh
git branch --show-current
git log -1 --oneline
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node node_modules/typescript/bin/tsc -p config/tsconfig.node.json --noEmit
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/window/presentation/windows-titlebar-overlay.test.ts \
  src/renderer/src/app-shell/chrome/window-chrome-platform.test.ts \
  src/renderer/src/app-shell/chrome/WindowsTitleBar.test.tsx \
  src/renderer/src/app-shell/chrome/WindowsActionBar.test.tsx \
  src/renderer/src/app-shell/chrome/TitlebarLeftControls.test.tsx
```

在 Windows 真机上复核时，重点检查三处：顶部 34px 行右侧的系统最小化、最大化、关闭按钮是否与左侧菜单按钮分开；浅色与深色主题切换后系统按钮底色和符号是否随主题更新；Tavro 与 TCode 模式的品牌行是否都紧贴标题栏下方且起点对齐。

## 6. 参考

- 交互草图：`/Users/dragonfly/Library/Application Support/Tavro/chat-scratch/9d8d22022419219c7d49f517401b9cef/win-titlebar-layout-v1.html`
- Windows 参考图：`/Users/dragonfly/.gemini/antigravity-cli/brain/ee8f4c56-b135-457d-a902-a2597ffeb3f8/.user_uploaded/uploaded_media_1797384755197.jpg`
- 共享尺寸常量：`src/shared/app-lifecycle/windows/windows-titlebar-metrics.ts`
- 样式规范：`docs/STYLEGUIDE.md`
- 呈现规范：`docs/reporting.md`

---

改动提交保留在当前隔离分支本地，未推送远端，未打包，未修改 `/Applications/Tavro.app`。
