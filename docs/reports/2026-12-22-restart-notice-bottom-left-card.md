# 新版本重启提醒移至左下角悬浮轻卡交付报告

本次变更将新版本重启提醒从顶栏右侧微胶囊移除，改为挂载在左侧边栏底部的悬浮轻卡，紧贴用户头像、品牌微环与设置按钮行正上方。卡片采用纯白与暗色自适应表面、1px 细发丝边框与 12px 圆角，并使用纯大白话文案与 60fps 平滑上浮入场过渡。

## 变更内容

顶栏渲染入口已清理，左侧边栏底部工具栏挂载了新的悬浮轻卡层，并同步补齐中英文消费级文案与单元测试。

- 移除顶栏微胶囊：从 `src/renderer/src/app-shell/chrome/TitlebarMainStrip.tsx` 与 `src/renderer/src/app-shell/AppWorkspaceShell.tsx` 移除 `AppBundleUpdatedBanner` 渲染，恢复顶栏布局。
- 左下角悬浮轻卡：在 `src/renderer/src/app-shell/AppBundleUpdatedBanner.tsx` 中将组件改为 `pointer-events-none absolute inset-x-0 bottom-full z-20` 悬浮层，卡片本体使用 `bg-popover`、`12px` 圆角、细发丝边框与柔和扩散阴影，并采用 GPU 合成属性的 `fade-in-0` 与 `slide-in-from-bottom-2` 入场过渡。
- 共存与层级隔离：将 `AppBundleUpdatedBanner` 挂载于 `src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx` 内（`relative` 容器），无更新时返回 `null` 占 0px；`z-20` 严格低于品牌微环速览卡/账号切换浮层（`z-[60]`）、启动更新日志卡（`z-[60]`）及仓库初始化提示卡（`z-40`），且不会挤压底行按钮。
- 消费级文案与状态保留：在 `src/renderer/src/i18n/locales/en.json` 与 `src/renderer/src/i18n/locales/zh.json` 新增 `新版本已就绪 / Update ready`、`重启后即可使用最新功能与修复 / Restart to apply the latest update`、`立即重启 / Restart now` 与 `稍后 / Later` 文案，不含任何内部术语；主进程 `original-fs` 异步指纹检测与重启后零误报逻辑（`BUG-070`）保持不变。

## 验证结果

因宿主机 `pnpm` 触发 `ENOEXEC`，本次使用本地 `node` 脚本与 `./node_modules/.bin/` 完成全部门禁验证，所有检查均已通过。

- 定向 Vitest（`./node_modules/.bin/vitest run --config config/vitest.config.ts ... --maxWorkers=2`）：4 个测试文件、36 条用例全部通过（`AppBundleUpdatedBanner.test.tsx`、`SidebarAccountSwitcher.test.tsx`、`SidebarToolbar.layout.test.tsx`、`workbench-render-smoke.test.tsx` 4/4）。
- Web 类型检查（`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`）：退出码 0。
- 代码规范与格式检查（`./node_modules/.bin/oxlint --deny-warnings` 与 `./node_modules/.bin/oxfmt --check` 作用于 5 个改动源码与测试文件）：0 警告、0 错误，格式全部符合要求。
