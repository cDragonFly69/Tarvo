# RUST-03 4.2b.1 Hermes SQLite 会话历史读取与解码 Rust 迁移报告

日期：2026-12-12。范围：RUST-REQ-012、RUST-03 第 4.2b 项拆分的 `4.2b.1`（Hermes SQLite 会话历史读取与解码）。

## 1. 一句话结论

已将 Hermes `state.db` 会话历史读取与消息解码迁入 `tavro-history`（`tavro-rust hermes-history`），并通过 `rust-hermes-history.ts` 接入 `session-scanner-hermes-worker.ts` 的本机执行路径，WSL guest 保持原 worker 路由。Rust 工作区全量测试、`cargo clippy -D warnings`、macOS arm64 release 构建、`pnpm tc:node`、`oxfmt`/`oxlint` 以及真实 SQLite 对比测试（3/3）全部通过，未触碰域 5 代码。

## 2. 迁移边界与实现

**迁入 Rust（`native/tavro-rust/crates/tavro-history`）。** 新增 `hermes_sqlite.rs`、`hermes_conversations.rs`、`hermes_messages.rs`、`hermes_protocol.rs`，并在 `tavro-cli` 注册 `hermes-history` 子命令（通过有界 JSON stdin/stdout 接收 `hermesHistory` 与 `hermesExists` 请求）。在只读事务快照（`PRAGMA query_only = ON` + `busy_timeout = 1500ms`）内完成多版本 schema 探测、`state_meta` 本地策略重置谱系与压缩链解析、隐身/归档过滤、`model_only` 与 `display_order`/`message_uid` 展示去重、`\u0000json:` 多模态 `image_url` 占位、`tool_calls` 参数解析、64 KiB UTF-16 安全截断及 24 MiB 总量预算控制。

**保留宿主边界。** 宿主侧新增 `src/main/native-chat/transcript-history/hermes/rust-hermes-history.ts`，复用 `createRustUsageProcess` 的背压与 `AbortSignal` 回收生命周期；`session-scanner-hermes-worker.ts` 对本机路径直接调用 Rust，对 WSL 路径继续通过 `readNativeChatForHost` 走 WSL guest worker。

## 3. 验证结果

所有真实验证均使用当前构建的 macOS arm64 release 二进制 `tavro-rust`（SHA-256 `f357754a6beef66460158559c5f013af5f28ca5222dd2b93affb6337f0ac2f3b`），未读取用户真实数据库。

| 验证项                                                  | 结果                                                        | 证据                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `cargo clippy --workspace --all-targets -- -D warnings` | 通过                                                        | [verification.json](assets/2026-12-12-rust-hermes-history-42b/verification.json) |
| `cargo test --workspace`                                | 通过（含 `tavro-history` `hermes_history.rs` 2 项集成测试） | [verification.json](assets/2026-12-12-rust-hermes-history-42b/verification.json) |
| `build-rust-runtime.mjs --force`                        | 通过（macOS arm64 release）                                 | [verification.json](assets/2026-12-12-rust-hermes-history-42b/verification.json) |
| `vitest` (`rust-hermes-history.test.ts`)                | 3/3 通过（含真实 `tavro-rust` 与旧 TS 一致性对比）          | [verification.json](assets/2026-12-12-rust-hermes-history-42b/verification.json) |
| `pnpm tc:node` / `oxfmt` / `oxlint`                     | 零诊断通过                                                  | [verification.json](assets/2026-12-12-rust-hermes-history-42b/verification.json) |

## 4. 参考

执行清单见 [RUST-03](../milestones/RUST-03.md)。
