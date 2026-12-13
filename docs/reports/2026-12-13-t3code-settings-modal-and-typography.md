# 对齐 T3 Code 设置弹窗 UI 与全局字体样式

从 GitHub 拉取最新 `pingdotgg/t3code@6d4264cdb8f3f19e0e4ca8f1b53cfffc1d3fb53e`（MIT）源码，分析其全局字体定义与设置页浮层弹窗架构，并在 Tavro `cDragonFly69/rust-main-integration` 分支落地对齐。

## 全局字体与排版对齐

此前 Tavro 默认将 `DM Sans` / `Geist` 放在系统字体之前，并在 `body` 上叠加了 `letter-spacing: 0.01em`，导致拉丁字符与中文混排风格割裂且字形偏松。本次已对齐 T3 Code 的 `apps/web/src/index.css`：

- [main.css](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/assets/main.css)：默认 `--app-font-family` / `--font-sans` 调整为 `-apple-system, BlinkMacSystemFont, 'Inter Variable', 'Segoe UI', system-ui, sans-serif`，`--font-mono` 对齐 `ui-monospace, 'SF Mono', ...`，`body` 字距恢复为 `letter-spacing: normal`。
- [app-font-family.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/app-shell/appearance/app-font-family.ts) 与 [app-font-family.test.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/app-shell/appearance/app-font-family.test.ts)：同步运行时字体回退链与单元测试。
- [shared/app-lifecycle/appearance/app-font-family.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/shared/app-lifecycle/appearance/app-font-family.ts)：将 `DEFAULT_APP_FONT_FAMILY` 从 `'DM Sans'` 改为 `'system-ui'`，并新增 `isDefaultAppFontFamily`，把旧配置中残留的 `'DM Sans'` / `'Geist'` 统一映射为 T3 Code 的系统优先字体栈，确保主页、侧边栏、聊天、Popout、Space 及设置页全部同步生效（用户手动指定的自定义字体不受影响）。
- [native-chat-appearance-style.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/native-chat/appearance/native-chat-appearance-style.ts) 与 [mobile-page.css](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/assets/mobile-page.css)：同步聊天默认字体栈与移动端页面字体声明，清除硬编码的 `'DM Sans', 'Geist'`。

## 设置页浮层弹窗与视觉层级

参考 T3 Code 的 `AppRouteModal.tsx`、`routes/_chat.settings.tsx`、`SettingsSidebarNav.tsx`、`SettingsGroup.tsx` 与 `settingsLayout.tsx`：

- [use-app-chrome-layout.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/app-shell/chrome/use-app-chrome-layout.ts)：打开设置时依据 `previousViewBeforeSettings` 保持底层工作区与侧边栏可见，不再切白或隐藏工作台。
- [settings-page-renderer.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/page/settings-page-renderer.tsx)：改为居中浮层弹窗（`fixed inset-0 z-50 bg-black/32 backdrop-blur-xs`，`sm:max-h-[60rem] sm:max-w-[80rem] sm:rounded-2xl sm:border sm:shadow-2xl/40`），支持点击遮罩关闭（含拖拽选字防误触）。
- [SettingsSidebar.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/navigation/SettingsSidebar.tsx) 与 [SettingsSidebarSearch.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/navigation/SettingsSidebarSearch.tsx)：收窄至 `w-60`，移除冗余「返回应用」顶栏，将搜索栏置于顶部并采用悬停透明底；去掉大写追踪分组标题，统一为 `text-xs font-medium`。
- [SettingsHeader.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/navigation/SettingsHeader.tsx)、[SettingsSection.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/section-layout/SettingsSection.tsx) 与 [SettingsGroup.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/section-layout/SettingsGroup.tsx)：统一面包屑、右侧关闭按钮、紧凑章节头以及 `rounded-xl border-border/60 bg-card/40` 分组卡片样式。

## 验证结果

- `oxfmt` / `oxlint`：9 个文件全部 0 warnings, 0 errors。
- `vitest run src/renderer/src/app-shell/appearance/app-font-family.test.ts`：1/1 通过。
- `npm run tc:web`：本次改动文件 0 报错（同工作树另一会话的 `repo-header-project-actions.tsx(246,7)` 报错与本改动无关）。
- 临时拉取的 `t3code` 源码目录已删除，来源已登记至 [source-provenance.md](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/docs/source-provenance.md)。

## 补充微调（1:1 复刻与底部账号区完整展示）

针对实机验收反馈，补齐了以下细节：

- **全局字体 `@theme` 绑定与设置页排版**：在 [main.css](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/assets/main.css) 的 Tailwind v4 `@theme` 中直接声明 `--font-sans` 与 `--font-mono`，并将 `.settings-view-shell` 的标签、说明、下拉触发器（`32px`）与行高（`padding-block: 12px`）统一为 T3 Code 的 `14px / 12px` 层次。
- **设置弹窗 1:1 视觉细节**：[SettingsSidebar.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/navigation/SettingsSidebar.tsx) 导航项升级为 `text-sm font-medium`、`bg-primary/12` 柔和选中态与 `stroke-[1.75]` 图标；[SettingsSidebarSearch.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/navigation/SettingsSidebarSearch.tsx) 对齐 `text-sm` 输入与右侧快捷键 `/` 键帽回退；[SettingsHeader.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/navigation/SettingsHeader.tsx) 面包屑对齐 `text-sm`；[SettingsSection.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/section-layout/SettingsSection.tsx) 在无操作按钮或徽章时隐藏与面包屑重复的二级标题，页面直接以分组卡片标题开篇；[SettingsGroup.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/settings/section-layout/SettingsGroup.tsx) 分组标题与卡片内边距统一为 `px-4`、`text-base font-semibold`。
- **左下角账号区完整展示**：[SidebarAccountSwitcher.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx) 改为 32px（`size="md"`）头像配右侧两行布局，上行展示账号名、加粗双额度环（`size={25}`、`strokeScale={1.3}`）与切换箭头，下行完整展示邮箱地址不再截断 `@gmail.com`。
