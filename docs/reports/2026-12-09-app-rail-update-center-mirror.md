# 左侧导航栏更新中心镜像入口交付报告

日期：2026-12-09
分支：`tavro-main`

## 改动摘要

将底部状态栏的更新中心图标复制一份放置在左侧 AppRail 底部额度环正上方，默认隐藏，仅在检测到 Tavro 应用更新、Agent CLI（Claude / Codex 等）更新、更新进行中或更新失败时显示。

- **共享更新中心状态**（`src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.ts`）：抽离更新检查、版本读取、应用更新与 CLI 更新计数/忙碌/失败状态，供底部状态栏与左侧导航栏共用。
- **底部状态栏入口**（`src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx`）：复用共享状态 hook，保持既有常驻入口与交互不变。
- **左侧导航栏镜像按钮**（`src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx`、`AppRail.tsx`）：置于 `ProviderQuotaRingRail` 正上方；无更新且未打开弹窗时返回 `null`；有更新时显示更新中心图标与数量徽标（进行中显示旋转图标，失败显示警告图标），点击向右展开完整的 `AgentCliUpdateCenterBody` 更新中心弹窗。

## 验证结果

执行 `pnpm check:changed --base=HEAD`（42 项检查）：

- 本次修改的 4 个文件在 `format`、`oxlint`、4 套 TypeScript `typecheck`、`changed-code quality`（含 shadcn 设计系统与 React Doctor）、`localization coverage`、`localization catalogs`、`localization extraction`、`react-compiler-compat-ratchet`、`import boundaries` 与 `unit tests` 中全部通过，0 警告 0 错误。
- 唯一失败项为其他会话未格式化的 5 个无关文件（`cc-switch-*`、`native-chat-session-option-set.ts`、`provider-source-categories.ts`），本轮未触碰。
