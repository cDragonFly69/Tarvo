# Kettu 风格更新日志弹窗与轻提示改造

本次在分支 `cDragonFly69/feat-kettu-release-notes`（基于 `722bf92a6`）将原有启动时弹出的左下角大卡片改造为 Kettu 风格的两段式更新日志体验：更新后仅在右下角展示单行非阻塞轻提示胶囊，点击「查看更新」或从设置与菜单入口打开时呈现居中宽幅编辑风更新日志弹窗。所有代码与样式均为 Tavro 独立实现，仅只读参考 Kettu（AGPL-3.0）的界面与交互设计，未拷入上游源码或资源。

## 改动摘要

去掉了原本覆盖左侧边栏与底栏的 `380px` 固定大卡片，改为「轻提示 + 居中宽幅弹窗」的分层结构，同时保留全部手动入口与启动提示策略设置。

- **右下角轻提示胶囊**：新增 `PostUpdateNoticePill.tsx`，版本更新后在右下角展示 `38px` 高单行圆角胶囊（「已更新至 vX.Y.Z · 查看更新 · 关闭」），不遮挡左侧栏与主编辑区；关闭即写入已读版本。
- **居中宽幅编辑风更新日志弹窗**：新增 `ReleaseNotesDialog.tsx`、`ReleaseNotesSectionList.tsx` 与作用域样式 `kettu-release-notes.css`，提供 `640px` 宽幅居中弹窗、顶部版本分段切换条（支持浏览最近 8 个版本）、浅色「本次重点」摘要卡片、带上下渐隐遮罩的平滑滚动区、三色圆点分类标题（新增 / 优化 / 修复 + 计数）、左侧模块图标与右侧双栏分组列表，以及简洁页脚。
- **结构化归类与模块分组引擎**：新增 `release-notes-structured.ts`，自动把本地及远端发布说明按「新增 / 优化 / 修复」归类，识别所属功能模块（用量、侧栏、网络、代理、会话、智能体、翻译、更新、设置、终端、外观、工作区）并合并同模块条目，同时支持行内代码胶囊与安全链接渲染。
- **多语言与来源登记**：在 `en.json` 与 `zh.json` 补齐 `updates.startupChangelog.*` 双语键并清理不再使用的旧键，在 `docs/source-provenance.md` 登记只读设计参考声明。

## 自动化验证与实机截图

静态门禁、单测与真实 Electron 隐藏窗口渲染全部通过，视觉核验无裁切、错位或遮挡问题。

- **代码质量与单测**：`oxfmt --check`、`oxlint --deny-warnings`、`pnpm tc:web`、`pnpm verify:localization-coverage` 以及 `pnpm check:changed --base=HEAD` 的全部改动项检查（`changed-code quality` 0 项问题、`react-compiler-compat-ratchet`、`dead design-system classes` 等）均通过；5 个 Vitest 套件共 26 项用例全部通过（含新增 `release-notes-structured.test.ts` 与更新后的 `StartupChangelogCard.test.tsx`）。
- **Electron 实机验证**：以 `TAVRO_BACKGROUND_LAUNCH=1` 和隔离 `build-scratch` 数据目录启动桌面端（`1440 × 960`），确认更新后右下角胶囊尺寸 `290 × 38px`、点击后居中弹窗宽 `608px` 且居中对齐、版本分段切换正常、运行期间 `pageerror` 与 `ErrorBoundary` 均为 0；临时构建目录已通过 `build-scratch.mjs clean --apply` 自动回收。

| 场景                                       | 证据截图                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 深色主题：更新后右下角单行轻提示胶囊       | [01-dark-post-update-pill.png](assets/2026-12-30-kettu-release-notes/01-dark-post-update-pill.png)           |
| 深色主题：居中宽幅更新日志弹窗与双栏分组   | [02-dark-release-notes-dialog.png](assets/2026-12-30-kettu-release-notes/02-dark-release-notes-dialog.png)   |
| 浅色主题：居中宽幅更新日志弹窗与版本切换条 | [03-light-release-notes-dialog.png](assets/2026-12-30-kettu-release-notes/03-light-release-notes-dialog.png) |
