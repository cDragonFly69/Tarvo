# 左侧栏 Tbots 下方新增 Kettu 风格用量页与账号/API 渠道筛选

本次在分支 `cDragonFly69/feat-kettu-usage-page`（基于 `cDragonFly69/rust-all-fixes-and-perf-integration`）上为左侧栏 `Tbots` 下方新增独立「用量」导航入口与完整页面，视觉架构与交互 1:1 对标 Kettu 用量页，并将原弹窗总览中的订阅账号与 API 渠道 Token 归属筛选、明细日志及技能统计完整融入同一视图。所有代码均为 Tavro 自行实现，仅只读参考 Kettu（AGPL-3.0）的页面结构，未拷入上游源码或资源。

## 改动摘要

侧栏入口与主工作区顶层视图已接入工作区历史导航（支持顶栏前进后退），切换至用量页时自动收起右侧边栏以获得宽屏图表展示空间。所有筛选条件统一驱动全页统计指标与图表联动。

- **左侧栏入口与顶层视图接入**：在 `SidebarNav.tsx` 的 `Tbots` 条目正下方新增 `SidebarUsageNavEntry.tsx`，并在 `top-level-view.ts`、`client-ui-params.ts`、`ui-slice-*`、`workspace-navigation-history.ts`、`app-rail-navigation.ts`、`right-sidebar-visibility.ts` 与 `AppWorkspaceShell.tsx` 中注册 `usage` 顶层视图。
- **Kettu 风格用量主视图**：在 `src/renderer/src/components/stats/kettu-usage/` 中构建完整组件与作用域样式 `kettu-usage.css`，包含顶部「用量统计 / 套餐额度」双切卡（30 日可悬停微柱与订阅额度圆环）、吸顶单行筛选栏、四联 KPI 卡片（Token、请求数、估算费用、缓存占比与四色 Token 构成条）、堆叠柱状趋势图（可切换图例与均值参考线）、环形分布明细下钻、53 周活动热力图、24 小时活跃时段图及套餐额度卡片网格。
- **账号订阅与 API 渠道双向筛选**：在吸顶筛选栏新增「全部来源 / 订阅账号 / API 渠道」切换与具体「账号 / API 渠道」下拉选择器，并在主视图下方整合原弹窗总览的「账号与 API 渠道用量」汇总卡、分组列表、每日趋势与最近消耗记录；点击任意汇总卡、账号/API 行或环形明细行均可联动筛选全页图表，同时在页眉提供「总览 / 明细日志 / 技能统计」切换。
- **多语言与来源登记**：在 `en.json` 与 `zh.json` 补齐 `sidebar.nav.usage` 与全部 `kettuUsage.*` 文案，并在 `docs/source-provenance.md` 登记只读设计参考声明。

## 自动化验证

静态检查、类型检查、本地化审计与定向单测全部通过。

- `pnpm exec oxfmt --check` 与 `pnpm exec oxlint --deny-warnings` 对全部新增与改动文件返回 0 警告、0 错误。
- `pnpm tc:node`、`pnpm tc:web` 与 `pnpm verify:localization-coverage` 全部通过。
- Vitest 定向回归 4 个测试套件共 14 项用例全部通过（`kettu-usage-model.test.ts` 3/3、`TokenUsageBreakdownPane.test.tsx` 4/4、`sidebar-nav-header-layout.test.tsx` 3/3、`workbench-render-smoke.test.tsx` 4/4）。

## Electron 实机与截图证据

通过 `pnpm run build:electron-vite` 构建后，使用隐藏后台窗口（`TAVRO_BACKGROUND_LAUNCH=1`）和独立 `--user-data-dir`（保留真实 `HOME` 读取本机历史日志）启动 Electron，在 `1440 × 960` 视口下实测深色与浅色双主题及账号/API 来源筛选切换。运行期间 `pageerror`、`ErrorBoundary` 与 `React #185` 均为 0。

| 场景                                              | 证据截图                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 深色主题：左侧栏 Tbots 下方用量入口与顶部总览     | [01-dark-usage-top.png](assets/2026-12-30-kettu-usage-page/01-dark-usage-top.png)             |
| 深色主题：活动热力图、活跃时段与账号/API 渠道用量 | [02-dark-usage-scrolled.png](assets/2026-12-30-kettu-usage-page/02-dark-usage-scrolled.png)   |
| 深色主题：套餐额度视图                            | [03-dark-quota.png](assets/2026-12-30-kettu-usage-page/03-dark-quota.png)                     |
| 浅色主题：顶部双卡、吸顶筛选栏与趋势分布          | [04-light-usage-top.png](assets/2026-12-30-kettu-usage-page/04-light-usage-top.png)           |
| 浅色主题：热力图与账号/API 渠道分解明细           | [05-light-usage-scrolled.png](assets/2026-12-30-kettu-usage-page/05-light-usage-scrolled.png) |

## 签名打包与原子热部署验收

为保留当前线上已安装的聊天区重构改动，打包前先将 `cDragonFly69/rust-all-fixes-and-perf-integration`（`2589e7511`）无冲突合入本分支（合并提交 `afa31fbdb`），并通过 `pnpm check:changed --base=def99578e` 与合并后 `tc:web` / 定向单测，随后在独立构建目录完成 `arm64` 签名打包、包内实机冒烟与 `/Applications/Tavro.app` 原子热部署。

- **安装版本与签名**：新版本为 `1.4.265-local.1798635508184.afa31fbdb72e`（`arm64`），`codesign --verify --deep --strict /Applications/Tavro.app` 通过，`Identifier=com.stablyai.tavro`，`TeamIdentifier=GLW4LC32UW`，证书 `Apple Development: 8615085084938 (AMS33SRKPH)`，内置 CLI `/Applications/Tavro.app/Contents/Resources/bin/tavro --version` 返回一致版本号。
- **制品哈希一致**：`/Applications/Tavro.app/Contents/Resources/app.asar` SHA-256 为 `bc2ca735fa2b20306974865bbb00019644e9afa0866170f6a612557f4dee5a2d`，`Contents/MacOS/Tavro` SHA-256 为 `800ed33697e703dbebb6b9053f5ad9e08903d25d92728d8e9f5a95fbb6b6aad1`，均与打包产物逐字节一致。
- **包内隐藏冒烟**：以 `TAVRO_BACKGROUND_LAUNCH=1` 和隔离用户目录实机启动签名后的 `Tavro.app`，确认侧栏 `Usage` 入口位于 `New Tbot` 正下方、跨重启保持激活态、Kettu 用量页与账号/API 渠道筛选栏正常渲染，且 `pageerror` 与 `ErrorBoundary` 均为 0。
- **原子热部署与清理**：使用 `ditto` 预拷贝并先验签再原子切换，未中断当前运行中的 Tavro 主进程（`PID 17098`），旧版本 `1.4.265-local.1798633451201.2589e75110af` 保留在 `/Applications/.Tavro.app.old` 供回滚；本次打包与冒烟使用的 `build-scratch` 临时目录及工作树内临时缓存已全部清理回收。

重启正在运行的 Tavro（`Cmd+Q` 后重新打开）即可立即生效。
