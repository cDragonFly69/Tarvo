# 侧边栏账号卡片按需显示报告

日期：2026-12-17
范围：侧边栏左下角账号配额卡片、切换账号浮层中的提供商分组，以及无账号时的添加账号入口
结论：已完成并通过相关单元测试、Web 类型检查、格式与 lint；无头 Chromium 明暗截图校验通过，未 push、未打包也未修改已安装应用。

## 1. 一句话结论

侧边栏左下角的账号卡片现在只在用户至少添加了一个账号后出现；没有任何已添加账号时，卡片和它所在的那一行都不渲染，也不留下空白占位。切换账号浮层只展示有账号的提供商分组，没有账号的提供商会直接省略，但顶部的「添加账号」按钮仍列出全部可添加账号的提供商。卡片隐藏后，左下角的用户与设置菜单新增了「添加账号」入口，可以进入账号设置页添加首个账号。

## 2. 做完了什么

**无账号时完整隐藏底部账号卡片。** 现在按各提供商实际已保存或已配置的账号数量判断是否显示卡片：Codex 与 Claude 统计受管账号，Antigravity 统计已保存账号而不把尚未保存的当前 agy 登录算进去，其他有账号设置入口的提供商统计其凭据是否已配置。总数为 0 时账号切换器直接返回空内容，工具栏里的卡片行用 `empty:hidden` 一并退出布局，不再留下 8px 间距或空壳。实现位于 `src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts`、`src/renderer/src/components/sidebar/chrome/use-sidebar-account-switcher.ts`、`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx` 和 `src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx`。

**切换账号浮层只渲染有账号的提供商分组。** 浮层在渲染前再次过滤提供商，只有 `accountsByProvider` 中至少存在一项的提供商才会生成分组标题和账号卡片，不再出现「0 个账号」的空分组或空提示卡片。点击顶部「添加账号」会展开一行提供商按钮，包含 Claude、Codex、Antigravity、OpenCode Go、MiniMax、Grok、Cursor 和 ZCode 全部 8 个有账号设置入口的提供商，选中任意一个都会调用原来的账号设置跳转。改动在 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`。

**无账号时仍能直接添加首个账号。** 左下角的用户与设置菜单新增了「添加账号」一行，点击后关闭菜单并打开设置页的 AI Provider Accounts 面板；该面板同样列出全部提供商。这样卡片因无账号隐藏时，用户仍可从左下角菜单进入添加流程，也可以先进入偏好设置再找到 AI Provider Accounts。实现位于 `src/renderer/src/components/sidebar/chrome/SidebarAccountMenuContent.tsx`、`src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx` 和 `src/renderer/src/components/sidebar/chrome/sidebar-account-navigation.ts`。

**测试与夹具补齐。** 新增 `src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts` 覆盖零账号、各类已添加账号以及未保存 agy 登录的判定；`SidebarAccountSwitcher.test.tsx` 覆盖 0 账号不渲染卡片且工具栏行隐藏、至少 1 个账号正常渲染卡片；`SidebarAccountPopoverCard.test.tsx` 覆盖空分组省略和「添加账号」任意提供商选择；`SidebarTavroAccountMenu.test.tsx` 与 `SidebarAccountPopoverCard.test.tsx` 覆盖菜单新增入口打开账号设置页。组件夹具新增 `accountCardZeroAccounts`、`accountCardWithAccount` 和 `accountCardFilteredPopover`。

## 3. 没做完什么

**没有在真实 Electron 打包窗口里验收。** 任务要求不推送、不打包、不修改 `/Applications/Tavro.app`，所以本次只在源码、Vitest 和离屏组件夹具中验证；如需在已安装应用里确认，需要后续获准的打包安装流程。

**没有处理 Kimi 和 Muse 的 CLI 自有登录。** 这两个提供商在 Tavro 里没有添加账号或管理账号的设置入口，本次按「没有已添加账号」处理，所以不会出现在切换浮层中；如果希望本机 CLI 登录被自动视为账号并显示，需要再确认产品口径。

## 4. 证据

### 测试与静态检查

侧边栏测试目录与账号同步测试共 28 个文件、144 项测试全部通过，耗时 25.29 秒；Web 类型检查、改动文件的 `oxfmt --check`、`oxlint --deny-warnings` 以及 focus-read 棘轮检查均通过。本次没有新增 Zustand 或 `useSyncExternalStore` selector，离屏浏览器校验也没有捕获 React #185 或快照缓存警告。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/sidebar src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts --maxWorkers=2
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check src/renderer/src/components/sidebar/chrome/SidebarAccountMenuContent.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx src/renderer/src/components/sidebar/chrome/sidebar-account-navigation.ts src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts src/renderer/src/components/sidebar/chrome/use-sidebar-account-switcher.ts config/scripts/component-fixtures/verify-sidebar-account-conditional-display.mjs
npx oxlint --deny-warnings src/renderer/src/components/sidebar/chrome/SidebarAccountMenuContent.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx src/renderer/src/components/sidebar/chrome/sidebar-account-navigation.ts src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts src/renderer/src/components/sidebar/chrome/use-sidebar-account-switcher.ts config/scripts/component-fixtures/verify-sidebar-account-conditional-display.mjs
```

### 无头 Chromium 校验

`config/scripts/component-fixtures/verify-sidebar-account-conditional-display.mjs` 在 560 × 420 无头 Chromium 中分别渲染浅色和深色主题。两种主题结果一致：零账号夹具中账号切换器数量为 0、工具栏行 `display: none` 且高度 0 px、左下角用户设置按钮仍可见；有账号夹具中账号切换器数量为 1、显示名称「林舟」和 2 条额度条；同时保留 Claude 用量快照但没有 Claude 已添加账号的夹具只渲染 Codex 分组，1 张账号卡片、0 个空分组提示；展开「添加账号」后列出 8 个可选提供商。完整数据见 [geometry.json](assets/2026-12-17-sidebar-account-card-conditional-display/geometry.json)。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/component-fixtures/verify-sidebar-account-conditional-display.mjs
```

### 截图

以下截图来自组件夹具离屏渲染，使用合成账号数据，只证明组件在给定视口与明暗主题下的显示状态，不代表完整 Electron 窗口或真实账号登录流程。

零账号隐藏态，浅色与深色：

![零账号时侧边栏底部不显示账号卡片，浅色](assets/2026-12-17-sidebar-account-card-conditional-display/zero-accounts-light.png)
![零账号时侧边栏底部不显示账号卡片，深色](assets/2026-12-17-sidebar-account-card-conditional-display/zero-accounts-dark.png)

至少一个账号的显示态，浅色与深色：

![有账号时侧边栏底部正常显示账号卡片，浅色](assets/2026-12-17-sidebar-account-card-conditional-display/with-account-light.png)
![有账号时侧边栏底部正常显示账号卡片，深色](assets/2026-12-17-sidebar-account-card-conditional-display/with-account-dark.png)

零账号时从左下角菜单添加首个账号的入口：

![零账号时左下角菜单中的添加账号入口，浅色](assets/2026-12-17-sidebar-account-card-conditional-display/zero-accounts-menu-light.png)
![零账号时左下角菜单中的添加账号入口，深色](assets/2026-12-17-sidebar-account-card-conditional-display/zero-accounts-menu-dark.png)

切换浮层省略无账号分组，以及添加账号时列出全部提供商：

![切换浮层仅显示有账号的 Codex 分组，浅色](assets/2026-12-17-sidebar-account-card-conditional-display/popover-filtered-light.png)
![切换浮层仅显示有账号的 Codex 分组，深色](assets/2026-12-17-sidebar-account-card-conditional-display/popover-filtered-dark.png)
![添加账号展开全部 8 个提供商，浅色](assets/2026-12-17-sidebar-account-card-conditional-display/popover-add-account-light.png)
![添加账号展开全部 8 个提供商，深色](assets/2026-12-17-sidebar-account-card-conditional-display/popover-add-account-dark.png)

## 5. 需要你决定的问题

**Kimi 和 Muse 是否应计为已添加账号。** 这两个提供商没有在 Tavro 内添加账号的设置入口，本次按没有已添加账号处理并隐藏。若改为检测到本机 CLI 登录时也显示，它们会重新出现在切换浮层，但与「有账号添加才显示」的字面口径不同；目前倾向于保持隐藏，等待你的确认。

## 6. 怎么自己复核

在已安装依赖的仓库根目录执行以下命令，即可重跑单元测试、类型检查、格式与 lint 以及无头 Chromium 校验。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/sidebar src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts --maxWorkers=2
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
node config/scripts/component-fixtures/verify-sidebar-account-conditional-display.mjs
```

## 7. 参考

- 需求文档：`docs/requirements.md` 中的账号切换与用量展示要求
- 呈现规范：`docs/reporting.md`
- 账号存在性判定：`src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts`
- 切换账号浮层：`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`
- 上一轮账号浮层展开修复：[2026-12-17-account-popover-expand-all-no-squash.md](2026-12-17-account-popover-expand-all-no-squash.md)

---

改动已本地提交在 `cDragonFly69/feat-sidebar-account-card-conditional-display` 分支，未执行 `git push`、打包或修改 `/Applications/Tavro.app`。
