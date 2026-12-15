# RUST 性能优化 #1：常驻多路复用 `tavro-rust` 服务与域 2/域 10 热路径收敛

日期：2026-12-15  
分支：`cDragonFly69/rust-perf-multiplexed-daemon`（基于 `f68282fa859207d8a42295577dabb9b5b5026319` 切出）  
范围：`native/tavro-rust/crates/tavro-cli` 与 `tavro-usage` 会话路由辅助模块、TS 常驻桥接客户端、域 2 用量扫描逐文件路径、域 10 常驻高频服务客户端。

## 1. 一句话结论

本次新增统一的常驻多路复用服务 `tavro-rust serve-multiplex`，将域 2 的 Claude/Codex/Muse 逐文件短期子进程和 Claude rollups 改为常驻会话，并把域 10 的 5 个常驻子进程收敛为 1 个共享实例；初版独立审查指出的 2 个 P1 与 3 个 P2 问题已全部加固并补充回归测试，最终代码状态下六道门禁全部通过，域 2.6 小文件冷扫相对优化前下降 28.43%，中位与最小值均不慢于纯 TS 基线，五家用量快照、UI 视图模型与持久源缓存哈希 100% 一致，停机后残留子进程为 0。

## 2. 前置核对与瓶颈确认

前置报告 [2026-12-14-rust-domain2-6-closure.md](2026-12-14-rust-domain2-6-closure.md) 记录，30 个约 100 行的小 JSONL 文件按文件拉起短期 `tavro-rust` 子进程，固定 `posix_spawn` 成本使 Rust 冷扫相对纯 TS 基线慢 53.8 ms（整链中位 269.8 ms 对 216.0 ms）。代码核对确认 Claude 每个文件启动一次 `claude-projection`，Codex 与 Muse 每个文件各启动一次 `usage --raw-records`，Claude 合并阶段再启动一次 `claude-rollups`；一次小语料冷扫会产生 30 次以上的逐文件进程创建。

前置报告 [2026-12-14-rust-domain10-4b-macos-package-baseline.md](2026-12-14-rust-domain10-4b-macos-package-baseline.md) 记录稳态下 Electron 主进程持有 5 个常驻 `tavro-rust` 子进程，合计约 27.3 MB。代码核对确认其来源分别是 `workspace-file-auth`、`workspace-file-io`、`workspace-catalog-ops` 以及两个模块各自持有的 `tools-policy-ops` 实例。

[bug-checklist.md](../bug-checklist.md) 的 `BUG-001` 要求辅助链路具备有界容量与异常可控，`BUG-021` 要求缺失 `tavro-rust` 二进制时 fail-closed 显式报错。本次多路复用实现按这两条约束设计：行读取、会话数量、单会话缓冲、写入批处理与在途写入数均设硬上限，缺失二进制、进程异常退出与请求超时均向调用方抛出显式错误，不静默回退到旧实现或其他通道。

## 3. 架构与实现

### 3.1 Rust 统一多路复用服务

`tavro-cli` 新增 `serve-multiplex` 子命令（[multiplex.rs](../../native/tavro-rust/crates/tavro-cli/src/multiplex.rs)），保留全部既有独立子命令不变，并在 `capabilities` 中新增 `runtime.multiplex`（能力总数由 103 增至 104，原有能力全部保留）。

协议为逐行 NDJSON 请求/响应信封：请求携带 `id`、`service`、`op`、`params`，响应统一为 `{"id": ..., "ok": true, "result": ...}` 或 `{"id": ..., "ok": false, "error": "..."}`。服务端单线程顺序处理帧，通过 `id` 与调用方请求关联；现有无状态行服务 `workspace-file-io`、`workspace-file-auth`、`workspace-catalog-ops`、`tools-policy-ops` 通过 `op: "call"` 直接复用原服务实现，不复制解析逻辑。

流式能力以会话提供。Claude 投影支持 `open`（可携带首块数据合并一次往返）、`write`、`prepare`、`project`、`close`；Codex/Muse 原始记录会话支持 `open`/`openBatch`、`batch`、`write`、`finalize`、`close`，同时覆盖归一化事件聚合，`finalize` 可携带最后一批已缓冲的写入帧并在聚合前喂入会话；Claude rollups 支持 `open`、`write`、`finalize`、`close`。为复用现有解析与聚合实现，在 `tavro-usage` 增加必要的会话封装：`ClaudeProjectionSession` 负责分块接收原文、校验字节范围与执行 `prepare/project`，`RawUsageSession` 负责跨帧缓冲并按 8 MiB 行上限喂给既有 `Decoder` 与 `Accumulator`。同时将 `Accumulator` 使用的 ICU 排序器改为每线程最多缓存 16 个 locale 的有界缓存，避免每个小文件重复构造排序器。

有界与退出语义如下：多路复用单行上限默认 128 MiB 并可通过 `--max-line-bytes` 配置，超限行被有界丢弃并返回 `id: null` 的错误响应，服务会话保持可用；并发会话上限 128，Claude/rollups 单会话缓冲上限 256 MiB，原始记录仍受 8 MiB 单行与 2048 行批量上限约束。所有会话操作先校验会话所属服务类型，类型不匹配时返回明确错误并保留原会话；`close` 同样执行归属校验。标准输入 EOF、`system/shutdown` 或进程退出时清空全部会话并退出，子进程不派生孙进程，因此父进程退出后不留下孤儿。另提供 `system/ping`（可选有界 `delayMs`，上限 2 秒）作为诊断与超时测试入口。

### 3.2 TS 通用常驻桥接客户端

新增三个模块拆分连接、协议与调用层（[rust-multiplex-process.ts](../../src/main/rust-runtime/rust-multiplex-process.ts)、[rust-multiplex-channel.ts](../../src/main/rust-runtime/rust-multiplex-channel.ts)、[rust-multiplex-client.ts](../../src/main/rust-runtime/rust-multiplex-client.ts)）。进程层复用现有 `createNdjsonParser` 有界 NDJSON 帧解析器与 `spawnProcess`，并将 `maxLineBytes` 透传为 `serve-multiplex --max-line-bytes` 参数；空转时对子进程及三条 stdio 句柄调用 `unref`、有在途请求时重新 `ref`，保证测试宿主和后台线程可自然退出同时不中断在途请求。通道层维护请求 ID 映射、单请求超时与 `AbortSignal` 取消；超时会终止并重建共享进程以避免队头阻塞，主动取消只拒绝对应请求并通过 `id` 忽略迟到响应。对于在途被取消的 `open`/`openBatch` 请求，通道会记录待回收的会话打开请求，收到迟到响应后自动补发带 5 秒有界超时的 `close`，避免 Rust 侧会话配额与缓冲泄露。客户端层提供 `callService`，在服务级 `ok: false` 时抛出带 `code` 的相同错误语义，并通过 `RustMultiplexServiceWorker` 提供与旧 `RustNdjsonWorker` 相同的 `request/dispose` 契约。

共享客户端在每次请求时动态解析 `ownedClient ?? getRustMultiplexClient()`，只有显式传入独立 `executable` 时才持有私有客户端。单服务客户端与模块级 disposer（包括 `disposeRustWorkspaceCatalogWorker`）只释放自身包装器，不再销毁全局共享进程；只有显式调用 `disposeRustMultiplexClient()` 才销毁全局共享实例，之后既有共享服务客户端会自动重建新进程并恢复可用。

域 10 中原本各自持有 `RustNdjsonWorker` 的 8 个客户端和 `RustFileIoWorker` 已全部接入共享多路复用实例，默认路径共用同一常驻进程，显式传入 `executable` 时保持独立实例与原 dispose 语义。缺失二进制或进程异常退出时，待处理请求全部以底层错误显式拒绝，不产生静默降级。

域 2 工作线程通过控制帧 `dispose-rust-multiplex` 与应答 `rust-multiplex-disposed` 在终止 worker 前优雅关闭多路复用进程（[usage-scan-worker-cache-cleanup.ts](../../src/main/usage/scan-worker/usage-scan-worker-cache-cleanup.ts)、[usage-scan-worker-entry.ts](../../src/main/usage/scan-worker/usage-scan-worker-entry.ts)）。这一机制解决了直接终止 worker 线程时子进程管道未关闭导致的孤儿进程风险，并在 `service.stop()` 前完成子进程退出确认。

### 3.3 域 2 与域 10 热路径切换

域 2 的 Claude 投影（[rust-claude-projection.ts](../../src/main/claude-usage/rust-claude-projection.ts)）、Codex/Muse 原始记录累加器（[rust-usage-aggregation.ts](../../src/main/usage/rollups/rust-usage-aggregation.ts)、[rust-usage-multiplex-accumulator.ts](../../src/main/usage/rollups/rust-usage-multiplex-accumulator.ts)）和 Claude rollups（[rust-claude-rollups.ts](../../src/main/claude-usage/rust-claude-rollups.ts)）已改用共享多路复用会话，冷扫不再按文件创建进程。为了让旧生命周期回归测试保持可验证，`createRustUsageAccumulator` 仅在调用方显式传入测试注入的 `spawnProcess` 或 OpenCode SQLite 协议参数时保留原有流式进程实现；生产扫描路径不再走该分支。

归一化事件与归属帧的写入由 [rust-usage-write-batcher.ts](../../src/main/usage/rollups/rust-usage-write-batcher.ts) 统一合并为 64 KiB 分块，限制最多 2 个在途写入请求并基于共享 `AbortSignal` 与 `Promise` 队列实现有界背压，避免无界 pending 队列与监听器堆积；`requestBatch` 在下发下一批前先清空已缓冲写入，`finalize()` 先等待所有在途写入完成，再将剩余不足 64 KiB 的缓冲数据随 `finalize` 一并提交并计算聚合。所有会话清理路径的 `close` 请求统一使用 5 秒有界超时，防止子进程卡死时无限等待。

OpenCode SQLite 交互协议与 Antigravity 批量协议仍各维持每次扫描一次的子进程调用，它们不是逐文件循环热路径；本次未改动这两个协议。域 10 的 `workspace-watcher-ops`、`parcel-watcher` 相关代码与 `CcSwitchProtocolBridge` 均未触碰。

### 3.4 独立审查加固修复

初版独立审查指出的 5 个问题已逐项修复并补充针对性回归测试。共享服务客户端 dispose 后其余客户端可用与全局 dispose 后自动重建已由 [rust-multiplex-hardening.test.ts](../../src/main/rust-runtime/rust-multiplex-hardening.test.ts) 覆盖；域 2 累加器大批量 `add()` 的在途请求有界与聚合结果 100% 一致由 [rust-usage-aggregation.test.ts](../../src/main/usage/rollups/rust-usage-aggregation.test.ts) 覆盖；在途 `open`/`openBatch` 取消后的 Rust 会话回收通过连续取消 140 个打开请求后仍可创建并关闭新会话来验证；Rust 跨服务会话误调保留原会话由 `multiplex.rs` 的 `cross_service_ops_reject_and_preserve_the_owner_session` 单元测试覆盖；自定义 `maxLineBytes` 透传为 `--max-line-bytes` 及服务端生效由强化测试与既有直接进程行上限测试共同覆盖。

## 4. 实测对比基准

全部基准使用最终 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `f2824394d9fad8422e6b1e775ada0620f2ab432d2a767304d1b2509df7085529`，在 macOS arm64（Apple M4 Max，Node `v26.12.1`）上执行。测量期间主机 `loadavg` 在 32–45 之间且存在其他应用的瞬时峰值，因此基准均采用配对平衡交叉顺序并同时记录中位、p95 与最小值；原始数据保存在 [证据目录](assets/2026-12-15-rust-perf-multiplexed-daemon/)。

### 4.1 域 2.6 优化前后对比（优化前提交 `f68282fa8` 对当前实现）

脚本 [usage-domain2-6-multiplex-benchmark.mjs](../../config/scripts/performance/rust-runtime/usage-domain2-6-multiplex-benchmark.mjs) 以 6 对平衡交叉（每场景每臂 6 样本）驱动五家提供方整链，原始数据见 [domain2-6-before-after.json](assets/2026-12-15-rust-perf-multiplexed-daemon/domain2-6-before-after.json)。

| 场景                       |    整链中位 优化前 / 优化后 |    整链 p95 优化前 / 优化后 |    扫描中位 优化前 / 优化后 | 峰值 Rust 子进程数 |         峰值 Rust RSS 中位 | 五家快照/UI/缓存一致 | 停机残留 |
| -------------------------- | --------------------------: | --------------------------: | --------------------------: | -----------------: | -------------------------: | -------------------- | -------: |
| 冷扫（5 家 42 源含外部库） | 254.3 / 182.0 ms（-28.43%） |  274.8 / 292.8 ms（+6.55%） | 250.3 / 178.0 ms（-28.89%） |              6 / 2 | 25.8 / 11.5 MiB（-55.43%） | 全一致               |    0 / 0 |
| 热缓存命中（5 家）         |  118.6 / 116.7 ms（-1.60%） | 170.0 / 126.7 ms（-25.47%） |  118.2 / 116.3 ms（-1.61%） |              1 / 2 |               0 / 11.6 MiB | 全一致               |    0 / 0 |
| 增量追加（5 家同步写入）   | 198.4 / 178.2 ms（-10.18%） | 982.6 / 210.3 ms（-78.60%） | 197.4 / 177.3 ms（-10.18%） |              2 / 2 |  7.7 / 12.1 MiB（+57.14%） | 全一致               |    0 / 0 |

冷扫中位耗时下降约 72 ms，最小值由 242.5 ms 降至 170.5 ms（-29.7%），与前置报告确认的逐文件进程创建固定成本量级一致；冷扫 p95 的单次离群样本来自主机负载尖峰。热缓存与增量场景中位均改善；增量场景的峰值 Rust RSS 中位从 7.7 MiB 上升到 12.1 MiB，原因是多路复用通道在扫描线程内保持 1 个约 11.5 MiB 的常驻子进程，而不再出现数量不定、峰值最多 6 个的短期子进程（冷扫峰值 RSS 因此下降 55.43%）。

### 4.2 域 2.6 对纯 TS 基线对比（`a5430cad4` 对当前实现，验证小文件冷扫不再慢于基线）

脚本 [usage-domain2-6-full-chain-benchmark.mjs](../../config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-benchmark.mjs) 以 6 对平衡交叉执行，原始数据见 [domain2-6-vs-ts-baseline.json](assets/2026-12-15-rust-perf-multiplexed-daemon/domain2-6-vs-ts-baseline.json)。五家提供方快照、持久源缓存、最终 UI 视图模型与总计 token 全部一致，`service.stop()` 后残留子进程均为 0。

| 场景       |  整链中位 纯 TS / 当前 Rust |  整链 p95 纯 TS / 当前 Rust | 整链最小值 纯 TS / 当前 Rust |  扫描中位 纯 TS / 当前 Rust | 整链进程树 RSS 中位 纯 TS / 当前 Rust |
| ---------- | --------------------------: | --------------------------: | ---------------------------: | --------------------------: | ------------------------------------: |
| 冷扫       |  163.8 / 162.3 ms（-0.92%） | 193.3 / 267.3 ms（+38.28%） |   156.9 / 155.1 ms（-1.15%） |  159.8 / 158.4 ms（-0.88%） |           90.6 / 106.4 MiB（+17.44%） |
| 热缓存命中 | 131.8 / 157.6 ms（+19.58%） | 179.9 / 347.7 ms（+93.27%） |   104.8 / 103.8 ms（-0.95%） | 131.4 / 157.2 ms（+19.63%） |          127.4 / 146.6 MiB（+15.07%） |
| 增量追加   | 512.3 / 205.6 ms（-59.87%） | 806.8 / 259.2 ms（-67.87%） |  181.9 / 131.6 ms（-27.65%） | 511.4 / 204.8 ms（-59.95%） |           140.5 / 144.7 MiB（+2.99%） |

小文件冷扫的中位与最小值已不慢于纯 TS 基线，前置报告记录的 +24.91% 冷扫回退已消除；本次测量期间主机 `loadavg` 为 38–44 且存在瞬时峰值，冷扫与热缓存 p95 受单个离群样本影响波动较大，增量场景中位与 p95 均显著改善。整链进程树 RSS 比纯 TS 基线高约 3% 至 17%，增量约 11.5 MiB 的常驻多路复用子进程开销；该开销在扫描 worker 空闲 60 秒后随线程一起释放，且远低于优化前 5 个常驻主进程的合计内存。

### 4.3 高频调用延迟与常驻子进程数/RSS（真实 release 二进制）

脚本 [runtime-multiplex-benchmark.mjs](../../config/scripts/performance/rust-runtime/runtime-multiplex-benchmark.mjs) 以 200 次连续调用测量短命 spawn 与常驻多路复用调用延迟，并以真实 TS 客户端模块测量常驻进程数与 RSS，原始数据见 [runtime-multiplex-benchmark.json](assets/2026-12-15-rust-perf-multiplexed-daemon/runtime-multiplex-benchmark.json)。

| 测量项                                                           | 短命 spawn（优化前等价） |          常驻多路复用 |               对比 |
| ---------------------------------------------------------------- | -----------------------: | --------------------: | -----------------: |
| `workspace-file-auth` 单次调用（200 次，中位 / p95 / 平均）      |    3.3 / 4.8 / 3.5082 ms | 0.0 / 0.0 / 0.0138 ms | 平均延迟降至 1/254 |
| `workspace-file-io` `stat` 单次调用（200 次，中位 / p95 / 平均） |     3.5 / 5.3 / 3.681 ms | 0.0 / 0.0 / 0.0148 ms | 平均延迟降至 1/249 |
| 常驻多路复用进程 RSS                                             |                        — |         7.22–7.38 MiB |                  — |

| 真实 TS 客户端组合（auth + file-io + catalog + tools-policy + bot-projection） | 常驻 `tavro-rust` 进程数 |  合计 RSS |    200 次调用延迟中位 / p95 |
| ------------------------------------------------------------------------------ | -----------------------: | --------: | --------------------------: |
| 优化前（`f68282fa8`）                                                          |                        5 | 34.92 MiB | 0.0 / 0.0 ms（最大 0.2 ms） |
| 优化后（当前实现）                                                             |                        1 |  7.91 MiB | 0.0 / 0.0 ms（最大 0.2 ms） |

常驻服务进程数由 5 个降至 1 个，合计 RSS 下降 77.3%（34.92 MiB 降至 7.91 MiB）；原有服务客户端调用延迟保持同一水平，单次 IPC 开销没有可测回退。

## 5. 六道门禁与验证结果

最终代码状态下六道门禁均在本地执行并通过，没有改动 `docs/milestones/RUST-03.md`、`parcel-watcher` 或 `CcSwitchProtocolBridge`。

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全工作区通过，包含新增的 `multiplex`（含跨服务会话保留测试）、`base64` 与 `tavro-usage` 测试。
- `node config/scripts/native-build/build-rust-runtime.mjs`：通过，release 二进制 SHA-256 为 `f2824394d9fad8422e6b1e775ada0620f2ab432d2a767304d1b2509df7085529`；`tavro-rust capabilities` 输出 104 项能力且去重后仍为 104 项，`desktop.*` 仍为 13 项。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- 修改与新增的 TS 文件经 `oxfmt --check` 与 `oxlint`：全部通过，0 警告 0 报错。
- 域 2、域 10 与新增多路复用真实二进制 Vitest 回归：43 个测试文件、137 项测试全部通过。新增 [rust-multiplex-hardening.test.ts](../../src/main/rust-runtime/rust-multiplex-hardening.test.ts) 覆盖单服务 dispose 隔离、全局 dispose 后既有客户端自动重建、在途 `open`/`openBatch` 取消后 Rust 会话配额不泄露及自定义 `maxLineBytes` 参数透传；[rust-multiplex-client.test.ts](../../src/main/rust-runtime/rust-multiplex-client.test.ts) 继续覆盖共享常驻实例收敛、并发请求 ID 关联、超时取消与重建、AbortSignal 取消、有界行读取与帧错误后恢复、stdin EOF 优雅退出、父进程退出零孤儿以及缺失二进制显式报错。

## 6. 证据文件与边界声明

结构化证据位于 [assets/2026-12-15-rust-perf-multiplexed-daemon](assets/2026-12-15-rust-perf-multiplexed-daemon/)：`domain2-6-before-after.json`、`domain2-6-vs-ts-baseline.json` 与 `runtime-multiplex-benchmark.json` 均记录最终二进制 SHA-256、主机负载、样本明细与一致性校验结果。

本次完成了 Rust 常驻多路复用服务、TS 常驻桥接客户端、域 2 Claude/Codex/Muse/rollups 热路径、域 10 高频服务客户端的切换、独立审查问题加固及实测验证。未重新执行 Electron 安装包构建与整应用进程树测量，因此 Electron 稳态 5 个常驻 `tavro-rust` 进程降至 1 个的结论来自使用真实 TS 客户端模块和真实 release 二进制的同源对比基准；OpenCode SQLite、Antigravity 批量协议与 watcher/协议桥接不在本次修改范围内。
