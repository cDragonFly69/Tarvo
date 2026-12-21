# 恢复 Antigravity 初版聊天界面并修复历史活动步骤耗时与运行态

日期：2026-12-21

范围：在当前隔离工作区恢复 `dc3af7e54` / `46a9929a8` / `972794430` 的 Antigravity 初版聊天界面（含 `antigravity-cli` / `agy` 别名），并修复同一轮多段交替历史活动行重复显示同一耗时与残留运行中图标的问题。未推送、未打包、未改动 `/Applications/Tavro.app`。

## 结论

Antigravity 会话重新走经典展开分支：冰蓝右对齐用户气泡、淡蓝紫四角星思考块、无外框工具运行头（默认展开、分类彩标）、动词在前文件胶囊、独立命令卡片与 `exit N` 胶囊、经典星芒活动行均恢复，且 `antigravity-cli` 与 `agy` 完整映射到同一视觉管线。Claude / Codex / DeepSeek 等 Agent 的 WorkLog 保持不变；历史分段不再共享整轮计时或残留运行中图标，只按自身起止时间显示独立耗时。

## 改动摘要

**Antigravity 初版 UI 与别名接入**

- `src/shared/native-chat/agent-runtime.ts` 将 `antigravity-cli`、`agy` 映射到 `antigravity`；`NativeChatSurface.tsx` 用运行时归一化 `data-native-chat-agent`；`antigravity-chat-tokens.css` 同时匹配 `antigravity` 与 `antigravity-cli`。
- 恢复 `use-native-chat-transcript-slots.ts`、`native-chat-transcript-work-runs.ts`、`NativeChatTranscriptRow.tsx`、`NativeChatToolRun.tsx`、`use-native-chat-work-run.tsx` 的 `isAntigravity` 经典分支；经典工具运行默认展开，绕过紧凑 WorkLog 摘要与三行预览。
- 恢复 `AntigravityFileIcon.tsx`、`antigravity-chat-tokens.css` 初版语言图标与令牌样式；`NativeChatMarkdown.tsx` 恢复 Antigravity 专属 `data-antigravity-file-pill` + `AntigravityFileIcon`；`NativeChatClassicToolLine.tsx` 恢复 `data-antigravity-command-card`、`exit N` 胶囊和带 `data-antigravity-file-pill` 的文件胶囊，命令卡片默认展开；`NativeChatDiffCard.tsx` 恢复有框文件胶囊；`NativeChatReasoningRow.tsx` 恢复「已思考 Ns」四角星折叠标题；`NativeChatTurnActivityLine.tsx` 恢复星芒脉冲活动行。

**历史步骤唯一活跃态与独立耗时**

- `native-chat-tool-run-header.ts` 的 `live` 强制要求尾部且 `activeTurnIsWorking !== false`，历史分段即使残留 `running` 调用也立即 settled。
- `NativeChatToolRun.tsx` 只在 `live` 时启动实时时钟，优先使用本分段 `segmentStartedAt`；完成态依次使用回合尾部记录耗时、本分段 `segmentStartedAt → segmentCompletedAt`、分段内工具耗时，缺失时不伪造耗时；历史行不再渲染 `ThinkingIcon` 三点/点阵球或实时扫光，DeepSeek 完成态也改用独立分段耗时。
- `use-native-chat-work-run.tsx` 暴露工作流首成员 `startedAt` 与末成员 `completedAt`；`NativeChatAssistantMessageRow.tsx` 传给工具运行；`NativeChatTranscriptRow.tsx` 只把回合级实时时间传给当前活跃尾行；`NativeChatMessageRow.tsx` 按 `trailingRun` 收口历史思考行与工作流思考的运行态。
- 新增纯函数辅助模块 `native-chat-tool-run-duration.ts` 与 `native-chat-tool-run-preview.ts`，保持工具运行组件在 lint 行数上限内。

## 验证记录

- 新增 `src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx`，15 项通过：`antigravity` / `antigravity-cli` / `agy` 映射与 Surface 属性、冰蓝气泡、经典工具运行（默认展开、文件胶囊、命令卡片 `exit 0`）、Markdown 文件胶囊、四角星思考耗时与星芒活动行。
- 新增 `src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx`，7 项通过：Claude/Codex/DeepSeek 多段交替历史流中历史行保持 settled、各自显示 `2s`/`3s`/`4s`（DeepSeek 对应中文「秒」）且推进计时后不变、活跃尾行保留运行中动画与实时计时；残留 running 调用与历史思考图标被清除；Antigravity 经典历史行无实时扫光与重复 `14s`。
- 更新 `native-chat-activity-preview.test.tsx` 与 `p3-mixed-history-regression.test.tsx` 的 Antigravity 断言；相关 16 个测试文件 93 项通过，另 7 个相关测试文件 32 项通过。
- `src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 4/4 通过。
- `tc:web`（`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`）退出 0。
- 全部改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过。
- 环境仅有 Node 26.12.1 可用，宿主机 `pnpm` shim 报 `ENOEXEC`，因此按约定直接使用底层 `node` 脚本与 `./node_modules/.bin/` 执行门禁；`build-workspace-packages.mjs` 因调用 `pnpm` 失败，未影响独立类型检查结果。

## 证据与边界

证据为上述测试与静态门禁输出；本次未启动 Electron 窗口或组件截图服务，未生成截图。未执行 `git push`，未打包，未覆盖安装 `/Applications/Tavro.app`；待独立只读审查通过后再统一合入、四视图冒烟与打包。
