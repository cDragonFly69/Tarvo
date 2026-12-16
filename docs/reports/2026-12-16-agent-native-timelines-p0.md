# 全量 Agent 原生活动时间线适配（P0 交付报告）

本报告记录全量 Agent 原生活动时间线适配工程的 P0 阶段交付内容。本阶段完成了全栈 `AgentRuntimeId` 身份解耦、12 项独立槽位的 Renderer Registry 架构、OpenAI Codex 与 Anthropic Claude Code 原生时间线深度改造，以及其余 10 个 Agent 的官方接入基线调研，为后续 P1 至 P3 连续推进提供统一契约。

## 1. P0 架构与代码交付

本次改造围绕运行时身份解耦与原生时间线独立注册展开，所有判断均以真实 Agent Runtime 为唯一依据，不再通过模型名称或 API 提供商名称猜测渲染器。同时，所有新增与修改的渲染层读取均保持模块级冻结常量与 `useMemo` 派生，避免在渲染路径产生新的外部存储引用导致 React #185 循环更新。

- **全栈 Runtime 身份与能力契约**：在 `src/shared/native-chat/agent-runtime.ts` 中标准化全部 12 个注册 ID（`codex`、`claude-code`、`antigravity`、`gemini-cli`、`deepseek-harness`、`opencode`、`hermes`、`pi`、`cursor`、`github-copilot`、`grok-build`、`generic`）及历史启动器别名映射，并定义 16 项官方行为能力声明表 `AGENT_RUNTIME_CAPABILITY_DECLARATIONS`。
- **主进程帧分类与历史回放对齐**：更新 `src/main/native-chat/agent-session-wire/providers/provider-frame-disposition.ts` 与 `src/main/native-chat/agent-session-timeline/provider-timeline-history.ts`，统一通过 `agentRuntimeId()` 归一运行时身份，避免历史别名（如 `claude`、`opencode2`、`grok`）与标准 ID 割裂。
- **独立事件映射、投影与历史适配器**：在 `src/shared/native-chat/tools/runtime-activity.ts` 中实现 `codexActivity`、`claudeActivity` 与 `genericActivity` 适配器及 `runtimeActivityProjection`，区分实时态与历史回放态，确保孤立 `running` 记录在回放时稳定降级为 `unknown`。
- **12 项独立槽位 Renderer Registry**：在 `src/renderer/src/components/native-chat/tools/runs/runtime-timelines.tsx` 中为全部 12 个 Runtime 建立显式注册槽位，每个槽位独立声明 Runtime 标识、事件映射/投影/历史适配器、时间线渲染、工具行渲染、思考样式、进度渲染、完成态渲染、错误渲染、交互策略与能力声明。未进入实现的 9 个 Runtime 与 `generic` 均显式标为 `native: false`，不以通用模板冒充原生。
- **Codex 与 Claude Code 原生时间线实现**：分别拆分至 `src/renderer/src/components/native-chat/tools/runs/codex-native-timeline.tsx` 与 `src/renderer/src/components/native-chat/tools/runs/claude-code-native-timeline.tsx`，并在 `NativeChatToolRun.tsx` 中按真实 `runtime` 分发；同时在 `native-chat-thinking-style.ts` 及相关推理行组件中彻底移除按 `model` / `provider` 猜测样式的旧逻辑。

## 2. OpenAI Codex (`codex`) 16 项官方行为对照表

Codex 在 Tavro 中通过 Codex App Server 结构化协议接入，工具调用携带命令分类（`commandActions`）、退出码（`exitCode`）、补丁 Diff 与子 Agent 协作事件。以下对照表如实标注当前 P0 状态的逐项实现情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与代码落点 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `agentRuntimeId('codex')` 独立路由，不受模型名或 API 提供商影响 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | `NativeChatTurnActivityLine` 与 `NativeChatReasoningRow` 使用 `gpt` 思考动效与 `Working` 状态 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | `NativeChatReasoningRow` 展示 `Worked for <duration>` 并持久化折叠键 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `CodexTimeline` 实时显示当前聚焦工具步骤摘要与运行态 |
| 5 | 工具调用语义分组（探索步骤折叠） | 已实现 | `projectCodex` 仅折叠连续已完成的 `read`/`search`/`listFiles` 探索步骤，展开后展示步数与探索目标样本 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | `codexItem` 识别命令类别并透传 `exitCode`，失败时通过 `renderCodexError` 渲染退出码与首行错误摘要 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `fileChange` 类别并沿用 `NativeChatToolRunMemberList` 的补丁 Diff 揭示与跳转 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 映射 `webSearch` 为 `web-search` 语义项并在工具行呈现 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 与 `mcpToolCall` 类别并保留服务标识 |
| 10 | 子 Agent / 协作任务活动展示 | 已实现 | 映射 `spawn_agent`/`wait_agent`/`collab_agent_tool_call` 为 `agent` 类别，并配合独立 `NativeChatSubagentRun` 行展示 |
| 11 | 后台任务生命周期展示 | 已实现 | 通过 `NativeChatToolRun` 中的 `NativeChatBackgroundTaskRun` 独立承载后台命令与任务生命周期 |
| 12 | Plan / Todo 进度更新展示 | 已实现 | 映射 `update_plan`/`plan` 为 `plan` 类别并在展开成员中展示计划变更 |
| 13 | 审批 / 交互式提问等待态展示 | 已实现 | 复用 `NativeChatAwaitingInputRow` 展示待确认或待回答状态 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 区分 `failed` 与 `interrupted`，头部展示失败/中断计数及退出码，展开区展示单行错误摘要 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | `renderCodexCompletion` 展示等宽耗时，`Worked` 标题与步数摘要在回合结束后自动折叠 |
| 16 | 历史记录回放一致性（不复活孤立运行态） | 已实现 | `codexActivity.history` 将未闭合 `running` 统一降级为 `unknown` 后再执行探索折叠，避免回放时出现假转圈 |

## 3. Anthropic Claude Code (`claude-code`) 16 项官方行为对照表

Claude Code 在 Tavro 中通过官方 `stream-json` 结构化协议接入，核心特征包括并行 `tool_use` 块、`Agent`/`Task` 子任务调用、`TodoWrite` 计划更新以及错误优先暴露。以下对照表如实标注当前 P0 状态的逐项实现情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与代码落点 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `agentRuntimeId` 将 `claude`、`claude-code`、`claude-agent-teams` 统一归一为 `claude-code` |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 使用 `claude` 思考动效与 `Thinking` 实时状态，不依赖模型名称 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | `NativeChatReasoningRow` 展示 `Thought for <duration>` 并保持展开状态 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `ClaudeCodeTimeline` 在头部内联展示实时运行中的工具调用列表与脉冲状态点 |
| 5 | 工具调用语义分组（并行工具组预览） | 已实现 | `projectClaude` 并发保留运行中的 `tool_use`（最多 3 条预览），超出时通过 `hiddenRunningCount` 显示 `+N running` |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | `claudeBlock` 识别 `Bash` 为 `command` 类别，渲染执行状态、输出与失败摘要 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 识别 `Edit`/`Write`/`MultiEdit`/`NotebookEdit` 为 `file-change` 并衔接补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 识别 `WebSearch`/`WebFetch` 为 `web-search` 类别并在行内呈现 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 为 `mcpToolCall` 并在成员列表保留 MCP 标识 |
| 10 | 子 Agent / 协作任务活动展示 | 已实现 | 识别 `Agent`/`Task` 为 `agent` 类别，采用独立字重样式并衔接 `NativeChatSubagentRun` |
| 11 | 后台任务生命周期展示 | 部分实现 | 已有独立 `NativeChatBackgroundTaskRun` 承接已知后台任务，但 Claude Code 后台 shell 细粒度进度仍待与官方 `stream-json` 事件进一步对齐 |
| 12 | Plan / Todo 进度更新展示 | 已实现 | 识别 `TodoWrite`/`TaskCreate`/`TaskUpdate` 为 `plan` 类别并在展开成员中呈现 |
| 13 | 审批 / 交互式提问等待态展示 | 已实现 | 复用 `NativeChatAwaitingInputRow` 呈现权限审批与交互式提问状态 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | `claudeCodeInteractionPolicy.keepOpenOnError` 在失败时自动保持展开，行内展示单行错误摘要与 `CircleAlert`/`CircleMinus` 状态图标 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 结束后切换为汇总标题与等宽耗时标签，保留失败/中断计数徽标 |
| 16 | 历史记录回放一致性（不复活孤立运行态） | 已实现 | `claudeHistory` 将孤立 `running` 降级为 `unknown`，存在失败或中断项时优先浮现异常记录 |

## 4. 其余 10 个 Agent 官方能力调研基线与 P1–P3 接入蓝图

为了确保 P1 至 P3 阶段无缝落地，本次对仓库内现有接入层与历史层进行了核查。当前除 Codex 与 Claude Code 外，其余 10 个槽位均如实标记为 `native: false`（未实现原生时间线，当前透明回落至既有展示路径）。

| Agent Runtime | 计划阶段 | Tavro 现有协议/接入层现状 | Rust / 历史层现状 | 下阶段改造重点 |
| --- | --- | --- | --- | --- |
| Google Antigravity (`antigravity`) | P1 | 已有 `ANTIGRAVITY_LAUNCH_SPEC` 与 `antigravity-dialect.ts`（ACP） | 已有 `antigravity_history.rs` | 独立 `antigravity` EventMapper、Artifact/工具折叠与思考过程原生呈现，脱离硬编码 `isAntigravity` 分支 |
| Google Gemini CLI (`gemini-cli`) | P1 | 尚未在 `TuiAgent` 或 `ACP_LAUNCH_SPECS` 接入，仅在品牌目录与运行时映射中预留 | 无独立历史解析器 | 调研官方 Gemini CLI `--output-format stream-json` / ACP 协议，补齐主进程适配器、历史读取与原生时间线 |
| DeepSeek Harness (`deepseek-harness` / `dsh`) | P1 | 已有 `DSH_LAUNCH_SPEC`（`dsh --profile acp`，当前挂 `GENERIC_ACP_DIALECT`） | 无独立历史扫描器（ACP 句柄恢复） | 调研 `deepseek-ai/deepseek-harness` 官方 ACP 事件与推理字段，新增专用 dialect、EventMapper 与 DeepSeek 原生时间线 |
| OpenCode (`opencode`) | P1 | 已有 `OPENCODE_LAUNCH_SPEC`、`OPENCODE2_LAUNCH_SPEC` 与 `opencode-dialect.ts`（ACP） | 已有 `opencode_history.rs` / `opencode_blocks.rs` | 补齐子会话（`opencode-child-sessions.ts`）与工具步骤原生投影及独立时间线 |
| Hermes Agent (`hermes`) | P1 | 已有 `HERMES_LAUNCH_SPEC` 与 `hermes-dialect.ts`（ACP） | 已有 `hermes_sqlite.rs` / `hermes_conversations.rs` / `hermes_messages.rs` | 结合 SQLite 历史结构与 ACP 事件建立独立 Hermes 原生时间线 |
| Pi Coding Agent (`pi`) | P1 | 已有独立 `PI_RPC_RUNTIME_REGISTRATION` 与 `src/main/pi/rpc/`（JSON-RPC） | 已有 `pi_branch.rs` / `pi_json.rs` / `pi_protocol.rs` | 基于 Pi JSON-RPC 事件与分支历史实现 Pi 原生时间线与扩展对话框状态呈现 |
| Cursor Agent (`cursor`) | P2 | 已有 `CURSOR_LAUNCH_SPEC` 与 `cursor-dialect.ts`（ACP） | 待核查独立历史格式 | 调研 Cursor Agent ACP 扩展事件与编辑卡片语义，建立独立原生时间线 |
| GitHub Copilot (`github-copilot`) | P2 | 已有 `COPILOT_LAUNCH_SPEC` 与 `copilot-dialect.ts`（ACP） | 已有 `session-scanner-copilot-parser.ts` | 对齐 Copilot CLI/ACP 工具权限与命令执行事件，建立独立原生时间线 |
| Grok Build (`grok-build`) | P2 | 已有 `GROK_LAUNCH_SPEC`、`grok-dialect.ts` 及子 Agent/后台任务适配 | 已有 `grok_history.rs` | 对齐 Grok 后台任务、目标更新与子 Agent 事件，建立独立原生时间线 |
| 其他已接入 Agent + `generic` 兜底 | P3 | 涵盖 `omp`、`kimi`、`kiro`、`goose`、`cline`、`droid`、`qwen-code`、`devin` 等 ACP 槽位 | `omp_history.rs` 等部分已具备 | 梳理其余已接入 Agent 差异并收口 `generic` 通用回落契约，确保无静默降级或误报 |

## 5. 验证证据

本阶段所有新增与修改代码均在当前隔离分支上通过以下自动化门禁验证，本阶段未改动 Rust 源码因此无需重新运行 `cargo test`。

- **Vitest 单元测试与组件测试**：
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/shared/native-chat/tools/runtime-activity.test.ts src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx`
  - 结果：2 个测试文件全部通过（14/14 用例通过）。
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx`
  - 结果：2 个测试文件全部通过（5/5 用例通过）。
- **Node 与 Web 类型检查**：
  - 命令：`node config/scripts/workspace-package-build/build-workspace-packages.mjs && node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json`
  - 结果：通过（0 错误）。
- **代码格式与 Lint 门禁**：
  - 命令：`npx oxfmt --check`（覆盖全部 19 个改动与新增文件）
  - 结果：通过（19/19 文件格式合规）。
  - 命令：`npx oxlint --deny-warnings`（覆盖全部 19 个改动与新增文件）
  - 结果：通过（0 warnings，0 errors）。
