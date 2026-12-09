# RUST-03 4.2a Codex 会话历史重构与物理前缀校验 Rust 迁移报告

日期：2026-12-09。范围：RUST-REQ-012、RUST-03 第 4.2 项拆分的 `4.2a`。

## 1. 一句话结论

已将 Codex 会话历史的流式分行、物理字节偏移与损坏 UTF-8 追踪、超限 `compacted` 检查点替代、头摘要与严格 `ordinal`/`end_byte_offset` 前缀校验，以及分页/可见历史筛选迁入 `tavro-history`（`tavro-rust codex-history`），并替换 `readCodexLocalHistory` 生产入口且移除旧 TS 实现与无静默 fallback。分页场景（现代 Codex rollout）在 8 轮交替基准中提速 10.5%–20.3%，所有 48 组完整输出哈希完全一致；旧式非分页大消息场景因跨进程回传正文较旧版慢 33.3%，其余 provider 历史（`4.2b`）与 journal 持久化/修订/索引/搜索（`4.2c`）保持待办。

## 2. 域 4（4.2）范围盘点与拆分

盘点 `src/main/native-chat/agent-session-journal/`（473 个文件）、`src/main/native-chat/transcript-history/` 与 `src/main/ai-vault-search/` 后，将 `4.2` 拆分为三项可独立验证的子项：

- **4.2a（本轮已完成并勾选）**：Codex 会话历史读取、多段物理前缀校验、损坏 UTF-8 偏移、超限 compaction 替代与分页/可见记录筛选迁入 `tavro-history`，覆盖 `journal-legacy-transcript-stream.ts` 与 `codex-fork-history.ts` 两个生产入口。
- **4.2b（待办）**：其余 provider 的会话历史读取与解码（Claude、OMP、Grok、Antigravity、Hermes、OpenCode）。
- **4.2c（待办）**：journal SQLite 持久化、修订与 context-epoch、索引与会话搜索（`agent-session-journal` 持久层与 `ai-vault-search` 索引/查询）。

## 3. 迁移边界与实现

**迁入 Rust（`native/tavro-rust/crates/tavro-history`）。** 新增 `codex_line.rs`、`codex_history.rs`、`codex_protocol.rs` 与 CLI 子命令 `tavro-rust codex-history`。流式原始字节分行器独立追踪物理源字节偏移与解码后 UTF-8 字节上限（16 MiB），按 Unicode maximal-subpart 规则处理跨分块多字节与损坏 UTF-8 替换，保留 `\r` 与精确物理偏移；超限 `compacted` 记录按 `COMPACTED_RECORD_HEAD` 就地替代，非 `compacted` 超限记录拒绝。两阶段协议在同一子进程内完成头摘要/分页校验（`@header_*`）与按段流式处理（`@segment_*`，256 条 / 128 KiB 有界分页），使用零分配 `IgnoredAny` 自定义 JSON visitor（支持重复键后值胜出）在 Rust 侧直接过滤 `token_count`、`turn_context`、`compacted` 及分页模式下的隐藏 `response_item`，同时保持 `visitIndex` 连续性。

**保留宿主边界。** 账号存储路径准入与 `sessions`/`archived_sessions` 发现（`codex-rollout-history-source.ts`）、`.jsonl`/`.jsonl.zst` 流式读取与解压（`codex-rollout-history-stream.ts`）、来源身份校验（`adopted-transcript-source.ts`）以及消息解码/投影/payload 裁剪（`journal-codex-history.ts`、`transcript-line-decoders-codex.ts`）继续留在宿主。复用 `createRustUsageProcess` 的背压与取消回收生命周期；已删除 `codex-local-history.ts` 旧 TS 解析校验循环与 `transcript-line-decoders-codex.ts` 中已无调用者的 `isCodexVisibleHistoryRecord`，不保留静默 fallback。

## 4. 验证与基准结果

所有验证均调用真实 `tavro-rust` release 二进制（macOS arm64，SHA-256 `553ec027f5ab4e2dd8faff2f93e25b6a60767062d1968fd73b81f764b6b117b1`），未读取用户真实会话或数据库。

| 验证项                               | 结果                                                                                                                                                                                    | 证据                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Rust 工作区测试                      | 全工作区通过（含 `tavro-history` 10 项：Codex 5 + Pi 5）                                                                                                                                | [verification.json](assets/2026-12-09-rust-session-history-42/verification.json) |
| Rust clippy 与 release 构建          | `cargo clippy --workspace --all-targets -- -D warnings` 与 macOS arm64 release 构建通过                                                                                                 | [verification.json](assets/2026-12-09-rust-session-history-42/verification.json) |
| Node 24 真实子进程专项               | 6 文件 / 62 项通过（`journal-codex-history` 13、`rust-codex-history` 4、`codex-legacy-session-copy` 26、`journal-pi-history` 6、`transcript-stream-lines` 5、`rust-usage-lifecycle` 8） | [verification.json](assets/2026-12-09-rust-session-history-42/verification.json) |
| 类型检查与定向 lint                  | `pnpm tc:node`、4 套 tsconfig、`oxfmt`/`oxlint` 零诊断                                                                                                                                  | [verification.json](assets/2026-12-09-rust-session-history-42/verification.json) |
| 改动门禁 `check:changed --base=HEAD` | 本轮改动文件 0 新增诊断，单测/格式/lint/类型/导入边界全通过；剩余 2 项失败位于 `HEAD` 已有 `cc-switch-cliproxy-auth-sync.ts`（非域 4，未触碰）                                          | [verification.json](assets/2026-12-09-rust-session-history-42/verification.json) |

旧新对比基准（`config/scripts/performance/rust-runtime/codex-history-benchmark.mjs`）对照冻结在 [baseline-sources](assets/2026-12-09-rust-session-history-42/baseline-sources/) 的旧实现，每场景 1 轮预热 + 8 轮交替执行，共 48 组样本，全部完整输出 SHA-256 哈希一致：

| 场景                                       | 旧 TS 中位 | Rust 中位 | 中位变化 |   旧 TS / Rust p95 |     Node 父进程 RSS 变化 |
| ------------------------------------------ | ---------: | --------: | -------: | -----------------: | -----------------------: |
| `paginated-heavy-noise`（~4.8 万行）       |  178.32 ms | 142.04 ms |   -20.3% | 198.68 / 167.69 ms | +8.5%（138.8→150.5 MiB） |
| `paginated-lineage-3seg`（3 段 ~5.4 万行） |  203.13 ms | 181.86 ms |   -10.5% | 273.99 / 223.79 ms | +2.8%（147.6→151.8 MiB） |
| `legacy-large-bodies`（旧式 2 KiB 正文）   |   86.96 ms | 115.90 ms |   +33.3% |  92.52 / 120.91 ms | -4.1%（128.7→123.5 MiB） |

原始 48 组样本与源码/二进制指纹保存在 [benchmark-final.json](assets/2026-12-09-rust-session-history-42/benchmark-final.json)。局限性：RSS 仅统计 Node 父进程 `process.memoryUsage.rss()`，未计入 Rust 子进程 RSS，不能宣称全应用总内存下降；`legacy-large-bodies` 因大量旧式 `response_item` 仍需经 JSON 管道回传给宿主解码器而存在跨进程序列化开销；仅在 macOS arm64 合成语料上验证，Windows/Linux 与远程主机尚未实机测量。

## 5. 怎么自己复核

```sh
export PATH="$PWD/../Tavro/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
timeout 120 cargo test --manifest-path native/tavro-rust/Cargo.toml --locked --workspace
timeout 120 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --locked --workspace --all-targets -- -D warnings
timeout 300 cargo build --release --manifest-path native/tavro-rust/Cargo.toml --locked -p tavro-rust
TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/release/tavro-rust" TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/native-chat/agent-session-journal/history-import/journal-codex-history.test.ts src/main/native-chat/transcript-history/codex/rust-codex-history.test.ts src/main/codex/history/bridges/codex-legacy-session-copy.test.ts src/main/native-chat/agent-session-journal/history-import/journal-pi-history.test.ts src/main/native-chat/transcript-streaming/transcript-stream-lines.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts --maxWorkers=2
TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/release/tavro-rust" CODEX_BENCH_ROUNDS=8 timeout 300 node config/scripts/performance/rust-runtime/codex-history-benchmark.mjs
```

## 6. 参考

执行清单见 [RUST-03](../milestones/RUST-03.md)，前序 Pi 历史与损坏字节报告见 [4.1 报告](2026-12-08-rust-pi-history.md) 与 [4.3a 报告](2026-12-08-rust-history-byte-integrity.md)。
