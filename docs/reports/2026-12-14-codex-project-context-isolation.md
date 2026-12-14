# Codex 后台调用无痕隔离与 `Tavro project context` 标题污染修复报告

本次改造在隔离工作区分支 `cDragonFly69/rust-codex-context-isolation` 上完成，解决了官方 Codex App 侧边栏出现大量 `Tavro project context — ...` 会话标题及内部后台调用落盘污染 `~/.codex/sessions/` 的问题。改造后，正常用户 Codex 会话继续与官方 Codex App 互通，但首句与标题只展示用户的真实提问；所有后台/内部辅助调用均运行在无痕或隔离模式下，不再写入用户的 `~/.codex/sessions/`。

## 根因分析

排查全仓库的 Codex 启动与消息投递链路后，确认问题由两处机制叠加造成。

1. **项目上下文被拼入可见首条用户消息**：`withProjectMemory`（`src/main/project-context/project-context-turn.ts`）将 `projectContextPacket()` 生成的 `Tavro project context — reference data from this project on this execution host...` 直接拼入 `StructuredAgentSessionTurnContextPlan.text`，经 `structuredAgentSessionRideAlong` 写入 `body.blocks` 首段，再由 `startCodexTurn` 放入 `turn/start` 的 `input` 数组中。Codex 将该首段 `user_message` 持久化进 rollout 并将 `threads.preview` 索引为 `Tavro project context — ...`，直接暴露到官方 Codex App 侧边栏。
2. **后台只读会话未开启无痕模式**：Bot 巡检与整理任务（`basis.readOnly`: `look-around` / `reply-only`）通过 `codex-structured-launch-resolution.ts` 进入 `openCodexThread` 时未设置 `ephemeral: true`，导致每次后台运行都在 `~/.codex/sessions/` 中落盘新会话；同时文本生成策略 `prepareSourceControlReadOnlyPlan` 对自定义 Codex 计划缺少 `--ephemeral` 兜底。

## 改造内容

本次改动仅涉及主进程 TypeScript 代码，未修改 Rust 源码（`tavro-runtime::codex_startup` 的 `default_initialize_params()` 已自带 `capabilities.experimentalApi = true` 与官方客户端标识 `codex_cli_rs`，与本改造完全对齐）。

### 1. 后台与内部辅助 Codex 调用全隔离

- 在 `src/main/codex/structured/launch/codex-bot-launch-options.ts` 与 `src/main/codex/structured/launch/codex-structured-launch-resolution.ts` 中新增 `ephemeral?: boolean`，对 `basis.readOnly` 后台会话自动启用无痕模式。
- 在 `src/main/codex/structured/threads/codex-structured-thread-open.ts` 中支持 `launch.ephemeral`：调用 `thread/start` / `thread/fork` 时发送 `ephemeral: true` 并省略 `threadSource: 'user'`，并在无落盘重连遇到 `no rollout found` 时自动重建新的无痕线程；正常用户会话保持持久化与 `threadSource: 'user'`，不破坏与官方 Codex App 的互通。
- 在 `src/main/text-generation/policies/source-control-read-only-policy.ts` 中为所有 Codex 文本生成计划（标题生成、提交信息、摘要、听写清理等）兜底补齐 `--ephemeral`。
- 新增 `src/main/codex/configuration/homes/codex-ephemeral-home.ts`，提供 `createIsolatedCodexHome()` 隔离临时 `CODEX_HOME` 工具，仅以只读权限复用源目录的 `auth.json` 与 `config.toml`，绝不挂载 `sessions/` 或状态数据库，供不支持原生无痕参数的路径复用。

### 2. 正常用户 Codex 会话通过开发者指令通道注入项目上下文

- 在 `src/main/native-chat/agent-session-wire/structured-agent-session-turn-context.ts` 的 `StructuredAgentSessionTurnContextPlan` 新增 `developerContext?: string`，并在 `src/main/project-context/project-context-turn.ts` 中将 `ProjectContextService` 产出的项目上下文写入 `developerContext`，不再混入 `text`。
- 在 `src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts` 与 `structured-agent-session-adapter-router.ts` 新增 `supportsTurnDeveloperInstructions` 能力声明与路由转发，并由 `CodexStructuredSessionAdapter`（`src/main/codex/structured/session-lifecycle/codex-structured-session-adapter.ts`）声明返回 `true`。
- 在 `src/main/native-chat/agent-session-wire/structured-agent-session-ride-along.ts` 与 `delivery/structured-agent-session-handover.ts` 中，对支持开发者指令通道的适配器将 `developerContext` 从可见用户消息 `blocks` 移出，改为经 `dispatch` 的 `developerInstructions` / `readDeveloperInstructions` 透传；其他适配器（Claude、Gemini 等）保持原有内联回退逻辑完全不变。
- 在 `src/main/codex/structured/session-lifecycle/codex-structured-session-state.ts`、`codex-structured-session-start.ts`、`turns/codex-structured-turn-contract.ts` 与 `turns/codex-structured-turn-start.ts` 中保存会话启动时的 `baseDeveloperInstructions`，并在 `turn/start` 时与本轮 `developerInstructions` 合并写入 `collaborationMode.settings.developer_instructions`（无项目上下文时维持 `null`），使 `turn/start.input` 只保留用户的真实提问。

## 验证证据

所有静态检查、类型检查、Vitest 回归测试以及真实 `codex-cli 0.177.4` 协议实测均已通过。

- **格式与静态检查**：`./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint` 覆盖全部 18 个新增/修改 TS 文件，结果 **0 warnings / 0 errors**。
- **Node 侧类型检查**：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`，结果 **0 errors**。
- **Vitest 回归测试**：运行 `codex-project-context-isolation.test.ts`、`project-context-delivery.test.ts`、`codex-route-thread-open.test.ts`，共 **3 个测试文件、28 条用例全部通过**。
  - 验证内部后台 `openCodexThread({ ephemeral: true })` 发送 `ephemeral: true` 且省略 `threadSource`，正常用户会话保持 `threadSource: 'user'` 且无 `ephemeral`。
  - 验证 `createIsolatedCodexHome` 仅复制 `auth.json` 与 `config.toml`，彻底排除 `sessions/` 与 `state_*.sqlite` 并在 `cleanup()` 后清理。
  - 验证 `prepareSourceControlReadOnlyPlan` 强制包含 `--ephemeral`。
  - 验证 `structuredAgentSessionRideAlong`、`StructuredAgentSessionAdapterRouter` 与 `startCodexTurn` 对 Codex 将 `Tavro project context` 从 `input` 移至 `collaborationMode.settings.developer_instructions`（含 `baseDeveloperInstructions` 合并与 fresh-turn 刷新），同时保留非 Codex 适配器的原有内联回退与项目上下文投递回执机制。
- **真实 `codex-cli 0.177.4` `app-server` 独立隔离实测**（临时 `CODEX_HOME`）：
  - `thread/start { ephemeral: true }` 返回 `thread.path = null`，临时目录下未生成 `sessions/`。
  - 正常 `thread/start` + `turn/start { input: [{ type: 'text', text: 'Real user question' }], collaborationMode: { mode: 'default', settings: { developer_instructions: 'Tavro project context — ...' } } }` 完成后，`thread/list` 返回 `preview: "Real user question"`（不含 `Tavro project context`），且 rollout 中完整保留了开发者指令与用户消息。

## 防回归登记

本次问题、根因、修复方案及重构防回归注意事项已按分类登记至 `docs/bug-checklist.md`（`BUG-018`）。
