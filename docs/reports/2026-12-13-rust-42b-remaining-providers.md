# RUST-03 4.2b 剩余 Provider（OMP/Grok/Antigravity）会话历史迁入 Rust 报告

日期：2026-12-13。分支：`cDragonFly69/rust-42b-remaining-providers`。范围：RUST-03 域 4 `4.2b` 剩余三家 provider（OMP、Grok、Antigravity）的 JSONL 会话历史流式读取与解码迁入 `tavro-history` 及 `tavro-cli`，并完成 TS 宿主桥接与真实二进制等价性验证；严格避让 `4.2c`（`ai-vault-search` 写入/压缩、`agent-session-journal`）、域 5/6 及 `docs/milestones/RUST-03.md`。

## 1. 结论

已完成 OMP、Grok 与 Antigravity 三家 provider 的会话历史流式读取与解码向 `native/tavro-rust/crates/tavro-history` 与 `tavro-cli` 的端到端迁移。OMP 与 Grok 已无静默降级地接入 `src/main/native-chat/transcript-reader.ts`，Antigravity 已提供 `rust-antigravity-history.ts` 流式桥接，所有三家在真实 `tavro-rust` release 二进制下与原 TS 解码器 100% 深度等价。

## 2. 迁入范围与实现摘要

本次迁移复用 `CodexLineFramer`（16 MiB 单行上限与物理字节偏移）以及 `claude_history.rs` 中的时间戳解析、`claude_content_blocks` 与 `tool_result_output`，并新增统一的光栅图尺寸校验模块与可复用的 TS 流式传输桥接。

- **共享契约与光栅图校验（`chat_types.rs`、`raster_image.rs`）**：在 `NativeChatMessage` 补充可选的 `model`、`provider` 与 `usage`（`NativeChatTokenUsage`），新增 16 位零填充字节偏移的 `transcript_fallback_id` 以保证与 TS `transcriptFallbackId` 字节级一致；在 `raster_image.rs` 完整实现 PNG/GIF/JPEG/WebP/BMP/ICO 尺寸探针与 `build_image_data_uri` 预览上限校验。
- **OMP（`omp_history.rs`、`tavro-rust omp-history`、`rust-omp-history.ts`）**：迁入 `compaction`、`custom_message`（含 `advisor` 卡片与 `display` 门控）、`toolResult`、`bashExecution`/`pythonExecution`（含 `cancelled` 与非零 `exitCode` 失败判定）、`fileMention`、pre-v3 `custom`/`hookMessage`、空 `aborted` 中断提示、assistant `model`/`provider`/`usage` 统计及 `image` data URI 校验。宿主在 `src/main/native-chat/transcript-reader.ts` 通过 `openTranscriptReadStream`（保留 WSL 边界）接入 `streamOmpTranscriptViaRust` 与 `inTranscriptFileOrder`。
- **Grok（`grok_history.rs`、`tavro-rust grok-history`、`rust-grok-history.ts`）**：迁入位置前缀 ID（`{fallbackId}:{recordId}`）、`synthetic_reason` 过滤、`<user_info>`/`<git_status>`/`<rules>` 引导上下文过滤、`<user_query>` 剥离、`tavro-paste-*` 粘贴图路径（POSIX/Windows/UNC）拆分、`reasoning` 摘要聚合、`assistant` `tool_calls` JSON/原文参数解析、`backend_tool_call`/`tool_call` 与 `tool_result` 解码。宿主在 `src/main/native-chat/transcript-reader.ts` 接入 `streamGrokTranscriptViaRust`。
- **Antigravity（`antigravity_history.rs`、`tavro-rust antigravity-history`、`rust-antigravity-history.ts`）**：迁入 `step_index`（数值与纯数字字符串校验、`step:{index}` 记录 ID）、`USER_EXPLICIT`/`USER` + `USER_INPUT`/`REQUEST` 的 `<USER_REQUEST>` 正文提取，以及 `MODEL` + `PLANNER_RESPONSE` 与 `model` 字段解码，提供 `streamAntigravityTranscriptViaRust` 供合入后接入 `journal-antigravity-import.ts`。
- **CLI 与能力清单（`native/tavro-rust/crates/tavro-cli/src/main.rs`）**：注册 `omp-history`、`grok-history`、`antigravity-history` 三个子命令，并在 `capabilities` 输出中登记 `history.omp-transcript`、`history.grok-transcript` 与 `history.antigravity-transcript`。

## 3. 验证结果

全部验证在隔离工作区完成，macOS arm64 release 二进制 `native/tavro-rust/target/release/tavro-rust` 的 SHA-256 为 `fbb8a09a4ead3817704826e5b5151a50ea39529dec8fbe327112e98566bc0b5b`。

| 验证项 | 结果 |
| --- | --- |
| `cargo clippy --workspace --all-targets -- -D warnings` | 通过（0 警告） |
| `cargo test --workspace` | 通过（`tavro-history` 21 项全过，含新增 `omp_history`、`grok_history`、`antigravity_history` 专项回归） |
| `cargo build --release -p tavro-rust` | 通过（SHA-256：`fbb8a09a4ead3817704826e5b5151a50ea39529dec8fbe327112e98566bc0b5b`） |
| `pnpm tc:node` | 通过（0 错误） |
| `oxfmt` 与 `oxlint` | 6 个新增/修改 TS 文件全部通过（0 警告、0 错误） |
| Vitest 真实二进制等价性与取消回收 | 3 文件 / 7 项全通过（`rust-remaining-providers-history.test.ts` 4、`rust-claude-history.test.ts` 2、`transcript-line-decoders-omp.test.ts` 1） |

## 4. 隔离边界与剩余项

本次提交严格遵循并行分支隔离要求，未触碰 `agent-session-journal`、`ai-vault-search`、`tavro-workspace`、`tavro-runtime` 与 `docs/milestones/RUST-03.md`。

- **Antigravity journal 导入接线**：由于 `src/main/native-chat/agent-session-journal/history-import/journal-antigravity-import.ts` 属于 `4.2c` 隔离目录，本次仅交付 `tavro-rust antigravity-history` 与 `rust-antigravity-history.ts` 并完成真实二进制等价性验证；待 `4.2b` 与 `4.2c` 集成时再将 `journal-antigravity-import.ts` 切换至 `streamAntigravityTranscriptViaRust`。
- **增量 tail 读取器**：`src/main/native-chat/transcript-tail-reader.ts` 当前与 Claude 一致保留逐行同步解码路径，未纳入本次全量流式读取替换范围。
- **里程碑勾选**：`docs/milestones/RUST-03.md` 中的 `4.2b` 勾选留待集成合入阶段统一更新。
