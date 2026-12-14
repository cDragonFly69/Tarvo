# RUST-03 域 4.3 全提供方损坏输入恢复、Journal 与跨平台综合验收报告

日期：2026-12-14。分支：`cDragonFly69/rust-43-history-closure`。范围：RUST-03 域 4（`4.3`）全 8 个 provider 的损坏输入恢复、Journal 增量游标断电恢复、FTS5 跨平台路径映射与远程/移动端分页契约综合验收；严格遵循隔离边界，未修改域 2/3/10 代码与 `docs/milestones/RUST-03.md`，未执行推送。

## 1. 一句话结论

已完成域 4.3 全提供方损坏输入恢复与跨平台/远程/移动端综合验收，修复了 `opencode_history.rs` 在损坏 SQLite 行上的 UTF-8 与时间戳类型崩溃缺陷，补齐了 Rust 与 Node 真实二进制全 8 个 provider、Journal 断电游标恢复及跨平台 FTS5 路径回归测试，全部 6 道门禁零告警零报错通过。

## 2. 边界核查与缺陷修复

对照 `docs/milestones/RUST-03.md`、`docs/bug-checklist.md`（`BUG-006`）与既往 4.2a–4.3a 报告，核查了 Pi、Codex、Claude、OpenCode、Hermes、OMP、Grok、Antigravity 八个 provider 及 `session-journal` / `session-search` / `session-search-index` 的损坏输入与跨平台边界。

- **OpenCode SQLite 损坏行恢复修复（`native/tavro-rust/crates/tavro-history/src/opencode_history.rs`）**：原 `read_opencode_transcript_signal`、`read_v2_signal`、`read_opencode_transcript_page`、`map_v1_message_rows`、`read_v2_page` 与 `hydrate_v2_session_parts` 直接调用 `row.get::<_, String>` 和 `row.get::<_, i64>`，当 SQLite `TEXT`/`BLOB` 列包含非法 UTF-8 字节或 `time_created`/`time_updated` 为 `NULL`/浮点数值时会整表失败。现已统一改为 `opt_lossy_string`（`String::from_utf8_lossy`）与 `opt_i64_or_zero`，与 `hermes_messages.rs` 语义对齐，并容忍截断 JSON `data` 与乱序时间戳。
- **JSONL 流式物理字节偏移与 16 MiB 单行上限**：确认 `Claude`、`OMP`、`Grok`、`Antigravity` 复用 `CodexLineFramer` 后，跨分片非法 UTF-8 序列统一替换为 `\u{FFFD}` 且保持物理字节偏移精确对齐，截断尾行、坏 JSON 行、缺失元数据与乱序时间戳隔离跳过不阻塞后续记录，超过 16 MiB 单行显式 fail-closed 报错。
- **无静默降级验证**：确认 8 个 provider 及 `RustSessionJournalClient`、`RustSessionSearchClient`、`RustSessionSearchIndexClient` 在 `TAVRO_RUST_RUNTIME_PATH` 指向不存在路径时均显式抛错拒绝，无 TS 静默回退。

## 3. 回归测试覆盖

- **Rust 集成测试（`native/tavro-rust/crates/tavro-history/tests/domain4_3_corrupt_recovery.rs`）**：覆盖 Claude/OMP/Grok/Antigravity 非法 UTF-8 跨分片物理字节偏移、截断尾行、缺失元数据、乱序时间戳与 >16 MiB 单行拒绝；覆盖 OpenCode v1 损坏 UTF-8 `BLOB`、`NULL`/浮点时间戳与截断 JSON 恢复；覆盖 Hermes 循环 `parent_session_id` 保护、损坏 `BLOB` 与 64 KiB UTF-16 安全截断；覆盖 Journal `sequence-gap` 断电恢复与 `replace_epoch_atomic`；覆盖 FTS5 `cwd_key` 在 Windows 盘符、WSL UNC（`\\wsl.localhost\` 与 `\\wsl$\` 大小写分流）、macOS NFD/NFC 统一及非法 `ss2.` 游标拒绝。
- **Node 真实二进制回归（`src/main/native-chat/transcript-decoding/rust-domain4-3-closure.test.ts`）**：调用真实 release `tavro-rust` 二进制端到端验证全部 8 个 provider（含 `prepareAntigravityImport`）损坏输入恢复、Journal 断电恢复、Windows/WSL/macOS FTS5 检索与移动端/远程分页游标契约及缺失二进制显式报错。

## 4. 验证结果（6 道门禁全过）

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 通过（0 告警） |
| Rust 工作区测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 通过（含 `domain4_3_corrupt_recovery` 4/4） |
| Release 构建与能力校验 | `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities` | 通过（`darwin-arm64` release） |
| Node TypeScript 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 通过（0 报错） |
| 格式化与 Lint | `oxfmt --write` + `oxlint`（`rust-domain4-3-closure.test.ts`） | 通过（0 警告 0 报错） |
| 域 4 全量真实二进制 Vitest | `vitest run --config config/vitest.config.ts --maxWorkers=2`（11 文件） | 通过（11/11 文件，45/45 用例，9.93s） |
