# 左侧导航栏（AppRail）图标切换为 Remix Icon 报告

## 变更概述

根据用户要求，已将桌面端左侧导航栏（`AppRail` 及内置工具入口）的默认 Lucide 单色线框图标整体替换为 [Remix Icon](https://remixicon.com/)（`@remixicon/react@4.9.0`，Apache-2.0 协议），并采用成对的 `Line`（未选中态）与 `Fill`（激活态）双态切换，提升深色界面下的几何精致度与选中状态辨识度。

## 图标映射与改动文件

| 入口                            | 原 Lucide 图标                             | 新 Remix Icon（未选 / 激活）                                   | 所在文件                                                           |
| ------------------------------- | ------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Workspaces（工作区）            | `Layers`                                   | `RiStackLine` / `RiStackFill`                                  | `src/renderer/src/components/app-rail/AppRail.tsx`                 |
| Knowledge（知识库）             | `BookOpen`                                 | `RiBookOpenLine` / `RiBookOpenFill`                            | `src/renderer/src/components/tavro-tools/TavroToolsNavigation.tsx` |
| Image Studio（图像工坊）        | `Image`                                    | `RiImageAiLine` / `RiImageAiFill`                              | `src/renderer/src/components/tavro-tools/TavroToolsNavigation.tsx` |
| Usage（用量统计）               | `BarChart3`                                | `RiBarChartBoxLine` / `RiBarChartBoxFill`                      | `src/renderer/src/components/tavro-tools/TavroToolsNavigation.tsx` |
| Agent Providers（智能体与账号） | `UserCog`                                  | `RiRobot2Line` / `RiRobot2Fill`                                | `src/renderer/src/components/tavro-tools/TavroToolsNavigation.tsx` |
| Tasks（任务）                   | `List`                                     | `RiCheckboxMultipleLine` / `RiCheckboxMultipleFill`            | `src/renderer/src/components/app-rail/AppRail.tsx`                 |
| Automations（自动化）           | `CalendarClock`                            | `RiTimerFlashLine` / `RiTimerFlashFill`                        | `src/renderer/src/components/app-rail/AppRail.tsx`                 |
| Artifacts（产物）               | `Files`                                    | `RiFolder3Line` / `RiFolder3Fill`                              | `src/renderer/src/components/app-rail/AppRail.tsx`                 |
| Skills（技能）                  | `BookOpen`                                 | `RiSparkling2Line` / `RiSparkling2Fill`                        | `src/renderer/src/components/app-rail/AppRail.tsx`                 |
| Tavro Mobile（移动端）          | `Smartphone`                               | `RiSmartphoneLine` / `RiSmartphoneFill`                        | `src/renderer/src/components/app-rail/AppRail.tsx`                 |
| More / Customize（更多）        | `Ellipsis` / `SlidersHorizontal` / `Check` | `RiMoreLine` / `RiMoreFill`、`RiEqualizer2Line`、`RiCheckLine` | `AppRailMoreMenu.tsx`、`AppRailCustomizeMenu.tsx`                  |

## 验证结果

- 代码规范与格式：`oxlint` 0 error / 0 warning；`oxfmt --check` 全部通过。
- 类型检查：`npm run tc:web` 通过。
- 单元测试：`src/renderer/src/components/app-rail/` 单元测试运行通过。
- 桌面端构建：`node config/scripts/desktop-build/execution/run-electron-vite-build.mjs` 构建完成，重启桌面应用即可看到新图标。
