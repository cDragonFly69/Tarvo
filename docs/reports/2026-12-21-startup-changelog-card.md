# 启动更新日志卡片报告

日期：2026-12-21

范围：新增内置本地结构化更新日志、左下角锚定非阻塞启动卡片与三态启动展示策略，并在更新中心保留手动重新打开入口。

## 结论

应用现在每次冷启动都会按持久化策略在左下角展示更新日志卡片，默认“每次显示”，不会出现全屏遮罩或阻塞主界面；本地构建或离线拉不到 GitHub Release 时自动使用内置的 Wave 10–15 更新记录，拉取成功时远端说明与内置历史并列展示。卡片右上角与底部均可关闭，Esc 也可关闭，关闭后同一启动会话不再自动弹出；更新中心底部提供“更新日志”入口可随时重新打开。

## 实现摘要

**内置更新日志源。** 新增 `src/renderer/src/data/local-changelog.ts`，按倒序整理 Wave 15 DeepSeek 状态栏与 Antigravity 凭据槽位、Wave 14 TCode 全工作台主题同步与思考等级修复、Wave 13 Worker 额度智能切换与环境检测一键恢复、Wave 12 聊天排版、Wave 11 网络与代理/设置页重组/内存瘦身、Wave 10 TCode OpenIDEA 还原与渲染优化。`startup-changelog-model.ts` 负责版本识别、本地构建标记提取、Markdown 条目解析，以及远端 Release 与内置记录的合并选择。

**三态展示策略。** 新增 `startup-changelog-policy.ts`，用 `tavro.startupChangelogPresentation.v1` 持久化 `always` / `on-update` / `off`，默认 `always`。`on-update` 兼容现有 `tavro.lastSeenAppVersion.v1` 记录，并支持本地同基线新构建识别与更新器待显示说明。

**左下角非阻塞卡片。** 新增 `StartupChangelogCard.tsx` 与轻量外部 store，挂载在 `AppRootSurfaces`，替代旧的全屏居中 `PostUpdateChangelogDialog`。卡片使用 `fixed bottom-4 left-4`、原生按钮与滚动列表，无 Dialog 与遮罩，支持三态分段切换与关闭。

**随时重开入口。** `AgentCliUpdateCenterBody` 底部新增“更新日志”按钮，经 `UpdateCenterPanel` 传入侧栏账号菜单、更新图标、App Rail、状态栏与设置页内联更新中心，点击后关闭更新中心并打开卡片。

## 验证记录

- 新增与关联 Vitest 4 个文件 23 项全部通过：`startup-changelog-model.test.ts`、`startup-changelog-policy.test.ts`、`StartupChangelogCard.test.tsx`、`AgentCliUpdateCenterBody.test.tsx`。
- 关联侧栏与设置页测试 4 个文件 35 项全部通过。
- `workbench-render-smoke.test.tsx` 4/4 通过，无 ErrorBoundary、无 React #185、无 pageerror。
- `node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json` 退出 0（先构建 process-host dist）。
- 改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均通过。

## 未做项

未执行 `git push`，未在本分支打包或覆盖 `/Applications/Tavro.app`。未在真实 Electron 窗口中做人工截图验收。
