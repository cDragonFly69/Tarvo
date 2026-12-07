# 额度不足 1% 暂停时在输入框上方展示暂停原因提示

修复了会话因 1% 额度保护自动暂停后，输入框上方未展示暂停原因提示的问题。

## 改动内容

- `src/renderer/src/components/native-chat/composer/controls/native-chat-composer-notice.ts` 与 `NativeChatComposerNotices.tsx`：
  - 新增 `warning` 级别提示样式（琥珀色警示图标 `AlertTriangle` 与柔和边框底色），用于在输入框正上方清晰展示非致命暂停原因。
- `src/renderer/src/components/native-chat/usage/NativeChatInterruptedContinue.tsx`：
  - 当会话因 `usageReserveReached`（1% 额度保护）暂停，或 Codex 会话处于中断状态且当前 5 小时 / 周额度剩余 `<= 1%` 时，生成 `quotaReserveNotice`（包含暂停原因文案、预计重置时间、「重置后不继续 / 重置后自动继续」切换按钮以及主按钮「继续」）。
  - 点击「重置后不继续」后，底部弹出提示「已关闭自动续跑，额度重置后不会自动继续任务。」，同时提示条文字追加「· 额度重置后不会自动续跑」；点击「重置后自动继续」可随时恢复并弹出相应底部提示。
- `src/renderer/src/components/native-chat/messages/notices/use-native-chat-structured-pane-notices.ts`：
  - 将 `continuation.quotaReserveNotice` 接入输入框上方提示栏（`NativeChatComposerNotices`），用户切回或停留在被暂停的会话时可直接看到原因，开始新一轮后自动消失。
- `src/shared/native-chat/transcript/continuation/native-chat-usage-limit-cut.ts`：
  - 放宽 `usageLimitEndedTurn` 对 `reserve: true` 的判定，兼容取消触发瞬间 provider 返回 `completion` 的场景。

## 验证证据

- `oxfmt --write` 与 `oxlint`（5 个改动文件）：`0 warnings, 0 errors`。
- 已重新打包签名 `arm64` 版 `Tavro.app`，替换 `/Applications/Tavro.app`，清理 `dist/` 并重启打开。
