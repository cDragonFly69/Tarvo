# 侧栏额度入口并入个人栏

R97 桌面侧栏移除了独立额度卡片。Seraph 名称和设置齿轮之间的 24px 胶囊显示提供商、14px 圆环和剩余百分比。名称可截断，胶囊和齿轮保留宽度。

圆环取可用窗口中较低的剩余比例。超过 35% 为绿色，15% 至 35% 为琥珀色，低于 15% 为红色。悬停可查看账号、各窗口余量和已知重置时间。点击向上打开原账号浮层。

沿用已有账号判断和窗口提取逻辑，未增加 Zustand 选择器。账号暂缺读数时只显示品牌入口，无账号时隐藏入口，设置仍可用。

## 验证

在 Node 24.24.0 下使用 pnpm 12.18.0 的 JS 入口执行 `tc:web`，检查通过。使用 `vitest run --config config/vitest.config.ts --maxWorkers=2` 验证侧栏账号、工具栏及工作台，共 8 个文件 68 项通过。单独复跑 `workbench-render-smoke.test.tsx`，4 项全部通过。

[胶囊测试](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx)核对了尺寸、阈值、重置提示、账号卡片、双窗口和添加入口。[系统账号测试](../../src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx)覆盖 Codex、Claude 和空账号状态。

`oxlint --deny-warnings`、`oxfmt --check` 和 `git diff --cached --check` 均通过。`check:changed --base=HEAD --maxWorkers=2` 用时 151.8 秒，33 项中通过 29 项，包含关联单测、类型检查及导入边界。以下四项失败涉及基线中未改动的代码。

- localization coverage、catalogs 和 extraction 检出 Bots 与更新日志文案、缺失的 updates 键和四个无引用键。
- react-compiler-compat-ratchet 检出 WorkerDockRoster.tsx 第 306 行在缓存块内读取 virtual.getVirtualItems。

本分支未进行桌面四视图实测或打包。释放的实际高度和动画观感待集成验证。
