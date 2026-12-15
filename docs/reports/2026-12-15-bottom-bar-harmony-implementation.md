# 三栏底部融合方案落地报告

日期：2026-12-15
范围：R97 底部交互融合方案（图 1 Antigravity + 图 2 DeepSeek Harness）
结论：已在当前隔离分支完成源码实现、单元测试、类型检查与离屏渲染验证

## 1. 一句话结论

三栏底部融合方案已经按确认的草图落地到 Tavro 源码中，左栏账号行与独立设置按钮、中栏默认居中微指标行、右栏透明微图标状态栏均已生效，原有的右键显隐菜单和 Toast 避让常量保持不变。改动只在当前隔离分支本地提交，没有推送、没有打包，也没有触碰已安装的应用。

## 2. 做完了什么

**左栏底部改成无框账号行加独立设置行。** 账号触发条收敛为单行：圆形头像、用户名、轻量供应商单环与百分比、上下切换微标，邮箱不再挤占账号行，改为保留在悬停提示和账号弹层中；更新图标仍按既有逻辑按需出现，包括失败状态的提示图标。账号行正下方新增独立的「设置」按钮行，点击调用现有 `openSettingsFromAccountMenu` 打开通用设置页，并在按钮上显示当前平台的 `app.settings` 快捷键提示与无障碍标签。落在 `src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx` 和 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`。

**中栏底部改为默认居中的低视觉重量微指标行。** 输入框继续使用圆角悬浮卡片，底部留白从 16 px 收紧到 12 px，微指标行默认居中排列主机、工作区、分支、缓存读取与命中率、生成速度，统一使用 11 px（`text-2xs`）的浅色文字与 12 px 细图标。窄宽度下按容器宽度依次收起主机名与缓存区块；工作区路径复制和分支切换或复制等既有交互保持不变。落在 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx` 和 `src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.tsx`。

**右栏底部去掉灰底条与顶线，保留全部状态项。** 仅停靠的底部状态栏改为透明贴底，文本降至 11.5 px，图标默认 0.78 不透明度，悬停或展开时提亮并显示圆角胶囊；floating 胶囊通过独立属性排除在外，默认态透明度放在 `@layer components` 低于工具类，不会覆盖按钮显式的禁用或半透明状态。防休眠、资源与终端、端口、远程主机以及插件和更新状态项等原有内容都保留，右键显隐菜单仍可正常打开。落在 `src/renderer/src/components/status-bar/StatusBarSurface.tsx` 和 `src/renderer/src/assets/main.css`。

**文案与测试同步补齐。** `en.json` 与 `zh.json` 新增 `sidebar.accountSwitcher.settings` 和 `sidebar.accountSwitcher.settingsWithShortcut` 两个文案键，并让账号菜单复用同一设置文案键。新增或更新了五组 Vitest 测试，覆盖独立设置按钮与快捷键、账号行两种状态、更新失败图标、居中微指标行与复制交互、右栏透明状态栏与右键菜单。

**兼容性保持。** `NOTIFICATION_CARD_STACK_BOTTOM`、`STATUS_BAR_RESERVE_HEIGHT`、`.status-bar-change-notice-card` 以及 `[data-tavro-status-bar]` 选择器均未改动，状态栏高度仍为 45 px，现有 Toast 和通知卡片避让偏移继续有效。

## 3. 没做完什么

**没有在真实 Electron 窗口中做点击验收。** 本轮按任务要求使用组件夹具与无头浏览器验证，并运行类型检查、格式检查和单元测试。原因是要求只做隔离分支本地实现且不触碰安装包；如需实窗确认，需要主人在桌面会话中启动开发版或后续打包版查看。

**没有推送、打包或改动已安装应用。** 按要求全部改动只保留在当前隔离分支的本地提交中，`/Applications/Tavro.app` 保持原样。后续是否合入主分支以及是否重新打包需要主人确认。

## 4. 证据

### 测试与检查

2026-12-15 在本隔离工作区运行：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
```

结果为 5 个测试文件、18 项用例全部通过。`npm run tc:web` 退出码 0；改动文件通过 `oxfmt --check`；`oxlint --deny-warnings` 退出码 0，无告警。只读审查加固后，中栏所有微指标与按钮文字统一恢复为 11 px，中栏与右栏测试改为以角色、可访问名称和点击/右键行为为主。

### 离屏渲染

截图由无头 Chrome 通过组件夹具渲染，夹具使用真实的 `SidebarToolbar`、`NativeChatComposerWorkspace` 和 `StatusBarSurface` 组件，中栏输入框卡片用静态外壳提供上下文。验证结果包括：

- 宽屏下设置行、微指标行与右栏图标中心分别在 353、352、353 px，共享同一条视觉底线。
- 左栏工具栏顶边宽度 0 px，停靠右栏状态栏背景透明、顶边 0 px；右栏按钮默认不透明度 0.78，悬停提亮到 1 并出现圆角胶囊；显式添加 `opacity-50` 时计算值为 0.5，floating 状态栏保持原有背景、边框与 4 px 圆角。
- 中栏微指标行内所有文字与按钮标签的计算字号均为 11 px，包含文件夹、分支、复制身份与认证入口。
- 宽屏居中微指标行容器宽度 558 px，内部组合中心与容器中心一致；窄屏下自动收起主机与缓存区块，保留工作区、分支和速度。
- 深色与浅色主题、宽屏与窄屏均无页面脚本报错；夹具服务与浏览器进程已关闭，无残留进程。

![深色宽屏底部融合效果](assets/2026-12-15-bottom-bar-harmony/bottom-bar-wide-dark.png)

![浅色宽屏底部融合效果](assets/2026-12-15-bottom-bar-harmony/bottom-bar-wide-light.png)

![窄屏深色降级效果](assets/2026-12-15-bottom-bar-harmony/bottom-bar-compact-dark.png)

![窄屏浅色降级效果](assets/2026-12-15-bottom-bar-harmony/bottom-bar-compact-light.png)

![浅色悬停胶囊与提示条](assets/2026-12-15-bottom-bar-harmony/bottom-bar-wide-light-hover.png)

![账号菜单弹层](assets/2026-12-15-bottom-bar-harmony/bottom-bar-account-menu-dark.png)

## 5. 需要你决定的问题

**是否合入主线并重新打包。** 当前改动只保留在隔离分支 `cDragonFly69/sketch-bottom-bar-harmony` 的本地提交中。可以先审阅代码和截图后决定合入与打包；未确认前不会推送或改动已安装的应用。

## 6. 怎么自己复核

在隔离工作区根目录执行：

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/sketch-bottom-bar-harmony
git log -1 --oneline
git status --short
npm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
```

如需重拍组件截图，可在工作区根目录运行：

```sh
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node config/scripts/component-fixtures/fixtures-shot.mjs \
  'status-bar/BottomBarHarmony:wide' 'status-bar/BottomBarHarmony:compact' --theme both --scale 2
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 7. 参考

- 确认草图与交互说明：`docs/reports/2026-12-15-bottom-bar-sketch-codex-v2.md`
- 第一版与第二版草图记录：`docs/reports/2026-12-15-bottom-bar-sketch.md`、`docs/reports/2026-12-15-bottom-bar-sketch-v2.md`
- 呈现规范：`docs/reporting.md`
- 样式指南：`docs/STYLEGUIDE.md`
- 相关源码：`src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx`、`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`、`src/renderer/src/components/sidebar/chrome/SidebarUpdateIconButton.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`、`src/renderer/src/components/status-bar/StatusBarSurface.tsx`、`src/renderer/src/assets/main.css`

---

实现与测试已提交到本地分支 `cDragonFly69/sketch-bottom-bar-harmony`，未推送、未打包、未改动 `/Applications/Tavro.app`。
