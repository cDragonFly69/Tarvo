# RUST-03 域 8.3（Bots 编排状态投影与变更通知分类）迁移与验证报告

日期：2026-12-14  
分支：`cDragonFly69/rust-83-bot-projection`  
状态：域 8.3 已完成 Rust 核心迁移、TS 宿主桥接与真机二进制验证

## 1. 迁移范围与隔离边界

本次工作在隔离工作区完成 RUST-03 域 8.3 的迁移，将 Bots 变更通知分类与批量归约、工作行归一化去重以及活跃工作状态投影的纯计算逻辑迁入 `tavro-tools` crate，并通过 `tavro-cli tools-policy-ops` 与 `RustNdjsonWorker` 接入 TS 宿主。全部改动严格限定在 `tavro-tools`、`tavro-cli`、`src/main/bots/` 宿主桥接与测试文件以及本报告内，未触碰域 5、域 6、域 7、域 9 及 `docs/milestones/RUST-03.md`。

- **Rust 核心新增模块（`native/tavro-rust/crates/tavro-tools/`）**：
  - `src/bot_projection.rs`：实现 `is_urgent_scope`、`classify_agent_phase_change`、`reduce_bot_change_notices`、`normalize_bot_work_rows`、`clean_bot_work_text`、`fence_quoted_text` 与 `project_bot_active_work`。
  - `src/lib.rs` 与 `src/policy_ops.rs`：向后兼容扩展 `tools-policy-ops` 持久 NDJSON 协议，新增 `reduce_bot_change_notices`、`classify_bot_phase_change`、`normalize_bot_work_rows` 与 `project_bot_active_work` 四个操作码，保持 8.1 与 8.2 全部操作码兼容。
  - `native/tavro-rust/crates/tavro-cli/src/main.rs`：在 `capabilities` 中新增声明 `tools.bot-projection`。
- **TS 宿主桥接（`src/main/bots/`）**：
  - 新增 `src/main/bots/rust-bot-projection-client.ts`，基于 `RustNdjsonWorker`（底层经 `@tavro/process-host` 启动 `tavro-rust tools-policy-ops`）封装全部 8.3 协议调用，缺失二进制时显式抛错，禁止静默回退。
  - 更新 `src/main/bots/bot-change-notices.ts`：在生产宿主路径（`needsYouCounts` 或显式 `useRustProjection: true`）通过 Rust 归约变更批次，并保持 `needs_you` 与 `access` 权限请求的即时直通判定；定时器与防抖窗口控制继续留在 TS 宿主，Rust 侧未引入任何第二个调度器或定时器。
  - 更新 `src/main/bots/bot-active-work-read.ts`、`src/main/bots/bot-active-work.ts` 与 `src/main/bots/bot-work-rows.ts`：生产活跃工作读取入口 `createBotActiveWorkReader` 已切换至 `botActiveWorkSectionViaRust`，并导出 `normalizeBotWorkRowsViaRust` 与 `botPhaseChangeScopesViaRust` 供异步宿主链路调用。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

本次迁移逐项核对了既有防回归红线，并将约束固化到 Rust 单元测试与 Vitest 真机 E2E 断言中。

- **高优人工介入即时通道（BUG-004）**：`needs_you` 条目变更、Agent 阶段迁移至 `needs-you` / `permission-required` 以及 `access` 权限请求事件在 Rust 与 TS 宿主侧均立即判定为 `urgent: true`（`flushImmediately: true`），主动取消 500ms 静默合并窗口并在下一 tick 立即刷出。
- **有界容量上限（BUG-001）**：单批变更范围上限 `MAX_BOT_CHANGE_SCOPES = 4096`，单通知 bot/group 集合上限 `2048`，单 bot 具名条目上限 `BOT_CHANGE_ITEM_UIDS_MAX = 100`（超限自动退化为全量重读）；工作行归一化上限 `MAX_BOT_WORK_ROWS = 4096`，活跃工作投影输入上限 `4096` 条目 / `4096` worker，渲染结果严格受 12 行与 1500 UTF-8 字节预算约束。
- **语义等价与显式失败（BUG-006）**：Rust 侧实现与 JS 对齐的 `is_js_whitespace`（不错误裁剪 `U+0085` NEL）与 UTF-16 码元截断 `slice_utf16`；缺失 `tavro-rust` 二进制时客户端与 `BotChangeNotices` 均显式报错且不回退至 TS 旧实现。
- **单一调度权威**：Rust 侧仅执行无状态纯函数投影与归约，不持有任何定时任务、后台线程或并发锁。

## 3. 验证结果

全部 Rust 与 TypeScript 验证项均在隔离工作区 `cDragonFly69/rust-83-bot-projection` 实测通过，零告警零报错。

- **`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`**：通过，0 warnings / 0 errors。
- **`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`**：全工作区测试通过，其中 `tavro-tools` 共 24/24 单元测试通过（含 `bot_projection` 新增 6 项单测，覆盖 BUG-004 `needs_you`/`access` 即时直通、阶段分类、BUG-001 容量上限、工作行归一化去重、活跃工作排序归因及 BUG-006 UTF-16/NEL 语义）。
- **Release 构建（`node config/scripts/native-build/build-rust-runtime.mjs`）**：通过，产物路径 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `e06cd4685b8ea39a5f26306504841cc631bfc3c71b1d763e50669be2ee28245b`。
- **`oxfmt` 与 `oxlint`**：对全部 6 个修改及新增 TS 文件执行格式化与检查，0 warnings / 0 errors。
- **`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`**：通过，exit code 0。
- **Vitest 真实二进制 E2E 与 8.1–8.3 回归测试**：10 个测试文件共 27/27 用例全部通过：
  - `src/main/bots/rust-bot-projection-client.test.ts`（2/2，含缺失二进制显式失败断言与真实 `tavro-rust` 全链路 E2E）
  - `src/main/bots/bot-change-notices.test.ts`（2/2）
  - `src/main/bots/bot-active-work.test.ts`（4/4）
  - `src/main/bots/bot-work-worker-parity.test.ts`（2/2）
  - `src/main/plugins/artifacts/rust-tools-policy-client.test.ts`（2/2，8.1/8.2 真机 E2E）
  - `src/main/plugins/artifacts/plugin-manifest-file.test.ts`（3/3）
  - `src/main/plugins/artifacts/plugin-content-safety.test.ts`（3/3）
  - `src/main/plugins/plugin-service-integrity.test.ts`（4/4）
  - `src/main/mcp-servers/mcp-host-list.test.ts`（4/4）
  - `src/main/mcp-servers/mcp-plugin-server-sync.test.ts`（1/1）
