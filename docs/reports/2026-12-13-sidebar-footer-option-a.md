# 侧边栏底部账号与工具栏优化（方案 A）

按用户确认的方案 A 落地侧边栏底部重排，并按要求适当拉高底部账号行高度、放大加粗额度环。

## 修改内容

- [ProviderQuotaRing.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx)：新增可选 `strokeScale` 属性（默认 `1`），支持在不影响其他位置的前提下为侧边栏底部额度环提供更粗的环宽与更清晰的内外环间距。
- [SidebarAccountSwitcher.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx)：
  - 去掉独立外层上边框，改由底部容器统一承担单条顶部分割线，左右内边距统一为 `px-2.5` 与上方项目列表对齐。
  - 账号按钮拉高至 `min-h-11 py-2`，显示精简后的邮箱前缀/昵称（完整邮箱保留在 `title` 悬停与弹窗中）。
  - 额度环由 `size={20}` 提升至 `size={26}` 并启用 `strokeScale={1.25}`，环体更大更粗、辨识度更高。
- [SidebarToolbar.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx)：合并为单条顶部边框（去除账号行与工具栏之间的硬分割线），移除与上方额度环重复的常驻柱状图图标。
- [SidebarSettingsHelpMenu.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/chrome/SidebarSettingsHelpMenu.tsx)：移除常驻低频 `?` 帮助图标，在工具箱（四宫格）下拉菜单内补充「用量总览」入口与「帮助」子菜单，保留全部功能不丢失。

## 验证结果

- `oxfmt` / `oxlint`：4 个修改文件全部 0 warnings, 0 errors。
