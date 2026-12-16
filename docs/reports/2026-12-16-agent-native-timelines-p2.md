# P2 交付报告：Cursor Agent、GitHub Copilot、Grok Build 及 Tavro 其余已接入 Agent 原生时间线适配

本报告记录在 P0（`63c76c17f`）、P1-A（`e2d19b4a0`）与 P1-B（`a3f088b7d`）基础上完成的 P2 阶段交付内容。本阶段完成了 Cursor Agent（`cursor`）、GitHub Copilot（`github-copilot`）与 Grok Build（`grok-build`）三套独立原生时间线适配，同时基于仓库代码事实完整盘点了 Tavro 其余已接入 Agent 的协议形态，并明晰 `generic` 兜底边界。至此，12 项槽位中的 11 项专属 Runtime 均已注册各自独立的原生时间线组件，`generic` 明确保持 `native: false`。

## 1. 独立模块与兜底边界交付

三套 P2 原生时间线严格按真实运行时身份分发，互不共用完整时间线模板，且不引入按模型名或提供商名猜测渲染器的逻辑。所有渲染层读取均保持模块级冻结常量与纯函数派生，守住防 React #185 约束。

- **Cursor Agent (`cursor`)**：`src/shared/native-chat/tools/cursor-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/cursor-native-timeline.tsx`，衔接 `CURSOR_ACP_DIALECT` 的 `cursor/create_plan`、`cursor/update_todos`、`cursor/task`、`cursor/generate_image` 与文件编辑语义，在头部突出编辑次数计数与错误展开。
- **GitHub Copilot (`github-copilot`)**：`src/shared/native-chat/tools/github-copilot-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/github-copilot-native-timeline.tsx`，衔接 `COPILOT_ACP_DIALECT` 的 `shell_exit` 退出码规范化与 `github-mcp` 工具识别，采用左侧轨道步骤列表展示。
- **Grok Build (`grok-build`)**：`src/shared/native-chat/tools/grok-build-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/grok-build-native-timeline.tsx`，衔接 `GROK_ACP_DIALECT` 的 `x.ai/tool`、`x_search`、子代理、后台任务、目标更新与 `HookDenied` 错误分类，绑定 `grok` 思考样式。
- **Tavro 其余已接入 Agent 与 `generic` 兜底**：`src/shared/native-chat/tools/generic-fallback-catalog.ts` 如实登记仓库中 14 个其余 ACP Agent 与 TUI-only 启动器，并通过单元测试验证它们均透明落入 `generic` 非原生兜底路径，绝不将 Generic 包装为原生 Renderer。

## 2. Cursor Agent (`cursor`) 16 项官方行为对照表

Cursor Agent 在 Tavro 中通过 `CURSOR_LAUNCH_SPEC` 与 `CURSOR_ACP_DIALECT` 接入。以下对照表如实标注当前 P2 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `CursorRuntime.matches` 精确绑定 `cursor` 槽位 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 实时驱动推理流与活动状态展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 复用 `NativeChatReasoningRow` 的持久化折叠键与耗时展示 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `CursorTimelineRenderer` 实时展示工具状态与编辑次数徽标 |
| 5 | 工具调用语义分组与步骤层级 | 已实现 | 独立归类 `plan`/`todo`/`task`/`image`/`edit`/`read`/`shell`/`web`/`mcp` 步骤 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 映射 `run_terminal_cmd`/`shell`/`bash` 并在失败时展示退出码与错误首行 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `edit_file`/`write_file`/`strreplace` 并在头部汇总 `N edits`，衔接补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 映射 `webSearch` 为 `web` 步骤 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 为 `mcp` 步骤 |
| 10 | 子任务 / Agent 活动展示 | 已实现 | 映射 `cursor/task` 与子代理调用为 `task` 步骤并衔接 `NativeChatSubagentRun` |
| 11 | 后台任务生命周期展示 | 当前接口不支持 | 当前 `CURSOR_ACP_DIALECT` 未暴露独立后台常驻任务流 |
| 12 | Plan / Todo 更新展示 | 已实现 | 专门识别 `cursor/create_plan`（`plan`）与 `cursor/update_todos`（`todo`） |
| 13 | 审批 / 交互式提问等待态展示 | 已实现 | 衔接 `CURSOR_ACP_DIALECT` 的 `cursor/ask_question` 多题问答与权限回退处理 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 启用 `keepOpenOnError`，失败时展示退出码与错误首行 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示汇总标题、编辑计数、失败/中断计数与等宽耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `CursorHistoryAdapter` 将回放中的孤立 `running` 统一降级为 `unknown` |

## 3. GitHub Copilot (`github-copilot`) 16 项官方行为对照表

GitHub Copilot 在 Tavro 中通过 `COPILOT_LAUNCH_SPEC`、`COPILOT_ACP_DIALECT` 与 `session-scanner-copilot-parser.ts` 接入。以下对照表如实标注当前 P2 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `GitHubCopilotRuntime.matches` 统一归一 `copilot` 与 `github-copilot` |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 实时驱动推理流与活动状态展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 持久化展开/折叠状态与思考耗时 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `GitHubCopilotTimelineRenderer` 头部实时展示聚焦工具与参数摘要 |
| 5 | 工具调用语义分组与步骤层级 | 已实现 | 独立归类 `shell`/`edit`/`view`/`search`/`github-mcp`/`web` 步骤并以左轨列表展示 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 衔接 `COPILOT_ACP_DIALECT` 规范化的 `shell_exit` 退出码与输出剥离 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `edit`/`create`/`str_replace_editor` 并衔接补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 映射 `webSearch` 为 `web` 步骤 |
| 9 | GitHub MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 与 `github-mcp` 前缀并归类为 `github-mcp` |
| 10 | 子 Agent / 协作任务活动展示 | 当前接口不支持 | 当前 Copilot ACP 协议未提供独立多子代理并发事件流 |
| 11 | 后台任务生命周期展示 | 当前接口不支持 | 当前 Copilot ACP 协议未暴露独立后台任务生命周期流 |
| 12 | Plan / Todo 进度更新展示 | 当前接口不支持 | 当前 Copilot ACP 协议未暴露独立结构化 Plan/Todo 更新流 |
| 13 | 审批 / 交互式提问等待态展示 | 已实现 | 衔接 Copilot ACP 权限审批（且显式拦截 `allow-all`/`autopilot` 越权指令） |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 启用 `keepOpenOnError`，失败时展示退出码与错误首行 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示汇总标题、失败/中断计数与等宽耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `GitHubCopilotHistoryAdapter` 配合 Copilot 会话扫描器回放并将孤立 `running` 降级为 `unknown` |

## 4. Grok Build (`grok-build`) 16 项官方行为对照表

Grok Build 在 Tavro 中通过 `GROK_LAUNCH_SPEC`、`GROK_ACP_DIALECT`（含 `grok-subagents.ts`、`grok-background-tasks.ts`、`grok-goal-updates.ts`）与 Rust `grok_history.rs` 接入。以下对照表如实标注当前 P2 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `GrokBuildRuntime.matches` 统一归一 `grok` 与 `grok-build` |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 绑定 `grok` 思考样式与实时推理流展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 持久化展开/折叠状态与思考耗时 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `GrokBuildTimelineRenderer` 实时展示聚焦工具与运行状态 |
| 5 | 工具调用语义分组与步骤层级 | 已实现 | 独立归类 `shell`/`file-change`/`exploration`/`web-x-search`/`subagent`/`goal`/`mcp` 步骤 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 映射命令调用并在失败时展示退出码与错误首行 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射文件修改步骤并衔接补丁 Diff 揭示 |
| 8 | 联网搜索 / X Search 活动展示 | 已实现 | 专门识别 `x_search`/`web_search`/`browse_page` 为 `web-x-search` 步骤 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 为 `mcp` 步骤 |
| 10 | 子 Agent 活动展示 | 已实现 | 衔接 `grok-subagents.ts` 与 `NativeChatSubagentRun`，归类 `subagent` 步骤 |
| 11 | 后台任务生命周期展示 | 已实现 | 衔接 `grok-background-tasks.ts` 与 `NativeChatBackgroundTaskRun` |
| 12 | Thread Goal / Plan 更新展示 | 已实现 | 衔接 `grok-goal-updates.ts` 并识别 `thread_goal`/`update_goal` 为 `goal` 步骤 |
| 13 | 审批 / 交互式提问等待态展示 | 已实现 | 衔接 `grok-requests.ts` 与 `NativeChatAwaitingInputRow` |
| 14 | 失败、重试与 `HookDenied` 中断态展示 | 已实现 | 衔接 `GROK_ACP_DIALECT` 的 `retry_state`、429 限流与 `HookDenied` 分类并启用 `keepOpenOnError` |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 衔接 `turn_completed.elapsed_ms` 耗时与失败/中断计数徽标 |
| 16 | 历史记录回放一致性 | 已实现 | `GrokBuildHistoryAdapter` 配合 `grok_history.rs` 回放并将孤立 `running` 降级为 `unknown` |

## 5. Tavro 其余已接入 Agent 盘点与 `generic` 兜底 16 项行为对照表

经核查 `src/main/acp/launch/acp-launch-registry.ts` 与 `src/shared/agent-launch/catalog/tui-agent.ts`，仓库中除上述 11 个已实现专属原生时间线的 Runtime 外，其余 Agent 分为两类并统一走 `generic` 兜底（`native: false`，绝不冒充原生）。

- **已接入 ACP 结构化会话（14 项）**：`omp`、`kimi`、`kiro`、`goose`、`aug`、`kilo`、`mimo-code`、`droid`、`qwen-code`、`cline`、`devin`、`codebuddy`、`workbuddy`、`doubao`。它们共享 Tavro 通用 ACP 结构化时间线能力，尚未建设独立厂商原生时间线。
- **仅 TUI 终端启动器（无公开结构化时间线协议接入）**：`muse`、`zcode`、`aider`、`amp`、`crush`、`codebuff`、`freebuff`、`command-code`、`continue`、`mistral-vibe`、`rovo`、`openclaw`、`ante`、`trae`、`prime-agent`、`jcode`、`qoder`、`qoder-cn`、`autohand`、`openclaude`。

以下为 `generic` 兜底槽位的 16 项行为对照表（所有上述未建专属原生时间线的 Agent 均透明适用此表）：

| 序号 | 官方行为维度 | 当前状态 | 兜底边界说明 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别 | 已实现 | `agentRuntimeId()` 显式归入 `generic`，`native: false` |
| 2 | 思考/推理过程实时流式呈现 | 部分实现 | 通用默认思考样式与推理流 |
| 3 | 思考耗时/摘要折叠与重开保留 | 部分实现 | 通用推理行折叠与时长展示 |
| 4 | 工具调用开始与参数实时流式展示 | 部分实现 | 走 `NativeChatToolRun` 通用折叠头部 |
| 5 | 工具调用语义分组 | 部分实现 | 通用分类芯片展示，无厂商特化分组 |
| 6 | 命令执行状态、输出与退出码展示 | 部分实现 | 通用命令成员行展示 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 部分实现 | 通用补丁 Diff 卡片展示 |
| 8 | 联网搜索/网页抓取活动展示 | 部分实现 | 通用工具行展示 |
| 9 | MCP 工具标识与调用呈现 | 部分实现 | 通用 MCP 标识展示 |
| 10 | 子 Agent / 协作任务活动展示 | 部分实现 | 依赖 ACP 通用子代理行，无厂商特化布局 |
| 11 | 后台任务生命周期展示 | 部分实现 | 依赖 ACP 通用后台任务行 |
| 12 | Plan / Todo 进度更新展示 | 部分实现 | 通用计划成员行展示 |
| 13 | 审批 / 交互式提问等待态展示 | 部分实现 | 通用 `NativeChatAwaitingInputRow` 展示 |
| 14 | 失败、错误原因与中断态展示 | 部分实现 | 通用失败/中断计数徽标与成员行错误展示 |
| 15 | 回合完成态、步骤统计与耗时展示 | 部分实现 | 通用步数与等宽耗时展示 |
| 16 | 历史记录回放一致性 | 部分实现 | `genericActivity.history` 将孤立 `running` 降级为 `unknown`，TUI-only Agent 无结构化历史时间线 |

## 6. 验证证据

本阶段全部新增与修改文件均在当前隔离分支通过以下自动化门禁验证，未改动 Rust 源码，未推送远端，未执行打包操作。

- **Vitest 单元测试与组件测试**：
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/shared/native-chat/tools/runtime-activity.test.ts src/shared/native-chat/tools/p1a-runtime-adapters.test.ts src/shared/native-chat/tools/p1b-runtime-adapters.test.ts src/shared/native-chat/tools/p2-runtime-adapters.test.ts src/renderer/src/components/native-chat/tools/runs/p1a-native-timelines.test.tsx src/renderer/src/components/native-chat/tools/runs/p1b-native-timelines.test.tsx src/renderer/src/components/native-chat/tools/runs/p2-native-timelines.test.tsx src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx`
  - 结果：10 个测试文件全部通过（45/45 用例通过）。
- **Node 与 Web 类型检查**：
  - 命令：`node config/scripts/workspace-package-build/build-workspace-packages.mjs && node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json`
  - 结果：通过（0 错误）。
- **代码格式与 Lint 门禁**：
  - 命令：`npx oxfmt --check`（覆盖全部 12 个 P2 改动与新增文件）
  - 结果：通过（12/12 文件格式合规）。
  - 命令：`npx oxlint --deny-warnings`（覆盖全部 12 个 P2 改动与新增文件）
  - 结果：通过（0 warnings，0 errors）。
