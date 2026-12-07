# 上下文环形指示器回退、底部缓存与速率显示及额度重置倒计时优化报告

## 一句话结论

已完成三项修改并通过静态检查、全量前端类型检查与组件夹具截图验证。上下文用量图标已恢复为原本的环形指示器，输入框底部右侧新增缓存命中量与 `tok/s` 速率显示，额度弹窗已为每个周期窗口和其他账号摘要胶囊补齐剩余重置倒计时。

## 做完了什么

本次修复覆盖用户指出的三处体验问题，均沿用现有语义令牌、国际化文案与数据源，不引入重复状态。

- **恢复上下文环形进度指示器**：在 `src/renderer/src/components/native-chat/usage/NativeChatContextUsageRing.tsx` 中移除此前切换为液体瓶的 `NativeChatContextVial` 分支，恢复原有环形 SVG 进度指示器，悬停与点击弹窗明细保持不变。
- **输入框底部右侧新增缓存与输出速率**：新增 `src/renderer/src/components/native-chat/usage/native-chat-turn-telemetry.ts`，从会话日志最新根轮次提取缓存读取量（`cacheReadInputTokens`）、缓存命中率与输出速率（`outputTokens / durationSec`），通过 `NativeChatStructuredComposerTransport` 传入 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`，在底栏右侧展示「缓存 xxx (xx%)」与「xx.x tok/s」（悬停可看完整明细）。
- **额度弹窗补齐每个窗口与其他账号的重置倒计时**：在 `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricsGrid.tsx` 中将原本每组只显示一个最近重置时间改为在每个窗口（如「5小时」和「每周」）进度条下方独立展示各自倒计时；在 `provider-quota-card-groups.ts` 与 `ProviderQuotaPopoverCard.tsx` 中为「其他账号」未满额摘要胶囊同步追加重置倒计时。
- **中英文文案补齐**：在 `src/renderer/src/i18n/locales/zh.json` 与 `src/renderer/src/i18n/locales/en.json` 中补齐底部缓存与速率文案。

## 没做完什么

- **本地桌面端未重新打包替换**：本次仅更新前端源码与组件夹具，未覆盖当前运行中的 `/Applications/Tavro.app`。如需在已安装桌面端立即生效，确认后重新打包安装即可。

## 证据

以下截图由 Chrome 组件夹具实时渲染，展示恢复后的环形上下文指示器以及 Antigravity / Codex 多账号额度弹窗中每个窗口与其他账号胶囊的重置倒计时。组件夹具仅覆盖渲染布局与计算逻辑，不代替完整桌面端打包验证。

![恢复后的上下文环形进度指示器](./assets/2026-12-06-context-ring-telemetry-and-quota-reset/native-chat__usage__NativeChatContextUsageRing--codexReference.dark.png)

![多账号额度弹窗重置倒计时](./assets/2026-12-06-context-ring-telemetry-and-quota-reset/status-bar__usage__ProviderQuotaRingRail--multiAccountPopoverCards.dark.png)

静态与类型检查结果如下：

- **格式与静态检查**：9 个新增与修改文件通过 `oxfmt` 与 `oxlint`，0 警告 0 错误。
- **前端类型检查**：全量 `pnpm tc:web` 通过，0 错误。

## 用户怎么自己复核

在仓库根目录运行以下命令，可重新渲染对应夹具截图并校验前端类型检查。

```bash
node config/scripts/component-fixtures/fixtures-shot.mjs \
  native-chat/usage/NativeChatContextUsageRing \
  status-bar/usage/ProviderQuotaRingRail \
  --theme dark

npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 参考

- 上下文指示器与底部遥测：`src/renderer/src/components/native-chat/usage/NativeChatContextUsageRing.tsx`、`src/renderer/src/components/native-chat/usage/native-chat-turn-telemetry.ts`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`
- 额度弹窗重置倒计时：`src/renderer/src/components/status-bar/usage/ProviderQuotaMetricsGrid.tsx`、`src/renderer/src/components/status-bar/usage/provider-quota-card-groups.ts`、`src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`
