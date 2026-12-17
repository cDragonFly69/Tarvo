# R97 切换账号浮层修复

## 一句话结论

展开七个 Antigravity 账号后，只有提供商列表滚动，顶栏固定，中英文标题和两个按钮均完整显示。

## 做完了什么

删除分组内按四张卡片测高的逻辑。外层列表高度取视口的 70%、520 px 和浮层可用空间扣除顶栏后的最小值。

原先的省略号来自聊天界面的翻译文案。顶栏改用「添加账号」和「刷新」，保留包含提供商和用量信息的提示及无障碍名称。两个短文案已同步至 11 种语言和英文运行时清单。左下角浅色背景改用 `bg-card`。

## 验证范围

使用合成账号和真实组件，未登录外部服务、打包或修改已安装应用。未改动状态选择器，四组渲染均未捕获 React #185 或快照缓存警告。

仓库增量门禁 33 项中有 11 项未通过，涉及其他模块的焦点读取、布局写入、定时器、翻译、主进程阻塞调用、工作区读取、React 编译器和导入边界。未调整这些规则或无关代码。门禁中的单元测试及 Node、Web 类型检查均通过。

## 证据

[尺寸记录](assets/2026-12-17-fix-account-popover-single-scroll-and-header/geometry.json)来自 1320 × 760 无头 Chromium。四组均检测到一个纵向滚动区，滚动 96 px 后末张卡片可见，顶栏位移为 0 px。标题、添加和刷新各自的内容宽度等于可用宽度，中文为 56、78、54 px，英文为 105、103、75 px。

![中文浅色](assets/2026-12-17-fix-account-popover-single-scroll-and-header/zh-light.png)
![中文深色](assets/2026-12-17-fix-account-popover-single-scroll-and-header/zh-dark.png)

英文结果可分别查看[浅色](assets/2026-12-17-fix-account-popover-single-scroll-and-header/en-light.png)和[深色](assets/2026-12-17-fix-account-popover-single-scroll-and-header/en-dark.png)。

四个 Vitest 文件共 50 项通过。项目正式 Web 类型检查、改动文件格式检查和严格 lint 通过。直接使用基础配置 `tsconfig.web.json` 会因跨目录依赖未列入项目报 TS6307，项目命令采用 `tsconfig.tc.web.json`。

## 如何复核

使用 Node 24、pnpm 12.18.0、Chrome 和已安装依赖的工作区，在仓库根目录运行以下命令。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 npx vitest run --config config/vitest.config.ts SidebarAccountSwitcher.test SidebarAccountPopoverCard.test active-session-provider-account-sync.test sidebar-account-weekly-quota.test --maxWorkers=2
timeout 900 pnpm tc:web
timeout 900 node config/scripts/component-fixtures/verify-account-popover.mjs
```

## 参考

本次修复对应 [R97](../requirements.md) 和 [OT 桌面阶段](../milestones/OT-desktop.md)。可查阅[浮层组件](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx)与[复核脚本](../../config/scripts/component-fixtures/verify-account-popover.mjs)。
