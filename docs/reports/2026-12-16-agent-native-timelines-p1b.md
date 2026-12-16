# P1-B 交付报告：Google Gemini CLI、OpenCode、Hermes Agent 与 Pi Coding Agent 原生活动时间线独立适配

本报告记录在 P0（`63c76c17f`）与 P1-A（`e2d19b4a0`）基础上完成的 P1-B 阶段交付内容。本阶段为 Google Gemini CLI（`gemini-cli`）、OpenCode（`opencode`）、Hermes Agent（`hermes`）与 Pi Coding Agent（`pi`）分别建立了独立的共享层事件/历史适配器和前端原生时间线渲染器，并接入 12 项槽位 Registry，严格按真实运行时身份路由且互不共用完整时间线模板。

## 1. 独立模块与架构交付

四个运行时各自拥有独立的身份匹配、事件映射、历史回放适配器、原生时间线组件与 16 项能力声明，且 `gemini-cli` 与 `antigravity` 在适配器、渲染器与 DOM 标识上完全隔离。所有新增与修改的渲染层读取均不引入每次渲染返回新引用的外部存储 selector，守住防 React #185 约束。

- **Google Gemini CLI (`gemini-cli`)**：`src/shared/native-chat/tools/gemini-cli-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/gemini-cli-native-timeline.tsx`，独立映射 `google_web_search`、`run_shell_command`、`save_memory`、`write_todos`、`replace` 与探索类工具，采用终端边框卡片样式与 `gemini` 思考动效。
- **OpenCode (`opencode`)**：`src/shared/native-chat/tools/opencode-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/opencode-native-timeline.tsx`，衔接仓库现有 `OPENCODE_ACP_DIALECT` 与 `opencode-child-sessions.ts`，突出子会话计数标签、工具类别徽章、`bash` 退出码与错误摘要。
- **Hermes Agent (`hermes`)**：`src/shared/native-chat/tools/hermes-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/hermes-native-timeline.tsx`，衔接 `HERMES_ACP_DIALECT` 与 SQLite 历史解析，保留 `<tool>: <preview>` 步骤格式、`/compress` 压缩标识、委托任务与终端退出码。
- **Pi Coding Agent (`pi`)**：`src/shared/native-chat/tools/pi-activity.ts` 与 `src/renderer/src/components/native-chat/tools/runs/pi-native-timeline.tsx`，衔接 `PI_RPC_AGENT`（JSONL-RPC）与分支历史模型，呈现极简等宽核心工具流（`read`/`edit`/`write`/`bash`/`search`/`extension`）与错误状态。

## 2. Google Gemini CLI (`gemini-cli`) 16 项官方行为对照表

以下对照表基于官方 `@google/gemini-cli` 工具语义与 Tavro 当前接口边界如实标注。当前 Tavro 主进程尚未挂载独立 `gemini-cli` ACP 启动规格，涉及宿主子代理与后台常驻任务的接口项均如实标为 `当前接口不支持`。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与 Antigravity 解耦） | 已实现 | `GeminiCliRuntime.matches` 仅匹配 `gemini`/`gemini-cli`，独立于 `antigravity` 槽位 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 绑定 `gemini` 思考动效与实时推理流展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 复用 `NativeChatReasoningRow` 的持久化折叠键与耗时展示 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `GeminiCliTimelineRenderer` 在终端卡片头部实时展示聚焦工具与参数摘要 |
| 5 | 工具调用语义分组与步骤层级 | 已实现 | 独立归类 `google-search`/`shell`/`file-change`/`exploration`/`todo`/`memory`/`mcp` 并保留顺序列表 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 映射 `run_shell_command` 并展示退出码与首行错误摘要 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `write_file`/`replace`/`edit_file` 并衔接成员列表补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 专门识别 `google_web_search` 与 `web_fetch` 并展示 Google Search 图标语义 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 为 `mcp` 类别并保留服务标识 |
| 10 | 子 Agent / 协作任务活动展示 | 当前接口不支持 | 当前 Tavro 侧尚未接入 Gemini CLI 子代理协议流 |
| 11 | 后台任务生命周期展示 | 当前接口不支持 | 当前 Gemini CLI 公开 JSON-stream 接口未暴露独立后台常驻任务流 |
| 12 | Plan / Todo 与记忆更新展示 | 已实现 | 独立识别 `write_todos`（`todo`）与 `save_memory`（`memory`）步骤 |
| 13 | 审批 / 交互式提问等待态展示 | 部分实现 | 渲染层已衔接 `NativeChatAwaitingInputRow`，宿主进程交互审批链路待补齐独立 CLI/ACP 通道 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 触发 `keepOpenOnError`，展示退出码、`CircleAlert`/`CircleMinus` 与错误首行 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示完成勾选、错误/中断计数与等宽耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `GeminiCliHistoryAdapter` 将回放中的孤立 `running` 统一降级为 `unknown` |

## 3. OpenCode (`opencode`) 16 项官方行为对照表

OpenCode 在 Tavro 中已通过 `OPENCODE_LAUNCH_SPEC`、`OPENCODE2_LAUNCH_SPEC`、`OPENCODE_ACP_DIALECT` 与 Rust `opencode_history.rs` 接入。以下对照表如实标注当前 P1-B 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `OpenCodeRuntime.matches` 统一归一 `opencode` 与 `opencode2` |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 实时驱动推理动效与流式文本展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 持久化折叠状态与思考时长展示 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `OpenCodeTimelineRenderer` 头部与展开列表实时呈现工具状态 |
| 5 | 工具调用语义分组与类别徽章 | 已实现 | 独立渲染 `child-session`/`bash`/`file-change`/`exploration`/`todo`/`web`/`mcp` 类别徽章 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 衔接 `OPENCODE_ACP_DIALECT` 规范化后的 `stdout`/`exitCode`，失败时展示退出码与错误首行 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `edit`/`write`/`patch` 并衔接补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 映射 `webfetch`/`websearch` 为 `web` 步骤 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 并保留 MCP 标识 |
| 10 | 子会话 / 子 Agent 活动展示 | 已实现 | 映射 `task`/`child_session` 并在头部渲染 `N child` 子会话计数，衔接 `NativeChatSubagentRun` |
| 11 | 后台任务生命周期展示 | 部分实现 | 已有独立 `NativeChatBackgroundTaskRun` 承接，细粒度后台进度依赖上游 ACP 扩展 |
| 12 | Plan / Todo 进度更新展示 | 已实现 | 识别 `todowrite`/`todoread` 为 `todo` 步骤 |
| 13 | 审批 / 交互式提问等待态展示 | 已实现 | 衔接 OpenCode 2.x ACP 表单提问与逐项权限审批 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 衔接 `OPENCODE_ACP_DIALECT` 配额/限流错误分类并启用 `keepOpenOnError` |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示汇总标题、错误/中断计数与等宽耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `OpenCodeHistoryAdapter` 结合 `opencode_history.rs` 回放并将孤立 `running` 降级为 `unknown` |

## 4. Hermes Agent (`hermes`) 16 项官方行为对照表

Hermes Agent 在 Tavro 中通过 `HERMES_LAUNCH_SPEC`、`HERMES_ACP_DIALECT` 与 Rust `hermes_sqlite.rs` 接入。以下对照表如实标注当前 P1-B 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `HermesRuntime.matches` 精确绑定 `hermes` 槽位 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 实时驱动推理流与活动状态展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 持久化展开/折叠状态与思考耗时 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `HermesTimelineRenderer` 保留 Hermes `<tool>: <preview>` 格式实时展示 |
| 5 | 工具调用语义分组与步骤层级 | 已实现 | 独立归类 `terminal`/`patch`/`exploration`/`delegate`/`compress`/`web`/`mcp` 步骤 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 衔接 `HERMES_ACP_DIALECT` 解析 `terminal result` 的 `stdout` 与 `exit_code` |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `patch`/`write_file`/`edit_file` 并衔接补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 映射 `web_search`/`web_extract` 为 `web` 步骤 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 为 `mcp` 步骤 |
| 10 | 委托子任务活动展示 | 部分实现 | 映射 `delegate_task`/`subagent` 为 `delegate` 步骤，深度嵌套状态依赖上游 gateway 推送 |
| 11 | 后台任务生命周期展示 | 当前接口不支持 | 当前 Hermes ACP 协议未提供独立后台常驻任务生命周期流 |
| 12 | 上下文压缩与记忆更新展示 | 部分实现 | 已支持 `/compress` 回复识别与 `compress`/`memory` 步骤渲染，结构化任务树未由上游暴露 |
| 13 | 审批 / 决策确认等待态展示 | 已实现 | 衔接 `HERMES_ACP_DIALECT.request` 的 `clarify-*` 与 `model-confirm-*` 决策请求 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 衔接未登录/未连接提供商提示并启用 `keepOpenOnError` 与退出码展示 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示步骤列表完成态、错误/中断计数与等宽耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `HermesHistoryAdapter` 配合 `hermes_sqlite.rs` 回放并将孤立 `running` 降级为 `unknown` |

## 5. Pi Coding Agent (`pi`) 16 项官方行为对照表

Pi Coding Agent 在 Tavro 中通过 `PI_RPC_AGENT`（`jsonl-rpc`）、`src/main/pi/rpc/` 与 Rust `pi_branch.rs` 接入。以下对照表如实标注当前 P1-B 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `PiRuntime.matches` 精确绑定 `pi` 槽位 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 实时驱动推理流与活动状态展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 持久化展开/折叠状态与思考耗时 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `PiTimelineRenderer` 采用等宽极简工具流实时呈现核心工具调用 |
| 5 | 工具调用语义分组与极简核心分类 | 已实现 | 独立归类 Pi 官方核心工具（`read`/`edit`/`write`/`bash`/`search`）与扩展工具（`extension`） |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | 映射 `bash` 调用并内联展示 `[exitCode]` 与单行错误摘要 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 映射 `edit`/`write` 并衔接成员列表补丁 Diff 揭示 |
| 8 | 联网搜索/网页抓取活动展示 | 官方不支持 | Pi 官方极简工具集不包含内置 Web 搜索工具（仅通过用户扩展提供，归入 `extension`） |
| 9 | MCP / 扩展工具标识与调用呈现 | 部分实现 | 识别 `call.mcpIdentity` 与自定义扩展工具并归类为 `extension` 展示 |
| 10 | 子 Agent 活动展示 | 部分实现 | 衔接 `rpc-subagents.ts` 与 `NativeChatSubagentRun`，扩展型子代理格式因扩展而异 |
| 11 | 后台任务生命周期展示 | 已实现 | 衔接 `src/main/pi/rpc/background-work/` 与 `NativeChatBackgroundTaskRun` |
| 12 | Plan / Todo 进度更新展示 | 官方不支持 | Pi 官方极简内核不内置独立 Plan/Todo 工具协议 |
| 13 | 审批 / 扩展对话框等待态展示 | 已实现 | 衔接 `rpc-extension-dialogs.ts` 与 `NativeChatAwaitingInputRow` |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 衔接 `rpc-exit-classification.ts` 与 `keepOpenOnError`，展示退出码与错误首行 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示等宽汇总、失败/中断计数与耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `PiHistoryAdapter` 配合 `pi_branch.rs` 分支历史回放并将孤立 `running` 降级为 `unknown` |

## 6. 验证证据

本阶段全部新增与修改文件均在当前隔离分支通过以下自动化门禁验证，未改动 Rust 源码，未推送远端，未执行打包操作。

- **Vitest 单元测试与组件测试**：
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/shared/native-chat/tools/runtime-activity.test.ts src/shared/native-chat/tools/p1a-runtime-adapters.test.ts src/shared/native-chat/tools/p1b-runtime-adapters.test.ts src/renderer/src/components/native-chat/tools/runs/p1a-native-timelines.test.tsx src/renderer/src/components/native-chat/tools/runs/p1b-native-timelines.test.tsx src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx`
  - 结果：8 个测试文件全部通过（33/33 用例通过）。
- **Node 与 Web 类型检查**：
  - 命令：`node config/scripts/workspace-package-build/build-workspace-packages.mjs && node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json`
  - 结果：通过（0 错误）。
- **代码格式与 Lint 门禁**：
  - 命令：`npx oxfmt --check`（覆盖全部 15 个 P1-B 改动与新增文件）
  - 结果：通过（15/15 文件格式合规）。
  - 命令：`npx oxlint --deny-warnings`（覆盖全部 15 个 P1-B 改动与新增文件）
  - 结果：通过（0 warnings，0 errors）。
