# 极简顶栏与侧栏会话操作

默认顶栏只显示当前标题，点标题或标签数量就能切换会话。外观设置可恢复传统标签栏。

## 使用变化

在每个分栏里，标题旁的加号仍打开原有新建菜单。列表显示完整标题、图标、活动状态和固定标记。右侧可打开快捷命令、本机目录和键盘快捷键，分栏时保留窗格操作。

鼠标悬停或键盘聚焦会话行时，时间让位给子分支、更多操作、固定和移除。非 Git 工作区隐藏分支入口。更多操作沿用工作区菜单。

多会话行只关闭对应标签。单会话工作区走原有移除流程，Git 工作树即使设置了跳过确认也会先询问。文件夹工作区沿用未保存文件保护，移除条目时保留磁盘文件。

## 验证边界

这次用无头 Chromium 运行真实桌面组件，未启动安装版。预览拦截了打开目录、固定状态写入和新建终端请求，核实了参数，未打开 Finder、启动终端或改写真实项目。移除操作停在确认入口。未实测远程主机、原生快捷键和重启恢复。

首轮增量门禁有三项主进程检查失败。对照干净基线 `62a6d9d51`，同步文件访问、同步启动进程和阻塞函数调用的 41 条诊断逐条一致，涉及 32 个未修改的文件。本次没有调整检查阈值。

## 证据

在 1200 × 650 视口中打开六个标签，实测切换、关闭、创建入口、快捷命令、目录、快捷键和右侧栏。切换菜单通过 Esc、外部点击和关闭按钮三种方式退出。两套主题均未捕获页面异常。

| 场景               | 深色                                                                   | 浅色                                                                    |
| ------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 切换标签与行内操作 | [查看](assets/2026-12-29-kettu-topbar-sidebar-polish/switch-dark.png)  | [查看](assets/2026-12-29-kettu-topbar-sidebar-polish/switch-light.png)  |
| 更多操作           | [查看](assets/2026-12-29-kettu-topbar-sidebar-polish/actions-dark.png) | [查看](assets/2026-12-29-kettu-topbar-sidebar-polish/actions-light.png) |
| 单会话移除入口     | [查看](assets/2026-12-29-kettu-topbar-sidebar-polish/single-dark.png)  | [查看](assets/2026-12-29-kettu-topbar-sidebar-polish/single-light.png)  |

复测时，Chromium 中再次点击 `#6` 或行内更多按钮均能关闭菜单，点固定也会收起菜单并发出写入请求。完整工作区菜单保留“编辑详情”，去掉重复的重命名入口。外观分组与全局设置搜索共用顶栏条目，支持“顶栏”“多标签”“极简”和对应英文关键词。

[交互和搜索测试](../../src/renderer/src/components/tab-bar/WorkspaceBar.test.tsx) 通过 7 项，[四视图渲染](../../src/renderer/src/app-shell/workbench-render-smoke.test.tsx) 通过 4 项，无错误边界、React #185 或未捕获错误。Node 和 Web 类型检查、本地化覆盖检查以及改动文件的严格 lint 和格式检查均通过。

## 复核

在仓库根目录使用 Node 24 和 pnpm 12.18.0，安装锁定依赖及 Playwright Chromium 后运行以下命令。预览页使用 [Atlas 示例数据](../../src/renderer/src/components/tab-bar/WorkspaceBar.fixture.tsx)。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test src/renderer/src/components/tab-bar/WorkspaceBar.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 900 pnpm verify:localization-coverage
timeout 900 pnpm check:changed --base=62a6d9d51
timeout 900 pnpm fixtures:shot tab-bar/WorkspaceBar:workspace --theme both
pnpm fixtures:shot --stop
```

## 参考

本次对应 [R97](../requirements.md) 和 [OT 桌面阶段](../milestones/OT-desktop.md)。主要入口为[标签切换器](../../src/renderer/src/components/tab-bar/strip/CompactTabSwitcher.tsx)和[工作区行操作](../../src/renderer/src/components/sidebar/workspace-card/activity/compact-session-actions.ts)。
