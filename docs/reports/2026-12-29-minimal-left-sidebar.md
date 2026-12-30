# 左侧栏极简重设计（ChatGPT × Kettu 风格）

本次在独立分支 `cDragonFly69/feat-minimal-left-sidebar` 上完成了左侧栏的极简重设计，覆盖顶栏导航恢复、无边框主操作区、智能体列表与右侧目录页、无图标会话行与极简时间戳、静默项目标题以及单行底部栏。深浅双主题均已在真实 Electron 构建中完成交互与截图验证。

## 改动摘要

顶栏与主操作区去掉了拥挤的图标堆叠，恢复了清晰的历史导航与双行无边框入口。智能体区在保持侧栏简洁的同时，通过右侧主区域目录页承载全部智能体与群组。

- **顶栏历史导航**：在 `TitlebarLeftControls.tsx` 中移除了 `compactTopBar` 对前进/后退按钮的屏蔽，保留侧栏开关、`< >` 历史导航与 Tavro ↔ TCode 切换，并将 `bots` 视图接入工作区导航历史。
- **无边框新对话与搜索**：在 `SidebarNav.tsx` 中移除了品牌行右侧的挤压按钮，在 `SidebarModeBrand` 下方改为两行无边框 `h-8 rounded-lg` 入口（新对话、搜索 + 平台快捷键提示）。
- **智能体列表与右侧目录页**：在 `SidebarBotsNavEntry.tsx` 中移除 `<BotProviderBrandIcon />`，侧栏最多展示 4 个智能体（始终包含当前激活智能体），并在其后新增“全部智能体”入口，点击后在右侧主区域打开 `BotsDirectoryPage.tsx`（`activeView === 'bots'`），支持搜索、新建与点击直达对话。
- **会话列表去图标与极简时间**：在 `worktree-card-compact-agent-row.tsx`、`CompactAgentBrandAvatar.tsx` 与 `CompactAgentRowQuickActions.tsx` 中，平铺会话列表不再渲染左侧模型图标和 Bot 徽标；静息态右侧展示 `11px tabular-nums` 低对比度相对时间，悬停时时间平滑淡出，Kettu 四图标操作条以柔和渐变遮罩浮现且不引起文字抖动。
- **静默项目标题与单行底栏**：在 `SidebarHeader.tsx` 与 `SidebarSectionHeader.tsx` 中将项目标题统一为 `11.5px` 低对比度样式，辅助操作静息隐藏、悬停或聚焦显隐（激活筛选时保持可见）。底部栏调整为 `h-11` 单行布局：左侧仅保留圆形头像与 1 个主额度环（移除用户名截断文案与 `+N` 溢出胶囊，弹窗仍展示全部账号），右侧将单图标 `Globe` 代理按钮紧邻设置齿轮放置。
- **浅色与深色视觉协调**：更新 `main.css` 浅色侧栏底色为 `#f7f7f8` 并微调悬停与分隔线层次，深色保持 Kettu 黑曜石质感。

## 自动化验证

所有类型检查、翻译覆盖、格式与静态检查及受影响单测均已通过。

- `pnpm tc:node` 与 `pnpm tc:web` 通过。
- `pnpm verify:localization-coverage` 通过，并同步补齐 `en.json` 与 `zh.json` 的新文案。
- `oxfmt --check` 与 `oxlint --deny-warnings` 对全部涉及文件返回 0 警告、0 错误。
- 10 个 Vitest 套件共 60 项测试全部通过（含 `TitlebarLeftControls.test.tsx`、`SidebarBotsNavEntry.test.tsx`、`BotsDirectoryPage.test.tsx`、`SidebarNav.test.tsx`、`SidebarTavroAccountMenu.test.tsx`、`SidebarAccountSwitcher.test.tsx`、`sidebar-account-system-default.test.tsx`、`CompactAgentBrandAvatar.test.tsx`、`ProjectFlatSessionList.selection.test.tsx` 与 `workbench-render-smoke.test.tsx` 4/4）。

## 代码审查加固项

复核阶段完成了七项精准修复，并同步补齐回归测试与单复数文案：

- **快捷操作条无缝渐变**：在 `CompactAgentRowQuickActions.tsx` 中让选中态渐变匹配 `--worktree-sidebar-active`，非选中悬停态匹配 `--worktree-sidebar-accent`，消除色块接缝。
- **异步打开智能体与异常兜底**：在 `BotsDirectoryPage.tsx` 与 `SidebarBotsNavEntry.tsx` 中改为等待 `openBotHomeTab` / `openBotGroup` 结果后再调用 `revealBotHome()`，失败时通过 `toast.error(botErrorMessage(err))` 提示且不强制切换视图。
- **移除重叠历史徽标**：在 `ProjectFlatSessionList.tsx` 中移除覆盖在右侧时间戳之上的绝对定位 `data-bot-history-badge`。
- **静默项目标题栏边角交互**：在 `SidebarHeader.tsx` 中让非紧凑模式下的活动按钮同样在静息态淡出，并为项目筛选按钮补充 `has-[[data-state=open]]:opacity-100` 以防弹窗打开期间按钮消失。
- **清除目录页残留高亮与 `Escape` 返回**：在 `WorktreeList.tsx` 与 `focused-agent-row-highlight.ts` 中于 `activeView === 'bots'` 时清空项目卡片与会话行高亮；在 `BotsDirectoryPage.tsx` 中支持 `Escape` 关闭目录页并补齐英文 `_one` / `_other` 单复数键。

## Electron 实测与截图证据

通过 `pnpm run build:electron-vite:parallel` 构建后，使用隐藏窗口（`TAVRO_BACKGROUND_LAUNCH=1`）、独立 `--user-data-dir` 与 `--use-mock-keychain`（保留真实 `HOME`）启动 Electron，在 `1280 × 800` 视口下实测深色与浅色主题。运行期间 `pageerror`、`ErrorBoundary` 与 `React #185` 均为 0。

| 场景                      | 深色主题                                                                                    | 浅色主题                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 默认左侧栏                | [dark-default.png](assets/2026-12-29-minimal-left-sidebar/dark-default.png)                 | [light-default.png](assets/2026-12-29-minimal-left-sidebar/light-default.png)                 |
| 展开对话行（静息 + 选中） | [dark-sessions-rest.png](assets/2026-12-29-minimal-left-sidebar/dark-sessions-rest.png)     | [light-sessions-rest.png](assets/2026-12-29-minimal-left-sidebar/light-sessions-rest.png)     |
| 展开对话行（悬停 4 图标） | [dark-sessions-hover.png](assets/2026-12-29-minimal-left-sidebar/dark-sessions-hover.png)   | [light-sessions-hover.png](assets/2026-12-29-minimal-left-sidebar/light-sessions-hover.png)   |
| 全部智能体目录页          | [dark-bots-directory.png](assets/2026-12-29-minimal-left-sidebar/dark-bots-directory.png)   | [light-bots-directory.png](assets/2026-12-29-minimal-left-sidebar/light-bots-directory.png)   |
| 底部单额度环弹窗          | [dark-quota-popover.png](assets/2026-12-29-minimal-left-sidebar/dark-quota-popover.png)     | [light-quota-popover.png](assets/2026-12-29-minimal-left-sidebar/light-quota-popover.png)     |
| 底部头像账号菜单          | [dark-account-popover.png](assets/2026-12-29-minimal-left-sidebar/dark-account-popover.png) | [light-account-popover.png](assets/2026-12-29-minimal-left-sidebar/light-account-popover.png) |
| 代理图标打开网络面板      | [dark-proxy-panel.png](assets/2026-12-29-minimal-left-sidebar/dark-proxy-panel.png)         | [light-proxy-panel.png](assets/2026-12-29-minimal-left-sidebar/light-proxy-panel.png)         |
