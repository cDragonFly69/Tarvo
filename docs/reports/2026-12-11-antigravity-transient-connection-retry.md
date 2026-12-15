# Antigravity `Error 0 / net::ERR_CONNECTION_CLOSED` 友好提示与有界自动重试报告

## 问题背景

在 Antigravity（`agy`）对话过程中，当代理节点抖动、长连接空闲超时或上游服务瞬时断开时，`agy` 会向上返回传输层报错通知：

`⚠ agent executor error: generating and executing: Error 0, Message: net::ERR_CONNECTION_CLOSED, Status: , Details: []`

此前实现存在两处体验问题：一是 [antigravity-executor-error.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/acp-dialects/antigravity-executor-error.ts) 仅匹配三位 HTTP 状态码与非空 `Status`，遇到 `Error 0` 和空 `Status` 时无法解析，导致界面直接露出原始报错行；二是本轮会在尚未产生任何回复或工具调用前直接以失败结束，需要用户手动输入“继续”才能恢复。

## 改动内容

本次按“方案一（友好解析）+ 方案二（无副作用阶段有界自动重试）”落地，并严格保持在当前会话、账号和模型上原地重试，不触发任何自动切换。

- **传输层错误解析与重试标记**：在 [antigravity-executor-error.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/acp-dialects/antigravity-executor-error.ts#L10-L72) 中新增对 `Error 0` 传输层错误的解析，生成可读主提示并将原始行按 `Status` / `Details` 折行放入折叠详情；仅对瞬时断连错误（`net::ERR_CONNECTION_CLOSED`、`net::ERR_CONNECTION_RESET`、`net::ERR_TIMED_OUT`、`net::ERR_HTTP2_PROTOCOL_ERROR`、`ECONNRESET` 等）附加 `transientRetryCause`，证书或代理认证等非瞬时错误不自动重试。
- **协议与失败证据透传**：在 [acp-dialect.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/acp-dialects/acp-dialect.ts#L117-L148)、[acp-reply-notice-failure.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/acp-dialects/acp-reply-notice-failure.ts#L18-L21) 与 [acp-turn-failure-evidence.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/turns/acp-turn-failure-evidence.ts#L11-L65) 中透传 `transientRetryCause`。
- **安全边界判定与状态行复用**：在 [acp-prompt-turns.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/timeline/acp-prompt-turns.ts#L117-L142)、[acp-timeline-translator.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/timeline/acp-timeline-translator.ts#L134-L154) 与 [acp-turn-failures.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/timeline/acp-turn-failures.ts#L47-L74) 中追踪本轮是否已发出工具调用或非空正文回复（思考流 `agent_thought_chunk` 不阻断重试）；进入重试时清除失败标记并将同一条状态行（`turn-failure:<turn>`）更新为 `providerRetrying` 警告提示。
- **有界退避重试与即时取消**：新增 [acp-transient-retry-schedule.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/turns/acp-transient-retry-schedule.ts) 并在 [acp-structured-turns.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/turns/acp-structured-turns.ts#L240-L280) 中接入，默认最多重试 2 次（线性退避 1.2s、2.4s）；重试等待期间若用户点击 Stop、发送 steer 或连接关闭，立即取消定时器并按原语义收尾。
- **回归测试**：在 [antigravity-executor-error.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/acp-dialects/antigravity-executor-error.test.ts#L56-L77) 覆盖 `Error 0` 瞬时/非瞬时解析与回溯性能，并新增 [acp-transient-retry.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/acp/turns/acp-transient-retry.test.ts) 验证思考中断后自动恢复、已有工具调用不重试、重试耗尽保留错误以及退避期 Stop 即时中断。

## 验证结果

格式化、类型检查、行数棘轮与 ACP 全量单元测试均已通过。

- `./node_modules/.bin/oxfmt --write`（12 files）：通过。
- `node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs`：通过（`max-lines ratchet OK`）。
- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json`：通过（0 errors）。
- `./node_modules/.bin/vitest run src/main/acp/ --exclude '.dravion/**' --maxWorkers=2`：通过（21 test files, 91 tests passed）。
