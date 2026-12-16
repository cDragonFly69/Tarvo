# 侧边栏底栏双进度条与 Tavro 账号入口改造报告

日期：2026-12-16
分支：`cDragonFly69/ui-sidebar-quota-dual-bars-and-tavro-account`
范围：左侧边栏底栏的 AI 订阅账号行、Tavro 账号入口与设置菜单去重
结论：改造已完成并通过测试、类型检查、格式与 lint 门禁，截图核验浅色与深色主题下无溢出或截断；仅本地提交，未推送、未打包。

## 1. 一句话结论

左侧边栏底栏的 AI 订阅账号行已去掉环状进度，改为账号名下方的 5 小时与每周上下双进度条，并按正常、低余量、耗尽显示黑灰、琥珀黄和克制红色。底部原本重复的「设置」触发按钮已换成 Tavro 账号双态入口，收起菜单里的入口改名为「偏好设置」，已登录和未登录都显示对应账号卡片与操作。相关测试、类型检查、格式与 lint 均通过，浅色和深色夹具截图也确认没有溢出与截断。

## 2. 做完了什么

**AI 订阅账号行改为上下双进度条。** 账号行保留原有官方头像与点击切换弹层的完整交互，移除了环状进度图标，在账号名下方显示 `5h` 和 `周`/`Wk` 两条 4px 圆角细进度条与等宽百分比。正常余量时 5h 条使用 `bg-foreground`（深色 `bg-foreground/90`），周条使用 `bg-muted-foreground`；余量 1%–5% 时条与百分比同步切为琥珀黄；耗尽 0% 时填充宽度为 0，轨道为淡红，百分比为红色。仅有一个额度窗口时只渲染该窗口，月度窗口在没有周窗口时作为下方条显示，无额度数据时不渲染空条。实现落在 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`、`SidebarAccountQuotaBars.tsx` 与扩展后的 `sidebar-account-weekly-quota.ts`。

**底栏触发槽位改为 Tavro 账号双态入口。** 已登录时显示 Tavro 账号的圆形头像（图片或首字母）与昵称，弹出菜单顶部展示昵称、邮箱和「管理账号」入口；未登录时显示虚线圆形用户轮廓图标与「登录 Tavro」，菜单顶部展示「未登录 Tavro」提示与「去登录」按钮，点击后跳转到 Settings 的 Tavro 账户页。已登录菜单在「偏好设置」与系统项之后保留「退出登录」，未登录菜单不渲染退出登录。实现落在 `SidebarTavroAccountMenu.tsx`、`SidebarAccountMenuContent.tsx` 与 `sidebar-account-navigation.ts`。

**设置菜单去重并补齐中英文词条。** 弹出菜单中的重复入口已统一改为「偏好设置」/`Preferences`，右侧提示仍显示平台快捷键；原有下载更新图标按钮继续独立留在底栏右侧。新增的账号菜单、额度短标签以及 `quotaWeeklyShort` 词条在 `en.json` 与 `zh.json` 中对称补齐，相关组件英文回退文案同步改为英文，英文界面不会回退到中文。实现落在 `SidebarAccountMenuContent.tsx` 与 `src/renderer/src/i18n/locales/{en,zh}.json`。

**Selector 状态保持稳定。** 新增与修改的 Zustand 读取只返回布尔值、稳定引用或模块级空常量，账号展示对象通过 `useMemo` 缓存，挂载烟雾测试未出现无限重渲染。共用的账号身份解析逻辑抽取到 `src/renderer/src/lib/tavro-account-display.ts`，App Rail 账号菜单改为复用它。

## 3. 没做完什么

**没有推送、没有打包，也没有触碰系统应用。** 任务要求只在当前隔离分支本地提交，因此改动保留在本地分支上，未执行 `git push`、打包或替换 `/Applications/Tavro.app`。需要发布或试用安装包时由你确认后再执行。

**没有在真实 Electron 窗口内运行端到端点击。** 本次验证使用 Vitest 真实组件挂载与无头浏览器夹具截图，没有启动完整桌面应用，因此不证明真实账号 OAuth 流程或 Electron 主进程推送后的刷新行为；这些依赖既有 store 与 IPC，改动只消费现有 `tavroProfileAuthStatus` 字段。需要真机验证时可在应用内打开底栏账号菜单检查登录与退出流程。

## 4. 证据

### 测试

7 个相关测试文件共 48 项用例全部通过，耗时约 8 秒；类型检查、格式检查和 lint 全部以退出码 0 结束。完整命令输出见 [gates.txt](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/gates.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/session/options/controls/provider-source-account-presentation.test.ts \
  src/renderer/src/components/app-rail/AppRailAccountMenu.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  --maxWorkers=2
npm run tc:web
./node_modules/.bin/oxfmt --check <changed files>
./node_modules/.bin/oxlint --deny-warnings <changed ts/tsx files>
```

用例覆盖：账号行移除环状图且保留官方头像、`5h` 与 `周`/`Wk` 双进度条、正常/低余量/耗尽三态语义与配色、单窗口与无额度兜底、月度回退、Antigravity Gemini 池优先；已登录头像昵称与退出登录、未登录「登录 Tavro」与「去登录」跳转；菜单使用「偏好设置/Preferences」且中英文词条对称；真实组件挂载与展开菜单无无限重渲染。

### 夹具截图与版式检查

夹具截图来自无头 Chromium 离屏渲染 `SidebarToolbar`，覆盖浅色与深色主题下的正常、低余量、耗尽、已登录、未登录、已登录展开菜单与未登录展开菜单，以及英文界面组合。16 组主题/夹具组合的布局检查全部通过：工具栏和侧边栏容器无横向溢出，账号名、额度标签、百分比、菜单项文字均无截断，弹出菜单完整落在视口内。结果见 [fixture-overflow-check.json](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/fixture-overflow-check.json)。截图只证明夹具状态下的版式与配色，不代表真实账号数据或真实 Electron 窗口。

浅色正常与已登录菜单：

![浅色正常双进度条与已登录菜单](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerNormalSignedInMenu.light.png)

深色正常双进度条与已登录菜单：

![深色正常双进度条与已登录菜单](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerNormalSignedInMenu.dark.png)

浅色低余量与未登录菜单：

![浅色低余量与未登录菜单](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerLowSignedOutMenu.light.png)

浅色耗尽状态：

![浅色耗尽状态](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerExhaustedSignedIn.light.png)

深色耗尽与未登录：

![深色耗尽与未登录](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerExhaustedSignedOut.dark.png)

英文低余量未登录触发槽位：

![英文低余量未登录](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerEnglishLowSignedOut.light.png)

英文已登录菜单：

![英文已登录菜单](assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/sidebar__chrome__SidebarToolbar--footerEnglishSignedInMenu.light.png)

## 5. 需要你决定的问题

**是否把当前分支推送到远端。** 本地提交已完成，截图与门禁也已通过；推送会把这批底栏改动发布到远端分支供审查。倾向先看这份报告和截图确认视觉细节后再推送。

## 6. 怎么自己复核

在仓库根目录执行；本机 `pnpm` 12 的启动 shim 在当前环境会报 `ENOEXEC`，因此统一使用 Node 入口与 npm 脚本。若 `node_modules` 尚未安装，先按仓库常规方式完成依赖安装。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  --maxWorkers=2
npm run tc:web
node config/scripts/component-fixtures/fixtures-shot.mjs 'sidebar/chrome/SidebarToolbar:footer*' --theme both
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 组件夹具说明：`docs/agents-md-refs/component-fixtures.md`
- 设计规范：`docs/STYLEGUIDE.md`
- 证据目录：`docs/reports/assets/2026-12-16-sidebar-quota-dual-bars-and-tavro-account/`
