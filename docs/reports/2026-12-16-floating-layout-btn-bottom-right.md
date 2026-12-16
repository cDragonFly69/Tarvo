# 右侧悬浮布局按钮右下角停靠报告

日期：2026-12-16
范围：右侧悬浮工作区切换按钮的默认停靠位置与重置行为
结论：默认位置已改为紧贴窗口右下角，拖拽与右键重置保持可用，相关测试与类型检查通过

## 1. 一句话结论

右侧悬浮的圆角方形工作区按钮现在默认贴住窗口右下角，距离右边缘和下边缘都为 8 像素；用户仍然可以拖拽它，右键“Reset position/size”会把面板和按钮一起恢复到这个新默认位置。底部状态栏出现时，按钮会自动上移到状态栏上方并留出 8 像素间距，不再遮住状态栏控件。

## 2. 做完了什么

**默认位置紧贴右下角。** 原先按钮默认锚定在距右边缘 24 像素、距下边缘 72 像素的位置，窄视口下还会跳到标题栏下方。现在所有视口宽度都默认锚定右边缘和下边缘各 8 像素，同时把几何计算中的按钮尺寸修正为实际渲染的 40 像素，这样测得的右、下间距与拖拽边界一致。改动在 `src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.ts` 和 `src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx`。

**拖拽与历史位置保留。** 按钮仍使用原有指针拖拽逻辑和 `tavro-floating-terminal-trigger-position-v2` 存储键；没有保存过位置的老用户直接使用新的右下角默认值，手动拖拽过的用户继续保留自己的位置。

**重置恢复新默认位置。** 右键菜单的“Reset position/size”现在会同时清除悬浮面板尺寸与按钮位置的本地存储，按钮页监听重置事件后立即回到新的右下角默认位置。改动在 `src/renderer/src/components/floating-terminal/geometry/floating-terminal-panel-layout-reset.ts` 和 `src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx`。

**底部状态栏避让。** 底部状态栏挂载时接入已有的避让登记机制，悬浮按钮计算显示位置时会抬到状态栏上方并保持 8 像素间距，因此不会盖住底部状态栏的交互项。改动在 `src/renderer/src/components/status-bar/StatusBarSurface.tsx`。

**测试与视觉证据。** 新增位置几何与重置单元测试、按钮组件渲染测试，以及明暗两套主题的组件夹具和几何断言。改动和新增文件位于 `src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts`、`src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx` 与 `src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.fixture.tsx`。

## 3. 没做完什么

**没有在真实 Electron 窗口中做人工点击验收。** 本轮按任务要求只做源码、单元测试、组件夹具与无头浏览器几何检查，没有启动完整桌面开发版或安装包。无头夹具证明的是按钮组件在明暗主题下的实际尺寸与边距，不替代完整应用里右栏与状态栏联动的人工检查；需要主人启动开发版或后续打包版确认。

**没有推送、打包或触碰已安装应用。** 按要求改动只保留在当前隔离分支的本地提交中，`/Applications/Tavro.app` 保持原样。

## 4. 证据

### 测试与检查

在本隔离工作区执行以下检查，退出码全部为 0。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
```

Vitest 共 3 个测试文件、10 项用例全部通过，覆盖默认右下角坐标、窄视口默认值、拖拽锚点与边界夹取、状态栏避让、重置清除本地存储，以及按钮渲染位置和明暗主题类名。

`npm run tc:web` 退出码为 0。改动文件通过 `npx oxfmt --check`，并通过 `npx oxlint --deny-warnings`。本机 pnpm 12.18.0 包装器直接运行会报 ENOEXEC，本轮用指向已安装 pnpm 12.18.0 入口的临时 PATH 包装执行同一条命令，仓库脚本与锁文件没有改动。

### 无头浏览器几何与主题检查

用无头 Chrome 在 1280×900 视口渲染真实按钮组件，浅色与深色主题下的默认态和打开态四个场景均通过断言。按钮实测尺寸都是 40×40 像素，右边缘间距 8 像素、下边缘间距 8 像素，圆角 10 像素；浅色背景计算值为 `rgb(255, 255, 255)`，深色为 `rgb(44, 44, 53)`，阴影在两种主题下分别生效。完整测量记录见 `docs/reports/assets/2026-12-16-floating-layout-btn-bottom-right/geometry.json`。

![浅色主题右下角默认位置](assets/2026-12-16-floating-layout-btn-bottom-right/default-corner-light.png)

![深色主题右下角默认位置](assets/2026-12-16-floating-layout-btn-bottom-right/default-corner-dark.png)

截图由组件夹具在无头 Chrome 中渲染真实组件得到，用于证明默认位置与明暗主题表面样式，不等同于完整 Electron 应用的人工验收。

## 6. 怎么自己复核

在隔离工作区根目录先确认依赖与 Node 24 环境可用；如果本机 pnpm 包装器仍报 ENOEXEC，可复用报告提到的临时 pnpm 12.18.0 入口包装。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
npm run tc:web
npx oxfmt --check src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx \
  src/renderer/src/components/floating-terminal/geometry/floating-terminal-panel-layout-reset.ts \
  src/renderer/src/components/status-bar/StatusBarSurface.tsx \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.fixture.tsx
npx oxlint --deny-warnings src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx \
  src/renderer/src/components/floating-terminal/geometry/floating-terminal-panel-layout-reset.ts \
  src/renderer/src/components/status-bar/StatusBarSurface.tsx \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.fixture.tsx
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node config/scripts/component-fixtures/fixtures-shot.mjs \
  floating-terminal/trigger/FloatingTerminalToggleButton --theme both --scale 2
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 目标组件：`src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx`
- 位置计算与存储：`src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.ts`
- 状态栏避让接入：`src/renderer/src/components/status-bar/StatusBarSurface.tsx`
- 几何测量结果：`docs/reports/assets/2026-12-16-floating-layout-btn-bottom-right/geometry.json`

---

改动已提交到本地隔离分支 `cDragonFly69/ui-floating-layout-btn-bottom-right`，未推送、未打包、未改动 `/Applications/Tavro.app`。
