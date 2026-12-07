# 更新完成弹窗极简优化

按确认的「方案 A · 极简通透」草图重构了更新完成后的弹窗布局，移除重复二级标题与空状态解释语句，并将本地构建后缀收敛为紧凑徽章。

## 改动内容

- `src/renderer/src/components/maintenance/update-card/PostUpdateChangelogDialog.tsx`：
  - 使用 Tavro 几何品牌徽标替代通用 `Sparkles` 图标，主标题仅展示主版本号（`已更新至 v1.4.215`），本地构建号（`-local.<ts>.<commit>`）提取为右侧短等宽徽章（如 `9727944`），避免标题折行。
  - 移除可见的二级标题（`DialogDescription` 仅保留 `sr-only` 以满足无障碍语义），并彻底移除无更新日志时的「本次版本已完成安装并重启……」解释框；无日志时弹窗自动收紧为标题栏 + 底栏。
  - 有更新日志时去掉嵌套灰框，解析条目以彩色圆点、粗体关键词与细分割线直接排布在弹窗主体中，底部精简为「发布说明 ↗」与「开始使用」。

## 验证证据

- `oxfmt --write` 与 `oxlint`（`PostUpdateChangelogDialog.tsx`）：`0 warnings, 0 errors`。
