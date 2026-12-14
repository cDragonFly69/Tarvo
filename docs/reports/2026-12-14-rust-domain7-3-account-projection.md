# RUST-03 域 7.3（凭据发现元数据、账号指纹与提供商去重投影）落地报告

本报告记录 RUST-03 域 7.3 向 `native/tavro-rust/crates/tavro-usage` 与 `tavro-cli` 的端到端迁移与 TS 宿主接入结果。本次迁移严格遵守「不复制凭据权威」原则：OS 钥匙串（Keychain）、Windows DPAPI / SafeStorage、OAuth Token 刷新与文件系统读写仍完全归属桌面宿主，Rust 仅接收脱敏后的非敏感元数据，不持久化或缓存任何明文密钥，缺失 `tavro-rust` 二进制时显式失败且不静默回退。

## 1. 防回归核对（对照 `docs/bug-checklist.md`）

在设计与编码前，对照 `docs/bug-checklist.md` 与 `docs/reports/2026-12-14-rust-domain7-models-accounts.md` 中 7.3 节逐项核对防回归约束，确保新架构不复发历史缺陷。

- **不复制凭据权威与脱敏边界**：桌面宿主在调用 Rust 前剥离 `credentials`、`accessToken`、`refreshToken`、`idToken` 与 API Key；`tavro-cli` 在 `quota-and-catalog` 通道入口对全部 7.3 操作递归审计请求键名（`find_sensitive_metadata_key`），一旦发现敏感凭据字段立即拒绝并返回不含敏感值的安全错误。
- **BUG-009（原生配置与具名账号互斥去重）**：`project_provider_groups` 在对提供商列表按 ID 与规范化账号指纹去重（合并保留 `current` 态）的同时，对 `codex` / `claude` 按「不存在 `subscription` 或 `official` 提供商」、对 `antigravity` 按「列表为空」计算 `showNative`，确保「客户端当前配置」与具名订阅/官方账号严格互斥。
- **BUG-002 / BUG-003（不引入孤立缓存）**：`account_projection.rs` 为纯无状态只读投影，不持有任何进程内账号或目录缓存；宿主侧继续沿用既有订阅通知与会话刷新链路。
- **BUG-001 / BUG-006（有界容量上限与 JS 语义等价）**：设定 `MAX_ACCOUNT_PROJECTION_ACCOUNTS`（512）、`MAX_ACCOUNT_PROJECTION_PROVIDERS`（512）、`MAX_ACCOUNT_PROJECTION_GROUPS`（32）与单字段 `4 KiB` 上限；沿用 `is_js_whitespace`（保留 `U+0085` NEL 不裁剪），并采用长度前缀编码防止账号指纹分隔符碰撞。

## 2. 实现摘要

本次改动严格限制在 `native/tavro-rust/crates/tavro-usage/`、`native/tavro-rust/crates/tavro-cli/`、`src/main/rate-limits/`、`src/main/cc-switch/`、`src/main/antigravity/`、`src/main/claude-accounts/`、`src/main/codex-accounts/` 及本报告与测试文件内，未触碰域 5、域 6、域 8 及 `docs/milestones/RUST-03.md`。

- **Rust 核心库（`native/tavro-rust/crates/tavro-usage/src/account_projection.rs`）**：实现非敏感账号元数据解析（`parse_codex_account_metadata`、`parse_claude_account_metadata`、`codex_plan_workspace_label`）、长度前缀防碰撞指纹归一化（`normalize_account_fingerprint`）、身份匹配与冲突判定（`evaluate_codex_identity_match`、`is_same_claude_login`）、原生/订阅提供商投影与 BUG-009 互斥去重（`project_cc_switch_native_account`、`project_subscription_providers`、`project_provider_groups`）、Antigravity 脱敏账号状态投影（`project_antigravity_account_state`）以及敏感键名递归审计（`find_sensitive_metadata_key`）。
- **Rust CLI（`native/tavro-rust/crates/tavro-cli/src/quota_and_catalog.rs` & `main.rs`）**：复用 `quota-and-catalog` NDJSON 通道追加注册 9 个 7.3 操作（完全保持 7.1/7.2 契约兼容），在入口强制执行 7.3 脱敏键名拦截，并在 `Capabilities` 声明 `accounts.project.metadata` 与 `accounts.project.providers`。
- **TS 宿主接入（`src/main/rate-limits/rust-account-projection-client.ts` 及生产入口）**：新增基于 `@tavro/process-host` 的客户端封装（复用 `rust-quota-catalog-process.ts`，缺失二进制显式抛错）；已接入 `cc-switch-native-account.ts`、`cc-switch-ipc.ts`（`ccSwitch:accounts`）、`native-account-state.ts` 与 `native-account-service.ts`、`claude-account-folder.ts`（`readClaudeFolderLoginAsync`）及 `codex-account-identity.ts`（`readFromHome`）。

## 3. 验证结果

全部检查均在最终代码修改后于本隔离工作区实际执行并通过。

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 退出码 `0`（0 warnings）。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过（含 `tavro-usage` 新增 `account_projection` 5 项单元测试及全工作区现有集成与单元测试）。
- **Release 编译与产物指纹**：`node config/scripts/native-build/build-rust-runtime.mjs` 生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `2cd98b5f27aedea3e934cf753b1a3431221992f5bbd0abb38a74e828aced1bdb`；`tavro-rust capabilities` 已输出 `accounts.project.metadata` 与 `accounts.project.providers`。
- **Node 类型检查与静态检查**：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json`、`oxfmt --write` 与 `oxlint`（8 个文件，172 条规则，0 warnings / 0 errors）全部通过。
- **Vitest 真实二进制 E2E 测试**：设置 `TAVRO_RUST_RUNTIME_PATH` 指向新构建二进制后，运行 `rust-account-projection.test.ts`（6/6）、`cc-switch-native-account.test.ts`（3/3）、`claude-account-folder.test.ts`（6/6）、`native-account-profiles.test.ts`（4/4）、`native-account-store.test.ts`（12/12）、`rust-quota-catalog-client.test.ts`（6/6）、`rust-quota-aggregation.test.ts`（5/5），共 7 个测试文件 42 项用例全部通过（1.34 s）。覆盖账号指纹防碰撞、BUG-009 互斥去重矩阵、脱敏审计拦截、缺失二进制显式失败以及各宿主生产入口端到端调用。
