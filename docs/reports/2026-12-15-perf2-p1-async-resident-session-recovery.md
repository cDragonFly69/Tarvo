# 第二波性能优化 P1：多会话恢复异步常驻通道与增量游标

日期：2026-12-15  
分支：`cDragonFly69/rust-perf2-p1-async-session-recovery`（基于 `cDragonFly69/rust-all-fixes-and-perf-integration` 切出，本地提交，未推送）  
范围：多会话恢复的会话读取链路、常驻 Rust NDJSON 投影客户端与增量游标协议、只读快照事务、真实二进制回归测试、冷/热分离基准脚本与本报告。

## 1. 一句话结论

现在可用，审查提出的 3 项 P1 与 2 项 P2 已全部修复。多会话恢复时主进程不再同步分页拉起短命 `tavro-rust` 进程，而是异步复用常驻 NDJSON 进程：首次全量完成后保存服务端游标，后续重连、刷新只拉取增量变更并在临时副本上合并新增、更新、删除，完成后原子替换内存状态，遇到游标失效、版本回绕或库文件重建时自动回退到一次完整异步常驻刷新。运行期瞬时故障不再毒化订阅，常驻进程崩溃后可由订阅触发的刷新自动重建并清除故障状态；Rust 每次请求在单次只读事务快照内完成分页查询与行状态核对。2,000 条会话的无预热冷启动与预热后对照、单路与 6/8 路并发订阅对照均显示优化后进程创建与耗时显著下降，但这些数字只代表会话读取链路，不代表整包启动、渲染或整体产品提速。

## 2. 做完了什么

**多会话恢复不再同步拉起短命进程，运行期故障可恢复。** 主进程的会话命名投影读取改为常驻缓存快照，订阅时触发异步刷新并在完成后广播命名快照；缺失二进制或数据库仍在构造期同步抛出 `AgentSessionDomainRustUnavailableError` 保持 fail-closed，但运行期崩溃/超时只记录瞬时故障并保留上一份完整快照，不再让后续 `subscribe` 永久失败；底层常驻进程重建并刷新成功后清除瞬时故障。状态流、宿主装配与常驻投影分别位于 `src/main/native-chat/agent-session-wire/observations/structured-agent-session-status-feed.ts`、`src/main/runtime/agent-session/installation/structured-agent-session-host-assembly.ts` 与 `src/main/rust-runtime/agent-session-domain-resident-projection.ts`。

**首次全量之后只走增量游标，且单次请求只读快照一致。** 首次全量通过异步 `list` 分页读取并按行顺序保留结果，Rust 侧累计基线行位置并返回服务端计算的增量游标；后续重连或刷新调用 `changes` 游标接口合并新增、更新与删除，遇到游标失效、更新位置回绕、常驻进程重启或数据库文件被原子替换时回退到一次完整异步常驻刷新。Rust `handle_request` 入口通过 `unchecked_transaction` 开启单次只读事务，让 `load_tab_context`、分页查询与 `current_session_row_state` 共享同一 SQLite 快照，避免并发提交造成静默漏项。该部分位于 `native/tavro-rust/crates/tavro-history/src/session_list.rs`、`src/main/rust-runtime/rust-agent-session-domain-client.ts`、`src/main/rust-runtime/agent-session-domain-projection-cursor.ts` 与 `src/main/rust-runtime/agent-session-domain-resident-projection.ts`。

**并发刷新合并与增量多页原子提交。** 并发 `refresh` 改为单飞加至多 1 个尾随刷新，6/8 路同时重连合并为一次在途刷新加一次尾随刷新，不再串行执行 6/8 次往返；全量与增量多页都在临时 `Map` 上累计变更，全部页成功后才一次性替换 `rowsById`、`cursor` 与 `rowsSnapshot`，中途异常保持上一份完整状态并记录瞬时故障，等待下一轮刷新恢复。相关类型与实现位于 `src/main/rust-runtime/agent-session-domain-resident-projection.ts` 和 `src/main/rust-runtime/agent-session-domain-resident-projection-types.ts`。

**多 Agent 重连、边界与故障回归齐全。** 新增测试使用真实 release `tavro-rust` 进程，覆盖 Claude 与 Codex 混合 24 条会话恢复、4 路并发重连与多页新增/更新/状态变更/删除、8 路并发刷新合并、第二页异常不污染内存状态、运行期崩溃后由订阅触发自动重建恢复、游标损坏回退、版本回绕重同步、数据库文件原子替换与缺失二进制同步报错。相关测试位于 `src/main/rust-runtime/agent-session-domain-resident-projection.test.ts` 与 `native/tavro-rust/crates/tavro-history/src/session_list.rs`。

**基准与报告严格拆分冷启动与预热后成绩。** 基准脚本将无预热冷启动（每样本独立子进程）与预热后成绩分栏输出，并补充单路、6 路与 8 路同时订阅的优化前基线对照；包装二进制日志独立核对每路实际进程创建次数。脚本位于 `config/scripts/performance/rust-runtime/perf2-p1-async-session-recovery-benchmark.ts`、`perf2-p1-async-session-recovery-child.ts` 与 `perf2-p1-async-session-recovery-benchmark-verify.ts`。

## 3. 没做完什么

**整包端到端耗时与 UI 行为未在本次范围内。** 本轮严格限定在会话读取链路，没有重新打包桌面应用或测量冷启动首屏整体耗时；因此本报告的性能数字只能说明会话读取链路的进程创建与耗时变化，不能外推到整包提速。

**没有推送分支。** 按任务要求完成本地提交，分支 `cDragonFly69/rust-perf2-p1-async-session-recovery` 保持在本地，需要用户确认后再推送。

## 4. 证据

### 冷启动与预热后基准对照

基准在 macOS arm64、Node `v26.12.1`、主机 `loadavg` 约 51.1–57.1 的条件下运行，使用最终 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `3645c0b56c6ec232173ae41918f356c8daa7d5290bf5410d199d43c5eb182b36`），2,000 条真实形状会话。冷启动每个样本使用独立 tsx 子进程且不执行任何预热，计时仅包住单次会话读取操作，不含子进程启动与模块导入；预热后样本在子进程内先执行 warmup 次预热，常驻增量与并发订阅样本在计时前已完成首次常驻加载。原始逐次样本见 [benchmark.json](assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json)；共享主机存在负载尖峰，冷启动基线的 p95 受个别样本影响，原始样本已完整保留。

冷启动成绩（每样本独立子进程、无预热，每项 20 个样本）：

| 场景 | 耗时中位 / p95 | 每次操作进程创建 | 结果行数 |
| ---- | -------------: | --------------- | -------: |
| 优化前：单路同步短命进程分页首次加载 | 50.85 / 70.37 ms | 4 个短命进程 | 2000 |
| 优化后：单路异步常驻首次加载 | 40.31 / 60.31 ms | 1 个常驻进程 | 2000 |
| 优化前：6 路同时订阅首次加载 | 291.60 / 984.85 ms | 24 个短命进程 | 2000 |
| 优化后：6 路同时订阅首次加载（单飞 + 1 尾随） | 47.17 / 53.11 ms | 1 个常驻进程 | 2000 |
| 优化前：8 路同时订阅首次加载 | 462.46 / 1132.30 ms | 32 个短命进程 | 2000 |
| 优化后：8 路同时订阅首次加载（单飞 + 1 尾随） | 58.87 / 85.97 ms | 1 个常驻进程 | 2000 |

预热后成绩（子进程内执行预热，常驻增量场景已建立常驻会话；单路基线与增量 20/30 个样本，并发场景 20 个样本）：

| 场景 | 耗时中位 / p95 | 进程创建 | 说明 |
| ---- | -------------: | -------- | ---- |
| 优化前：单路同步短命进程分页预热后刷新 | 48.30 / 95.67 ms | 每次刷新 4 个短命进程 | 基线仍每次重建短命进程 |
| 优化后：预热进程后重新加载新常驻会话 | 34.13 / 41.72 ms | 每次加载 1 个新常驻进程 | 仅预热 Node/模块，仍新建常驻进程，不冒充冷启动 |
| 优化后：常驻增量刷新（每次 3 条更新） | 10.37 / 11.25 ms | 额外 0 个进程，总计 1 个常驻进程 | 仅调用 `changes` 游标接口 |
| 优化后：常驻增量刷新（无变更） | 10.48 / 20.40 ms | 额外 0 个进程，总计 1 个常驻进程 | 仅调用 `changes` 游标接口 |
| 优化前：6 路同时订阅预热后刷新 | 282.08 / 387.48 ms | 每批 24 个短命进程 | 优化前每路各自同步分页 |
| 优化后：6 路同时订阅预热后刷新 | 27.43 / 51.04 ms | 额外 0 个进程，总计 1 个常驻进程 | 每批合并为 2 次常驻增量往返（1 在途 + 1 尾随） |
| 优化前：8 路同时订阅预热后刷新 | 506.52 / 786.22 ms | 每批 32 个短命进程 | 优化前每路各自同步分页 |
| 优化后：8 路同时订阅预热后刷新 | 26.93 / 86.00 ms | 额外 0 个进程，总计 1 个常驻进程 | 每批合并为 2 次常驻增量往返（1 在途 + 1 尾随） |

包装二进制日志独立核对结果：优化前单路、6 路、8 路订阅分别实际创建 4、24、32 个短命进程；优化后首次常驻加载创建 1 个常驻进程，随后单路增量刷新与 8 路并发订阅刷新额外创建进程数均为 0。以上耗时只覆盖会话读取链路，不代表整包启动或渲染提速。

### 测试

使用最终 release 二进制与真实进程运行的 4 个 Vitest 文件共 19 项全部通过（5.72 s）：新增常驻投影测试 5 项（多 Agent 并发重连、游标/重建/缺失二进制、并发刷新合并、第二页异常原子性、崩溃后订阅触发重建），既有会话列表投影测试 8 项，NDJSON 超时/崩溃/关闭与缺失二进制测试 4 项，会话日志客户端测试 2 项。

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/main/rust-runtime/agent-session-domain-resident-projection.test.ts \
  src/main/runtime/agent-session/records/agent-session-domain-list-rust.test.ts \
  src/main/ai-vault-search/storage/rust-ndjson-stdio-process.test.ts \
  src/main/native-chat/agent-session-journal/rust-session-journal.test.ts
```

### 构建与静态门禁

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：47 个测试目标共 422 项通过、0 失败；其中 `session_list` 10 项全部通过，包含新增的只读快照隔离测试。
- `node config/scripts/native-build/build-rust-runtime.mjs`：通过，release 二进制 SHA-256 为 `3645c0b56c6ec232173ae41918f356c8daa7d5290bf5410d199d43c5eb182b36`；`capabilities` 输出 109 项且去重后仍为 109 项，包含 1 项 `session.domain-list`，原有 108 项保留。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- 16 个修改与新增 TS 文件经 `oxfmt --check` 与 `oxlint`：全部通过，0 警告 0 报错，满足 300 行源码限制。

## 5. 需要你决定的问题

本轮没有需要用户决定的分叉；改动仅涉及会话读取链路加固、对应测试、基准和报告。

## 6. 怎么自己复核

前置条件：仓库根目录，已安装依赖并构建 release 二进制，`cargo` 在 `PATH`（或使用绝对路径 `~/.cargo/bin/cargo`）。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-perf2-p1-async-session-recovery
export PATH="$HOME/.cargo/bin:$PATH"

cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace
node config/scripts/native-build/build-rust-runtime.mjs

./node_modules/.bin/tsx --conditions=tavro-source \
  config/scripts/performance/rust-runtime/perf2-p1-async-session-recovery-benchmark.ts

./node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/main/rust-runtime/agent-session-domain-resident-projection.test.ts \
  src/main/runtime/agent-session/records/agent-session-domain-list-rust.test.ts \
  src/main/ai-vault-search/storage/rust-ndjson-stdio-process.test.ts \
  src/main/native-chat/agent-session-journal/rust-session-journal.test.ts

./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json
```

基准命令会重写 `docs/reports/assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json`，其中包含冷启动/预热后原始逐次样本、并发订阅对照与包装二进制进程创建计数。

## 7. 参考

- 需求与约束：`docs/bug-checklist.md` 的 `BUG-001`（有界容量）与 `BUG-021`（缺失二进制 fail-closed）。
- 相关前序报告：[rust perf main cold start](2026-12-15-rust-perf-main-cold-start.md)。
- 实现文件：`native/tavro-rust/crates/tavro-history/src/session_list.rs`、`src/main/rust-runtime/rust-agent-session-domain-client.ts`、`src/main/rust-runtime/agent-session-domain-projection-cursor.ts`、`src/main/rust-runtime/agent-session-domain-resident-projection.ts`、`src/main/rust-runtime/agent-session-domain-resident-projection-types.ts`、`src/main/runtime/agent-session/installation/runtime-structured-agent-host.ts`、`src/main/native-chat/agent-session-wire/observations/structured-agent-session-status-feed.ts`。
- 测试与基准：`src/main/rust-runtime/agent-session-domain-resident-projection.test.ts`、`config/scripts/performance/rust-runtime/perf2-p1-async-session-recovery-benchmark.ts`、`perf2-p1-async-session-recovery-child.ts`、`perf2-p1-async-session-recovery-benchmark-verify.ts`。
- 呈现规范：`docs/reporting.md`。

---

本轮改动已完成本地提交，留在分支 `cDragonFly69/rust-perf2-p1-async-session-recovery`，未推送；基准证据位于 `docs/reports/assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json`。报告中的数字仅代表会话读取链路，不代表整包提速。
