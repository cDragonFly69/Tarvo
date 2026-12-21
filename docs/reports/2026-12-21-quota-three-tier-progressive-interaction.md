# 左下角额度三层渐进式交互交付报告

本次在独立分支 `cDragonFly69/feat-quota-three-tier-progressive-interaction` 完成了侧边栏左下角额度的三层渐进式交互（方案 A + 可选临时固定图钉），在保留 Wave 21 极简 24px 微胶囊的同时恢复了高可读的单账号速览卡体验，并与完整多账号切换浮层打通为单一状态机。

## 改动摘要

侧边栏账号组件改为统一的 `popoverMode: 'closed' | 'summary' | 'switcher'` 单一浮层状态机，并增加本地持久化的 `pinQuotaSummary` 状态，保证任意时刻至多存在一个浮层、不出现双弹窗重叠。

- [SidebarAccountSwitcher.tsx](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx)：实现 L0 微胶囊悬停 180ms 浮出 L1 速览卡、220ms 安全 hover-bridge 移入保活与移出自动收起；单击微胶囊无论处于 `closed` 还是 `summary` 态均直接进入 L2 完整切换浮层，`Esc`、外部点击或再次单击关闭；共用同一 `Popover` 与平滑宽度过渡（272px 与 360px）。
- [SidebarAccountSummaryCard.tsx](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSummaryCard.tsx)：还原单账号高可读速览卡布局，包含当前服务商品牌标与名称、右上角图钉固定按钮与箭头、账号头像与邮箱、全部限额窗口及重置时间进度条（同时兼容 Codex/Claude 5h/每周/每月窗口与 Antigravity 多池窗口），以及底部 `切换账号 (N)` 原地展开入口。
- [sidebar-quota-pin-storage.ts](../../src/renderer/src/components/sidebar/chrome/sidebar-quota-pin-storage.ts)：提供带异常保护的 `localStorage` 持久化钩子（`tavro.sidebar.pin-quota-summary`，默认关闭）。
- [SidebarTavroAccountMenu.tsx](../../src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx)：在个人栏正上方增加零高度固定插槽 `data-sidebar-pinned-quota-slot`，固定态下将 L1 卡片以紧凑内联形态呈现于 `Seraph` 行正上方，同时保持微胶囊与设置齿轮在窄栏下不挤压。
- [en.json](../../src/renderer/src/i18n/locales/en.json) 与 [zh.json](../../src/renderer/src/i18n/locales/zh.json)：补充 `sidebar.quotaCard.pin` 与 `sidebar.quotaCard.unpin` 文案。
- [SidebarAccountSwitcher.test.tsx](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx)：补充三层渐进交互单测，覆盖悬停 180ms 展开与 220ms hover-bridge 收起、L1 原地切 L2 无双浮层、单击微胶囊直达 L2 及 `Esc`/复点关闭、固定图钉至左下角后抑制悬停重复弹出及取消固定、无账号隐藏与多窗口渲染。

## 验证结果

所有门禁均在本分支独立工作树内使用本地 `node` 与 `./node_modules/.bin/` 完成并全部通过。

- `vitest run --config config/vitest.config.ts`（`SidebarAccountSwitcher.test.tsx`、`SidebarToolbar.layout.test.tsx`、`sidebar-account-system-default.test.tsx`、`workbench-render-smoke.test.tsx`）：4 个文件 32 项测试全部通过（含工作台真渲染 4/4 无 React #185）。
- `tc:web`（经由 pnpm 12.18.0 JS 入口执行）：退出码 0。
- `oxlint --deny-warnings`（全部改动 TS/TSX 文件）：0 warnings、0 errors。
- `oxfmt --check`（全部改动 TS/TSX 文件）：格式全部合规。

本分支未执行 `git push`，未打包或覆盖 `/Applications/Tavro.app`。
