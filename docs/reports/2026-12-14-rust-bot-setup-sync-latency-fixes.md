# Rust 重构修复 Bot 三项核心体验问题交付报告

本次在隔离分支 `cDragonFly69/rust-fix-bot-setup-sync-latency` 上，以 Rust 核心重构配合 TypeScript 宿主与渲染层联动的方式，彻底修复了 Bot 派发工作区「初始设置」黑屏报错（exit 127）、Bot 调度会话模型与供应商首帧不同步，以及 `Needs you` 提示延迟三项核心体验问题。全部 Rust 静态检查、全量单元测试、release 二进制构建、TypeScript 校验与真实二进制 Vitest 回归测试均已通过。

## 一、修复内容与架构变更

### 1. 关闭 Bot 派发工作区默认「初始设置」终端并根治 `bash: command not found (127)`

在 `tavro-runtime` 新增独立策略与壳解析模块，将 Bot 工作区初始化决策和 POSIX shell 绝对路径解析收口到 Rust，避免 GUI 环境 `PATH` 缺失导致的 127 错误和终端焦点抢占。

- **Rust 核心**：新增 `native/tavro-rust/crates/tavro-runtime/src/workspace_setup_policy.rs`，并在 `tavro-cli` 暴露 `runtime-workspace-setup-policy` 子命令与 `runtime.workspace-setup-policy` capability。默认对 Bot 派发 worker 跳过 setup（支持 `TAVRO_BOT_WORKER_AUTO_SETUP=1` 开启且不抢焦点）；POSIX 执行命令统一解析为 `/bin/bash`（缺失时安全回退 `/bin/sh`）。
- **TS 主进程与共享层**：新增 `src/main/runtime/workspaces/rust-workspace-setup-policy-client.ts`（经 `@tavro/process-host` 调用，二进制缺失显式抛出 `WorkspaceSetupPolicyRustUnavailableError`），接入 `worker-worktree-creation.ts` 与 `runtime-worktree-terminal-provisioning.ts`，并同步消除 `setup-completion-signal.ts`、`setup-runner-command.ts`、`setup-agent-sequencing.ts` 中的裸 `bash` 调用。
- **渲染层兜底**：更新 `src/renderer/src/components/bots/dispatches/bot-dispatches-model.ts` 的 `drillIntoBotDispatch`，从 Bot 入口展开历史工作区时优先激活 `agent-session` 对话标签页，绕过残留的「初始设置」终端。

### 2. 用 Rust 统一解析会话有效模型与供应商，消除首帧占位与懒加载缺口

将「会话当前有效模型与提供商归属解析」纯逻辑迁入 `tavro-usage`，由主进程在会话切换时主动算出权威路由并下发给渲染层，彻底消除必须点开模型选择弹窗才刷新的问题。

- **Rust 核心**：新增 `native/tavro-rust/crates/tavro-usage/src/session_effective_route.rs`，在 `tavro-cli` 的 `quota-and-catalog` NDJSON 服务中新增 `resolveSessionEffectiveRoute` 操作并纳入敏感凭据字段拦截列表。
- **TS 主进程**：新增 `src/main/cc-switch/cc-switch-effective-route.ts` 并在 `cc-switch-ipc.ts` 的 `ccSwitch:selection`（覆盖只读、运行中及空闲会话）中统一调用 `resolveSessionEffectiveRouteViaRust`，将 `{ modelId, effort, providerId, providerLabel, accountId, source }` 随 `selection.effectiveRoute` 返回。
- **渲染层**：更新 `NativeChatSessionOptionPopover.tsx` 与 `use-native-chat-model-effort.ts`，在弹窗未打开（`open = false`）时首帧即优先展示 `selection.effectiveRoute` 的真实模型和供应商名称。

### 3. 全链路强化 `Needs you` 毫秒级直通推送

沿 `bots.items.set` → `BotChangeNotices` → `tavro-tools::bot_projection` → preload → `BotHostReadStore` / `useBotChatTree` → `BotComposerNeedsYouBar` 逐跳消除了所有隐蔽防抖与丢字段瓶颈。

- **Rust 核心**：在 `native/tavro-rust/crates/tavro-tools/src/bot_projection.rs` 扩展 `bypassReadInterval` 标志并强化 `is_urgent_scope` 与 `reduce_bot_change_notices`，对 `needs_you`、`permission-required`、`access` 及非零 `needsYou` 计数统一返回 `flushImmediately: true` 与 `bypassReadInterval: true`。
- **主进程与 preload**：`BotChangeNotices.changed()` 收到紧急变更时取消静默窗口并同步立即 flush（0ms 等待）；`followAgentPhasesForBots` 补齐 `permission-required` 紧急判定；`readBotChangeScope` 修正了无 `botIds`/`kinds` 时丢弃 `urgent` / `bypassReadInterval` / `needsYou` 的边界缺陷。
- **渲染层**：`use-bot-host-read.ts` 与 `use-bot-chat-tree.ts` 识别 `bypassReadInterval` 绕过 500ms/1000ms 读取间隔；`BotComposerNeedsYouBar.tsx` 补充展示未关联 worker 的 `needs_you` Bot items，支持一键直达处理。

## 二、验证证据

以下所有检查均在本隔离工作区真实执行并通过：

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 通过（0 告警） |
| Rust 全量测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 全部通过 |
| Rust Release 构建 | `node config/scripts/native-build/build-rust-runtime.mjs` | 成功（`darwin-arm64`，SHA-256: `0c1665cc68acfd38d35c95386e8fb0ffe8d71aa45068a5ed31109a3f3f3e1063`） |
| TS 格式化与 Lint | `./node_modules/.bin/oxfmt --write ... && ./node_modules/.bin/oxlint ...` | 23 个文件 0 warnings / 0 errors |
| Node 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 0 errors |
| Web 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.web.json` | 本次改动渲染层文件 0 新增错误 |
| Vitest 真实二进制回归 | `./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 ...`（9 个测试文件） | 9/9 文件通过，34/34 用例通过 |

## 三、新增回归测试与防回归清单

- 问题 1：`src/main/runtime/workspaces/workspace-setup-policy-rust.test.ts`（含 `PATH=""` 空环境变量执行实测，验证不出现 exit 127）、`src/main/runtime/workspaces/startup/runtime-worktree-terminal-provisioning.test.ts`。
- 问题 2：`src/main/rate-limits/session-effective-route-rust.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts`（验证 `open = false` 首帧即展示真实模型与供应商）。
- 问题 3：`src/main/bots/bot-needs-you-latency-rust.test.ts`（验证静默窗口期间 `needs_you` 端到端推送 < 50ms）、`src/main/bots/bot-change-notices.test.ts`、`src/main/bots/rust-bot-projection-client.test.ts`、`src/renderer/src/components/bots/bot-host-read-store.settled.test.ts`。
- 已将 BUG-015、BUG-016、BUG-017 按分类及重构防回归注意事项写入 `docs/bug-checklist.md`。
