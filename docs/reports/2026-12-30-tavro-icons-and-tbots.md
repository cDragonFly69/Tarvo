# Tavro 全套图标替换与 Tbots 品牌升级报告

2026-12-30 在分支 `cDragonFly69/feat-kettu-session-delete-and-network-polish` 完成了来自 `Tavro-Icons.zip` 与 `Tavro-nav.svg` 的全套图标替换，同步将界面中的「机器人 / Bots」统一更名为「Tbots」，并为 Tbots 落地了用户选定的方案 D（黑曜石子品牌徽章）专属图标。

## 改动内容

本次替换严格遵循图标包说明文档的尺寸、留白、无障碍与平台加载规范，涵盖桌面图标、应用内导航栏、Tbots 专属图标和本地化文案四个部分。

- 平台与应用图标：以 `Tavro.svg`、`macOS/Tavro.icns`、`Windows/Tavro.ico`（9 尺寸容器）、`png/Tavro-1024.png`、`png/Tavro-512.png` 和 `macOS/TavroTemplate.png`（18×18 / 36×36 模板图）替换 `assets/brand/` 与 `src/renderer/src/assets/tavro-brand-icon.png`，并运行 `pnpm build:icons` 同步到 `resources/`；同时更新 `src/shared/product/product-mark.json` 与 `assets/brand/tavro-mark.svg` 供移动端和认证页复用，Windows 托盘在默认经典图标下优先直接加载多帧 `icon.ico`。
- 应用内导航栏图标：新增 `src/renderer/src/app-shell/chrome/TavroNavBrandButton.tsx`，在左侧栏顶部（`SidebarModeBrand`）与 Windows 顶栏（`WindowsTitlebarBrandControls`、`TitlebarLeftControls`）固定最左侧展示 `tavro-nav.svg`（36×36 按钮内置 24×24 图标，紧凑模式 20×20，外层不叠加底板与圆角裁剪，标记 `WebkitAppRegion: no-drag`、无障碍名称「打开 Tavro」及键盘激活），点击通过 `window:focus-main` 复用现有 `safelyRevealWindow` 显示并聚焦主窗口而不重复建窗。
- 去除重复圆角裁剪：清理网络监控（`NetworkAgentGlyph`）、设置页图标（`TavroLogoSettingsIcon`）、关于弹窗（`AboutTavroDialog`）、更新日志卡片（`StartupChangelogCard`）、引导页（`OnboardingFlow`）与分享卡中对透明圆角主图标的冗余 `rounded-*` 裁剪。
- Tbots 方案 D 图标与文案统一：新增 `src/renderer/src/components/icons/TbotsIcon.tsx`（黑曜石超椭圆底板 + 暖白斜切面罩 + 亮橙切角 `#ff551e`，内部渐变使用 `useId()` 隔离），接入左侧栏入口、Tbots 全部目录空状态、新建菜单以及设置侧栏「Tbots 与自动化」；同步更新 `zh.json`、`en.json`、`zh-Hant.json` 与运行期英文目录，将面向用户的「机器人 / Bots / 新建机器人」统一为「Tbots / 新建 Tbot」，保留 GitHub PR 评论机器人等外部语境文案不变。

## 门禁与实机验收

所有静态检查、本地化校验、单元测试与隔离 Electron 实机截图均在无焦点抢占环境下通过，全程零报错。

- 类型与代码规范：`pnpm tc:node && pnpm tc:web` 通过；全部 25 个改动文件 `npx oxlint --deny-warnings` 0 警告 0 错误；`npx oxfmt --check` 全部通过。
- 本地化与图标同步：`pnpm build:icons` 同步 10 个资源目标；`pnpm sync:localization-runtime-catalog && pnpm verify:localization-coverage` 通过。
- 单元测试：`SidebarModeChrome.test.tsx`、`TitlebarLeftControls.test.tsx`、`WindowsActionBar.test.tsx`、`BotsDirectoryPage.test.tsx`、`workbench-render-smoke.test.tsx` 共 5 套 17 项全部通过。
- 隔离 Electron 实机验证（`TAVRO_BACKGROUND_LAUNCH=1`，独立 `--user-data-dir` 与 mock keychain，未改动 `HOME`）：验证按钮实测尺寸 36×36、图标 24×24、`-webkit-app-region: no-drag`、`aria-label="打开 Tavro"`、点击与回车激活正常、Tbots 目录标题「全部 Tbots」与 40×40 空状态图标正常、设置页「Tbots 与自动化」与 256 px 窄栏均无重叠裁切，`pageerror` 0、控制台错误 0、`ErrorBoundary` 0、`React #185` 0。

## 实机截图证据

以下截图保存在 `docs/reports/assets/2026-12-30-tavro-icons-and-tbots/` 目录中。

- 浅色总览与更新日志新图标：[01-light-overview.png](assets/2026-12-30-tavro-icons-and-tbots/01-light-overview.png)
- 深色侧栏与「全部 Tbots」目录空状态（方案 D 40×40 徽章）：[02-dark-tbots-directory.png](assets/2026-12-30-tavro-icons-and-tbots/02-dark-tbots-directory.png)
- 设置页「Tbots 与自动化」与侧栏方案 D 图标：[03-settings-tbots.png](assets/2026-12-30-tavro-icons-and-tbots/03-settings-tbots.png)
- 256 px 窄侧边栏像素对齐特写：[04-narrow-256px.png](assets/2026-12-30-tavro-icons-and-tbots/04-narrow-256px.png)
