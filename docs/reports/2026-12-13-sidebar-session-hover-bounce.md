# 修复侧边栏项目会话悬停时上下跳动问题

鼠标悬停在侧边栏项目下的会话行时，右侧快捷操作按钮从 `hidden` 切换为 `inline-flex` 后把单行高度从 `32px` 撑高到 `40px`，触发虚拟列表重排并在鼠标边界附近反复丢失/重获 `:hover`，造成整行与标题文字持续上下弹跳。

## 根因

- [CompactAgentRowQuickActions.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentRowQuickActions.tsx) 中的置顶（Pin）与新建（`+`）按钮使用了 `Button` 的 `size="icon-xs"`，该变体附带了 [main.css](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/assets/main.css#L1431-L1433) 的 `.icon-control` 工具类。
- `.icon-control` 默认施加 `min-width: 2rem` 与 `min-height: 2rem`（`32px`），覆盖了按钮上写的 `size-5`（`20px`）。
- 会话行静息高度为 `min-h-8`（`32px`，内容行高 `leading-5` 为 `20px` 加 `py-1` 上下 `8px`），悬停显示 `32px` 按钮后行高瞬间变成 `32px + 8px = 40px`，导致标题位移与行高反复抖动。

## 修改内容

- [CompactAgentRowQuickActions.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentRowQuickActions.tsx)：
  - 为 `CompactAgentRowHoverSlot` 容器锁定 `h-5`（`20px`，与标题 `leading-5` 对齐）。
  - 为悬停快捷操作按钮显式设置 `[--icon-control-target:1.25rem] [--icon-control-glyph:0.75rem]`，使 `.icon-control` 的最小尺寸与 `size-5`（`20px`）一致，悬停前后行高严格保持 `32px`（0px 变化）。

## 验证结果

在 `/Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration` 执行：

- `./node_modules/.bin/oxfmt --write src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentRowQuickActions.tsx`：通过。
- `./node_modules/.bin/oxlint src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentRowQuickActions.tsx`：0 warnings, 0 errors。
- `npm run tc:web`：通过。
