# 模型切换提示延后至发送时显示与账号角标仅显示可用数

## 一句话结论

已完成两项体验优化并通过单元测试、类型检查、静态检查与浅色/深色组件截图验收。聊天时间线中的模型与思考等级变更分割线现在只在消息实际发出时展示最终生效的那一条；侧边栏额度圆环角标及悬浮卡头部计数统一仅统计当前仍有剩余额度且状态正常的可用账号数。

## 做完了什么

本次改动覆盖桌面端与移动端共享的时间线投影逻辑，以及侧边栏额度圆环的账号可用性统计，未改动日志持久化格式，既有历史会话打开后也会自动按新规则收敛显示。

- **未发送的模型与思考等级切换不再露出**：在 `src/shared/native-chat/transcript/notices/native-chat-model-selection-rows.ts` 新增投影收敛规则并接入 `src/shared/native-chat/transcript/events/native-chat-event-plan.ts`。仅切换模型、思考等级或供应商而未发出消息时，对应提示行保持隐藏；连续多次切换后再发送，只保留最后生效的一条；切走后又切回已显示的同一配置时，两条冗余提示一并隐藏。
- **回合进行中切换与空会话体验同步对齐**：在 `src/shared/native-chat/transcript/turns/native-chat-turn-grouping.ts` 将回合进行中写入的线程级模型切换记录顺延到当前回合结束后、下一条已发消息之前，避免打断正在生成的回复；在 `src/renderer/src/components/native-chat/session/status/native-chat-view-state.ts` 调整空会话判定，确保新会话里只切换模型而不发送消息时仍停留在空态欢迎页。
- **账号角标统一只统计当前可用账号**：在 `src/renderer/src/components/status-bar/usage/provider-quota-account-availability.ts` 集中定义账号可用性判定（排除不可用、无缓存失败、尚未拉取完成以及任一跟踪窗口剩余为 `0%` 的耗尽账号；Antigravity 同步跟踪圆环对应的 Gemini 额度池），并由 `provider-quota-ring-accounts.ts` 与 `ProviderQuotaRing.tsx` 统一复用。同时拆分 `ProviderQuotaRingItem.tsx` 与 `provider-quota-ring-fixture-data.ts`，满足单文件行数限制。
- **冷启动未完成拉取前不闪烁假 `0`**：在 `ProviderQuotaRingItem.tsx` 与 `ProviderQuotaPopoverCard.tsx` 增加已落盘读数判断 `hasAnySettledQuotaAccount`，至少有一个账号返回额度或失败状态后才展示角标数字，且 `0` 可用时不再误用绿色样式。

## 没做完什么

以下两项留待后续统一操作，不阻塞本次交付验证。

- 本次修改留在当前工作区未提交或推送，且保留了工作区中其他会话正在进行的无关改动未触碰。
- 未重新打包本地桌面安装包，重启本地开发构建或重新打包后即可在桌面端看到实时效果。

## 验证与证据

定向格式化与静态检查、Web 与 Node 双端类型检查、5 组共 14 项单元测试以及 4 张离屏组件截图全部通过。单元测试覆盖时间线投影逻辑与可用账号统计边界，离屏组件截图证明浅色和深色主题下的真实排版与角标配色，不替代真实应用内发送消息的端到端测试。

- 静态与格式检查：17 个新增与改动文件通过 `oxfmt` 与 `oxlint`（0 warnings, 0 errors）。
- 类型检查：`pnpm tc:web` 与 `pnpm tc:node` 均零错误通过。
- 单元测试：5 个测试文件共 14 项用例全部通过，涵盖 `native-chat-model-selection-rows.test.ts`、`native-chat-view-state.test.ts`、`cc-switch-model-selection-history.test.ts`、`provider-quota-account-availability.test.ts` 与 `quota-visual-spec.test.ts`。

![模型切换仅在发送时显示（浅色）](assets/2026-12-08-model-notice-and-available-account-badge/native-chat__messages__notices__NativeChatNoticeRow--deferredModelSelectionTranscript.light.png)

![模型切换仅在发送时显示（深色）](assets/2026-12-08-model-notice-and-available-account-badge/native-chat__messages__notices__NativeChatNoticeRow--deferredModelSelectionTranscript.dark.png)

![账号角标仅显示当前可用数（浅色）](assets/2026-12-08-model-notice-and-available-account-badge/status-bar__usage__ProviderQuotaAvailableBadge--railAvailableAccountBadges.light.png)

![账号角标仅显示当前可用数（深色）](assets/2026-12-08-model-notice-and-available-account-badge/status-bar__usage__ProviderQuotaAvailableBadge--railAvailableAccountBadges.dark.png)

## 怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令，可复现单元测试、类型检查与组件截图渲染。

```sh
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm test \
  src/shared/native-chat/transcript/notices/native-chat-model-selection-rows.test.ts \
  src/renderer/src/components/native-chat/session/status/native-chat-view-state.test.ts \
  src/renderer/src/components/status-bar/usage/provider-quota-account-availability.test.ts \
  src/renderer/src/components/status-bar/usage/quota-visual-spec.test.ts --maxWorkers=2

NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:web && \
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:node
```

## 参考

核心改动位于 `src/shared/native-chat/transcript/notices/native-chat-model-selection-rows.ts`、`src/shared/native-chat/transcript/events/native-chat-event-plan.ts`、`src/shared/native-chat/transcript/turns/native-chat-turn-grouping.ts`、`src/renderer/src/components/native-chat/session/status/native-chat-view-state.ts`、`src/renderer/src/components/status-bar/usage/provider-quota-account-availability.ts`、`src/renderer/src/components/status-bar/usage/ProviderQuotaRingItem.tsx` 与 `src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`。
