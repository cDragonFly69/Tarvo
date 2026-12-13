# 将应用与 CLI 更新入口统一迁移至左侧栏底部

按用户要求，将原本分散在右下角状态栏和右下角悬浮卡片中的 Tavro 本体更新与 Agent CLI 更新提示全部迁移到左侧栏底部，右侧不再弹出或显示更新状态。

## 修改内容

- [AppRailUpdateCenterButton.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx)：新增 `placement?: 'rail' | 'toolbar'`，在左侧底栏模式下适配 `ghost` / `icon-sm` 尺寸并向上展开三段式更新中心弹窗（无更新时自动隐藏；有更新/更新中/失败/需重启时分别展示数量角标、旋转进度、告警和重启图标）。
- [SidebarToolbar.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx)：在左下角设置与工具箱旁挂载 `<AppRailUpdateCenterButton placement="toolbar" />`。
- [StatusBarSurface.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/status-bar/StatusBarSurface.tsx)：移除右侧状态栏的 `UpdateStatusSegment` 与 `AgentCliUpdateStatusSegment`。
- [AppNotificationCards.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/app-shell/root-surfaces/AppNotificationCards.tsx)：移除右下角悬浮通知堆叠中的 `UpdateCard` 与 `AgentCliUpdateCard`，不再在右侧弹出更新卡片。

## 验证结果

- `oxfmt` / `oxlint`：4 个修改文件全部 0 warnings, 0 errors。
