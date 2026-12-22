# 修复左下角额度微胶囊与速览卡只显示 Antigravity、不显示其他供应商额度

## 根因定位

左下角额度微胶囊（L0）与速览卡（L1）在多供应商同时登录时只显示 Antigravity，由两个问题叠加导致。第一，`use-sidebar-account-switcher.ts` 仅依赖 `ccSwitch.selection` 识别会话绑定供应商，未读取当前焦点标签的 `agentSessionAgent`，且无匹配时写死了 `hasAntigravity ? 'antigravity' : ...` 的硬编码回退。第二，`SidebarAccountSummaryCard.tsx` 仅接收单个 `activeProvider` 与 `currentAccount`，没有接收全部 `providers` 与 `accountsByProvider`，导致 L1 悬停与固定速览卡只能渲染单一供应商。

## 修复内容

- `src/renderer/src/components/status-bar/usage/use-active-session-quota-accounts.ts`：补充返回当前焦点会话的原始 `activeAgent`（只读 `string | null` 原语，避免 Zustand selector 派生引用）。
- `src/renderer/src/components/sidebar/chrome/use-sidebar-account-switcher.ts`：移除 `hasAntigravity` 硬编码回退；依次按 `ccSwitch` 路由与焦点会话 `activeAgent` 联动对应供应商，无绑定会话时按 `resolveTightestProvider` 自动选取剩余额度最紧的供应商。
- `src/renderer/src/components/sidebar/chrome/SidebarAccountSummaryCard.tsx`：扩展接收 `providers` 与 `accountsByProvider`，单供应商保持原样，多供应商时将焦点供应商置顶并在同一紧凑卡片内展示全部已登录供应商的活跃账号邮箱、计划标签与限额进度条。
- `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`：向 L1 传入全量已登录供应商与账号映射；多供应商时在 24px 微胶囊内补充 `+{N}` 紧凑指示并在 `title` 中汇总各供应商额度，保留全部 Wave 22 三层交互与图钉固定行为。
- `docs/bug-checklist.md`：追加 `BUG-069` 条目记录根因、修复、回归测试与重构约束。

## 验证结果

- 定向单元测试：`SidebarAccountSwitcher.test.tsx`、`SidebarToolbar.layout.test.tsx`、`sidebar-account-system-default.test.tsx`、`workbench-render-smoke.test.tsx`（4/4）全部通过。
- 类型检查：`config/tsconfig.tc.web.json` 退出 0。
- 代码质量与格式：改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 退出 0。
