# 侧边栏会话节点状态与未读高亮优化

优化了左侧工作区会话列表右侧的状态图标与标题对比度，去掉已完成节点的绿色对勾，使「已完成未读」「已完成已读」「进行中」「失败」四种状态一目了然。

## 改动内容

- `src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx`：
  - 已完成且未读（`done` + `unread`）：仅显示无光晕的深蓝色未读圆点（`bg-blue-600`，贴合 Codex 风格），时间标签同步高亮为蓝色（`text-blue-600 dark:text-blue-400`），悬停圆点保留状态提示 Tooltip。
  - 已完成且已读（`done` + `!unread`）：直接不显示状态圆点，仅保留时间标签。
  - 未发送草稿（方案 A）：在右侧时间左侧显示极简铅笔图标 `PenLine`（`text-muted-foreground/80`），悬停 Tooltip 显示「草稿」与草稿前 60 字预览；当前聚焦会话不显示，切走后自动出现。
  - 失败（`failed`）：将 `CircleX` 叉号替换为红色感叹号 `CircleAlert`（`text-destructive`）。
  - 进行中（`working` / `monitoring`）：保持蓝色旋转加载图标 `Loader2`。
- `src/renderer/src/components/sidebar/workspace-card/activity/use-compact-agent-draft-state.ts` & `worktree-card-compact-agent-row.tsx`：
  - 通过 `useSyncExternalStore` 订阅对应会话的草稿存储（含文本与粘贴图片），当前聚焦行跳过订阅以避免输入时侧边栏闪动。
  - 拉开标题视觉层级：未读与需确认行使用 `font-semibold text-foreground`，进行中行使用 `font-medium text-foreground`，当前选中行使用 `text-foreground`，有未发送草稿的行使用 `text-foreground/90`，已完成且已读的普通行降为柔和灰色 `text-muted-foreground`。

## 验证证据

- `oxfmt --write` 与 `oxlint`（2 个改动文件）：`0 warnings, 0 errors`。
- Vitest：`src/renderer/src/components/sidebar/workspace-card/activity/compact-agent-status-presentation.test.ts` 4/4 用例通过。
- 组件渲染截图（`sidebar/workspace-card/activity/CompactAgentBrandAvatar:allStates`）：

![侧边栏会话状态标识](./assets/2026-12-07-sidebar-session-status-indicators.png)
