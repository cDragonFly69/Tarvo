# 窄分屏聊天面板自适应布局修复报告

## 问题背景

当桌面窗口开启多栏分屏、聊天面板被挤压至约 240–320px 宽度时，聊天界面出现两处明显的挤压与溢出问题：一是助手消息底部的操作栏（复制、回顶、用量、更多、时间戳）横向溢出并截断末尾时间（如 `20:(`）；二是底部输入框工具栏中的模型选择器胶囊固定为 `w-max shrink-0` 且正文最大宽达 `12rem`，在窄宽下触发 `data-terminal="true"` 将 `...`、模型按钮与发送按钮 `↑` 拆成尴尬的三行。

## 改动内容

本次改动仅调整窄宽下的弹性收缩、渐进式降级与换行策略，不影响宽屏布局。

- **消息底部操作栏自适应换行**：在 [NativeChatAgentControls.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/messages/actions/NativeChatAgentControls.tsx#L45-L49) 中为操作栏增加 `min-w-0 flex-wrap gap-x-1 gap-y-0.5`，并在 [NativeChatMessageUsage.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/usage/NativeChatMessageUsage.tsx#L69-L76) 中为用量按钮补充 `max-w-full min-w-0` 与 `truncate`，避免窄宽下时间戳或用量文案被右边界裁切。
- **输入框工具栏三级渐进自适应**：在 [NativeChatComposerToolbar.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/composer/controls/NativeChatComposerToolbar.tsx#L71-L195) 中新增 `data-squeeze` 中间态，并允许常驻控件（如 `model`）在 `compact` / `squeeze` 状态下弹性收缩（`min-w-0 max-w-full shrink`），同时让右侧分组可收缩对齐，优先把 `...`、模型选择器与发送按钮 `↑` 保持在同一行，避免三行错位。
- **模型选择器触发按钮窄宽压缩**：在 [NativeChatPickerTrigger.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.tsx#L161-L165) 增加 `min-w-0 max-w-full`，并在 [main.css](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/assets/main.css#L140-L176) 中为 `[data-compact='true']` 与 `[data-squeeze='true']` 定义渐进式压缩规则：`compact` 态收紧内边距并单行省略模型名，`squeeze` 态自动隐藏次要账号/思考等级小字与信号格，仅保留图标、模型名、闪电标识与下拉箭头。

## 验证结果

格式化、Lint、行数棘轮、Web 类型检查与窄宽组件渲染均已验证通过。

- `./node_modules/.bin/oxfmt --write`（5 files）：通过。
- `./node_modules/.bin/oxlint`（4 TSX files）：通过（0 warnings, 0 errors）。
- `node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs`：通过（`max-lines ratchet OK`）。
- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`：通过（0 errors）。
- 窄宽模型目录渲染截图已归档至 [native-chat__session__options__controls__NativeChatOfficialModelCatalog--narrow.dark.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-narrow-chat-pane-responsive-layout/native-chat__session__options__controls__NativeChatOfficialModelCatalog--narrow.dark.png)。
