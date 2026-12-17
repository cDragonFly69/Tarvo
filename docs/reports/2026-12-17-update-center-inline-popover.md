# 更新中心原地锚定卡片与内联卡片改造 报告

日期：2026-12-17
范围：去掉更新中心的全屏暗幕居中弹窗，改为左下角原地锚定气泡卡片与设置页内联卡片，并消除重复标题
结论：已完成并通过相关单元测试、Web 类型检查、格式与 lint；无头 Chromium 明暗截图校验通过，未打包也未 push。

## 1. 一句话结论

现在从左下角「检查更新」菜单或按需出现的更新图标打开更新中心时，卡片会直接贴按钮上方展开，不再出现全屏黑色遮罩的居中弹窗，也不会再显示两遍「更新中心」。在设置页点击「下载 / 更新中心」时，更新卡片直接展开在原页面内，同样没有额外弹窗。应用本体检查、CLI 单项与批量更新、错误提示和「设置中查看」跳转都保留，明暗两套页面也已通过无头浏览器截图校验。

## 2. 做完了什么

**左下角更新入口改为原地气泡卡片。** 在左下角账号菜单点击「检查更新」后，同一个已锚定的气泡直接切换为更新中心内容，紧贴按钮上方展开；按需出现的更新图标也使用同一张卡片。两者都不再渲染全屏遮罩和居中 Modal Dialog，点外部、按 Escape 或再次点击入口即可收起。卡片内会立即检查应用本体与本地 CLI，展示 Tavro、Claude Code、Codex CLI、Antigravity CLI 等版本与更新状态，并保留单项更新、全部更新、下载/重启、失败提示和「设置中查看」。改动集中在 `src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx`、`src/renderer/src/components/sidebar/chrome/SidebarUpdateIconButton.tsx`、`src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx`、`src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx`，共享状态接线抽到 `src/renderer/src/components/status-bar/updates/UpdateCenterPanel.tsx`。

**设置页更新中心改为内联卡片。** 点击设置首页快捷入口「下载 / 更新中心」后，不再叠加 Dialog 弹窗，而是在快捷入口下方直接展开内联卡片并立即检查更新；再次点击该入口可收起。原 `SettingsUpdateCenterDialog` 已替换为 `src/renderer/src/components/settings/general/SettingsUpdateCenterCard.tsx`，由 `src/renderer/src/components/settings/general/SettingsHomeTop.tsx` 在同一页内渲染。原弹窗里的标题和说明已移除，卡片内只保留更新中心主体的一层顶栏。

**重复标题消除，底部信息保留。** 更新中心卡片顶部只保留「更新中心」、状态徽标以及右侧「更新 / 检查更新」按钮，底部继续显示「上次检查 HH:MM:SS」与「设置中查看 >」。所有更新中心气泡内容使用 `role="region"` 与非模态语义，不再出现 `role="dialog"`、Dialog 遮罩或标题重复。

**防回归与测试补齐。** 新增长期挂载的更新中心状态接线，关闭时继续复用原有的请求代次守卫；新增或触及的 Zustand selector 均只读取稳定字段与模块级常量，不返回新建数组或对象。`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx` 更新并新增断言：点击左下角「检查更新」和更新图标渲染的都是无 `role="dialog"`、无 Dialog 遮罩的锚定 Popover 卡片，卡片内「更新中心」标题只出现一次。新增 `src/renderer/src/components/settings/general/SettingsHomeTop.test.tsx` 覆盖设置页内联展开、强制检查、无弹窗与标题去重。

## 3. 没做完什么

**未在真实 Electron 打包应用窗口里点击验收。** 本任务明确要求不打包、不修改 `/Applications/Tavro.app`，因此没有重新构建或替换本机应用。需要在后续获准的打包安装流程后，再在真实桌面窗口里点击左下角「检查更新」、更新图标与设置页快捷入口，复核视觉与焦点表现。

## 4. 证据

### 测试

相关 6 个 Vitest 测试文件共 27 项全部通过，覆盖左下角菜单与更新图标的锚定非模态卡片、标题去重、设置页内联卡片展开与收起、强制检查调用、失败提示、应用错误状态和请求代次守卫。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-update-center-inline-popover
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx \
  src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx \
  src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.test.tsx \
  --maxWorkers=2
```

类型检查与静态检查均通过：`config/tsconfig.tc.web.json` 类型检查无错误；全部改动源码、测试、fixture 与校验脚本通过 `oxfmt --check`，相关源码通过 `oxlint --deny-warnings`。

```sh
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
```

### 无头 Chromium 交互与截图校验

`config/scripts/component-fixtures/verify-update-center-inline-popover.mjs` 在无头 Chromium 中逐项渲染浅色与深色两套主题，共 6 项检查通过：卡片存在且包含应用与三款 CLI 版本、标题只出现一次、包含「检查更新 / 上次检查 / 设置中查看」、没有 `role="dialog"`、没有 Dialog 遮罩、没有全屏 fixed 层，且气泡位于触发器上方。完整坐标与断言结果见 `docs/reports/assets/2026-12-17-update-center-inline-popover/verification.json`。

```sh
node config/scripts/component-fixtures/verify-update-center-inline-popover.mjs
```

### 截图

以下截图来自组件 fixture 离屏渲染，只证明这些组件和卡片在给定状态下的浅色与深色外观，不代表完整 Electron 窗口或全部交互路径。

左下角账号菜单「检查更新」锚定气泡，浅色与深色：

![左下角菜单更新中心气泡，浅色](assets/2026-12-17-update-center-inline-popover/sidebar-menu-update-popover.light.png)
![左下角菜单更新中心气泡，深色](assets/2026-12-17-update-center-inline-popover/sidebar-menu-update-popover.dark.png)

左下角更新图标锚定气泡，浅色与深色：

![左下角更新图标更新中心气泡，浅色](assets/2026-12-17-update-center-inline-popover/sidebar-icon-update-popover.light.png)
![左下角更新图标更新中心气泡，深色](assets/2026-12-17-update-center-inline-popover/sidebar-icon-update-popover.dark.png)

设置页快捷入口展开的内联更新中心卡片，浅色与深色：

![设置页内联更新中心卡片，浅色](assets/2026-12-17-update-center-inline-popover/settings-inline-update-card.light.png)
![设置页内联更新中心卡片，深色](assets/2026-12-17-update-center-inline-popover/settings-inline-update-card.dark.png)

## 5. 需要你决定的问题

本次没有需要你决定的问题。

## 6. 怎么自己复核

先进入隔离工作树并确保依赖已安装，然后依次运行相关测试、类型检查、格式检查、lint 与无头 Chromium 校验。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-update-center-inline-popover
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx \
  src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx \
  src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.test.tsx \
  --maxWorkers=2
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
node_modules/.bin/oxfmt --check \
  src/renderer/src/components/status-bar/updates/UpdateCenterPanel.tsx \
  src/renderer/src/components/settings/general/SettingsUpdateCenterCard.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.test.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.fixture.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarUpdateIconButton.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx \
  src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx \
  config/scripts/component-fixtures/verify-update-center-inline-popover.mjs
node_modules/.bin/oxlint --deny-warnings \
  src/renderer/src/components/status-bar/updates/UpdateCenterPanel.tsx \
  src/renderer/src/components/settings/general/SettingsUpdateCenterCard.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.test.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.fixture.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarUpdateIconButton.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx \
  src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx
node config/scripts/component-fixtures/verify-update-center-inline-popover.mjs
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 样式规范：`docs/STYLEGUIDE.md`
- 更新中心主体：`src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.tsx`
- 更新中心状态与共享面板：`src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.ts`、`src/renderer/src/components/status-bar/updates/UpdateCenterPanel.tsx`
- 设置页内联卡片：`src/renderer/src/components/settings/general/SettingsUpdateCenterCard.tsx`、`src/renderer/src/components/settings/general/SettingsHomeTop.tsx`

---

改动已在隔离分支 `cDragonFly69/feat-update-center-inline-popover` 本地提交，未 push，未打包，未修改 `/Applications/Tavro.app`。
