# 优化 Antigravity 运行中「✦ 处理中...」状态行

日期：2026-12-21

范围：优化 Antigravity 运行中活动行（实时 2–3 行流式预览、明确阶段文案与实时秒数），并消除运行中「已处理 Ns」与「处理中...」并存的割裂感。未推送、未打包、未改动 `/Applications/Tavro.app`。

## 结论

Antigravity 会话运行期间，底部星芒活动行现在会按阶段显示「正在思考 · Ns」「正在执行工具 · Ns」或「等待模型响应 · Ns」，秒数每秒实时跳动；有流式思考或活跃工具输出时，会在其下方以紧凑柔灰的 2–3 行展示最新内容，阶段结束后平滑收起。回合仍运行时不再同时出现「已处理 Ns」状态栏与底部活跃行，头像身份保留在回合栏、唯一活跃计时收敛到底部星芒行；Claude、Codex、DeepSeek 与 Wave 17 恢复的 Antigravity 初版界面保持不变。

## 改动摘要

**实时流式预览与阶段计时**

- `src/renderer/src/components/native-chat/messages/reasoning/NativeChatTurnActivityLine.tsx`：Antigravity（`thinkingStyle === 'gemini'`）恢复实时秒数并显示阶段文案，流式思考时截取最新最多 3 行，活跃工具时展示工具摘要与最新输出尾部，复用 `NativeChatActivityPreview` 以柔灰无星芒、左缩进对齐方式渲染；思考/停止优先级与其他 Agent 分支不变。
- `src/renderer/src/components/native-chat/tools/runs/NativeChatActivityPreview.tsx`：新增 `nativeChatActivityTailLines`（长行分段并取最新尾部）与 `nativeChatToolPreviewEntries`（工具动词/目标摘要加最新最多 2 行输出，合计至多 3 行）；预览在 entries 清空时保留最后一次内容完成 340ms 收起过渡后再卸载，减少动效模式立即收起。
- `src/shared/native-chat/transcript/row-content/native-chat-live-line.ts`：新增 `selectNativeChatLiveTool`，只从活跃工作回合尾部仍处于 `running`（或工作态下无生命周期）的工具调用中选择 `activeTool` 并配对结果；已完成工具、思考态、停止态都不会被当作活跃工具。
- `src/renderer/src/components/native-chat/conversation/turns/NativeChatWorkingStatus.tsx`：Antigravity 运行中不再渲染「已处理 Ns」与独立秒表，仅保留机器人头像/名称身份；无身份且无操作按钮时整行返回 `null`；轮次结束后恢复既有耗时显示。
- `src/renderer/src/i18n/locales/zh.json` 与 `en.json`：新增 `antigravityThinking`（正在思考 / Thinking）、`antigravityRunningTool`（正在执行工具 / Running tool）、`antigravityWaiting`（等待模型响应 / Waiting for response）。

## 验证记录

- `src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx` 共 21 项通过，其中新增 6 项覆盖：流式思考显示最新 3 行并随阶段结束收起；无输出显示等待阶段且秒数实时跳动；活跃工具显示工具摘要与最新输出尾部，完成后回到等待态且不误报执行工具；运行中不出现「已处理」并在结束后显示用时；无身份时隐藏活跃回合栏，有机器人身份时仅保留头像名称；转写回合栏与活跃行合起来只有底部一个活跃计时。
- `src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx`、`tools/runs/native-chat-activity-preview.test.tsx`、`tools/runs/native-chat-history-activity.test.tsx` 与 `src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 全部通过；5 个测试文件合计 67 项通过，其中 smoke 4/4。更新了 Antigravity 活跃态不再存在独立状态栏的旧断言。
- `tc:web`（`./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false`）退出 0。
- 全部改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过；React Compiler 兼容性 ratchet 通过（6657 functions compile）。
- 环境仅有 Node 26.12.1 可用，宿主机 `pnpm` shim 报 `ENOEXEC`，因此按约定直接使用底层 `node` 脚本与 `./node_modules/.bin/` 执行门禁；未执行 `git push`、未打包、未覆盖安装 `/Applications/Tavro.app`。

## 证据与边界

证据为上述单元测试与静态门禁输出；本次未启动 Electron 窗口或组件截图服务，未生成截图。改动仅限 Antigravity 活跃行、共享活跃工具选择、预览组件与回合状态栏的 Antigravity 分支；Claude / Codex / DeepSeek 的标签、预览与 WorkLog 行为未变。
