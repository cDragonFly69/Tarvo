# 4.2c 剩余项（索引写入压缩与 Journal 持久层）Rust 迁移报告

日期：2026-12-13
范围：RUST-03 域 4 第 `4.2c.2`、`4.2c.3`、`4.2c.4` 项（`ai-vault-search` 索引写入/压缩/保留清理，以及 `agent-session-journal` 读取/context-epoch 校验与写入/保留策略）
结论：当前版本可用，`tavro-rust` 新增 `session-search-index` 与 `session-journal` 两个常驻 NDJSON 子命令及对应 TypeScript 宿主桥接客户端，Rust 全工作区测试、Release 二进制构建与 Node 端真实二进制等价性测试全部通过。

## 1. 一句话结论

`ai-vault-search` 的 SQLite FTS5 索引写入、游标围栏、分段压缩、孤儿消息回收与保留期清理（`4.2c.2`），以及 `agent-session-journal` 的持久化读取、context-epoch 校验、原子纪元替换与过期操作/退休纪元清理（`4.2c.3`、`4.2c.4`）均已迁入 `tavro-history` 并在 `tavro-cli` 注册为有界 NDJSON 子命令。经真实 release 二进制与原 TypeScript 实现双向对照，SQLite 表结构、`content_hash` 链、`identifiers` 影子词项、`context-v1:` 纪元哈希、游标恢复决策和只读版本护栏均保持等价。

## 2. 做完了什么

**完成 4.2c.2（`ai-vault-search` 索引写入、压缩与保留清理）。** 在 `native/tavro-rust/crates/tavro-history/src/` 新增 `search_index_schema.rs`、`search_index_text.rs`、`search_index_writer.rs`、`search_index_compaction.rs` 与 `search_index_protocol.rs` 五个模块，并在 `tavro-cli` 注册 `session-search-index` 子命令与 `search.session-index-writer`、`search.session-index-compaction` 能力声明。该实现完整保留版本 8 索引 schema、`messages_fts` 与 `messages_vocab` 虚表、`index_generation` / `index_maintenance_generation` / `search_tool_purge_floor` 触发器、`fold_content_hash` 前 8 条消息链式 SHA-256、`identifier_shadow_text` 驼峰与路径分词、8000 UTF-16 码元词边界分块、`BEGIN IMMEDIATE` 写入围栏、`fts_compaction_started_at_deleted` 断点续压以及 256 行分页的保留期清理和孤儿回收。

**完成 4.2c.3 与 4.2c.4（`agent-session-journal` 持久层与 context-epoch 校验/保留）。** 在 `native/tavro-rust/crates/tavro-history/src/` 新增 `journal_types.rs`、`journal_epoch.rs`、`journal_store.rs` 与 `journal_protocol.rs` 四个模块，并在 `tavro-cli` 注册 `session-journal` 子命令与 `history.session-journal-read`、`history.session-journal-write` 能力声明。读取与校验侧实现了 `journal_context_epoch`（`context-v1:<sha256>`）、`resolve_journal_resume`、`find_sequence_gap`、128 行分页的 `verify_journal_epoch`（检测 `unparseable-row`、`misnumbered-row`、`sequence-gap`、`no-epoch-row` 与高版本优先的 `newer` 标记）以及 `read_journal_context_since`。写入与保留侧实现了打开前 `user_version` 探测（`> 4` 严格只读不改写 WAL/DDL、`1–2` 拒绝未发布 schema）、写入前回读校验（`journal_row_rejected`）、原子纪元替换（`replace_epoch_atomic`）、过期操作清理（保留未知 schema 行）、15 张域表退休纪元分页裁剪、`incremental_vacuum(1)` 与 `chat.deleted:` 墓碑读写。

**完成 TypeScript 宿主桥接与真实二进制 E2E 对照测试。** 在 `src/main/ai-vault-search/storage/` 新增 `rust-ndjson-stdio-process.ts`、`rust-session-search-index-types.ts`、`rust-session-search-index.ts` 与 `rust-session-search-index.test.ts`；在 `src/main/native-chat/agent-session-journal/` 新增 `rust-session-journal-types.ts`、`rust-session-journal.ts` 与 `rust-session-journal.test.ts`。所有宿主客户端均通过 `@tavro/process-host` 启动常驻 `tavro-rust` 子进程并执行严格错误传播，不包含静默降级回退。

## 3. 没做完什么

**尚未替换上层生产 worker 与复杂领域投影循环。** `src/main/ai-vault-search/worker/session-search-worker-entry.ts` 的多线程消息调度与 `src/main/native-chat/agent-session-journal/journal-sql-worker-entry.ts` 中数百个领域投影/状态机分支仍保留在 TypeScript，待合入主线并完成端到端性能与并发压力验证后逐步切换生产调用入口。

**未修改 `docs/milestones/RUST-03.md` 及其他并发域。** 遵循本轮严格隔离边界，未触碰 `docs/milestones/RUST-03.md`、4.2b 其他 provider 历史模块、域 5（`tavro-workspace`）和域 6（`tavro-runtime`），也未推送或合并分支。

## 4. 证据

### Rust 静态检查、测试与 Release 构建

Rust 全工作区 `cargo clippy --workspace --all-targets -- -D warnings` 以 0 警告通过；`cargo test --workspace` 全量通过（含 `tavro-history` 新增的 `tests/session_search_index.rs` 3 项与 `tests/session_journal.rs` 3 项集成测试）。macOS arm64 release 构建生成 `native/tavro-rust/target/release/tavro-rust`，SHA-256 为 `c51b64030e60d65005d041e2a21cad56ca4add1403da6d4985c068a43cc2035b`，`tavro-rust capabilities` 报告全部 39 项能力。

### TypeScript 类型、规范与真实二进制等价性测试

新增的 7 个 TypeScript 文件通过 `oxfmt --check` 与 `oxlint`（172 条规则，0 警告 0 错误）；`pnpm tc:node` 全量通过。Vitest 运行 5 个测试文件共 12 项用例全部通过（耗时 8.42 秒），覆盖 Rust 索引写入结果被 `4.2c.1` `RustSessionSearchClient` 与原 TS `SessionSearchEngine` 交叉检索、`content_hash`/`cwd_key`/`identifiers` SQLite 逐列比对、追加偏移校验与删除围栏、FTS5 压缩与保留期清理，以及 journal 的 `context-v1:` 哈希、游标恢复、行回读校验、原子纪元替换、过期操作清理、删除墓碑和 `user_version > 4` 只读保护。

## 5. 怎么自己复核

在仓库根目录执行以下命令可完整复现 Rust 静态检查、测试、release 构建与 Node 侧类型及真实二进制 E2E 验证。

```sh
export PATH="$HOME/.cargo/bin:$PATH"
(cd native/tavro-rust && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build --release && shasum -a 256 target/release/tavro-rust)
npx pnpm@12.18.0 tc:node
npx pnpm@12.18.0 test \
  src/main/ai-vault-search/storage/rust-session-search-index.test.ts \
  src/main/native-chat/agent-session-journal/rust-session-journal.test.ts \
  src/main/ai-vault-search/query/rust-session-search.test.ts \
  src/main/ai-vault-search/storage/session-search-index-compaction.test.ts \
  src/main/ai-vault-search/storage/session-search-retention-delete.test.ts \
  --maxWorkers=2
```

## 6. 参考

- 阶段清单：`docs/milestones/RUST-03.md` 第四项 `4.2c`（本分支未修改）
- 前序批次报告：`docs/reports/2026-12-12-rust-journal-search-42c.md`
- 索引写入与压缩源码：`native/tavro-rust/crates/tavro-history/src/search_index_writer.rs`、`native/tavro-rust/crates/tavro-history/src/search_index_compaction.rs`、`src/main/ai-vault-search/storage/rust-session-search-index.ts`
- Journal 持久层与纪元源码：`native/tavro-rust/crates/tavro-history/src/journal_epoch.rs`、`native/tavro-rust/crates/tavro-history/src/journal_store.rs`、`src/main/native-chat/agent-session-journal/rust-session-journal.ts`
