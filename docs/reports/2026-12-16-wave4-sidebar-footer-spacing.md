# 侧边栏底栏高度、间隔与比例放大报告

日期：2026-12-16
分支：`cDragonFly69/ui-polish-wave4-sidebar-footer-spacing`
范围：左下角侧边栏底栏（AI 订阅账号行、双进度条、Tavro 登录行与右侧更新图标）
结论：底栏间距与比例已放大，相关单元测试、类型检查、格式、lint 与无头 Chromium 几何检查全部通过；仅本地提交，未推送、未打包、未触碰 `/Applications/Tavro.app`。

## 1. 一句话结论

左下角底栏原有的紧凑布局已拉开：订阅头像、两条进度条、账号名和百分比都按比例放大，AI 订阅区块与下方 Tavro 登录行之间增加了 8px 呼吸间隔，登录行与右侧更新图标同步增高居中。浅色和深色夹具截图与 14 组几何检查确认没有横向溢出、文字截断或超出侧边栏容器。

## 2. 做完了什么

**AI 订阅账号区块放大并拉开间距。** 订阅头像从 24px 放大到 28px 并保持原有官方配色；账号名维持 13px 并改为舒展行高，与下方双进度条的间距从 2px 增至 6px。两条进度条轨道从 4px 加厚到 5px，条间垂直间距从 2px 增至 6px，标签与百分比字号从 10px 提升到 11px，百分比列加宽到能完整容纳三位数。账号行外层内边距改为 `px-2.5 py-2`，圆角放大到 `rounded-xl`，悬停背景保持原有克制配色。实现落在 `SidebarAccountSwitcher.tsx`、`SidebarAccountQuotaBars.tsx` 与 `SidebarAccountPopoverParts.tsx`。

**AI 订阅区块与 Tavro 登录行分层更清晰。** 底栏容器改为纵向 `gap-2` 布局，在上下两层之间留出 8px 固定间隔，不添加分隔线。Tavro 登录行最小高度从 36px 提升到 40px，头像从 24px 放大到 26px，文字保持 13px 清晰行高；右侧更新图标按钮从 24px 放大到 32px、图标从 14px 放大到 16px，在 40px 行内垂直居中。实现落在 `SidebarToolbar.tsx`、`SidebarTavroAccountMenu.tsx` 与 `SidebarUpdateIconButton.tsx`。

**测试与夹具同步更新。** 侧边栏相关断言改为校验新的内边距、间距与工具栏纵向间隔；新增 `footerUpdateSignedIn` 夹具用于核验右侧更新图标与登录行的对齐。新增可复用的几何校验脚本 `config/scripts/component-fixtures/verify-sidebar-footer-spacing.mjs`，记录并断言各项尺寸阈值。没有新增 store selector，现有 Zustand 与 `useSyncExternalStore` 读取保持稳定。

## 3. 没做完什么

**没有推送、没有打包，也没有触碰系统应用。** 按任务要求只在当前隔离分支本地提交，未执行 `git push`、打包或替换 `/Applications/Tavro.app`。

**没有在真实 Electron 窗口内做端到端点击。** 本次验证使用 Vitest 组件挂载、无头 Chromium 夹具截图与几何测量，未启动完整桌面应用，因此不覆盖真实账号 OAuth 与主进程推送刷新；底栏改动只涉及展示样式与排版类名。

## 4. 证据

### 测试与门禁

5 个侧边栏测试文件共 44 项用例全部通过，`npm run tc:web`、改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均以退出码 0 结束，几何校验脚本 14 组主题/夹具检查通过。完整输出见 [gates.txt](assets/2026-12-16-wave4-sidebar-footer-spacing/gates.txt)。

几何实测结果见 [geometry-check.json](assets/2026-12-16-wave4-sidebar-footer-spacing/geometry-check.json)：

- 订阅头像 28px，账号名 13px，账号名到进度条间距 6px，双条间距 6px，轨道高 5px，额度文字 11px。
- 订阅区块与 Tavro 登录行间隔 8px，登录行高 40px，Tavro 头像 26px，更新图标按钮 32px 且与登录按钮中心偏差不超过 1.5px。
- 所有组合的工具栏、侧边栏容器与行内均无横向溢出，账号名、额度标签、百分比与登录文字均无截断，展开的弹出层完整落在视口内。

### 夹具截图

浅色正常双进度条与已登录账号：

![浅色正常双进度条](assets/2026-12-16-wave4-sidebar-footer-spacing/sidebar__chrome__SidebarToolbar--footerNormalSignedIn.light.png)

深色正常双进度条与已登录账号：

![深色正常双进度条](assets/2026-12-16-wave4-sidebar-footer-spacing/sidebar__chrome__SidebarToolbar--footerNormalSignedIn.dark.png)

浅色低余量与未登录行：

![浅色低余量未登录](assets/2026-12-16-wave4-sidebar-footer-spacing/sidebar__chrome__SidebarToolbar--footerLowSignedOut.light.png)

深色英文低余量与未登录行：

![深色英文低余量未登录](assets/2026-12-16-wave4-sidebar-footer-spacing/sidebar__chrome__SidebarToolbar--footerEnglishLowSignedOut.dark.png)

深色已登录账号与右侧更新图标：

![深色更新图标对齐](assets/2026-12-16-wave4-sidebar-footer-spacing/sidebar__chrome__SidebarToolbar--footerUpdateSignedIn.dark.png)

## 5. 需要你决定的问题

**是否把当前分支推送到远端。** 本地提交已完成，截图与门禁也已通过；推送会把这批底栏间距调整发布到远端分支。倾向先看报告和汇总截图确认视觉比例后，再决定是否推送与合入 Wave 4。

## 6. 怎么自己复核

在仓库根目录执行；本机 pnpm 12 启动 shim 在当前环境会报 ENOEXEC，因此统一使用 Node 入口与 npm 脚本。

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
node config/scripts/component-fixtures/verify-sidebar-footer-spacing.mjs
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 组件夹具说明：`docs/agents-md-refs/component-fixtures.md`
- 设计规范：`docs/STYLEGUIDE.md`
- 证据目录：`docs/reports/assets/2026-12-16-wave4-sidebar-footer-spacing/`
