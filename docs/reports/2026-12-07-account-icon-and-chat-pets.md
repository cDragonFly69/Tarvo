# 左侧栏账号图标优化与聊天界面小宠物开关及数量配置

本次改动完成了两项界面优化：一是将左侧栏底部的账号图标放大并与上方配额环保持一致的 36px 圆形视觉体量；二是在「设置 → 聊天界面」新增了聊天小宠物的总开关（默认开启）和显示数量切换（1 个 / 2 个 / 5 个）。

## 改动摘要

左侧栏账号图标原先在未登录时使用 24px 的 `CircleUserRound` 图标，在已登录时使用 32px 的头像，整体明显小于上方 36px 的配额环。现在未登录状态改为 36px 圆形轮廓容器配 20px `UserRound` 图标，已登录头像同步放大为 36px（`size-9`），在浅色和深色主题下都与上方配额环对齐。

聊天输入框上方的像素小宠物此前默认显示 5 只（Clawd、Cat 加 3 只迷你蟹），且只能在「外观」设置里开关，无法在「聊天界面」关闭或调整显示数量。现在新增了 `nativeChatPixelCompanionCount` 全局配置（支持 `1 | 2 | 5`，默认 `5`），并在「设置 → 聊天界面」增加了「聊天小宠物」设置组，提供「显示小宠物」开关（默认开启）和「显示数量」分段选择（1 个 / 2 个 / 5 个）。同时，在聊天输入框上方右键点击小宠物区域也会同步循环切换 `5 / 2 / 1` 并持久化到设置。

涉及文件：

- `src/renderer/src/components/app-rail/AppRailAccountMenu.tsx`
- `src/shared/native-chat/settings/native-chat-appearance-settings.ts`
- `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerMascot.tsx`
- `src/renderer/src/components/settings/chat/NativeChatPixelCompanionSetting.tsx`
- `src/renderer/src/components/settings/chat/chat-pixel-companion-search.ts`
- `src/renderer/src/components/settings/chat/ChatSettingsSection.tsx`
- `src/renderer/src/components/settings/navigation/settings-navigation-interface-sections.ts`
- `src/renderer/src/i18n/locales/zh.json`、`src/renderer/src/i18n/locales/en.json`

## 验证与证据

已执行以下验证，所有本次改动相关检查全部通过：

- `oxfmt` 与 `oxlint`：对 7 个改动与新增源码文件检查 0 错误、0 警告。
- `npm run tc:node`：通过（0 错误）。`npm run tc:web` 在本次改动文件上 0 错误（工作区既有 `dravion-tools/` 未改动文件存在既有类型报错）。
- `npm test -- src/renderer/src/components/app-rail/AppRailAccountMenu.test.tsx src/renderer/src/components/settings/chat/chat-behavior-search.test.ts --maxWorkers=2`：2 个测试文件、9 个用例全部通过。
- 小宠物数量映射脚本验证：`parseMascotSpec('r:c1')` 对应 1 只，`parseMascotSpec('crab')` 对应 2 只，`parseMascotSpec('minis')` 对应 5 只。

视觉组件截图（`npm run fixtures:shot`）：

- 浅色主题未登录账号图标：`docs/reports/assets/2026-12-07-account-icon-and-chat-pets/app-rail__AppRailAccountMenu--signedOut.light.png`
- 深色主题未登录账号图标：`docs/reports/assets/2026-12-07-account-icon-and-chat-pets/app-rail__AppRailAccountMenu--signedOut.dark.png`
- 深色主题已登录账号头像：`docs/reports/assets/2026-12-07-account-icon-and-chat-pets/app-rail__AppRailAccountMenu--signedIn.dark.png`
