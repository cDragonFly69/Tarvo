# RUST-03 4.2a Codex 历史阻塞修复与 4.2b.2 Claude/OpenCode 迁移报告

日期：2026-12-12。分支：`cDragonFly69/rust-42a-fix-and-42b`。范围：RUST-03 域 4 `4.2a` 阻塞修复与 `4.2b.2`（Claude、OpenCode 会话历史读取与解码迁入 Rust；严格避让 Hermes、`4.2c` 与域 5/6）。

## 1. 一句话结论

已修复 `4.2a` Codex 会话历史的两个发布阻塞并补齐真实可见大正文对照基准，同时完成 `4.2b.2` 中 OpenCode（v1/v2 SQLite 与 ZCode 排序过滤）和 Claude（JSONL 流式读取与解码）向 `tavro-history` 及 `tavro-rust` 的端到端迁移与 TS 宿主接线。

## 2. 4.2a 阻塞根因与修复

本次定位并修复了两类导致旧版 TS 与 Rust 行为不一致的根因，并补充了真实导入与协议回归测试。

- **0 条静默成功**：`native/tavro-rust/crates/tavro-history/src/codex_history.rs` 中的 `parse_record_meta` 使用严格 `serde_json`，当合成或历史 JSONL 行包含孤立 UTF-16 代理项（如 `\ud800`）或超出 IEEE 754 范围的数值时解析返回 `None`，而 `should_emit_visit` / `should_emit_record` 将 `None` 直接丢弃并报告成功。现已调整为在非分页模式下 `should_emit_visit` 对 `meta == None` 透传给宿主解码器，在分页导入模式下 `should_emit_record` 透传，避免静默丢失。
- **分页 ID 尾部 `U+0085` 被裁剪**：`extract_trimmed_string` 与 `is_js_blank` 原先使用 Rust `char::is_whitespace()`，会将 `U+0085`（NEL）当作空白裁剪，而 JavaScript `String.prototype.trim()` 保留 `U+0085`。现已统一改为 `is_js_whitespace`（排除 `\u{0085}`、保留 `\u{FEFF}`），确保分页 `recordId` 与 `thread_id` 精确一致。
- **真实可见大正文基准对照**：在 `config/scripts/performance/rust-runtime/codex-history-benchmark.mjs` 中新增 `paginated-visible-large-bodies` 场景（2,500 轮、每条 `UserMessage`/`AgentMessage` 含 2 KiB 真实可见正文）。4 轮交替执行全部 4 个场景输出 SHA-256 100% 一致，其中 `paginated-visible-large-bodies` 均值/中位 167.73→173.22 ms（+3.3%）、p95 从 287.01 降至 205.47 ms、Node 父进程 RSS 从 165.2 降至 160.2 MiB（-3.0%）。

## 3. 4.2b.2 迁入范围与宿主边界

本轮优先完成 OpenCode 与 Claude 两条核心主干，均调用真实 `tavro-rust` release 二进制且无静默 fallback，WSL 与远程边界继续留在宿主。

- **OpenCode / ZCode（`opencode_history.rs`、`opencode_blocks.rs`、`tavro-rust opencode-history`）**：将 v1（`session` / `message` / `part`）与 v2（`session_v2` / `session_message` / `session_part`）只读 SQLite 信号查询、分页游标、2 MiB 单行与 16 MiB 单页预算、part 块解码、SHA-256 指纹与 `forkTip` 组装迁入 Rust。宿主通过 `src/main/native-chat/transcript-history/opencode/rust-opencode-history.ts` 接入 `session-scanner-opencode-sqlite-worker-spawn.ts` 的 `readNativeChatForHost`（仅本地 `native-signal` 与 `native-page`），WSL 路径继续走 `openCodeWslClient`，Hermes 分支（`hermes-history` / `hermes-exists`）保持原样未触碰。
- **Claude（`claude_history.rs`、`chat_types.rs`、`tavro-rust claude-history`）**：将流式字节分行（复用 `CodexLineFramer` 与 16 MiB 限制）、`decodeClaudeTranscriptLine` / `decodeClaudeChatTranscriptLine` 语义（`<pasted_content>` 与 `<bash-input>` 解包、`toolUseResult.structuredPatch` 提取、`<task-notification>` 回合起点标记、Stop hook 反馈行、`/recap` 本地命令输出与合成空回复过滤）迁入 Rust。宿主通过 `src/main/native-chat/transcript-decoding/rust-claude-history.ts` 接入 `src/main/native-chat/transcript-reader.ts`，保留 `openTranscriptReadStream` 的 WSL 文件系统边界与 `inTranscriptFileOrder` 排序。

## 4. 验证结果

全部验证均使用 macOS arm64 release 二进制（SHA-256：`e4c3becfcd10e3be542e8ea83b6cfe1487de5574f25d4150af241f09c2d7b0e2`）在本地隔离工作区完成。

| 验证项                                                  | 结果                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cargo clippy --workspace --all-targets -- -D warnings` | 通过（0 警告）                                                                                                                                                                                                                                    |
| `cargo test --workspace`                                | 通过（含 `tavro-history` 14 项：`codex_history` 6、`pi_history` 5、`opencode_history` 2、`claude_history` 1，以及 `tavro-knowledge`、`tavro-usage`、`tavro-workspace` 全通过）                                                                    |
| `cargo build --release -p tavro-rust`                   | 通过（`native/tavro-rust/target/release/tavro-rust`）                                                                                                                                                                                             |
| `pnpm tc:node`                                          | 通过（0 错误）                                                                                                                                                                                                                                    |
| `oxfmt --check` 与 `oxlint`                             | 改动 TS/MJS 文件全部通过（0 警告、0 错误）                                                                                                                                                                                                        |
| Node Vitest 真实子进程专项                              | 6 文件 / 30 项全通过（`journal-codex-history.test.ts` 14、`rust-codex-history.test.ts` 4、`rust-opencode-history.test.ts` 2、`rust-claude-history.test.ts` 2、`transcript-opencode-sqlite-query.test.ts` 5、`opencode2-session-parts.test.ts` 3） |
| `codex-history-benchmark.mjs`（4 轮）                   | 4 场景输出哈希 100% 一致（`paginated-heavy-noise` -19.8%、`paginated-lineage-3seg` -0.3%、`legacy-large-bodies` +27.6%、`paginated-visible-large-bodies` +3.3% / p95 287.01→205.47 ms）                                                           |
