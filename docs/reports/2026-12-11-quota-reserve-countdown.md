# 额度保护提示条补充实时重置倒计时

本次改动在输入框上方的额度保护提示条中补充了实时倒计时（例如 `2小时 30分钟后重置 · Resets 3:08`），并按分钟/小时边界自动刷新，不再只显示静态重置时刻。

## 变更文件

- `src/renderer/src/components/native-chat/usage/quota-reserve-composer-notice.ts`：复用 `formatResetsInCaption` 生成带本地化单位的剩余时长文案，与精确重置时刻并列展示。
- `src/renderer/src/components/native-chat/usage/NativeChatInterruptedContinue.tsx`：接入 `useResetCountdownClock` 与 `useIntlLocale`，在额度保护暂停期间按边界自动驱动倒计时刷新，非暂停状态零定时器开销。

## 验证证据

- `pnpm tc:web`：通过。
- `pnpm exec oxfmt --write`、`pnpm exec oxlint`（上述 2 个文件）：0 warnings，0 errors。
