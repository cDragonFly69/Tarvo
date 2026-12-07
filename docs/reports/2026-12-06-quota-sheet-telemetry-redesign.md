# 多账号额度弹窗单行账号与精密遥测视觉重构报告

本次继续优化多账号额度弹窗，移除了由邮箱前缀拆分产生的重复账号标题行，仅展示原始账号标识，并结合 `frontend-design` 的高对比度精密仪表风格与 Tavro `STYLEGUIDE.md` 克制视觉规范重做了弹窗排版与数据格结构。

## 改动摘要

核心调整聚焦在账号身份去重、消除嵌套边框以及补足邮箱横向展示空间三个方面。

- **原始账号单行呈现**（`provider-quota-card-groups.ts`、`ProviderQuotaPopoverCard.tsx`）：`formatAccountIdentity` 不再按 `@` 拆分前缀与邮箱，直接返回原始账号 `label`，当前账号与备选账号行均改为单行显示完整账号，并保留 `title` 悬停完整提示。
- **精密遥测分栏数据格**（`ProviderQuotaMetricsGrid.tsx`）：移除原先分组框套小卡片的多层圆角边框，改为单层 hairline 分栏容器（`divide-x`），将剩余百分比放大至 `18px` 等宽数字，把 `3px` 健康状态进度条内嵌在数值与重置倒计时之间，同时保留 `0%` 耗尽的红色弱底提示。
- **克制头栏、柔色头像与推荐态**（`ProviderQuotaPopoverCard.tsx`、`ProviderQuotaRingRail.tsx`）：顶栏精简为图标、提供商名称与账号总数胶囊；头像改为低饱和度半透明色底配内描边，避免多账号色彩杂乱；推荐切换行增加左侧 `2px` 翠绿指示边线；弹窗宽度由 `348px` 微调至 `368px`，确保常见完整邮箱与套餐徽章、操作按钮同行完整显示且不截断。

## 验证证据

所有静态检查与暗/亮双主题组件快照均已通过，截图已保存在同目录 `assets` 下供随时核对。

- **静态检查**：`oxfmt`、`oxlint`（5 个文件，0 warnings / 0 errors）、web 类型检查（`config/tsconfig.tc.web.json`，0 errors）全部通过。
- **渲染截图**：
  - 暗色主题：`docs/reports/assets/2026-12-06-quota-sheet-telemetry-redesign/status-bar__usage__ProviderQuotaRingRail--multiAccountPopoverCards.dark.png`
  - 亮色主题：`docs/reports/assets/2026-12-06-quota-sheet-telemetry-redesign/status-bar__usage__ProviderQuotaRingRail--multiAccountPopoverCards.light.png`

![多账号额度弹窗暗色渲染](assets/2026-12-06-quota-sheet-telemetry-redesign/status-bar__usage__ProviderQuotaRingRail--multiAccountPopoverCards.dark.png)
![多账号额度弹窗亮色渲染](assets/2026-12-06-quota-sheet-telemetry-redesign/status-bar__usage__ProviderQuotaRingRail--multiAccountPopoverCards.light.png)

## 输入框高帧率丝滑光标与新包构建

本次同步为聊天输入框加入了类 Antigravity 风格的高帧率平滑光标，并清理旧构建产物后重新打包、签名、安装并启动了新的桌面端应用。

- **平滑滑行与呼吸闪烁光标**（`NativeChatSmoothCaret.tsx`、`NativeChatPromptEditor.tsx`、`main.css`）：基于 ProseMirror `coordsAtPos` 实时定位，在独立 DOM 覆盖层上通过 `translate3d` 执行 `72ms cubic-bezier(0.22, 1, 0.36, 1)` GPU 合成滑行，全程零 React 重渲染；输入与移动时保持常亮，停顿 `380ms` 后切换为柔和呼吸渐变（`1.05s`）；滚动瞬时锁定、选区与 IME 拼音输入期间自动让位原生光标，并完整支持 `prefers-reduced-motion: reduce`。
- **清旧重编与安装校验**：构建前已清除旧 `dist/` 与 `out/`，完成后已将新包通过 `ditto` 安装至 `/Applications/Tavro.app` 并清理临时 `dist/` 目录，随后启动新应用。
  - 安装版本：`1.4.214-local.1796571545791.da337b1a0415`
  - `app.asar` SHA-256：`832d6698c63a0e54eafb5664de073a1895819aa14b20c83bd10d27eb466c5cd1`
  - 签名与运行时校验：`codesign --verify --deep --strict /Applications/Tavro.app`、`oxfmt`、`oxlint`（0 warnings / 0 errors）、`config/tsconfig.tc.web.json` 全部通过。
