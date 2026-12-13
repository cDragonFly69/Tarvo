# 4.2c 会话搜索与日志持久化 Rust 迁移首批报告

日期：2026-12-12
范围：RUST-03 域 4 第 `4.2c` 项首批（`ai-vault-search` FTS5 查询、规划、纠错、排序、摘要与游标内核）
结论：当前版本可用，生产会话搜索读取链路已切入 Rust 子进程并与原 TypeScript 引擎输出一致，剩余索引写入与日志持久层待后续批次推进。

## 1. 一句话结论

会话全文搜索的查询规划、词形纠错、多级排序、片段高亮和游标分页已经迁入原生 Rust 运行时并投入生产读取链路。经过真实 SQLite 数据库端到端对比，所有检索范围、纠错路由和分页状态都与原实现保持一致。本批未迁移索引写入器和会话日志持久层，因为它们涉及独立的多连接事务和上下文纪元修订逻辑，已按拆分边界留待下一批推进。

## 2. 做完了什么

**完成 4.2c 域的边界拆分。** 将 `4.2c` 拆分为四个可独立验证的阶段：`4.2c.1` 为 `ai-vault-search` FTS5 全文查询与分页内核，`4.2c.2` 为 `ai-vault-search` 索引写入、压缩与保留期清理，`4.2c.3` 为 `agent-session-journal` 只读查询、索引与 `context-epochs` 修订校验，`4.2c.4` 为 `agent-session-journal` 写入变更与事务留存。本次交付完整落地 `4.2c.1`。

**实现 Rust 全文检索与排序内核。** 在 `tavro-history` 中新增 `search_types.rs`、`search_planner.rs`、`search_filter.rs`、`search_cursor.rs`、`search_typo.rs`、`search_retrieval.rs`、`search_ranking.rs`、`search_snippet.rs`、`search_engine.rs` 和 `search_protocol.rs` 共十个模块，并在 `tavro-cli` 注册 `session-search` 子命令。该内核直接以只读模式查询既有 `session-search` SQLite 数据库（`PRAGMA query_only = ON`），保留原 `sessions`、`files`、`messages`、`messages_fts` 与 `messages_vocab` 表结构及 `index_generation`、`index_incarnation`、`index_maintenance_generation` 状态语义。

**完成宿主接线并移除旧读取回退。** 新增 `src/main/ai-vault-search/query/rust-session-search.ts`，通过 `@tavro/process-host` 启动常驻 `tavro-rust session-search` 进程并管理有界 JSON 行通信、背压与取消回收。`src/main/ai-vault-search/worker/session-search-readers.ts` 已直接改为调度两路 Rust 读取槽位，同时移除 `src/main/ai-vault-search/worker/session-search-worker-entry.ts` 中的旧版读取与查询分支，不留静默回退。

## 3. 没做完什么

**未迁移 ai-vault-search 索引写入与压缩（4.2c.2）。** 索引写入、文件游标推进、前缀哈希校验和工具消息清理仍由 TypeScript 侧 `SessionSearchStore` 与 `session-search-worker-entry.ts` 承担，因为写入链路与多路径扫描器状态机耦合较深，本批优先交付只读查询内核以确保零数据损坏风险。下一步可将 `SessionSearchFileRecords` 与 `SessionSearchIndexCompaction` 迁入 `tavro-history`。

**未迁移 agent-session-journal 持久层与上下文纪元修订（4.2c.3 与 4.2c.4）。** `src/main/native-chat/agent-session-journal/` 下的 SQLite 读事务池、`journal-index-storage.ts` 和 `context-epochs/` 尚未迁入 Rust，因为本批聚焦于可独立端到端验证的搜索查询内核。后续可按先只读校验、再写入变更的顺序分两批迁入 `tavro-history` 的 `journal_*` 模块。

**未对 RUST-03 里程碑清单勾选。** 遵循四路并发冲突避让约束，本批未修改 `docs/milestones/RUST-03.md`，也未推送或合并至 `tavro-main`。待协调合并后由主线统一更新里程碑状态。

## 4. 证据

### 测试

Rust 全工作区测试全部通过，包含 `tavro-history` 新增的 2 项 `session_search` 集成测试（覆盖短语/AND/OR 检索、`conversation` 与 `all` 作用域隔离、`fts5vocab` 拼写纠错、`content_hash` 分叉折叠、`repo:` 操作符、`ss2.` 游标分页与 JSON 行协议）。Node 端真实子进程一致性测试 `src/main/ai-vault-search/query/rust-session-search.test.ts` 与既有保留期清理测试 `src/main/ai-vault-search/storage/session-search-retention-delete.test.ts` 全部通过，6 项用例耗时 626 毫秒，证明 Rust 二进制在真实 SQLite FTS5 数据库上与原 TypeScript `SessionSearchEngine` 输出完全一致。

```sh
export PATH="$HOME/.cargo/bin:$PATH"
cd native/tavro-rust && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
npx pnpm@12.18.0 tc:node
npx pnpm@12.18.0 test src/main/ai-vault-search/query/rust-session-search.test.ts src/main/ai-vault-search/storage/session-search-retention-delete.test.ts --maxWorkers=2
```

### 构建

`cargo build --release` 在 macOS arm64 环境下编译通过，生成的 `native/tavro-rust/target/release/tavro-rust` 二进制 SHA-256 为 `623155dd7bd9d7c8ce8652c4c86b480833a18c9d4e4d4415302565d228149698`。`oxfmt --check` 与 `oxlint` 对全部新增和修改的 TypeScript 文件检查均以 0 警告 0 错误通过。

## 5. 怎么自己复核

在仓库根目录执行以下命令即可复现 Rust 编译、静态检查、Node 类型检查与真实二进制一致性验证。

```sh
export PATH="$HOME/.cargo/bin:$PATH"
(cd native/tavro-rust && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cargo build --release)
npx pnpm@12.18.0 tc:node
npx pnpm@12.18.0 test src/main/ai-vault-search/query/rust-session-search.test.ts src/main/ai-vault-search/storage/session-search-retention-delete.test.ts --maxWorkers=2
```

## 6. 参考

- 阶段清单：`docs/milestones/RUST-03.md` 第四项 `4.2c`
- 呈现规范：`docs/reporting.md`
- 核心源码：`native/tavro-rust/crates/tavro-history/src/search_engine.rs`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/ai-vault-search/query/rust-session-search.ts`、`src/main/ai-vault-search/worker/session-search-readers.ts`

---

已提交至 `cDragonFly69/rust-42c-journal-search` 分支，未推送或合并至 `tavro-main`，未修改 `docs/milestones/RUST-03.md` 及其他并发域文件。
