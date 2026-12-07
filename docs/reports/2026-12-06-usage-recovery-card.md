# 额度保护暂停提示卡片优化

本次依据 `gemini-frontend-design` 与仓库设计规范 `docs/STYLEGUIDE.md`、`docs/styleguide/native-chat.md`，对聊天区额度保护暂停提示卡片进行了视觉层级、交互平衡与文案去重优化。所有改动均复用现有语义 token 与 shadcn 基础组件，兼容深色与浅色主题以及窄栏容器。

## 主要改动

这次优化解决了原卡片信息重复、视觉层次平淡和底部控件高度失衡三个问题。

- 标题与元信息分层并去重：在 `src/renderer/src/components/native-chat/usage/NativeChatUsageLimitRow.tsx` 中，将恢复模式下的标题与状态元信息拆分为清晰的两行结构，标题使用 `text-chat-foreground-strong`，元信息使用 `text-muted-foreground` 与 `tabular-nums`，不再与右侧工具图标挤在同一行。
- 精简中英文文案：将文案拼装抽离至 `src/renderer/src/components/native-chat/usage/native-chat-usage-limit-row-words.ts`，并同步更新 `src/renderer/src/i18n/locales/zh.json` 与 `src/renderer/src/i18n/locales/en.json`。副标题仅保留预计重置时间（如 `预计 23:45 重置`），去除多余的原因复述与操作说明句。
- 语义化卡片表面与图标容器：为激活态恢复卡片应用 `rounded-xl`、`shadow-xs`、`border-status-warning-border` 以及基于 `color-mix(in srgb, var(--status-warning) 5%, var(--card))` 的低饱和度暖色底面，并把状态图标置于 `size-7 rounded-lg` 语义底槽中，深浅主题自动适配。
- 极简底部操作区：在 `src/renderer/src/components/native-chat/usage/NativeChatUsageRecoveryChoice.tsx` 中移除了“切换 API 或模型”按钮及常规状态下的底部提示句，仅保留左侧“恢复后自动继续 / 手动继续”分段切换器（`min-h-7`）与右侧“继续”按钮（`size="xs"`）；仅当自动继续异常停止时显示简短警示。

## 渲染效果

以下截图均由 `node config/scripts/component-fixtures/fixtures-shot.mjs` 在 220px、320px 与 600px 三档容器宽度下生成，已验证无横向溢出。

### 深色主题（自动继续模式）

![深色主题自动继续](assets/2026-12-06-usage-recovery-card/native-chat__usage__NativeChatUsageLimitRow--reserveAutomatic.dark.png)

### 浅色主题（手动继续模式）

![浅色主题手动继续](assets/2026-12-06-usage-recovery-card/native-chat__usage__NativeChatUsageLimitRow--reserveManual.light.png)

## 验证记录

全部格式、静态检查、类型检查与组件快照交互测试均已通过。

- 格式化与代码检查：`./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint` 检查 3 个修改文件，0 warnings、0 errors。
- 渲染进程类型检查：`./node_modules/.bin/tsc -p config/tsconfig.tc.web.json --noEmit` 退出码 0。
- 组件视觉与交互快照：`reserveAutomatic`、`reserveManual`、`automaticStopped`、`choseManual` 四个 fixture 的深浅双主题共 8 张截图生成成功，`choseManual` 的点击切换与零溢出断言通过。
