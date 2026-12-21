# 历史思考行活跃态收口修复交付报告

日期：2026-12-21
范围：桌面原生聊天历史 `reasoning` 行与工作流内思考行的活跃态判定
结论：已修复历史思考行误挂运行中动效的问题，尾部仍在流式生成的思考行保持原有连续动效；门禁与定向回归测试全部通过，代码与文档已提交到当前隔离分支，未 push、未打包。

## 1. 根因与修复

**根因有两层。** 一是历史非 Antigravity 思考行在完成后仍渲染与运行态相同的三点/点阵静态图标，实机上看起来仍像运行中；二是工作流内所有思考行共用工作流的 `activeTurnIsWorking` / `trailingRun` 布尔值，尾部分段仍在工作时，同一条工作流里更早的历史思考行也被当作活跃行。历史单行思考行虽已按 `trailingRun` 收口，但缺少「当前 Turn 中该思考块之后不能有任何正文、工具或新思考块」的尾部唯一判定。

**修复以 Turn 尾部的唯一思考块为活跃源。** 新增 `nativeChatActiveReasoningId`，从当前运行中的工作 Turn 末尾向前找到最后一条会绘制内容的助手/思考消息，只有它是思考块时才返回其 id；思考槽、工作流槽和消息行都只认这个 id。工作流按成员把唯一活跃思考 id 传给对应的思考行，不再把整个工作流或整个 Turn 的运行态广播给历史思考。历史非 Antigravity/DeepSeek 思考折叠头去掉三点/点阵图标，只保留摘要文本与展开箭头；Antigravity 的四角星思考头与 DeepSeek 的中性黑灰完成态保持不变。

**改动文件**：

- `src/shared/native-chat/transcript/row-content/native-chat-reasoning-row.ts`：新增尾部唯一活跃思考判定。
- `src/renderer/src/components/native-chat/conversation/slots/native-chat-transcript-slots.ts` 与 `native-chat-transcript-slot.ts`：在槽位构建时标记唯一 `liveReasoningId`。
- `src/renderer/src/components/native-chat/tools/runs/native-chat-transcript-work-runs.ts`：工作流槽保留成员中的唯一活跃思考 id。
- `src/renderer/src/components/native-chat/messages/rows/NativeChatTranscriptRow.tsx`、`NativeChatMessageRow.tsx`：把 `liveReasoningId` 收敛到单行思考与工作流思考。
- `src/renderer/src/components/native-chat/tools/runs/use-native-chat-work-run.tsx`：工作流思考按 `liveReasoningId` 判定活跃，而不是工作流布尔值。
- `src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.tsx`：历史静默头去掉三点/点阵图标，增加 `data-native-chat-reasoning-state` 与 `data-native-chat-reasoning-id` 观测属性。
- `src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx` 与 `use-native-chat-work-run.performance.test.tsx`：补充历史思考行与 Antigravity 工作流多思考回归测试。

**红线保持**：本次未新增或修改任何返回新建数组/对象的 Zustand 或 `useSyncExternalStore` selector，无 React #185 风险；尾部活跃思考行仍使用原有连续 CSS/SVG 动效，没有步进或降帧降级；没有改动 Wave 17 恢复的 Antigravity 初版界面、DeepSeek 中性黑灰或 `BUG-061` 历史工具行独立计时。

## 2. 验证结果

定向运行 10 个相关测试文件共 89 项全部通过，包含 `native-chat-history-activity`、`DeepSeekActivity`、`antigravity-phase1`、`native-chat-thinking-style`、`NativeChatReasoningRow` 性能约束、`use-native-chat-work-run` 性能约束、流式槽位性能约束、`p3-mixed-history-regression`、`native-chat-activity-preview` 与 `workbench-render-smoke`；另单独复跑 `workbench-render-smoke.test.tsx` 4/4 通过。新增回归覆盖同一运行中 Turn 的「思考块 → 正文 → 工具运行 → 正在运行思考块」场景，断言前序历史思考块为静默态且没有运行图标，而尾部流式思考在实时活动行继续保持对应运行态动效；同时覆盖 Antigravity 尾部工作流内多个历史思考块只让最后一个保持活跃。

`tc:web` 退出 0；全部改动源码与测试文件的 `oxlint --deny-warnings` 与 `oxfmt --check` 通过。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
git diff --name-only -- '*.ts' '*.tsx' | xargs node node_modules/oxlint/bin/oxlint --deny-warnings
git diff --name-only | xargs node node_modules/oxfmt/bin/oxfmt --check
TAVRO_BACKGROUND_LAUNCH=1 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.test.tsx \
  src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.performance.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-work-run.performance.test.tsx \
  src/renderer/src/components/native-chat/conversation/slots/native-chat-transcript-streamed-slots.performance.test.ts \
  src/renderer/src/components/native-chat/tools/runs/p3-mixed-history-regression.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

宿主机 `pnpm` 报 `ENOEXEC`，以上门禁直接通过 `node` 调用底层脚本与 `node_modules` 可执行文件完成；工作区依赖通过指向同基线集成工作区的 `node_modules` 软链接复用。提交后 `git status --short` 为空。
