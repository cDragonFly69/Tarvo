# 额度三处界面联动改造交付报告

## 一句话结论

已按确认后的草图完成侧边栏额度悬浮卡、输入框提供商栏以及选择提供商账号列表三处界面的改造，并通过格式化、静态检查、全量 Web 类型校验、单元测试及真实组件渲染截图验收。

## 改动内容

三处界面统一采用同一套剩余百分比色阶（`>60%` 绿色充足、`21%–60%` 琥珀偏低、`1%–20%` 红色紧张、`0%` 已耗尽告警），让多账号额度对比与输入框切号保持一致。

- **图 1（侧边栏额度悬浮卡）**：重构 `ProviderQuotaAccountControls.tsx` 与 `ProviderQuotaPopoverCard.tsx`。去掉原先看不到额度的纯邮箱下拉框以及「切换 / 推荐」按钮；顶部保留当前查看账号的官方会员套餐（`ULTRA` / `PRO` / `PLUS` / `TEAM` / `MAX 5×` / `FREE`）与详细 `5小时` / `每周` 重置倒计时，下方直接展开全部已登录账号列表，每行展示头像、邮箱、官方套餐徽章与独立着色的 `5h / 7d` 剩余额度，点击任意账号即可在顶部查看其详细重置时间。
- **图 2（输入框提供商栏）**：拆分 `NativeChatProviderQuotaFooter.tsx` 并更新 `NativeChatProviderField.tsx`。`5h` 与 `7d` 两个窗口数字改为各自按剩余百分比独立着色（例如 `5h 70%` 绿色、`7d 2%` 独立标红）；当 `7d` 跌破 `20%` 且比 `5h` 更紧张时，右上角徽章优先告警 `7d` 剩余或已耗尽状态。
- **图 3（选择提供商账号列表）**：新增 `provider-source-quota-views.ts` 与 `NativeChatModelSourceQuota.tsx`，更新 `NativeChatModelSourceList.tsx` 与 `NativeChatModelSources.tsx`。在分组标题右侧提供一键切换按钮（状态持久化至 `localStorage`），支持在「`5h / 7d` 双环」与「分模型 `5h / 7d` 胶囊（Antigravity 同屏展示 Gemini 与 Claude 各自的 `5h / 7d`）」两种视图间即时切换。

## 没做完什么

以下两项留待后续统一操作，不阻塞本次验收。

- 本次修改留在当前工作区未提交或推送，未重新打包本地桌面安装包。
- 离屏组件截图覆盖了三处组件的深色真实渲染，不替代真机打包后在多账号切换场景中的端到端交互验证。

## 验证与证据

9 个新增与修改文件全部通过格式化、静态检查、全量 Web 类型检查、3 组单元测试与 4 张组件截图渲染。

- 静态与格式检查：`oxfmt` 与 `oxlint` 对全部 9 个文件零警告零错误通过。
- 类型检查：`pnpm tc:web` 零错误通过。
- 单元测试：`provider-source-account-presentation.test.ts`、`provider-field-quota-summary.test.ts` 与 `provider-quota-account-availability.test.ts` 共 3 个文件 10 项用例全部通过。

![图 1 · 侧边栏多账号额度悬浮卡（深色）](assets/2026-12-09-quota-ui-three-surface-overhaul/status-bar__usage__ProviderQuotaRingRail--multiAccountPopoverCards.dark.png)

![图 2 · 输入框提供商栏独立着色（双池）](assets/2026-12-09-quota-ui-three-surface-overhaul/native-chat__session__options__controls__NativeChatProviderField--antigravityDualPool.dark.png)

![图 2 · 输入框提供商栏低额度告警](assets/2026-12-09-quota-ui-three-surface-overhaul/native-chat__session__options__controls__NativeChatProviderField--lowQuotaWarning.dark.png)

![图 3 · 选择提供商账号列表 5h/7d 双视图](assets/2026-12-09-quota-ui-three-surface-overhaul/native-chat__session__options__controls__NativeChatModelSources--withAccountQuotas.dark.png)

## 怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令，可复现静态检查、类型校验、单元测试与组件截图。

```sh
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm test \
  src/renderer/src/components/native-chat/session/options/controls/provider-source-account-presentation.test.ts \
  src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.test.ts \
  src/renderer/src/components/status-bar/usage/provider-quota-account-availability.test.ts --maxWorkers=2

NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:web
```

## 参考

核心改动位于 `src/renderer/src/components/status-bar/usage/ProviderQuotaAccountControls.tsx`、`src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderQuotaFooter.tsx`、`src/renderer/src/components/native-chat/session/options/controls/provider-source-quota-views.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceQuota.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx` 与 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx`。
