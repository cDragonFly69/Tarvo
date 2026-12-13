# Sidebar Bots 入口状态指示优化

将左侧导航栏 `Bots` 入口右侧原本模糊的「黄点 + 总数」胶囊（`● 1`），替换为与下方会话行一致的明确状态图标，避免把运行中、待确认和未读混在同一个数字徽章里造成视觉误判。

## 修改位置

- [SidebarBotsNavEntry.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/bots/SidebarBotsNavEntry.tsx)（分支 `cDragonFly69/rust-main-integration`）

## 状态映射

新的右侧状态区复用 [CompactAgentBrandAvatar.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx) 的统一视觉语义，去掉外层胶囊边框与通用黄点，仅在同类状态超过 1 个时补充数字：

- **运行中（working / monitoring）**：蓝色旋转加载图标（`Loader2`，`text-sky-500 animate-spin`）。
- **未读（unread）**：蓝色未读圆点（`bg-blue-600`），此前 `SidebarBotsNavEntry` 完全忽略了 `preview.unread`。
- **待处理 / 需确认（attention 且非 failed）**：琥珀色柔和圆底问号气泡（`MessageCircleQuestion`，`bg-amber-500/15 text-amber-500`）。
- **失败（failed）**：红色告警图标（`CircleAlert`，`text-destructive`）。
- **空闲**：无上述活跃状态时，仅保留原本低对比度的 Bot 总数。
- **悬停提示**：改为组件库 `Tooltip`，按行仅列出当前实际存在的非零状态，不再显示「0 项待确认」。

## 验证结果

在 `/Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration` 执行：

- `./node_modules/.bin/oxfmt --write src/renderer/src/components/bots/SidebarBotsNavEntry.tsx`：通过。
- `./node_modules/.bin/oxlint src/renderer/src/components/bots/SidebarBotsNavEntry.tsx`：0 warnings, 0 errors。
- `npm run tc:web`：通过。
