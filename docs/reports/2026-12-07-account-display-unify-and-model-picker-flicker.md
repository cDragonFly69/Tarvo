# 账号显示统一与切换供应商选模型防闪烁修复

统一了左下角额度弹窗与输入栏账号显示的命名来源，并消除了切换供应商/账号后选择同一模型时的列表卸载闪烁。

## 改动内容

1. **账号显示统一**（`provider-quota-ring-accounts.ts`、`use-active-session-quota-accounts.ts`、`ProviderQuotaRingRail.tsx`）：
   - 新增 `useSystemDefaultQuotaEmails`，从 `ccSwitch.accounts` 读取 Codex / Claude 系统默认账号的实际登录邮箱（与输入栏供应商列表同源），同时回退使用当前会话绑定的 `sessionActiveAccount.email`。
   - 托管账号统一改用 `getManagedAccountInlineLabel`，系统默认账号优先显示真实邮箱而非 `System Default`。
2. **切换供应商后选同模型不闪烁**（`NativeChatSessionOptionPopover.tsx`、`NativeChatModelRoutePicker.tsx`、`NativeChatModelCombobox.tsx`、`use-antigravity-provider-sources.ts`）：
   - 移除 `NativeChatModelRoutePicker` 与 `NativeChatModelCombobox` 上随 `providerId` / `brand` 变化而强制重建组件的 `key`，改为受控同步品牌与当前供应商，避免切供应商时整列表卸载重挂载。
   - 为 Antigravity 正确传入 `activeProviderId` 作为 `currentProvider`，并在同客户端切换账号时保留当前模型选中态，不再先失焦再闪回。
   - 已有模型列表时后台静默刷新，不再把 `loading` / `busy` 覆盖在已渲染的模型列表上。

## 验证证据

- `oxfmt --write` 与 `oxlint`（7 个改动文件）：`0 warnings, 0 errors`。
- `npm run tc:web`：7 个改动文件零 TypeScript 报错。
