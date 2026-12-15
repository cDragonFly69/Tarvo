# 侧边栏模式滑块、动态标题与 Bot 行状态动效

按定稿草图在集成分支落地了 Tavro / TCode 双图标分段滑块与动态品牌标题，并把 Bots 列表收敛为纤细的透明行和紧凑状态区。实现复用了既有 `toggleCodeMode` 状态逻辑、`useBotPreviewFacts` 与 `useLiveWorkspaceStatuses` 的真实 worker 状态数据，没有改动 `14f2923a2` 的底栏、更新按钮、额度环、账号模式修复，也没有触碰 Rust 性能优化代码。

## 实现内容

- 用 `SidebarModeSlider` 替换原带文字的 `</> Code 模式` 按钮，56×26px 圆角轨道配双图标按钮和 200ms 平移滑块，左格为双气泡（Tavro 对话模式），右格为 `</>`（TCode 代码模式）。两格都只在目标模式不同时调用既有 `toggleCodeMode()`，因此快捷键、未保存草稿保护和持久化保持一致。
- 品牌标题拆为 `SidebarBrandTitle`，随 `useCodeMode().visible` 在 `Tavro` 与 `TCode` 之间同步切换，并保留右键隐藏标题菜单。
- 为 256px 最小侧栏收紧标题栏控件：标题内边距缩到 2px，折叠按钮在精确指针下为 26px，前进/后退按钮为 24px；粗指针设备保留原 44px 热区。按宽度核算，红绿灯占位 74px、标题约 42px、折叠 26px、滑块 60px、前进/后退 52px，合计约 254px，可完整露出且不挤压。
- `SidebarBotsNavEntry` 的 Bot 行改为 30px 高、8px 圆角、默认透明、紧凑内边距 `px-1.5` 的轻量行，名称 `truncate` 单行省略，仅 hover/选中态显示克制底色。
- 扩展 `useBotPreviewFacts`，在保留滚动汇总状态的同时暴露 Bot 自身状态 `own` 与下属运行中 worktree 计数 `activeWorkerCount`。worker 状态统一经 `useLiveWorkspaceStatusMap`（对齐 `useLiveWorkspaceStatuses`）按 `isWorktreeHostDisconnected` 过滤远端断连主机，计数由 `countRunningBotWorkers` 计算，并在 `bot.paused` 时固定为 0。
- 新增 `BotActivityIndicator`：Bot 自身 `working`/`monitoring` 显示 12px 蓝色转圈，提示「Bot 正在工作中」；空闲但有未读或待查看时保留静态蓝色圆点；完全空闲不渲染。下属运行中数量大于 0 时显示琥珀色 3×3 九宫格逐格脉冲微胶囊与等宽数字（如 `▦ 3`，提示「3 个工作对话运行中」），数量为 0 时不渲染；两者同时存在时按 `[▦ 3] [蓝色转圈]` 并排显示。状态提示只保留 `aria-label` 与 Radix `TooltipContent`，不再叠加原生 HTML `title` 以免双重提示；原未使用的 `resolveMinimalBotDotStatus` 已移除，相关测试迁移至 `resolveBotRowStatusMark`。

## 改动文件

- 新增：`src/renderer/src/components/code-mode/SidebarModeSlider.tsx`、`src/renderer/src/app-shell/chrome/SidebarBrandTitle.tsx`、`src/renderer/src/components/bots/BotActivityIndicator.tsx`
- 修改：`src/renderer/src/app-shell/chrome/TitlebarLeftControls.tsx`、`src/renderer/src/assets/main.css`、`src/shared/bots/bot-sidebar-workspaces.ts`、`src/renderer/src/components/bots/use-bot-worker-statuses.ts`、`src/renderer/src/components/bots/use-bot-sidebar-arrangement.ts`、`src/renderer/src/components/bots/BotCollapsedPreview.tsx`、`src/renderer/src/components/bots/SidebarBotsNavEntry.tsx`
- 删除：`src/renderer/src/components/code-mode/CodeModeToggle.tsx`（由 `SidebarModeSlider` 取代）
- 新增测试：`src/renderer/src/app-shell/chrome/SidebarModeChrome.test.tsx`、`src/renderer/src/components/bots/BotActivityIndicator.test.tsx`、`src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx`、`src/renderer/src/components/bots/bot-worker-activity.test.tsx`（含远端断连 worker 过滤与暂停 Bot 归零用例）
- 更新测试：`src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx`（迁移至 `resolveBotRowStatusMark`）、`src/renderer/src/components/sidebar/worktree-list/viewport/VirtualizedWorktreeViewport.mount.test.tsx`（补齐新 hook 的 mock）

## 验证结果

- `npm run tc:web`：通过，退出码 0。
- `oxfmt --check`：10 个改动/新增 TypeScript 文件全部通过。
- `oxlint`：10 个改动/新增 TypeScript 文件 0 warning、0 error。
- 定向 Vitest（9 个测试文件，29 个用例）全部通过，覆盖模式滑块切换与标题联动、自身工作中蓝色转圈、下属计数 >0 九宫格+数字、计数为 0 隐藏、并排顺序、未读/待查看静态蓝点、远端断连 worker 过滤与暂停 Bot 归零，以及既有 `sidebar-nav-header-layout`、`SidebarToolbar.layout`、`SidebarAccountPopoverCard`、`SidebarAccountSwitcher`、`bot-dispatches-interaction` 测试。
- `VirtualizedWorktreeViewport.mount.test.tsx`（渲染 `SidebarBotsNavEntry`）：1/1 通过；`BotRowActivityLine.test.tsx` 与 `bot-sidebar-attention.test.ts` 同时通过。
- 已知基线问题：`src/renderer/src/app-shell/chrome/AppShellLeftColumn.test.tsx` 在干净 `HEAD`（`14f2923a2`）上同样 3 个用例失败，与本次改动无关，未修改该测试。
