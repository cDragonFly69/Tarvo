# 对话内文件链接左键直接右侧预览

点击对话消息中的文件链接胶囊（如 `.tsx`、`.json`、`.md`、`.png`）时，不再弹出目标选择菜单，而是直接在右侧预览/编辑器打开；打开方式选择与复制路径保留在右键菜单中。

## 改动内容

- `src/renderer/src/components/native-chat/links/actions/use-native-chat-file-link-click.ts`：
  - 左键点击文件链接时直接调用 `openDetectedFilePath` 在右侧打开预览/编辑器（按住 `Shift` 点击仍可使用系统默认应用打开）。
  - 不再在普通左键点击时触发 `LinkActionRequest` 选择弹窗。
- 右键菜单保持复用现有实现（`src/renderer/src/components/native-chat/pane/actions/native-chat-context-menu-target.ts` 与 `NativeChatContextMenuItems.tsx`），右键文件链接仍提供在 Tavro 打开、使用默认应用打开、在访达中显示、复制路径等全部选项。

## 验证证据

- `oxfmt --write` 与 `oxlint`（`use-native-chat-file-link-click.ts`）：`0 warnings, 0 errors`。
