# 对话时间线补齐思考等级（effort）切换记录与展示

补齐了模型与思考等级（`effort`）变更的历史持久化与时间线展示，使同模型下切换思考等级（例如 `Medium` → `High`）也能在聊天记录中留下清晰的状态提示。

## 改动内容

- `src/shared/agent-session/options/agent-session-model-selection-schema.ts`、`src/shared/agent-session/options/agent-session-model-selection.ts`：在 `AgentSessionModelSelection` 帧与校验 Schema 中新增可选 `effort` 字段，并在 `agentSessionModelSelectionText` 中将其格式化为 `模型 · 等级 · 提供商`（例如 `后续消息使用 GPT-6.1-Sol · High · 客户端配置`）。
- `src/main/native-chat/agent-session-wire/options/structured-agent-session-option-intent.ts`：将原生选项写入分支从 `input.key === 'model'` 扩展为 `input.key === 'model' || input.key === 'effort'`，使直接调整思考等级也会提交时间线记录。
- `src/main/native-chat/agent-session-wire/options/structured-agent-session-model-selection.ts`：同时比对来源、模型与 `effort`，仅在三者均未变化时跳过写入，并在状态条中持久化当前 `effort`。
- `src/main/cc-switch/cc-switch-model-selection-history.test.ts`：补齐 CC Switch 路由切换 `effort` 与原生 `setOption('effort', 'high')` 持久化并在重启后保留的回归测试。

## 验证证据

- `oxfmt --write` 与 `oxlint`（5 个文件）：`0 warnings, 0 errors`。
- Node 类型检查（`config/tsconfig.node.json`）：通过，0 errors。
- Vitest：`src/main/cc-switch/cc-switch-model-selection-history.test.ts` 3/3 用例通过。
