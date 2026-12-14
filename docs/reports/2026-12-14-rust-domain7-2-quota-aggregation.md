# RUST-03 域 7.2（额度窗口聚合、跨源合并与缓存失效）落地报告

本报告记录 RUST-03 域 7.2 向 `native/tavro-rust/crates/tavro-usage` 与 `tavro-cli` 的端到端迁移与 TS 宿主接入结果。本次迁移保持凭据权威与网络/定时器由桌面宿主掌握，Rust 仅承担纯窗口聚合、跨源去重判定、Codex/MiniMax 映射脱敏与多账号刷新调度计算，缺失 `tavro-rust` 二进制时显式失败，不静默回退。

## 1. 防回归核对（对照 `docs/bug-checklist.md`）

在设计与实现前，对照 `docs/bug-checklist.md` 与 `docs/reports/2026-12-14-rust-domain7-models-accounts.md` 中 7.2 节逐项核对防回归约束。

- **BUG-001（有界容量上限）**：`quota_aggregation.rs` 对 MiniMax `model_remains` 设定 `MAX_MINIMAX_MODEL_REMAINS`（512）上限，对单次响应体沿用 `MAX_QUOTA_PAYLOAD_BYTES`（2 MiB）上限，对服务刷新输入设定 `MAX_PROVIDER_STATES`（64）与 `MAX_INACTIVE_ACCOUNTS`（512）上限，避免无界输入导致内存膨胀。
- **BUG-002 / BUG-003（跨组件账号同步）**：保留 `RateLimitService` 既有账号切换失效与 `sessionId` 归属逻辑，仅将纯计算步骤委托至 `tavro-rust`，不引入孤立前端缓存。
- **BUG-004（高优状态与快速通道）**：`plan_active_window_refresh` 与 `evaluate_inactive_accounts_refresh` 严格保留 `retryAtMs`（HTTP 429 `Retry-After`）门控、活跃失败指数退避（30s–60s）与用户手动 `force` 绕过通道。
- **BUG-006（Rust 与 JS 语义等价性）**：在 `quota_aggregation.rs` 中保留 `is_js_whitespace`（不裁剪 `U+0085` NEL）、JS `Math.round` 半向正无穷舍入、`10_000_000_000` 秒/毫秒时间戳分界、Claude 60 秒跨窗口容差与单调递增防回退判定，并在二进制缺失时通过 `rust-quota-catalog-process.ts` 显式抛错。

## 2. 实现摘要

本次改动严格限制在 `native/tavro-rust/crates/tavro-usage/`、`native/tavro-rust/crates/tavro-cli/`、`src/main/rate-limits/` 及本报告与测试文件内，未触碰域 5、域 6 及 `docs/milestones/RUST-03.md`。

- **Rust 核心库（`native/tavro-rust/crates/tavro-usage/src/quota_aggregation.rs`）**：实现 Claude 多来源窗口映射与 `is_same_claude_usage_window` / `is_stale_claude_usage_window` / `map_claude_oauth_usage`；Codex `classify_codex_rate_limit_windows`（含 1 分钟桶长漂移容差）、`map_codex_rpc_rate_limits`、`map_codex_backend_usage` 与 reset credits 映射；MiniMax `parse_minimax_usage_payload`（含 `1004` 过期凭据识别、模型筛选与 `redact_minimax_secret` 敏感 Cookie 脱敏）；以及 `plan_active_window_refresh` 与 `evaluate_inactive_accounts_refresh`。
- **Rust CLI（`native/tavro-rust/crates/tavro-cli/src/quota_and_catalog.rs` & `main.rs`）**：在 `quota-and-catalog` NDJSON 协议中仅追加 12 个 7.2 操作（保持 7.1 契约完全兼容），并在 `Capabilities` 注册 `usage.aggregate.windows` 与 `usage.schedule.refresh`。
- **TS 宿主接入（`src/main/rate-limits/rust-quota-aggregation-client.ts` 及生产入口）**：新增 `rust-quota-aggregation-client.ts`（复用 `rust-quota-catalog-process.ts` 与 `withResetDescriptions`），已接入 `claude-oauth-usage-request.ts`、`service-fetch-policy.ts`、`codex-rpc-rate-limit-probe.ts`、`codex-backend-usage-client.ts`、`codex-reset-credit-client.ts`、`minimax-fetcher-parse.ts`、`service-polling.ts`、`service-account-refresh.ts` 与 `service-inactive-accounts.ts`。

## 3. 验证结果

全部检查均在最终代码修改后于本工作区实际执行并通过。

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 退出码 `0`（0 warnings）。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过（含 `tavro-usage` 新增 `quota_aggregation` 4 项单元测试及全工作区现有测试）。
- **Release 编译与产物指纹**：`node config/scripts/native-build/build-rust-runtime.mjs` 生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `07dc354f41f80d5c909468b877d9972589a161c3dcab5ec90ceb8a4bec8ca1c2`；`tavro-rust capabilities` 已输出 `usage.aggregate.windows` 与 `usage.schedule.refresh`。
- **Node 类型检查与静态检查**：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json`、`oxfmt --write` 与 `oxlint`（12 个文件，172 条规则，0 warnings / 0 errors）全部通过。
- **Vitest 真实二进制 E2E 与等价测试**：设置 `TAVRO_RUST_RUNTIME_PATH` 指向新构建二进制后，运行 `rust-quota-aggregation.test.ts`（5/5）、`rust-quota-catalog-client.test.ts`（6/6）、`claude-live-usage-session-reports.test.ts`（3/3）、`codex-backend-only-usage.test.ts`（5/5）、`service-activation-refresh.test.ts`（3/3）共 22 项全部通过（758 ms）；另运行 `service-target-usage-read.test.ts`（4/4）、`service-antigravity-account-race.test.ts`（6/6）、`service-inactive-claude-accounts.test.ts`（4/4）共 14 项全部通过（4.44 s）。覆盖 60s 跨窗口容差、单调递增防回退、MiniMax `1004` 状态码、多账号冷却防抖及缺失二进制显式失败。
