# 新版本重启提醒优化报告（方案 A：顶栏右侧微胶囊）

将版本更新后的重启提醒从工作区顶部通栏移除，改为嵌入顶栏右侧动作区的轻量微胶囊，实现零纵向占位且不挤压标签栏与主聊天区。

## 改动内容

本次改动聚焦渲染层顶栏与通知组件，完整保留主进程的 `original-fs` 异步指纹检测与重启后零误报修复（`BUG-070`）。

- **重塑通知微胶囊**：在 [AppBundleUpdatedBanner.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-restart-notice-topbar-pill/src/renderer/src/app-shell/AppBundleUpdatedBanner.tsx) 中将通栏横幅替换为 24px 高度（`h-6`）的翠绿轻底圆角微胶囊，内含 `RotateCw` 图标与极简大白话文案「重启生效」（英文 `Restart to update`），悬停提示「新版本已就绪，点击立即重启生效」，右侧附独立 `✕` 关闭按钮并在本次会话内保持隐藏，不含任何内部工程术语。
- **移除顶部通栏占位并接入顶栏右侧**：从 [AppWorkspaceShell.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-restart-notice-topbar-pill/src/renderer/src/app-shell/AppWorkspaceShell.tsx) 顶部移除通栏横幅，并将微胶囊同时接入 [TitlebarMainStrip.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-restart-notice-topbar-pill/src/renderer/src/app-shell/chrome/TitlebarMainStrip.tsx) 右侧动作区及工作区/创建页右上角浮动动作容器，避让窗口控制按钮并在窄窗口下自然收缩。
- **文案与本地化**：更新 [en.json](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-restart-notice-topbar-pill/src/renderer/src/i18n/locales/en.json) 与 [zh.json](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-restart-notice-topbar-pill/src/renderer/src/i18n/locales/zh.json) 中的 `auto.App.appBundleUpdated*` 词条。
- **单元测试**：更新 [AppBundleUpdatedBanner.test.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-restart-notice-topbar-pill/src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx)，覆盖无更新隐藏、更新后渲染大白话微胶囊、点击触发 `relaunchForUpdatedBundle`、点击关闭按钮不冒泡重启且同会话保持隐藏，以及在 `TitlebarMainStrip` 中的挂载表现。

## 验证结果

因宿主机 `pnpm` 返回 `ENOEXEC`，所有门禁均通过本地 `node` 脚本与 `./node_modules/.bin/` 直接执行并通过。

| 门禁项 | 执行方式 | 结果 |
| --- | --- | --- |
| 定向 Vitest | `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2` | 通过（2 文件 7/7 用例，含 `workbench-render-smoke.test.tsx` 4/4） |
| Web 类型检查 | `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json` | 通过（退出 0） |
| Lint 检查 | `./node_modules/.bin/oxlint --deny-warnings`（4 个 TS/TSX 改动文件） | 通过（0 警告 0 错误） |
| 格式检查 | `./node_modules/.bin/oxfmt --check`（6 个改动文件） | 通过（全部符合格式） |
