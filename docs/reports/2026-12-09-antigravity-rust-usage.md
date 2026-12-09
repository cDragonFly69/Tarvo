# RUST-03 Antigravity 用量 SQLite / Protobuf / Journal 迁移

日期：2026-12-09。需求：RUST-REQ-012。范围：清单 2.5c，Antigravity 外部会话 SQLite/protobuf 解析、跨库去重合并、Tavro journal 轮次扫描及缺失字段与费用未知语义。

## 1. 一句话结论

Antigravity 外部会话 SQLite/protobuf 读取、跨库模型学习与并查集合并，以及 Tavro journal 轮次扫描已迁入同一有界 Rust 进程 `tavro-rust antigravity-usage`，旧 TypeScript 解析与合并模块已删除且不留静默 fallback。固定旧基线对照、真实子进程协议、损坏输入隔离与取消回收验证全部通过；未修改 Claude 2.5b.2，未推送代码，未覆盖日常安装包。

## 2. 做完了什么

**统一有界 Rust 进程与只读事务快照。** 在 `native/tavro-rust/crates/tavro-usage/` 新增 `antigravity_models.rs`、`antigravity_protobuf.rs`、`antigravity_sqlite.rs`、`antigravity_dedupe.rs`、`antigravity_journal.rs` 与 `antigravity_protocol.rs`，并在 `tavro-cli` 注册 `antigravity-usage` 子命令。SQLite 连接均以只读、无互斥锁、`busy_timeout(100ms)`、`PRAGMA query_only = ON` 和单次 `BEGIN`/`ROLLBACK` 读事务打开。宿主桥接复用 `rust-usage-process.ts` 的背压、8 MiB 帧上限、超时与 `AbortSignal` 取消回收，且在 `usage-scan-worker-spawn.ts` 显式透传 `TAVRO_RUST_RUNTIME_PATH` 供扫描 worker 线程解析运行时。

**完整保留跨库合并与缺失/费用未知语义。** 外部库保留 `gen_metadata`/`steps`/`trajectory_metadata_blob` 的 `idx` 排序、重试用量展开、`outputTokens = max(f3, f9 + f10)`、零总量跳过、模型名归一化、跨库模型 ID 学习及冲突置空、`antigravity:11/12/7` 传递并查集合并和 `reportedCostUsd: null`。Journal 扫描保留 `epoch/last_sequence` 增量跳过、`revision ASC` 覆盖、非 `turn` 作用域或非法计数时 token 全为 `null`、模型名 256 UTF-16 截断及 `costUsd: null`。价格表继续只保留在宿主 `antigravity-model-pricing.ts`，不把账号额度 API 混入用量日志链路。

**清理已替代的旧实现死代码。** 删除 `antigravity-database-reader.ts`、`antigravity-protobuf-usage.ts` 与 `antigravity-usage-dedupe.ts`，移除 `antigravity-model-ids.ts` 中仅由旧解析器使用的符号，`antigravity-usage-scanner.ts` 不再直接打开 Node SQLite 连接。单库损坏或截断 protobuf 在协议中返回 `ok: false` 并记入 `errors`，不拖垮同批其他有效数据库；Rust 运行时缺失或取消时直接报错，不静默回退 TS。

## 3. 没做完什么

**目录发现、持久缓存与其余 provider 仍在后续清单。** 外部目录遍历、stat 指纹、`usage-antigravity-cache-v1.json` 读写及定价/快照展示继续由宿主管理，属于 2.6 与后续域；Devin/动态插件（2.5d）、Claude 跨文件性能（2.5b.2）与整个 2.5/1.5 均保持未勾选。

**性能与平台覆盖存在明确边界。** 冷扫小规模外部库时，当前单进程需同时回传缓存候选数据与合并结果且包含子进程启动开销，因此两个外部合成场景中位耗时增加 10.3%–24.6%；含 4 KiB 无关 protobuf 载荷时 Node 父进程 RSS 下降 14.7%，1 万条 journal 轮次扫描中位耗时减少 5.2%、p95 减少 6.1%、父进程 RSS 下降 4.6%。基准仅测合成数据与 Node 父进程 RSS，未测 Rust 子进程 RSS，也未在 Windows/Linux 或真实桌面安装包上验收。

## 4. 验证与性能

迁移前先冻结 12 份旧生产源码至 [基线源码目录](assets/2026-12-09-antigravity-rust-usage/baseline-sources/)，并捕获固定基线夹具 [antigravity-usage.json](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/antigravity-usage.json)。Rust 全工作区测试（含新增 3 项 Antigravity 集成测试，共 47 项）、`cargo clippy --workspace --all-targets -- -D warnings` 及 macOS arm64 release 运行时构建（SHA-256 `363b370cbcbbb5072012db59882e3c81cc283f39e290db6dce1f477cadd1b4de`）全部通过。

Node 24 下 7 个测试文件、20 项专项通过，覆盖固定基线外部库/journal/快照完全一致、600+ 候选多帧缓存分片、损坏 protobuf 隔离、WAL 并发写入可见性、取消与缺失二进制拒绝、真实 worker 线程及共享进程生命周期。改动门禁 `pnpm check:changed --base=HEAD` 在修复测试内 2 处类型断言和 2 个 JSON 格式后全部通过（28/28）。

旧新基准使用同一最终源码与二进制，每场景交替运行 8 轮（共 48 个样本），全部完整输出哈希一致，原始样本见 [benchmark-final.json](assets/2026-12-09-antigravity-rust-usage/benchmark-final.json)。

| 场景                          | 旧中位耗时 | 新中位耗时 | 中位变化 |      旧 / 新 p95 | 父进程 RSS：旧 / 新 |
| ----------------------------- | ---------: | ---------: | -------: | ---------------: | ------------------: |
| 外部库 20 库 / 1 万步（冷扫） |    41.8 ms |    52.1 ms |   +24.6% |   42.2 / 54.5 ms |    92.4 / 100.3 MiB |
| 外部库 10 库 / 4 KiB 噪声载荷 |    34.1 ms |    37.6 ms |   +10.3% |   35.0 / 38.1 ms |     93.9 / 80.1 MiB |
| Journal 500 会话 / 1 万轮次   |   301.4 ms |   285.7 ms |    -5.2% | 325.8 / 306.1 ms |     75.3 / 71.9 MiB |

## 5. 用户怎么复核

从仓库根使用 Node 24、pnpm 12.18.0 与 Rust 1.100 工具链执行以下命令。

```sh
timeout 300 pnpm build:rust-runtime
timeout 120 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets --locked --offline -- -D warnings
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/main/antigravity-usage/antigravity-rust-usage.test.ts \
  src/main/antigravity-usage/antigravity-usage-reader.test.ts \
  src/main/antigravity-usage/journal-usage-event.test.ts \
  src/main/antigravity-usage/store.test.ts \
  src/main/usage/rollups/rust-usage-lifecycle.test.ts \
  src/main/usage/rollups/rust-usage-aggregation.test.ts \
  src/main/acp/timeline/acp-turn-usage.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 300 node config/scripts/performance/rust-runtime/antigravity-usage-benchmark.mjs --pairs 8 --output /tmp/tavro-antigravity-benchmark.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 300 pnpm check:changed --base=HEAD
```

## 6. 参考

需求见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)，清单见 [RUST-03](../milestones/RUST-03.md)。命令、退出码与指纹保存在 [verification.json](assets/2026-12-09-antigravity-rust-usage/verification.json)。主要实现位于 [antigravity_sqlite.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_sqlite.rs)、[antigravity_protobuf.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_protobuf.rs)、[antigravity_dedupe.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_dedupe.rs)、[antigravity_journal.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_journal.rs)、[antigravity_protocol.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_protocol.rs) 及 [rust-antigravity-usage.ts](../../src/main/antigravity-usage/rust-antigravity-usage.ts)。
