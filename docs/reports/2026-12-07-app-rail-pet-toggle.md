# 账户菜单新增「隐藏 / 显示 Tavro 宠物」开关并默认显示 1 只

在左下角账户弹窗顶部新增了类似参考图的宠物显隐切换按钮，并将聊天输入框上方像素宠物的默认数量调整为 1 只。

## 改动内容

- `src/shared/native-chat/settings/native-chat-appearance-settings.ts`：
  - 将 `DEFAULT_NATIVE_CHAT_PIXEL_COMPANION_COUNT` 从 `5` 调整为 `1`，未显式配置时默认只显示 1 只 Tavro 宠物。
- `src/renderer/src/components/app-rail/AppRailAccountMenu.tsx`：
  - 在账户菜单顶部（「设置」上方）新增切换项，搭配极简蛋形宠物图标 `TavroPetMenuIcon`。
  - 默认宠物显示时文案为「隐藏 Tavro 宠物」，点击后将 `nativeChatPixelCompanion` 设为 `false`；隐藏后按钮文案自动切换为「显示 Tavro 宠物」，点击即可恢复显示。
- `src/renderer/src/i18n/locales/en.json`、`src/renderer/src/i18n/locales/zh.json`：
  - 新增 `appRail.pet.hide` / `appRail.pet.show` 中英文文案。

## 验证证据

- `oxfmt --write` 与 `oxlint`（2 个改动文件）：`0 warnings, 0 errors`。
- 组件渲染截图（`app-rail/AppRailAccountMenu:signedOutOpen`）：

![账户菜单 Tavro 宠物开关](./assets/2026-12-07-app-rail-pet-toggle.png)
