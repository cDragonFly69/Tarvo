# 修复左侧栏检查更新与自动安装重启链路

本次修复解决了两个串联问题：主进程在 GitHub 发布缺少当前平台清单时误报“无法连接更新服务器”，以及点击左侧栏检查更新后仍在右下角弹出浮动更新卡片。改动后，点击账户菜单中的“检查更新”会旋转刷新图标，发现新版本后自动收起菜单并在额度用量上方显示下载按钮，点击即可按 `installAfterDownload: true` 下载、安装并自动重启打开应用。

## 原因分析

通过核对 `cDragonFly69/Tarvo` 的 GitHub Releases 与主进程预检逻辑，定位到两处误判和一处界面重叠问题。

- 远端 `v1.4.215` 与 `v1.4.214` 仅包含 Windows 安装产物与 `latest.yml`，访问 `latest-mac.yml` 会返回 HTTP `404`。
- 本地构建版本 `1.4.215-local.<ts>.<commit>` 在 `releaseSelectionPolicy` 中被归为 prerelease，因此预检抛出 `ReleaseFeedPreflightError('release-not-ready', 'prerelease', ...)`；但 `isStableReleaseNotReadyFailure` 此前只匹配 `releaseChannel === 'default'`，导致错误被映射成 `updateServerUnreachable`。
- 当 Atom 已确认没有更新版本（`no-newer`）而 `/releases/latest` 仍无 `latest-mac.yml` 时，`pinDefaultReleaseFeed` 之前直接抛出 `manifest-unavailable`，同样错误地显示为更新服务器不可达。
- `shouldMountUpdateCardForStatus` 未感知左侧栏是否启用，导致用户点击左侧栏菜单后仍会挂载右下角 `UpdateCard`。

## 代码改动

本次共调整主进程预检、渲染进程可见性策略、菜单状态闭环和回归测试。

- **主进程失败分类与无更新收口**（[updater-check-failure.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/lifecycle/updater-check-failure.ts#L15-L21)、[updater-release-feed.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/releases/updater-release-feed.ts#L243-L253)）：`isStableReleaseNotReadyFailure` 同时识别 `default` 与 `prerelease` 渠道的 `release-not-ready`，提示为“此设备暂时还无法获取更新的版本。请稍后再检查”；当 Atom 明确返回 `no-newer` 且 `stableTag` 缺失时直接返回 `'not-available'`。
- **左侧栏主导检查、下载与轻提示反馈**（[AppRailAccountMenu.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/app-rail/AppRailAccountMenu.tsx#L92-L162)、[update-notification-visibility.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/app-shell/root-surfaces/update-notification-visibility.ts#L1-L46)、[AppRootSurfaces.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/app-shell/AppRootSurfaces.tsx#L130-L137)、[updater-status-ipc-bridge.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/hooks/ipc-events/native-app/updater-status-ipc-bridge.ts#L1-L48)）：点击“检查更新”期间保持菜单展开并旋转 `RefreshCw` 图标；检查结束后自动关闭菜单，若无新版本或检查失败则通过轻提示反馈，不再弹出右下角 `UpdateCard`。`UpdateCard` 仅保留给团队强制更新、macOS 退出安装、Linux 包恢复、HTTP/2 兼容恢复与签名错误等特殊流程。
- **单测补充与修复**（[updater-release-feed.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/releases/updater-release-feed.test.ts)、[update-notification-visibility.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/app-shell/root-surfaces/update-notification-visibility.test.ts)、[updater-mac-install.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/mac-install/updater-mac-install.test.ts#L13-L18)）：验证 `-local` 缺清单归类、`no-newer` 收口、真实网络失败保留、`UpdateCard` 挂载隔离，并补齐 `updater-mac-install.test.ts` 中缺失的 `TAVRO_APP_UPDATES_ENABLED` mock 导出。

## 验证结果

所有静态检查、单元测试和交互渲染验证均在最后一次源码编辑之后执行并通过；由于当前 GitHub Release 尚未发布 `latest-mac.yml`，远端真实 macOS 二进制下载重启未直接联网完成，交互脚本通过延迟检查回调和 `download` 参数断言验证完整状态流转。

- **格式化与静态检查**：`oxfmt` 与 `oxlint` 对全部改动及测试文件检查通过（0 警告、0 错误）；`config/tsconfig.node.json` 全量通过；`tsc -p config/tsconfig.web.json --noEmit` 过滤改动文件无类型错误。
- **单元测试**：`run-vitest.mjs` 运行 6 个测试文件共 15 条用例全部通过，覆盖 [updater-release-feed.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/releases/updater-release-feed.test.ts)、[updater-mac-install.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/mac-install/updater-mac-install.test.ts)、[updater-release-policy.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/releases/updater-release-policy.test.ts)、[updater-requested-install.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/updater/lifecycle/updater-requested-install.test.ts)、[update-notification-visibility.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/app-shell/root-surfaces/update-notification-visibility.test.ts) 与 [AppRailAccountMenu.test.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/app-rail/AppRailAccountMenu.test.tsx)。
- **渲染与交互验证**：运行 [verify-interactions.mjs](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-07-updater-rail-flow/verify-interactions.mjs) 验证菜单点击旋转、检查完成后自动收起、额度环上方按钮显示以及点击下载传入 `{ installAfterDownload: true }`，并通过 `fixtures-shot.mjs` 导出各状态截图。

## 交互截图

以下截图记录了检查更新旋转状态、额度环上方出现下载按钮以及下载进行中的实际渲染效果。

![点击检查更新时图标旋转](./assets/2026-12-07-updater-rail-flow/interactive-checking-spin.png)

![发现更新后自动收起菜单并在额度上方显示下载按钮](./assets/2026-12-07-updater-rail-flow/interactive-available-button.png)

![下载更新进度环状态](./assets/2026-12-07-updater-rail-flow/app-rail__AppRailUpdateButton--downloading.light.png)
