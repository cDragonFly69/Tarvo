# 第二波性能优化 P1：多会话恢复异步常驻通道与增量游标

日期：2026-12-15  
分支：`cDragonFly69/rust-perf2-p1-async-session-recovery`（基于 `cDragonFly69/rust-all-fixes-and-perf-integration` 切出，本地提交，未推送）  
范围：多会话恢复的会话读取链路、常驻 Rust NDJSON 投影客户端与增量游标协议、真实二进制回归测试、基准脚本与本报告。

## 1. 一句话结论

现在可用。多会话恢复时主进程不再在事件循环里同步分页拉起短命 `tavro-rust` 进程，而是异步复用常驻 NDJSON 进程：首次全量完成后保存服务端游标，后续重连、刷新只拉取增量变更并在内存中合并删除、更新与新增，遇到游标失效、版本回绕或库文件重建时自动回退到一次完整异步常驻刷新。2,000 条会话的组件对照中，同步短进程分页每次刷新启动 4 个进程，优化后首次全量只启动 1 个常驻进程、后续增量刷新额外启动 0 个进程，增量刷新中位耗时 10.27 ms，首次全量中位耗时 33.15 ms。上述数字只代表会话读取链路耗时，不代表整包启动、渲染或整体产品提速。

## 2. 做完了什么

**多会话恢复不再同步拉起短命进程。** 主进程的会话命名投影读取改为先取常驻缓存快照，状态流订阅时触发异步刷新并在完成后向订阅者重新广播命名快照，主进程事件循环不再执行同步分页读取。常驻进程在宿主关闭时释放，缺失二进制或数据库在构造时常量校验并显式抛出 `AgentSessionDomainRustUnavailableError`，不静默降级。这一部分落在 `src/main/runtime/agent-session/installation/runtime-structured-agent-host.ts`、`src/main/native-chat/agent-session-wire/observations/structured-agent-session-status-feed.ts` 和 `src/main/rust-runtime/agent-session-domain-resident-projection.ts`。

**首次全量之后只走增量游标。** 常驻客户端首次全量通过异步 `list` 分页读取并按行顺序保留结果，Rust 侧在同一进程中累计基线行位置并返回服务端计算的增量游标，客户端保存该游标用于后续刷新。后续重连或刷新调用 `changes` 游标接口，在内存中合并更新行、应用 `removedSessionIds` 删除；游标失效、更新位置回绕、常驻进程重启后基线丢失或数据库文件被原子替换时，客户端安全回退到一次完整异步常驻刷新并更新游标，保证结果与当前数据库投影一致。Rust 的 `agent-session-list` 协议新增可选的 `withRemoved` 请求字段及 `removedSessionIds`、`resyncRequired`、`changesCursor` 响应字段，原有请求与响应保持原样；5 秒请求超时、2 秒关闭 SIGKILL 兜底和崩溃自动重建机制继续由共享 NDJSON 传输承担。这一部分落在 `native/tavro-rust/crates/tavro-history/src/session_list.rs`、`src/main/rust-runtime/rust-agent-session-domain-client.ts` 和 `src/main/rust-runtime/agent-session-domain-resident-projection.ts`。

**多 Agent 重连与边界有真实二进制回归。** 新增测试使用真实 release `tavro-rust` 进程，覆盖 Claude 与 Codex 混合的 24 条会话首次恢复、4 个并发重连接口同时刷新、重连期间 8 条新增、2 条更新与状态变更、2 条删除、多页增量合并、游标损坏回退、版本回绕重同步、数据库文件原子替换重建以及缺失二进制显式报错，最终逐条与 TS 参考投影比对一致。已有会话域投影与 NDJSON 传输回归保持通过。测试位于 `src/main/rust-runtime/agent-session-domain-resident-projection.test.ts`。

**基准与范围保持隔离。** 新增基准脚本在同一 2,000 会话真实形状数据库上分别测量同步短进程分页与异步常驻全量、增量刷新及多会话并发重连，并用包装二进制日志核对实际进程创建次数。本轮未修改 `foldToolMessages`、启动三段打点、插件市场抓取并发逻辑、侧边栏 UI 与 `/Applications/Tavro.app`，未推送。

## 3. 没做完什么

**整包端到端耗时测量未在本次范围内。** 本轮严格限定在会话读取链路，没有重新打包桌面应用或测量冷启动首屏整体耗时；因此本报告的性能数字只能说明会话读取链路的进程创建与耗时变化，不能外推到整包提速。

**没有推送分支。** 按任务要求完成本地提交，分支 `cDragonFly69/rust-perf2-p1-async-session-recovery` 保持在本地，需要用户确认后再推送。

## 4. 证据

### 性能对照

基准在 macOS arm64、Node `v26.12.1`、主机 `loadavg` 约 50.8–67.2 的条件下运行，使用最终 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `5b58342bf6c5337a3d894843437ef77fbe4187c6b8b0f17485abd64f01055fb9`），2000 条真实形状会话。原始样本与包装二进制日志计数位于 [benchmark.json](assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json)。

| 场景（2000 条会话，每页 500 条）             | 样本数 | 耗时中位 / p95  | 进程创建                       | 结果行数 |
| --------------------------------------------- | -----: | --------------: | ------------------------------ | -------: |
| 优化前：同步短命进程分页全量                  |     12 | 45.56 / 49.74 ms | 每次刷新 4 个短命进程          |     2000 |
| 优化后：异步常驻首次全量（冷启动，含常驻创建） |     10 | 33.15 / 47.44 ms | 每次首次加载 1 个常驻进程      |     2000 |
| 优化后：常驻增量刷新（每次 3 条更新）          |     15 | 10.27 / 14.50 ms | 增量阶段额外 0 个进程，总计 1 个常驻 |     2000 |
| 优化后：常驻增量刷新（无变更）                 |     20 | 10.31 / 17.40 ms | 增量阶段额外 0 个进程，总计 1 个常驻 |     2000 |
| 优化后：多会话并发重连（每次 8 个并发刷新）    |     10 | 84.57 / 91.29 ms | 8 次并发刷新合计额外 0 个进程  |     2000 |

包装二进制日志独立核对结果：优化前一次全量刷新实际创建 4 个进程；优化后首次常驻加载创建 1 个常驻进程，随后增量刷新额外创建 0 个进程（`residentInitialSpawns = 1`，`residentExtraIncrementalSpawns = 0`）。以上耗时只覆盖会话读取链路，不代表整包启动或渲染提速。

### 测试

使用真实 release 二进制运行的 4 个 Vitest 文件共 16 项全部通过（4.51 s）：新增常驻投影测试 2 项，既有会话列表投影测试 8 项，NDJSON 超时/崩溃/关闭与缺失二进制测试 4 项，会话日志客户端测试 2 项。另运行 1 项状态流 RPC 冒烟测试通过（52.41 s）。

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/main/rust-runtime/agent-session-domain-resident-projection.test.ts \
  src/main/runtime/agent-session/records/agent-session-domain-list-rust.test.ts \
  src/main/ai-vault-search/storage/rust-ndjson-stdio-process.test.ts \
  src/main/native-chat/agent-session-journal/rust-session-journal.test.ts
```

### 构建与静态门禁

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：47 个测试目标共 421 项通过、0 失败；其中 `session_list` 9 项全部通过，包含新增的列表游标与删除跟踪测试。
- `node config/scripts/native-build/build-rust-runtime.mjs`：通过，release 二进制 SHA-256 为 `5b58342bf6c5337a3d894843437ef77fbe4187c6b8b0f17485abd64f01055fb9`；`capabilities` 输出 109 项且去重后仍为 109 项，包含 `session.domain-list`。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- 14 个修改与新增 TS 文件经 `oxfmt --check` 与 `oxlint`：全部通过，0 警告 0 报错，满足 300 行源码限制。

## 5. 需要你决定的问题

本轮没有需要用户决定的分叉；改动仅涉及会话读取链路与对应测试、基准和报告。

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

基准命令会重写 `docs/reports/assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json`，其中包含原始逐次样本与包装二进制进程创建日志。

## 7. 参考

- 需求与约束：`docs/bug-checklist.md` 的 `BUG-001`（有界容量）与 `BUG-021`（缺失二进制 fail-closed）。
- 相关前序报告：[rust perf main cold start](2026-12-15-rust-perf-main-cold-start.md)。
- 实现文件：`native/tavro-rust/crates/tavro-history/src/session_list.rs`、`src/main/rust-runtime/rust-agent-session-domain-client.ts`、`src/main/rust-runtime/agent-session-domain-projection-cursor.ts`、`src/main/rust-runtime/agent-session-domain-resident-projection.ts`、`src/main/runtime/agent-session/installation/runtime-structured-agent-host.ts`、`src/main/native-chat/agent-session-wire/observations/structured-agent-session-status-feed.ts`。
- 测试与基准：`src/main/rust-runtime/agent-session-domain-resident-projection.test.ts`、`config/scripts/performance/rust-runtime/perf2-p1-async-session-recovery-benchmark.ts`、`config/scripts/performance/rust-runtime/perf2-p1-async-session-recovery-child.ts`。
- 呈现规范：`docs/reporting.md`。

---

本轮改动已完成本地提交，留在分支 `cDragonFly69/rust-perf2-p1-async-session-recovery`，未推送；基准证据位于 `docs/reports/assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json`。报告中的数字仅代表会话读取链路，不代表整包提速。
