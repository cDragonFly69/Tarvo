# 新方案 A（仿 Codex 极简风）：项目+会话与 Bot+会话隔离及 3 层协作交互落地报告

本次交付在隔离工作区分支 `cDragonFly69/design-a-bot-project-ui` 上完成了主人确认的「新方案 A」UI 改造。所有改动严格限定在渲染层视图投影与交互组件，未改动底层 worktree、dispatch 与 JSONL 存储逻辑。

## 一、核心改动清单

本轮改造围绕顶部搜索栏归位、项目与 Bot 会话严格隔离、空白断层根治、左侧极简多 Bot 列表以及右侧 Bot 主舞台 3 层交互展开。

- **顶部搜索栏与项目标题行图标归位**：将 `SidebarNav.tsx` 顶部收束为纯全局搜索框；将 `SidebarProjectFilterButton`（项目切换/添加）与新建项目会话按钮（`SquarePen`）以及活跃项目筛选标签迁移至 `SidebarHeader.tsx` 的「项目」分组标题行右侧，视觉紧凑且无重复入口。
- **项目与 Bot 严格隔离及孤儿兜底**：在 `project-sessions-projection.ts` 与 `use-bot-listed-worktree-identities.ts` 中统一判定 worktree 归属，将活跃 Bot 托管或派发的子 worktree 彻底过滤出项目列表；若历史 Bot 已删除，其遗留会话安全兜底保留在原项目内并附带轻量 `Bot 历史` 徽章。
- **根治侧边栏空白断层（BUG-014）**：通过 `flattenProjectItemRows` 与 `ProjectFlatSessionList.tsx` 将同一项目下多个 worktree 折叠为单一 `project-sessions` 虚拟行，并将所有非 Bot 可见会话拍平为单一连续数组（置顶优先、按活跃时间倒序、默认前 5 条 + 「展开显示」），消除空 worktree 外壳与虚拟行间距叠加。
- **左侧极简 Bots 区与放开多 Bot 创建**：将 `SidebarBotsNavEntry.tsx` 改造为搜索框下方的轻量 `Bots` 分组，标题右侧提供 `+` 按钮直连 `NewBotDialog`（支持任意可用 Agent 与自由命名/职责）；每个 Bot 占干净的 1 行（头像、名称与单优先级状态圆点：需确认优先琥珀点、子进程运行中蓝点、空闲无点）。
- **右侧 Bot 主舞台 3 层递进交互**：在 `src/renderer/src/components/bots/dispatches/` 中实现第 1 层主聊天内联折叠活动条（`BotInlineDispatchesBar`）、第 2 层输入框正上方「需你确认」浮条（`BotComposerNeedsYouBar`）、第 3 层顶栏右上角 `派发会话 (N)` 按钮与滑出抽屉（`BotDispatchesDrawer`）以及钻入子会话后的顶部 `返回 <Bot 名称> 主聊天` 导航条（`BotSubsessionReturnBar`），并接入 `NativeChatPaneHeader.tsx` 与 `NativeChatStructuredSession.tsx`。
- **打通右侧既有事项详情（活动时间线 + 添加评论）与工作群阅读体验优化**：
  - 将 `BotDispatchesDrawer` 与既有右侧「事项详情（`BotItemView`）」打通，任务卡片支持一键打开对应事项的活动与评论面板（`openBotDispatchItemDetail`），也支持点击工作者胶囊/「实时会话 ›」直接钻入工作者会话并保留顶部 `返回 <Bot> 主聊天` 导航条（同步接入 `BotItemLinkChips.tsx` 工作者胶囊）。
  - 新增 `BotItemAcceptanceSummary.tsx` 替换 `BotItemView.tsx` 顶部默认展开的长 `description` / `doneMeans` 区域，默认折叠为单行摘要与展开按钮，把主体空间留给活动时间线与添加评论输入框。
  - 新增 `bot-item-activity-noise.ts` 与 `BotItemActivityNoiseGroup.tsx` 接入 `BotItemActivityList.tsx`，将 `Setup failed for worker ctx_...` 等非致命底层环境脚本噪音状态事件自动折叠为单行可展开提示，避免刷屏干扰工作群协作阅读。

## 二、侧边栏空白断层根因说明

按项目分组并隐藏 worktree 标题后，项目列表仍以 worktree 为单位生成虚拟行。没有会话的空 worktree 虽然在 `WorktreeCardSurface` 中返回 `null`，但外层 `renderWorktreeVirtualRow` 依然渲染了虚拟行容器并附加 `frame.after = 6px`（测量前默认估算高度 `116px`），导致多个空或被过滤 worktree 叠加出明显空白断层；同时非空 worktree 之间也因各自卡片外壳产生不均匀间距。

通过将每项目的全部 worktree 拍平为单一 `project-sessions` 虚拟行与单一连续会话列表容器，彻底消除了空壳节点与跨 worktree 额外底边距。该问题已按规范追加登记至 `docs/bug-checklist.md`（BUG-014）。

## 三、验证结果

全部格式化、静态检查、类型检查与新增 Vitest 回归测试均已执行并通过。

- **格式化与静态检查**：`oxfmt` 与 `oxlint` 覆盖全部 22 个修改/新增文件，结果 **0 warnings / 0 errors**。
- **Node 类型检查**：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 退出码 0，**0 errors**。
- **Web 类型检查**：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.web.json` 对本次触碰的全部文件 **0 新增错误**。
- **Vitest 单元与组件测试**：3 个测试文件共 8 个用例全部通过（`project-sessions-projection.test.ts`、`sidebar-nav-header-layout.test.tsx`、`bot-dispatches-interaction.test.tsx`），覆盖项目区过滤 Bot 派发会话与拍平无断层、顶部搜索栏与项目标题行图标归位、多 Bot 状态点优先级以及 3 层派发抽屉/钻入子会话交互。
