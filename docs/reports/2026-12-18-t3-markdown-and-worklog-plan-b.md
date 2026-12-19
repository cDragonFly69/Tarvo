# 统一紧凑 WorkLog（方案 B）与 T3 Code 正文显示风格

按 [R97 聊天排版与活动流统一](../requirements.md#r97-t3-markdown-worklog-plan-b)，本次完成两项调整：一是将 Antigravity 活动流统一到与 Codex、Claude 一致的紧凑 WorkLog（方案 B），消除「顶部计时条 + 连续多条假思考中 + 底部处理中」三层堆叠；二是复用 T3 Code（MIT，固定提交 `92101d64`）的消息正文层级、标题节奏、行内代码与全 Agent 行内文件芯片样式。

![浅色主题真实组件截图](assets/2026-12-18-t3-markdown-and-worklog-plan-b/native-chat__NativeChatTypography--showcase.light.png)

![深色主题真实组件截图](assets/2026-12-18-t3-markdown-and-worklog-plan-b/native-chat__NativeChatTypography--showcase.dark.png)

## 改动内容

**活动流统一（方案 B）**

- 在 `use-native-chat-transcript-slots.ts` 与 `native-chat-transcript-work-runs.ts` 中对全部 Agent 启用思考分组与活跃 WorkLog 合并，运行中隐藏底部冗余状态行，不再单独折叠旧轮次。
- 在 `NativeChatTranscriptRow.tsx` 中取消 Antigravity 顶部强制状态栏，仅保留 Bot 或异常结束态提示。
- 在 `NativeChatToolRun.tsx`、`use-native-chat-work-run.tsx` 与 `NativeChatTurnActivityLine.tsx` 中统一渲染单行摘要 + 最多 3 行实时预览，历史思考按正文块合并在展开明细中，不再重复刷出多条 `思考中...`。

**T3 Code 正文与行内文件芯片风格**

- 在 `NativeChatAssistantMessageRow.tsx` 与 `native-chat-markdown.css` 中复用 T3 Code 的排版阶梯：正文 400 Regular、标题 600 Semibold（`margin: 1.25rem 0 0.5rem`、`line-height: 1.3`）、加粗 700 Bold、行内代码 `0.85em` 浅灰底无边框。
- 在 `NativeChatMarkdown.tsx` 中面向全部 Agent 为带扩展名的工作区文件链接（含行号后缀如 `#L42` / `:1-300`）渲染 `ContextChip` 风格行内文件芯片（彩色语言图标 + 正文色文件名，悬停显示下划线），并移除 `antigravity-chat-tokens.css` 的旧边框胶囊覆盖。

## 验证结果

- 针对性单测：`native-chat-thinking-style.test.tsx`、`NativeChatToolRun.test.tsx`、`native-chat-activity-preview.test.tsx`、`native-chat-markdown-file-links.test.tsx` 与 `p3-mixed-history-regression.test.tsx` 共 5 个文件 41 项全部通过。
- 静态检查与增量门禁：`oxfmt`、`oxlint`、`pnpm tc:web` 与 `pnpm check:changed --base=HEAD --maxWorkers=2` 中改动文件相关检查全部通过（全仓既有 ratchet 项均不在本次改动文件中）。
- 视觉实测：无头 Chromium 渲染 `native-chat/NativeChatTypography:showcase`（宽度 760px，2× DPR），生成明暗两套截图，验证后已关闭夹具服务。未重新打包安装桌面版。
