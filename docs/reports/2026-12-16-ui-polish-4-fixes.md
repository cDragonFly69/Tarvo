# 桌面 UI 四项细节打磨 报告

日期：2026-12-16
范围：底部更新按钮移位、顶栏模式切换统一对齐、账号与设置弹层分离、上下文圆环下移并去竖线
结论：四项改动均已落地，测试、类型检查、格式与 lint 全部通过，已在隔离分支本地提交。

## 1. 一句话结论

四项界面打磨全部完成并验证通过。更新按钮移到「设置」行最右，账号与设置各开各的弹层；Tavro 与 TCode 顶栏品牌和模式切换滑块位置、尺寸、样式完全一致，切换零位移；上下文圆环移到输入框下方的微指标行，输入框内竖线已去掉。当前没有阻塞项。

## 2. 做完了什么

**更新按钮移位。** 下载更新图标从账号行移到了「设置」行最右侧，占据原先 `⌘,` 的位置，点击会阻止冒泡直接打开更新中心，不再误触设置菜单。账号行恢复整洁，只保留账号与额度信息。改动在 `SidebarToolbar.tsx` 与 `SidebarUpdateIconButton.tsx`。

**顶栏模式切换统一。** 抽出了共享的 `SidebarModeBrand` 组件，Tavro 侧边栏与 TCode 工具栏都渲染同一个品牌与滑块。滑块放大到 76×36 像素、图标 18 像素，同时把 TCode 的品牌行从窗口第一行拆到独立的 `CodeModeToolbar`，两种模式下切换时位置、字号、字重与尺寸逐项一致。改动在 `SidebarModeBrand.tsx`、`CodeModeToolbar.tsx`、`SidebarModeSlider.tsx`、`TitlebarLeftControls.tsx`、`SidebarNav.tsx`。

**账号与设置弹层分离。** 点击左下角账号行直接打开订阅账号切换页面，只展示账号列表、额度与添加账号，不再混入宠物、环境检测、检查更新、关于或设置入口。点击底部「设置」行打开应用工具菜单，承接宠物开关、环境检测、检查更新（保留角标与更新中心弹窗行为）、关于与设置入口；设置入口复用既有翻译键，英文界面显示 Settings 而不是中文回退文案。改动在 `SidebarAccountSwitcher.tsx`、`SidebarAccountMenuContent.tsx`、`SidebarToolbar.tsx`。

**上下文圆环下移。** 上下文占用进度圆环从输入框控制栏移除，移到输入框正下方的 `NativeChatComposerWorkspace` 微指标行中，样式改为与同行指标一致的轻量尺寸，悬停与点击查看详情功能保留；在编辑排队消息与启动提示这两种只保留精简页脚的场景下，若有上下文用量则单独保留圆环。输入框内圆环与麦克风之间的竖线已删除。改动在 `NativeChatComposerWorkspace.tsx`、`NativeChatComposerPane.tsx`、`NativeChatComposerActions.tsx`、`NativeChatContextUsageRing.tsx`、`bot-home-banner.css`。

## 3. 证据

### 测试

相关 5 个 Vitest 测试文件共 25 项全部通过，耗时约 9 秒，覆盖更新按钮位置与不冒泡、账号行直开订阅视图、设置行承接系统菜单、英文默认文案、模式切换几何一致、圆环落在微指标行以及精简页脚模式下的圆环可见性。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/chrome/TitlebarLeftControls.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx --maxWorkers=2
```

### 类型、格式与 lint

`config/tsconfig.tc.web.json` 类型检查通过；全部改动源码文件 `oxfmt --check` 与 `oxlint --deny-warnings` 通过。

```sh
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json
```

### 交互与几何校验

无头 Chrome 在 1280×900 视口下对浅色、深色两套主题各跑 6 个 surface，共 12 项检查通过。Tavro 与 TCode 的品牌区和模式滑块几何数据完全相等，偏差 0px。完整坐标与断言结果见 `assets/2026-12-16-ui-polish-4-fixes/geometry-and-interactions.json`。

```sh
node config/scripts/component-fixtures/verify-ui-polish.mjs
```

### 截图

以下截图通过组件 fixture 离屏渲染生成，只证明这些组件在给定 fixture 状态下的浅色与深色外观，不代表完整应用或 Electron 窗口的所有状态。每个 surface 都有浅色与深色两张，截图位于 `assets/2026-12-16-ui-polish-4-fixes/`。

![设置行更新按钮与更新中心，浅色](assets/2026-12-16-ui-polish-4-fixes/app-shell__chrome__UiPolish--updates.light.png)
![账号弹层直开订阅视图，深色](assets/2026-12-16-ui-polish-4-fixes/app-shell__chrome__UiPolish--accounts.dark.png)
![模式切换与品牌区，浅色](assets/2026-12-16-ui-polish-4-fixes/app-shell__chrome__UiPolish--conversation.light.png)
![模式切换与品牌区，深色](assets/2026-12-16-ui-polish-4-fixes/app-shell__chrome__UiPolish--code.dark.png)
![设置菜单弹层，浅色](assets/2026-12-16-ui-polish-4-fixes/app-shell__chrome__UiPolish--settings.light.png)
![微指标行上下文圆环，浅色](assets/2026-12-16-ui-polish-4-fixes/native-chat__composer__controls__NativeChatComposerWorkspace--shortBranch.light.png)
![微指标行窄窗降级，深色](assets/2026-12-16-ui-polish-4-fixes/native-chat__composer__controls__NativeChatComposerWorkspace--narrowBranch.dark.png)

## 4. 怎么自己复核

先确认已安装依赖并构建 workspace 包，然后运行测试与无头校验脚本。

```sh
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/chrome/TitlebarLeftControls.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx --maxWorkers=2
node config/scripts/component-fixtures/verify-ui-polish.mjs
```

## 5. 参考

- 原始规格：`/Users/dragonfly/.tavro/bots/rust/specs/ui-polish-4-fixes-header-sidebar-context.md`
- 呈现规范：`docs/reporting.md`
- 设计规范：`docs/STYLEGUIDE.md`

---

改动已在隔离分支 `cDragonFly69/ui-polish-4-fixes-header-sidebar-context` 本地提交，未 push，未打包，未修改 `/Applications/Tavro.app`。
