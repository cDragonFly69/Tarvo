# 网络面板宽度与右栏底部按钮

## 结论

网络页默认最多占用 360 像素内容宽度。右栏缩到 300 像素时，防休眠、资源与终端、端口、远程主机四个入口仍靠左可见。

## 改动

网络页原先沿用其他标签保存的宽度。现在首次展开按窗口宽度的三分之一分配，扣除侧置活动栏后限制在 300 至 360 像素之间。手动拖拽仍可超过 360 像素，当前右栏挂载期间单独记住网络页宽度。长域名可换行，来源和流量可使用徽标下方的空间。

拖拽时内层面板随外框一起收窄。透明停靠栏将四个常用入口放在左侧，额外状态项独立滚动。浮动胶囊、顶部栏以及右键显隐逻辑保持原有行为。

## 证据

无头 Chrome 通过 Playwright 渲染真实右栏和 8 条合成连接，共享宽度预设为 728 像素。窗口宽 1409、1020、900 像素时，网络页分别宽 360、340、300 像素。手动拖到 528 再缩至 300 像素，切到检查页恢复 728 像素，返回网络页仍为 300 像素。

四个按钮的左缘距停靠栏左边分别为 12、54、116、158 像素，最右端为 194 像素。四个按钮均通过点击区域检查。右键隐藏端口后剩三个按钮，再次启用恢复四个。可查[测量记录](assets/2026-12-16-network-pane-width-and-statusbar-align/layout.json)和[右键菜单](assets/2026-12-16-network-pane-width-and-statusbar-align/menu.png)。

![默认宽度 360 像素](assets/2026-12-16-network-pane-width-and-statusbar-align/default.png)
![最小宽度 300 像素](assets/2026-12-16-network-pane-width-and-statusbar-align/minimum.png)

4 个 Vitest 文件共 21 项通过，Web 类型检查及 9 个 TypeScript 文件的格式和 lint 检查均通过。验证仅覆盖渲染器与合成数据。本次未打包、安装或推送。

仓库增量检查仍有未通过项。未改动的 GitHub 登录和启动逻辑分别触发焦点读取、布局写入检查，另有定时器、翻译、主进程阻塞调用、工作区读取、React 编译与导入边界问题。本次未改动这些模块或放宽检查基线。

## 复核

在仓库根目录使用 Node 24、pnpm 12.18.0 和锁文件依赖。若系统 pnpm 包装器报 ENOEXEC，可将相同版本的原生可执行文件目录放在 PATH 首位。截图使用已安装的 Chrome 或 Playwright Chromium。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 node config/scripts/workspace-package-build/build-workspace-packages.mjs
timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/right-sidebar/layout/right-sidebar-width.test.ts \
  src/renderer/src/components/right-sidebar/activity-bar/activity-bar-overflow.test.ts \
  src/renderer/src/components/right-sidebar/activity-bar/activity-bar-page-order.test.tsx \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
timeout 900 npm run tc:web
timeout 900 pnpm check:changed --base=8d209a5f1b73
timeout 900 pnpm fixtures:shot right-sidebar/network/NetworkPanel:docked --theme both
pnpm fixtures:shot --stop
```

## 参考

本次修复对应 [R97](../requirements.md) 的[桌面阶段记录](../milestones/OT-desktop.md#network-sidebar-20261216)，基线为 `8d209a5f1b73`。实现见[右侧栏](../../src/renderer/src/components/right-sidebar/RightSidebar.tsx)、[连接行](../../src/renderer/src/components/settings/advanced/network/NetworkConnectionRow.tsx)和[状态栏](../../src/renderer/src/components/status-bar/StatusBarSurface.tsx)。
