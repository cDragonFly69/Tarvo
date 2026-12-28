# OT 桌面侧栏的账号与设置菜单

2026 年 12 月 28 日完成 [R97 桌面侧栏](../requirements.md) 的入口合并，已在本地 Electron 构建中验证。

## 从哪里打开

点击左下角头像或用户名，即可管理账号、添加服务商账号、打开偏好设置、切换宠物显示、检测环境、检查更新、查看版本或退出登录。原来的齿轮已移除，macOS 仍可按 `⌘,` 直接打开偏好设置。

未登录时点「登录 Tavro」也能打开菜单。顶部保留登录入口，隐藏个人资料、账号管理和退出登录，其余六项照常可用。

## 实际效果

在 macOS 的隐藏 Electron 窗口中，用 Playwright 点击实际底栏。视口为 1180 × 760 像素，侧栏宽 256 像素。姓名、邮箱和四个服务商的额度为测试数据，验证未使用真实登录凭据。

浅色下，八项操作完整显示。底栏里的姓名和四个额度环放在同一行。

![浅色主题中的统一账号菜单](assets/2026-12-28-avatar-menu-merge/01-avatar-unified-menu.png)

点击开关后，宠物设置变为关闭，菜单保持展开。切换深色主题后再次点击，设置恢复为开启。

![深色主题中关闭宠物后的菜单](assets/2026-12-28-avatar-menu-merge/02-dark-pet-off.png)

移除测试账号后，仍可打开菜单并使用偏好设置。

![未登录时的设置与登录入口](assets/2026-12-28-avatar-menu-merge/03-signed-out.png)

## 如何复核

在已安装依赖的工作区使用 Node 24 和 pnpm 12.18.0。以下命令复核账号、额度环、更新入口和四个工作台视图。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test src/renderer/src/components/sidebar/chrome/Sidebar{TavroAccountMenu,AccountPopoverCard,AccountSwitcher,AccountSwitcher.ring-geometry,Toolbar.layout}.test.tsx src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx --maxWorkers=2
timeout 900 pnpm test src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

六个组件测试文件共 54 项通过，四个工作台视图均通过。实机未捕获页面异常、错误边界或 React #185。详见[完成记录](../milestones/OT-desktop.md#avatar-menu-merge)。

本次指定的类型、格式和 lint 检查均通过。额外运行的仓库增量检查仍有 8 项既有问题，涉及翻译、外链、定时器、测试收集、导入边界和 React Compiler，未修改这些模块或放宽检查规则。
