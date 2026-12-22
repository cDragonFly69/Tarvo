# 额度不足快捷切换账号 / 换模型面板升级报告

## 概述

本次升级将对话中遇到额度不足或限流提示时的切换入口，从单一的跳转入口升级为完整的桌面端快捷切换浮层（`NativeChatQuotaSwitchPopover`）。用户现在可以直接在报错行内点击「切换账号」或「换模型」，在原地完成账号/模型选择，并默认在切换后自动重试上一条失败消息。

## 核心改动

入口保留了 `NativeChatProviderFailureRow` 的无边框行内提示样式，当识别到额度不足或限流错误时，行内会分别提供「切换账号」与「换模型」轻量按钮，点击后直接打开新版快捷切换面板并定位到对应页签。非额度类错误（如登录态失效或官方客户端限制）仍保留原有切换入口。

- 新增 [NativeChatQuotaSwitchPopover.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/NativeChatQuotaSwitchPopover.tsx)：实现 `380px` 宽的桌面浮层，包含标题与副标题、右上角刷新额度与关闭按钮、双标签分段切换、实时搜索框、以及底栏「切换后自动重试上一条」复选框（默认勾选）与「切换并继续」主按钮。
- 新增 [use-quota-switch-state.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/use-quota-switch-state.ts)、[quota-switch-model.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/quota-switch-model.ts) 与 [quota-switch-store-items.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/quota-switch-store-items.ts)：负责状态管理、账号按剩余额度降序排列、最高余量账号自动标「推荐」并默认高亮、已用尽账号置灰禁用、实时搜索过滤、供应商分组，以及 `ArrowUp` / `ArrowDown`（跳过不可选项）/ `Enter` / `Esc` 键盘导航。
- 新增 [QuotaSwitchAccountsTab.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/QuotaSwitchAccountsTab.tsx) 与 [QuotaSwitchModelsTab.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/QuotaSwitchModelsTab.tsx)：分别渲染账号列表（头像、邮箱、5h/周余量与三态进度条、重置时间、底部「+ 添加新账号」入口与键盘提示）以及按供应商分组的模型列表（带品牌微图标与活跃账号实时余量徽标）。
- 更新 [NativeChatProviderFailureRow.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/NativeChatProviderFailureRow.tsx)、[native-chat-failure-actions-context.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/messages/notices/native-chat-failure-actions-context.ts) 与 [NativeChatUsageLimitActions.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-quota-exhausted-quick-switch-popover/src/renderer/src/components/native-chat/usage/NativeChatUsageLimitActions.tsx)：将当前会话的模型列表、当前模型与切换回调透传至失败行上下文，并在 `zh.json` 与 `en.json` 中补齐消费级双语文案。

## 验证结果

所有测试、类型检查与代码规范检查均在最终修改后通过，所有 Zustand selector 仅读取稳定引用，排序、过滤与分组逻辑均在 `useMemo` 与纯函数中完成。

- 审查加固（P1 + 3×P2）：透传真实会话环境 `target`（含 WSL 与远端环境），移除 `QuotaSwitchAccountsTab.tsx` 硬编码中文并接入 `zh.json` / `en.json`，为已用尽模型设置 `disabled: Boolean(stats.exhausted)`，并为 `handleConfirm` 补充 `try/catch` 友好错误提示与状态恢复。
- 定向 Vitest：执行 `./node_modules/.bin/vitest run --config config/vitest.config.ts src/renderer/src/components/native-chat/messages/notices/NativeChatQuotaSwitchPopover.test.tsx src/renderer/src/components/native-chat/messages/notices/NativeChatProviderFailureRow.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx`，3 个测试文件共 29 条用例全部通过（包含 `workbench-render-smoke.test.tsx` 4/4）。
- Web 类型检查：执行 `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`，退出码 0。
- 代码检查与格式化：对本次改动文件执行 `./node_modules/.bin/oxlint --deny-warnings` 与 `./node_modules/.bin/oxfmt --check`，均以 0 警告、0 错误通过。
