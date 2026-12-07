# 聊天界面指令卡片默认收起

将聊天记录中的终端指令卡片及工具行改为默认收起，仅在用户主动点击后展开查看完整命令与输出。

## 改动内容

- `src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx`：将 `useNativeChatDisclosure(disclosureKey, defaultExpanded)` 的初始展开状态改为固定 `false`，移除此前针对 Antigravity 命令卡片（`isAntigravity && isCall && view.label?.command === true`）与失败工具行的自动展开逻辑。

## 验证证据

- `oxfmt --write` 与 `oxlint`（`NativeChatToolLine.tsx`）：`0 warnings, 0 errors`。
- Vitest：`src/renderer/src/components/native-chat/tools/` 中与 `lines/`、`runs/`、`diffs/` 相关的 9 个测试文件全部通过（`tasks/` 下 2 个既有测试 `NativeChatStructuredSessionStatus.test.tsx` 与 `WorkerDockGlyph.test.tsx` 属于未改动模块的历史失败）。
