# P1-A 交付报告：DeepSeek Harness 与 Google Antigravity 原生活动时间线独立全栈适配

本报告记录在 P0 基座（`63c76c17f`）之上完成的 P1-A 阶段交付内容。本阶段完成了 DeepSeek Harness（`deepseek-harness` / `dsh`）与 Google Antigravity（`antigravity`）两套完全独立的原生时间线全栈适配，严格按真实运行时身份路由，绝不按模型名或 API 提供商猜测渲染器，也不将 Google Antigravity 与 Gemini CLI 合并。

## 1. 全栈架构与独立模块交付

两套原生时间线均注册在 P0 12 项槽位 Registry 中，彼此独立且不复用其他厂商的完整时间线模板。所有渲染层派生数据均使用模块级冻结常量与 `useMemo` 计算，不引入每次渲染返回新引用的外部存储 selector，守住防 React #185 约束。

- **DeepSeek Harness（`deepseek-harness`）**：
  - 主进程协议方言：`src/main/acp/acp-dialects/dsh-dialect.ts`（`DSH_ACP_DIALECT`）已接入 `src/main/dsh/dsh-acp-launch-spec.ts`，规范化 `dsh --profile acp` 命令参数、退出码与上下文压缩回复，并保持稳定工具名。
  - 共享层适配器：`src/shared/native-chat/tools/deepseek-harness-activity.ts` 实现 `DeepSeekHarnessRuntime`、`DeepSeekHarnessEventMapper`、`DeepSeekHarnessHistoryAdapter` 与 `DeepSeekHarnessAdapter`，保留顺序步骤语义并区分探索、文件修改、命令执行、插件/MCP、子代理与上下文压缩。
  - 前端原生时间线：`src/renderer/src/components/native-chat/tools/runs/deepseek-harness-native-timeline.tsx` 实现 `DeepSeekHarnessTimelineRenderer` 与独立进度、完成态、错误退出码、步骤行和历史摘要渲染，绑定 `deepseek` 思考样式与 `keepOpenOnError` 策略。
- **Google Antigravity（`antigravity`）**：
  - 共享层适配器与模型提取：`src/shared/native-chat/tools/antigravity-activity.ts` 与 `src/shared/native-chat/tools/antigravity-timeline-model.ts` 实现 `AntigravityRuntime`、`AntigravityEventMapper`、`AntigravityHistoryAdapter`、`AntigravityAdapter` 及 `extractAntigravityTimelineModel`。所有阶段、任务清单、产物、浏览器操作与子代理数据均严格提取自真实事件块，空事件不伪造任何阶段或进度百分比。
  - 前端独立组件：`antigravity-task-renderer.tsx`（`AntigravityTaskRenderer`）、`antigravity-artifact-renderer.tsx`（`AntigravityArtifactRenderer`）与 `antigravity-native-timeline.tsx`（`AntigravityTimelineRenderer`）分别承接任务清单、可展开产物详情、阶段轨迹、浏览器代理活动与 Agent Manager 子代理汇总。
  - Registry 独立槽位：`src/renderer/src/components/native-chat/tools/runs/runtime-timelines.tsx` 已将 `deepseek-harness` 与 `antigravity` 切换为 `native: true`，同时保持 `gemini-cli` 为 `native: false`（留待 P1-B 独立适配）。

## 2. DeepSeek Harness (`deepseek-harness`) 16 项官方行为对照表

DeepSeek Harness 在 Tavro 中通过 `dsh --profile acp` 协议接入，并配合专用 `DSH_ACP_DIALECT` 与顺序活动时间线呈现。以下对照表如实标注当前 P1-A 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与模型/提供商解耦） | 已实现 | `DeepSeekHarnessRuntime.matches` 与 `agentRuntimeId` 仅识别 `dsh`/`deepseek-harness`，不按模型名或 DeepSeek API 渠道路由 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 绑定 `deepseek` 思考动效与 `Reasoning` 实时状态展示 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | `NativeChatReasoningRow` 展示 `Reasoned for <duration>` 并持久化展开/折叠状态 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `DeepSeekHarnessTimelineRenderer` 头部实时展示聚焦步骤与参数摘要 |
| 5 | 工具调用语义分组与步骤层级 | 已实现 | 按 `dsh` 官方顺序步骤树保留完整执行序列，区分探索、修改、命令、插件、子代理与压缩图标语义 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | `DSH_ACP_DIALECT` 规范化 `command`/`cwd`/`stdout`/`exitCode`，失败时展示退出码与单行错误摘要 |
| 7 | 文件修改/补丁 Diff 预览与跳转 | 已实现 | 识别文件修改工具并在展开成员列表保留补丁 Diff 预览与跳转 |
| 8 | 联网搜索/网页抓取活动展示 | 已实现 | 映射 `webSearch` 为 `web-search` 类别并展示独立图标 |
| 9 | MCP / 插件调用呈现 | 已实现 | 识别 `call.mcpIdentity` 与 `plugin:` 前缀调用并归类为 `plugin` 步骤 |
| 10 | 子代理执行展示 | 部分实现 | 映射 `subagent`/`spawn_agent`/`delegate` 步骤并衔接 `NativeChatSubagentRun`，细粒度嵌套进度依赖上游 ACP 扩展事件 |
| 11 | 后台任务生命周期展示 | 当前接口不支持 | 当前 `dsh --profile acp` 协议尚未提供独立的后台常驻任务生命周期流 |
| 12 | 上下文压缩与 Plan 更新展示 | 部分实现 | 已支持 `DSH_ACP_DIALECT.compactionReply` 与 `context_compact` 步骤标识，独立多级任务树仍依赖上游事件扩展 |
| 13 | 用户审批 / 交互式提问等待态展示 | 已实现 | 复用 ACP 权限请求与 `NativeChatAwaitingInputRow` 展示审批等待态 |
| 14 | 错误提示、重试与中断态展示 | 已实现 | 区分 `failed` 与 `interrupted`，失败时触发 `keepOpenOnError` 自动保持展开并展示退出码及错误首行 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 展示等宽耗时、步骤总数、完成勾选与失败/中断计数徽标 |
| 16 | 历史会话恢复与回放一致性 | 已实现 | `DeepSeekHarnessHistoryAdapter` 将回放中的孤立 `running` 统一降级为 `unknown`，不复活假运行态 |

## 3. Google Antigravity (`antigravity`) 16 项官方行为对照表

Google Antigravity 在 Tavro 中通过官方 `agy` ACP 运行时与 `ANTIGRAVITY_ACP_DIALECT` 接入，历史记录支持 Rust `antigravity_history.rs` 解析。以下对照表如实标注当前 P1-A 状态的逐项支持情况。

| 序号 | 官方行为维度 | 当前状态 | 实现说明与限制记录 |
| --- | --- | --- | --- |
| 1 | 真实 Runtime 身份识别（与 Gemini CLI 解耦） | 已实现 | `AntigravityRuntime` 独立绑定 `antigravity` 槽位，与 `gemini-cli` 完全分离 |
| 2 | 思考/推理过程实时流式呈现 | 已实现 | 实时驱动 `NativeChatThinkingMotion` 与推理流呈现 |
| 3 | 思考耗时/摘要折叠与重开保留 | 已实现 | 复用 `NativeChatReasoningRow` 的持久化折叠与时长展示 |
| 4 | 工具调用开始与参数实时流式展示 | 已实现 | `AntigravityTimelineRenderer` 实时展示当前阶段徽标、步骤摘要与运行状态 |
| 5 | 任务阶段与 Task List 分组展示 | 已实现 | 仅基于真实事件推导 Planning/Researching/Executing/Verifying/Reviewing/Completed 阶段及轨迹，`AntigravityTaskRenderer` 展示真实任务清单与层级 |
| 6 | 命令执行状态、输出与退出码展示 | 已实现 | `ANTIGRAVITY_ACP_DIALECT` 规范化命令与退出码，时间线头部与步骤行均呈现退出码与错误摘要 |
| 7 | 文件修改/补丁 Diff 与 Artifacts 预览 | 已实现 | `AntigravityArtifactRenderer` 识别 Plan/Task List/Walkthrough/Diff/Screenshot/Recording/Report 真实产物并支持点击展开路径与摘要 |
| 8 | 联网搜索/网页抓取与 Browser Agent 展示 | 已实现 | 识别 `browser_*` 与浏览器 CLI 工具调用，展示目标 URL、截图/录屏标记及异常摘要 |
| 9 | MCP 工具标识与调用呈现 | 已实现 | 识别 `call.mcpIdentity` 与 `mcpToolCall` 并在成员详情中保留服务标识 |
| 10 | Agent Manager / 子代理并发活动展示 | 已实现 | 聚合 `subagentGroups` 与 `invoke_subagent` 调用，展示并发数量、角色标签与独立状态 |
| 11 | 后台任务生命周期展示 | 部分实现 | 通过 `NativeChatBackgroundTaskRun` 承接后台命令与异步唤醒，细粒度进度条受限于 ACP 通知粒度 |
| 12 | Plan / Todo 动态更新展示 | 已实现 | 实时解析 `update_steps` / `task_boundary` / `TodoWrite` 真实列表，实时更新完成计数与状态图标 |
| 13 | 审批 / 交互式提问与安全告警展示 | 已实现 | 复用 `ANTIGRAVITY_ACP_DIALECT` 表单提问与 `agy.security.warning` 安全告警审批链路 |
| 14 | 失败、错误原因与中断态展示 | 已实现 | 失败时按 `keepOpenOnError` 自动保持展开，展示退出码、错误首行及 `antigravity-executor-error` 分类 |
| 15 | 回合完成态、步骤统计与耗时展示 | 已实现 | 结束后阶段收敛至 `Completed`，展示完成勾选、错误/中断计数与等宽耗时 |
| 16 | 历史记录回放一致性 | 已实现 | `AntigravityHistoryAdapter` 与 `extractAntigravityTimelineModel` 将回放中的孤立 `running` 降级为 `unknown`，并完整恢复真实产物与任务状态 |

## 4. Google Antigravity SDK/ACP CLI 与桌面端能力差异矩阵

为了避免把桌面客户端专属交互伪装成当前 ACP/CLI 已具备的能力，下表明确区分官方桌面端与当前 Tavro 通过 `agy` ACP 协议实际可观测的能力边界。

| 能力项 | Antigravity 官方桌面端 | 当前 Tavro (`agy` ACP 协议) | 处理策略 |
| --- | --- | --- | --- |
| 任务阶段（Planning/Executing/Verifying 等） | 桌面端由编排内核直接推送显式阶段事件 | 仅当工具参数显式携带 `Mode`/`phase` 或由真实工具类别触发时可观测 | 严格按真实事件推导阶段，空事件或无信号时不显示阶段徽标，绝不伪造 |
| Task List（任务清单与子任务） | 原生侧边任务树实时双向编辑 | 来自 `update_steps` / `TodoWrite` 等真实工具调用载荷 | 仅在捕获真实任务载荷时渲染 `AntigravityTaskRenderer`，展示真实 `done/total` |
| Artifacts（Plan/Walkthrough/Diff/截图/录屏） | 原生独立文档审阅面板与内嵌评论按钮 | 来自真实文件写入、补丁 `editPatch`、`ArtifactMetadata` 与媒体引用 | 渲染真实产物列表并支持点击展开路径/摘要/hunk 数，不虚构未落盘产物 |
| Browser Agent 实时画面与录屏 | 桌面端内置实时浏览器流与录屏播放器 | ACP 提供浏览器工具调用、URL、截图路径与错误输出 | 渲染真实 `Browser Agent` 步骤条与截图/录屏标记，配合已有浏览器页跳转按钮 |
| Agent Manager 并发子代理管理 | 桌面端多窗口独立时间线与交互控制面板 | 来自 `subagentGroups` 与 `invoke_subagent` 真实生命周期事件 | 渲染真实 `Agent Manager` 并发摘要并衔接现有 `NativeChatSubagentRun` 子代理视图 |

## 5. 验证证据

本阶段全部新增与修改文件均在当前分支通过以下自动化门禁验证，未改动 Rust 源码，未推送远端，未执行打包操作。

- **Vitest 单元测试与组件测试**：
  - 命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/shared/native-chat/tools/runtime-activity.test.ts src/shared/native-chat/tools/p1a-runtime-adapters.test.ts src/renderer/src/components/native-chat/tools/runs/p1a-native-timelines.test.tsx src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx`
  - 结果：6 个测试文件全部通过（24/24 用例通过）。
- **Node 与 Web 类型检查**：
  - 命令：`node config/scripts/workspace-package-build/build-workspace-packages.mjs && node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json`
  - 结果：通过（0 错误）。
- **代码格式与 Lint 门禁**：
  - 命令：`npx oxfmt --check`（覆盖全部 16 个 P1-A 改动与新增文件）
  - 结果：通过（16/16 文件格式合规）。
  - 命令：`npx oxlint --deny-warnings`（覆盖全部 16 个 P1-A 改动与新增文件）
  - 结果：通过（0 warnings，0 errors）。
