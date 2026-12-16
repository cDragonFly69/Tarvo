# 切换账号列表优化报告

日期：2026-12-16
范围：侧边栏切换账号弹层的账号排序、每周额度状态标识与 i18n 文案
结论：已按确认草图完成开发，相关测试、类型检查和格式检查均通过，改动仅保留在当前隔离分支本地提交。

## 1. 一句话结论

切换账号列表现在会把当前账号置顶，其余可用账号按每周剩余额度从高到低排列，每周额度已经用完的账号自动沉到列表底部并显示红色分组标题。已耗尽账号带红色胶囊徽标和红色每周进度条，每周余量在 1% 到 5% 的账号带淡黄色「余量低」提示，没有每周额度数据或尚未拉取到数据的账号不会被误判为已耗尽。本机尚未启动应用做截图验证，验证依据是单元测试、类型检查和静态检查。

## 2. 做完了什么

**每周额度状态判定与排序分组。** 新增纯函数模块，从 Codex 等账号的每周窗口或 Antigravity 的 Gemini 每周桶中读取剩余百分比，把账号分成可用、余量低和已耗尽三类，并完成当前账号置顶、其余账号按每周剩余额度降序排列、耗尽账号沉底的稳定分组。逻辑落在 `src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.ts`。

**切换账号列表的视觉标识。** 账号列表按分组渲染，在可用账号和已耗尽账号之间显示红色「每周额度已耗尽（N）」分割标题；已耗尽账号显示带红点的「每周已耗尽」胶囊徽标、柔和红色卡片边框与弱化对比，鼠标悬停时恢复清晰，当前账号即使已耗尽仍保留勾选和徽标；余量低账号显示淡黄色「余量低」徽标。界面改动落在 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`。

**每周进度条与百分比配色。** 每周额度为 0% 时保持 0% 填充语义并用淡红色空轨道与红色百分比文字提示已耗尽，1% 到 5% 时显示琥珀色进度条与文字，其他窗口保持原有配色和重置倒计时显示。改动落在 `src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverParts.tsx`。

**审查加固。** 周窗口识别限定为 7 天区间，30 天月度窗口不会被误判为每周额度且卡片配色与排序共用同一规则；没有每周数据的账号排在已知剩余额度账号之后；超过 4 个账号时的列表限高会把耗尽分割线高度计入；0% 已耗尽账号不再叠加低余量标签和样式。

**中英文文案。** 新增「每周已耗尽」「每周额度已耗尽（{{count}}）」「余量低」及对应英文文案，已经写入 `src/renderer/src/i18n/locales/zh.json` 和 `src/renderer/src/i18n/locales/en.json`。

## 4. 证据

### 测试

排序与状态判定纯函数测试和账号列表渲染测试共 20 项全部通过，覆盖正常排序、当前账号置顶、0% 沉底与分割线、1% 到 5% 余量低提示、无额度数据不误判且排在已知额度之后、月度窗口不误判为每周、0% 轨道语义、全部耗尽和全部可用边界。侧边栏账号切换弹层原有测试 6 项也全部通过。

```sh
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx --maxWorkers=2
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx --maxWorkers=2
```

### 静态检查

Web 渲染进程 TypeScript 检查和改动文件 lint、格式检查均以退出码 0 结束。本机 `pnpm` 报 ENOEXEC，因此改用本地 `node_modules` 中的可执行入口运行相同检查。

```sh
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.web.json --composite false
node node_modules/oxlint/bin/oxlint --deny-warnings \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverParts.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx
node node_modules/oxfmt/bin/oxfmt --check \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverParts.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/i18n/locales/en.json src/renderer/src/i18n/locales/zh.json
```

## 6. 怎么自己复核

先进入当前分支工作区并确认依赖可用；如果本机 `pnpm` 仍报 ENOEXEC，可以直接使用工作区内的 `node_modules` 入口运行上面的测试和静态检查命令。查看改动范围可以运行下面的命令，确认没有触碰打包产物或安装目录。

```sh
git status --short
git show --stat HEAD
```

## 7. 参考

草图来源：`/Users/dragonfly/Library/Application Support/Tavro/chat-scratch/9d8d22022419219c7d49f517401b9cef/account-switcher-exhausted-v1.html`。

主要源码位置：
- `src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.ts`
- `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`
- `src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverParts.tsx`
- `src/renderer/src/i18n/locales/zh.json`
- `src/renderer/src/i18n/locales/en.json`
