# 全量 Agent 原生活动时间线适配（P0–P3 总验收报告）

本报告汇总全量 Agent 原生活动时间线适配工程 P0 至 P3 全部阶段的最终交付与验收证据。工程覆盖全部 12 项注册槽位（11 个专属 Agent Runtime 各自拥有独立共享层事件/历史适配器与独立前端原生时间线渲染器，其余已接入 Agent 透明归入 `generic` 兜底），全链路严格按真实 `AgentRuntimeId` 分发，彻底杜绝按模型名或 API 提供商名猜测渲染器，未推送远端、未打包、未触碰 `/Applications/Tavro.app`。

## 1. 阶段演进与提交索引

各阶段均在同一隔离分支 `cDragonFly69/feat-agent-native-timelines` 上按顺序推进，每阶段单独通过门禁并留存独立交付报告。

- **P0（`63c76c17f`）**：全栈 `AgentRuntimeId` 身份解耦、12 项槽位 Renderer Registry、OpenAI Codex 与 Anthropic Claude Code 原生时间线改造；详见 `docs/reports/2026-12-16-agent-native-timelines-p0.md`。
- **P1-A（`e2d19b4a0`）**：DeepSeek Harness（`dsh` + `DSH_ACP_DIALECT`）与 Google Antigravity（阶段/任务清单/产物/Browser Agent/Agent Manager，与 Gemini CLI 严格分离）独立全栈原生适配；详见 `docs/reports/2026-12-16-agent-native-timelines-p1a-dsh-antigravity.md`。
- **P1-B（`a3f088b7d`）**：Google Gemini CLI、OpenCode、Hermes Agent 与 Pi Coding Agent 四套独立原生时间线适配；详见 `docs/reports/2026-12-16-agent-native-timelines-p1b.md`。
- **P2（`284cb9afc`）**：Cursor Agent、GitHub Copilot、Grok Build 三套独立原生时间线适配，以及 Tavro 其余 14 个 ACP Agent 与 TUI-only 启动器的 `generic` 兜底边界清单；详见 `docs/reports/2026-12-16-agent-native-timelines-p2.md`。
- **P3（本提交）**：多 Agent 混合渲染隔离验证、历史兼容回归测试、防 React #185 与高频流式更新压力测试、全量 12 槽位无头 Chromium 浅深色视觉对照截图与总验收收口。

## 2. 全部 12 项适配清单与 16 项官方行为矩阵索引

下表汇总全部 12 个注册槽位的协议形态、原生状态、独立模块落点与 16 项官方行为对照表所在报告。所有能力声明均以代码事实为准，不使用主观百分比。

| 序号 | Agent Runtime (`AgentRuntimeId`) | 原生状态 | 接入协议与历史层 | 独立适配器 / 渲染器 | 16 项官方行为表位置 |
| --- | --- | --- | --- | --- | --- |
| 1 | OpenAI Codex (`codex`) | 已实现（P0） | Codex App Server JSON-RPC / `codex_history.rs` | `runtime-activity.ts` / `codex-native-timeline.tsx` | P0 报告第 2 节 |
| 2 | Anthropic Claude Code (`claude-code`) | 已实现（P0） | Claude `stream-json` / `claude_history.rs` | `runtime-activity.ts` / `claude-code-native-timeline.tsx` | P0 报告第 3 节 |
| 3 | Google Antigravity (`antigravity`) | 已实现（P1-A） | `agy` ACP (`ANTIGRAVITY_ACP_DIALECT`) / `antigravity_history.rs` | `antigravity-activity.ts` + `antigravity-timeline-model.ts` / `antigravity-native-timeline.tsx` + `antigravity-task-renderer.tsx` + `antigravity-artifact-renderer.tsx` | P1-A 报告第 3–4 节 |
| 4 | Google Gemini CLI (`gemini-cli`) | 已实现（P1-B） | 官方 `@google/gemini-cli` 语义（与 Antigravity 严格隔离；宿主 ACP 待独立挂接） | `gemini-cli-activity.ts` / `gemini-cli-native-timeline.tsx` | P1-B 报告第 2 节 |
| 5 | DeepSeek Harness (`deepseek-harness`) | 已实现（P1-A） | `dsh --profile acp` (`DSH_ACP_DIALECT`) | `deepseek-harness-activity.ts` / `deepseek-harness-native-timeline.tsx` | P1-A 报告第 2 节 |
| 6 | OpenCode (`opencode`) | 已实现（P1-B） | OpenCode 1.x/2.x ACP (`OPENCODE_ACP_DIALECT`) / `opencode_history.rs` | `opencode-activity.ts` / `opencode-native-timeline.tsx` | P1-B 报告第 3 节 |
| 7 | Hermes Agent (`hermes`) | 已实现（P1-B） | Hermes ACP (`HERMES_ACP_DIALECT`) / `hermes_sqlite.rs` | `hermes-activity.ts` / `hermes-native-timeline.tsx` | P1-B 报告第 4 节 |
| 8 | Pi Coding Agent (`pi`) | 已实现（P1-B） | Pi JSONL-RPC (`PI_RPC_AGENT`) / `pi_branch.rs` | `pi-activity.ts` / `pi-native-timeline.tsx` | P1-B 报告第 5 节 |
| 9 | Cursor Agent (`cursor`) | 已实现（P2） | Cursor ACP (`CURSOR_ACP_DIALECT`) | `cursor-activity.ts` / `cursor-native-timeline.tsx` | P2 报告第 2 节 |
| 10 | GitHub Copilot (`github-copilot`) | 已实现（P2） | Copilot ACP (`COPILOT_ACP_DIALECT`) / `session-scanner-copilot-parser.ts` | `github-copilot-activity.ts` / `github-copilot-native-timeline.tsx` | P2 报告第 3 节 |
| 11 | Grok Build (`grok-build`) | 已实现（P2） | Grok ACP (`GROK_ACP_DIALECT`) / `grok_history.rs` | `grok-build-activity.ts` / `grok-build-native-timeline.tsx` | P2 报告第 4 节 |
| 12 | Tavro 其余已接入 Agent + `generic` 兜底 | 非原生兜底（P2） | 14 个其余 ACP Agent + TUI-only 启动器（`generic-fallback-catalog.ts`） | `genericActivity` / `NativeChatToolRun` 通用折叠路径（`native: false`） | P2 报告第 5 节 |

## 3. 多 Agent 混合渲染、历史兼容与性能 / React #185 专项审计

本阶段通过代码审计与自动化回归测试核验了混合会话隔离、历史兼容与高频渲染稳定性。

- **多 Agent 混合渲染隔离**：核验 `BotGroupTurn.tsx` 为每个 Bot turn 独立包裹 `NativeChatAgentContext value={turn.agent}` 与 `ThinkingVisibleContext value={isVisible}`；在 `p3-mixed-history-regression.test.tsx` 中同树并发挂载全部 12 个 Runtime，确认每个槽位均输出独立 `data-agent-runtime` 与 `data-native-timeline`（`generic` 保持无原生标记），零串台、零样式污染。
- **历史数据兼容**：覆盖 `undefined`、空字符串、`legacy-unknown-agent`、历史别名（`claude`、`claude-agent-teams`、`dsh`、`gemini`、`opencode2`、`copilot`、`grok`）以及未建专属原生时间线的 `omp`/`muse` 会话回放，确认全部 12 槽位均能安全回溯且将孤立 `running` 工具调用降级为 `unknown`，不崩溃、不复活假运行态。
- **性能与防 React #185 审计**：逐文件核查 P0–P3 全部新增与修改组件，确认所有 11 个原生时间线渲染器与产物/任务子组件均未新增 `useSyncExternalStore` 或 Zustand selector；模块级注册表 `runtimeTimelines` 与默认空数组 `EMPTY_BLOCKS`/`EMPTY_SUBAGENT_GROUPS` 均保持稳定引用；连续 40 次高频流式重渲染压力测试零报错，既有工作流性能契约测试保持通过。

## 4. 无头 Chromium 12 槽位浅深色视觉对照验收

本阶段新增 `src/renderer/src/components/native-chat/tools/runs/AllAgentNativeTimelines.fixture.tsx` 夹具，并在无头 Chromium 中同时渲染深色与浅色主题（`pageErrors: []`，无运行时异常、无重叠或横向溢出）。

![12 Agent Native Timelines Dark](assets/2026-12-16-agent-native-timelines-p3/native-chat__tools__runs__AllAgentNativeTimelines--allAgentNativeTimelines.dark.png)

![12 Agent Native Timelines Light](assets/2026-12-16-agent-native-timelines-p3/native-chat__tools__runs__AllAgentNativeTimelines--allAgentNativeTimelines.light.png)

## 5. 全量验收验证证据

以下所有命令均在当前分支本地执行并全部通过，工作树干净，未推送远端、未执行打包。

- **全量 P0–P3 Vitest 回归套件**：
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/acp/acp-dialects/dsh-dialect.test.ts src/shared/native-chat/tools/runtime-activity.test.ts src/shared/native-chat/tools/p1a-runtime-adapters.test.ts src/shared/native-chat/tools/p1b-runtime-adapters.test.ts src/shared/native-chat/tools/p2-runtime-adapters.test.ts src/renderer/src/components/native-chat/tools/runs/p1a-native-timelines.test.tsx src/renderer/src/components/native-chat/tools/runs/p1b-native-timelines.test.tsx src/renderer/src/components/native-chat/tools/runs/p2-native-timelines.test.tsx src/renderer/src/components/native-chat/tools/runs/p3-mixed-history-regression.test.tsx src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx`
  - 结果：12 个测试文件全部通过（51/51 用例通过）。
- **工作流性能契约测试**：
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.performance.config.ts src/renderer/src/components/native-chat/tools/runs/use-native-chat-work-run.performance.test.tsx`
  - 结果：1 个测试文件通过（1/1 用例通过）。
- **无头 Chromium 浅深色视觉夹具渲染**：
  - 命令：`node config/scripts/component-fixtures/fixtures-shot.mjs native-chat/tools/runs/AllAgentNativeTimelines:allAgentNativeTimelines --theme both --out docs/reports/assets/2026-12-16-agent-native-timelines-p3 --json`
  - 结果：深色（360ms）与浅色（130ms）均成功生成，`pageErrors: []`。
- **Node 与 Web 类型检查**：
  - 命令：`node config/scripts/workspace-package-build/build-workspace-packages.mjs && node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json`
  - 结果：通过（0 错误）。
- **代码格式与 Lint 门禁**：
  - 命令：`npx oxfmt --check` 与 `npx oxlint --deny-warnings`（覆盖全部改动与新增文件）
  - 结果：通过（0 warnings，0 errors）。

## 6. 独立只读审查加固记录（1 P1 + 3 P2 全部闭环）

独立只读审查提出的 1 项 P1 与 3 项 P2 建议已全部在本分支修复并补充回归单测验证。

- **[P1] Antigravity 非成功终止态不再误标 `Completed`**：更新 `antigravity-timeline-model.ts` 与 `antigravity-activity.ts`，新增 `terminalStatus`（`'completed' | 'failed' | 'interrupted' | null`），仅在回合非运行且无失败、无中断、无未完成项时才追加 `'completed'` 阶段；失败或中断回合保留实际终止阶段并在 `antigravity-native-timeline.tsx` 标注 `data-antigravity-terminal-status`。已在 `p1a-runtime-adapters.test.ts` 与 `p1a-native-timelines.test.tsx` 补齐 failed/interrupted 回归单测。
- **[P2] Antigravity `phaseTrail` 重复阶段唯一 React key**：更新 `antigravity-native-timeline.tsx` 使用 `${phase}-${index}` 作为唯一 key，并通过 `console.error` 断言验证重复阶段轨迹（`researching -> executing -> researching -> verifying`）零告警渲染。
- **[P2] DeepSeek Harness `dsh-dialect.ts` 无损保留原始载荷**：更新 `normalizeDshToolUpdate` 在规范化 `command`/`cwd`/`stdout`/`exitCode` 时展开保留原 `rawInput`/`rawOutput` 全部字段，并在 `src/main/acp/acp-dialects/dsh-dialect.test.ts` 新增无损字段回归单测。
- **[P2] 清理 `NativeChatToolRun.tsx` 不可达 `isGemini` 死分支**：移除因 `antigravity` 与 `gemini-cli` 均已进入独立原生槽位而不可达的 `NativeChatClassicToolRunHeader` 分支及无用导入，保留 `NativeChatToolRunMemberList` 的 `classic={isGemini}` 语义不变。
