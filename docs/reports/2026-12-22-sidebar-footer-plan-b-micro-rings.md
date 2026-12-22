# 侧栏底部品牌额度微环

方案 B 已落地。256px 侧栏可同时显示 Seraph、三个供应商品牌环和设置齿轮。

## 使用变化

每个品牌独占一个 22px 按钮，按最少剩余额度显示红、琥珀或绿环。已登录但暂无读数时只保留品牌入口。没有账号时整组隐藏。

悬停 180ms 后目标供应商在速览卡中置顶，离开后保留 220ms 移入卡片。点击品牌或速览底部可打开同一浮层的切号面板。固定速览后仍能点环切号。

## 证据与范围

下表是 256px 侧栏在无头 Chromium 中的 2 倍组件截图。使用模拟账号数据和合成鼠标事件，能核对布局与分组顺序。截图未捕获真实指针光晕，连续 CSS 动效未实测前台帧率。

| 状态 | 浅色                                                                                                                      | 深色                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 静息 | [查看](assets/2026-12-22-sidebar-footer-plan-b-micro-rings/sidebar__chrome__SidebarToolbar--quotaRings.light.png)         | [查看](assets/2026-12-22-sidebar-footer-plan-b-micro-rings/sidebar__chrome__SidebarToolbar--quotaRings.dark.png)         |
| 速览 | [查看](assets/2026-12-22-sidebar-footer-plan-b-micro-rings/sidebar__chrome__SidebarToolbar--quotaRingsSummary.light.png)  | [查看](assets/2026-12-22-sidebar-footer-plan-b-micro-rings/sidebar__chrome__SidebarToolbar--quotaRingsSummary.dark.png)  |
| 切号 | [查看](assets/2026-12-22-sidebar-footer-plan-b-micro-rings/sidebar__chrome__SidebarToolbar--quotaRingsSwitcher.light.png) | [查看](assets/2026-12-22-sidebar-footer-plan-b-micro-rings/sidebar__chrome__SidebarToolbar--quotaRingsSwitcher.dark.png) |

四个测试文件共 37 项通过，含工作台真实挂载 4/4、色阶边界、固定、计时器回收和供应商定位。工作台模拟 API 的模型目录及配对消息读取有警告，未触发错误边界或 React #185。Web 类型检查、oxlint 和 oxfmt 均通过。

## 复核

在仓库根目录安装依赖后执行。此次主机 pnpm 启动器返回 ENOEXEC，使用 Node 26.12.1 和本地工具执行，工作区构建通过 npm_execpath 指向 pnpm 12.18.0 的 pnpm.mjs。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 ./node_modules/.bin/vitest run --config config/vitest.config.ts SidebarAccountSwitcher.test.tsx SidebarToolbar.layout.test.tsx sidebar-account-system-default.test.tsx workbench-render-smoke.test.tsx --maxWorkers=2
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/component-fixtures/fixtures-shot.mjs 'sidebar/chrome/SidebarToolbar:quotaRings*' --theme both --scale 2
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

对应 [R97 桌面阶段](../milestones/OT-desktop.md)，入口见 [SidebarAccountSwitcher](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx)。
