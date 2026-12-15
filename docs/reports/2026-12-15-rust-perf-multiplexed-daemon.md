# RUST 性能优化 #1：常驻多路复用 `tavro-rust` 服务与域 2/域 10 热路径收敛

日期：2026-12-15  
分支：`cDragonFly69/rust-perf-multiplexed-daemon`（基于 `f68282fa859207d8a42295577dabb9b5b5026319` 切出）  
范围：`native/tavro-rust/crates/tavro-cli` 与 `tavro-usage` 会话路由辅助模块、TS 常驻桥接客户端、域 2 用量扫描逐文件路径、域 10 常驻高频服务客户端。

## 1. 一句话结论

本次新增统一的常驻多路复用服务 `tavro-rust serve-multiplex`，将域 2 的 Claude/Codex/Muse 逐文件短期子进程和 Claude rollups 改为常驻会话，并把域 10 的 5 个常驻子进程收敛为 1 个共享实例；最终代码状态下六道门禁全部通过，域 2.6 小文件冷扫相对优化前下降 27.49%，相对纯 TS 基线下降 6.70%，五家用量快照、UI 视图模型与持久源缓存哈希 100% 一致，停机后残留子进程为 0。

## 2. 前置核对与瓶颈确认

前置报告 [2026-12-14-rust-domain2-6-closure.md](2026-12-14-rust-domain2-6-closure.md) 记录，30 个约 100 行的小 JSONL 文件按文件拉起短期 `tavro-rust` 子进程，固定 `posix_spawn` 成本使 Rust 冷扫相对纯 TS 基线慢 53.8 ms（整链中位 269.8 ms 对 216.0 ms）。代码核对确认 Claude 每个文件启动一次 `claude-projection`，Codex 与 Muse 每个文件各启动一次 `usage --raw-records`，Claude 合并阶段再启动一次 `claude-rollups`；一次小语料冷扫会产生 30 次以上的逐文件进程创建。

前置报告 [2026-12-14-rust-domain10-4b-macos-package-baseline.md](2026-12-14-rust-domain10-4b-macos-package-baseline.md) 记录稳态下 Electron 主进程持有 5 个常驻 `tavro-rust` 子进程，合计约 27.3 MB。代码核对确认其来源分别是 `workspace-file-auth`、`workspace-file-io`、`workspace-catalog-ops` 以及两个模块各自持有的 `tools-policy-ops` 实例。

[bug-checklist.md](../bug-checklist.md) 的 `BUG-001` 要求辅助链路具备有界容量与异常可控，`BUG-021` 要求缺失 `tavro-rust` 二进制时 fail-closed 显式报错。本次多路复用实现按这两条约束设计：行读取、会话数量、单会话缓冲与批量行数均设硬上限，缺失二进制、进程异常退出与请求超时均向调用方抛出显式错误，不静默回退到旧实现或其他通道。

## 3. 架构与实现

### 3.1 Rust 统一多路复用服务

`tavro-cli` 新增 `serve-multiplex` 子命令（[multiplex.rs](../../native/tavro-rust/crates/tavro-cli/src/multiplex.rs)），保留全部既有独立子命令不变，并在 `capabilities` 中新增 `runtime.multiplex`（能力总数由 103 增至 104，原有能力全部保留）。

协议为逐行 NDJSON 请求/响应信封：请求携带 `id`、`service`、`op`、`params`，响应统一为 `{"id": ..., "ok": true, "result": ...}` 或 `{"id": ..., "ok": false, "error": "..."}`。服务端单线程顺序处理帧，通过 `id` 与调用方请求关联；现有无状态行服务 `workspace-file-io`、`workspace-file-auth`、`workspace-catalog-ops`、`tools-policy-ops` 通过 `op: "call"` 直接复用原服务实现，不复制解析逻辑。

流式能力以会话提供。Claude 投影支持 `open`（可携带首块数据合并一次往返）、`write`、`prepare`、`project`、`close`；Codex/Muse 原始记录会话支持 `open`/`openBatch`、`batch`、`write`、`finalize`、`close`，同时覆盖归一化事件聚合；Claude rollups 支持 `open`、`write`、`finalize`、`close`。为复用现有解析与聚合实现，在 `tavro-usage` 增加必要的会话封装：`ClaudeProjectionSession` 负责分块接收原文、校验字节范围与执行 `prepare/project`，`RawUsageSession` 负责跨帧缓冲并按 8 MiB 行上限喂给既有 `Decoder` 与 `Accumulator`。同时将 `Accumulator` 使用的 ICU 排序器改为每线程最多缓存 16 个 locale 的有界缓存，避免每个小文件重复构造排序器。

有界与退出语义如下：多路复用单行上限默认 128 MiB 并可通过 `--max-line-bytes` 配置，超限行被有界丢弃并返回 `id: null` 的错误响应，服务会话保持可用；并发会话上限 128，Claude/rollups 单会话缓冲上限 256 MiB，原始记录仍受 8 MiB 单行与 2048 行批量上限约束。标准输入 EOF、`system/shutdown` 或进程退出时清空全部会话并退出，子进程不派生孙进程，因此父进程退出后不留下孤儿。另提供 `system/ping`（可选有界 `delayMs`，上限 2 秒）作为诊断与超时测试入口。

### 3.2 TS 通用常驻桥接客户端

新增三个模块拆分连接、协议与调用层（[rust-multiplex-process.ts](../../src/main/rust-runtime/rust-multiplex-process.ts)、[rust-multiplex-channel.ts](../../src/main/rust-runtime/rust-multiplex-channel.ts)、[rust-multiplex-client.ts](../../src/main/rust-runtime/rust-multiplex-client.ts)）。进程层复用现有 `createNdjsonParser` 有界 NDJSON 帧解析器与 `spawnProcess`，空转时对子进程及三条 stdio 句柄调用 `unref`、有在途请求时重新 `ref`，保证测试宿主和后台线程可自然退出同时不中断在途请求。通道层维护请求 ID 映射、单请求超时与 `AbortSignal` 取消；超时会终止并重建共享进程以避免队头阻塞，主动取消只拒绝对应请求并通过 `id` 忽略迟到响应。客户端层提供 `callService`，在服务级 `ok: false` 时抛出带 `code` 的相同错误语义，并通过 `RustMultiplexServiceWorker` 提供与旧 `RustNdjsonWorker` 相同的 `request/dispose` 契约。

域 10 中原本各自持有 `RustNdjsonWorker` 的 8 个客户端和 `RustFileIoWorker` 已全部接入共享多路复用实例，默认路径共用同一常驻进程，显式传入 `executable` 时保持独立实例与原 dispose 语义。缺失二进制或进程异常退出时，待处理请求全部以底层错误显式拒绝，不产生静默降级。

域 2 工作线程通过控制帧 `dispose-rust-multiplex` 与应答 `rust-multiplex-disposed` 在终止 worker 前优雅关闭多路复用进程（[usage-scan-worker-cache-cleanup.ts](../../src/main/usage/scan-worker/usage-scan-worker-cache-cleanup.ts)、[usage-scan-worker-entry.ts](../../src/main/usage/scan-worker/usage-scan-worker-entry.ts)）。这一机制解决了直接终止 worker 线程时子进程管道未关闭导致的孤儿进程风险，并在 `service.stop()` 前完成子进程退出确认。

### 3.3 域 2 与域 10 热路径切换

域 2 的 Claude 投影（[rust-claude-projection.ts](../../src/main/claude-usage/rust-claude-projection.ts)）、Codex/Muse 原始记录累加器（[rust-usage-aggregation.ts](../../src/main/usage/rollups/rust-usage-aggregation.ts)）和 Claude rollups（[rust-claude-rollups.ts](../../src/main/claude-usage/rust-claude-rollups.ts)）已改用共享多路复用会话，冷扫不再按文件创建进程。为了让旧生命周期回归测试保持可验证，`createRustUsageAccumulator` 仅在调用方显式传入测试注入的 `spawnProcess` 或 OpenCode SQLite 协议参数时保留原有流式进程实现；生产扫描路径不再走该分支。

OpenCode SQLite 交互协议与 Antigravity 批量协议仍各维持每次扫描一次的子进程调用，它们不是逐文件循环热路径；本次未改动这两个协议。域 10 的 `workspace-watcher-ops`、`parcel-watcher` 相关代码与 `CcSwitchProtocolBridge` 均未触碰。

## 4. 实测对比基准

全部基准使用最终 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `4de4a5818f564ef46f7c5888b20250bf64dd1b975a8fa473d32d3a84246eea2d`，在 macOS arm64（Apple M4 Max，Node `v26.12.1`）上执行。测量期间主机 `loadavg` 在 42–53 之间波动，因此基准均采用配对平衡交叉顺序并同时记录中位、p95 与最小值；原始数据保存在 [证据目录](assets/2026-12-15-rust-perf-multiplexed-daemon/)。

### 4.1 域 2.6 优化前后对比（优化前提交 `f68282fa8` 对当前实现）

脚本 [usage-domain2-6-multiplex-benchmark.mjs](../../config/scripts/performance/rust-runtime/usage-domain2-6-multiplex-benchmark.mjs) 以 6 对平衡交叉（每场景每臂 6 样本）驱动五家提供方整链，原始数据见 [domain2-6-before-after.json](assets/2026-12-15-rust-perf-multiplexed-daemon/domain2-6-before-after.json)。

| 场景                       |    整链中位 优化前 / 优化后 |    整链 p95 优化前 / 优化后 |    扫描中位 优化前 / 优化后 | 峰值 Rust 子进程数 |         峰值 Rust RSS 中位 | 五家快照/UI/缓存一致 | 停机残留 |
| -------------------------- | --------------------------: | --------------------------: | --------------------------: | -----------------: | -------------------------: | -------------------- | -------: |
| 冷扫（5 家 42 源含外部库） | 241.5 / 175.1 ms（-27.49%） | 265.4 / 178.5 ms（-32.74%） | 237.3 / 170.9 ms（-27.98%） |              6 / 1 | 29.5 / 11.3 MiB（-61.69%） | 全一致               |    0 / 0 |
| 热缓存命中（5 家）         | 120.1 / 103.6 ms（-13.74%） |  125.1 / 121.8 ms（-2.64%） | 119.7 / 103.1 ms（-13.87%） |              1 / 2 |               0 / 11.3 MiB | 全一致               |    0 / 0 |
| 增量追加（5 家同步写入）   |  160.5 / 157.4 ms（-1.93%） |  210.2 / 209.8 ms（-0.19%） |  159.6 / 156.5 ms（-1.94%） |              3 / 2 |  7.2 / 11.6 MiB（+61.11%） | 全一致               |    0 / 0 |

冷扫中位耗时下降约 66 ms，与前置报告确认的逐文件进程创建固定成本量级一致。热缓存与增量场景保持持平或小幅改善；增量场景的峰值 Rust RSS 中位从 7.2 MiB 上升到 11.6 MiB，原因是多路复用通道在扫描线程内保持 1 个约 11 MiB 的常驻子进程，而不再出现数量不定、峰值最多 6 个的短期子进程（冷扫峰值 RSS 因此下降 61.69%）。

### 4.2 域 2.6 对纯 TS 基线对比（`a5430cad4` 对当前实现，验证小文件冷扫不再慢于基线）

脚本 [usage-domain2-6-full-chain-benchmark.mjs](../../config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-benchmark.mjs) 以 6 对平衡交叉执行，原始数据见 [domain2-6-vs-ts-baseline.json](assets/2026-12-15-rust-perf-multiplexed-daemon/domain2-6-vs-ts-baseline.json)。五家提供方快照、持久源缓存、最终 UI 视图模型与总计 token 全部一致，`service.stop()` 后残留子进程均为 0。

| 场景       |  整链中位 纯 TS / 当前 Rust |  整链 p95 纯 TS / 当前 Rust | 整链最小值 纯 TS / 当前 Rust | 扫描中位 纯 TS / 当前 Rust | 整链进程树 RSS 中位 纯 TS / 当前 Rust |
| ---------- | --------------------------: | --------------------------: | ---------------------------: | -------------------------: | ------------------------------------: |
| 冷扫       |  183.7 / 171.4 ms（-6.70%） |  187.8 / 185.0 ms（-1.49%） |   171.6 / 157.0 ms（-8.51%） | 179.9 / 167.5 ms（-6.89%） |           90.4 / 106.2 MiB（+17.48%） |
| 热缓存命中 |  120.7 / 126.0 ms（+4.39%） |  130.6 / 133.5 ms（+2.22%） |             102.6 / 112.7 ms |           120.2 / 125.6 ms |          129.0 / 145.4 MiB（+12.71%） |
| 增量追加   | 199.2 / 143.1 ms（-28.16%） | 389.4 / 193.8 ms（-50.23%） |   136.7 / 127.1 ms（-7.02%） |           198.3 / 142.3 ms |           135.2 / 147.5 MiB（+9.10%） |

小文件冷扫的中位、p95 与最小值均已低于纯 TS 基线，前置报告记录的 +24.91% 冷扫回退已消除。整链进程树 RSS 比纯 TS 基线高约 9% 至 17%，增量约 11 MiB 的常驻多路复用子进程开销；该开销在扫描 worker 空闲 60 秒后随线程一起释放，且远低于优化前 5 个常驻主进程的合计内存。

### 4.3 高频调用延迟与常驻子进程数/RSS（真实 release 二进制）

脚本 [runtime-multiplex-benchmark.mjs](../../config/scripts/performance/rust-runtime/runtime-multiplex-benchmark.mjs) 以 200 次连续调用测量短命 spawn 与常驻多路复用调用延迟，并以真实 TS 客户端模块测量常驻进程数与 RSS，原始数据见 [runtime-multiplex-benchmark.json](assets/2026-12-15-rust-perf-multiplexed-daemon/runtime-multiplex-benchmark.json)。

| 测量项                                                           | 短命 spawn（优化前等价） |          常驻多路复用 |               对比 |
| ---------------------------------------------------------------- | -----------------------: | --------------------: | -----------------: |
| `workspace-file-auth` 单次调用（200 次，中位 / p95 / 平均）      |    2.7 / 3.4 / 2.8206 ms | 0.0 / 0.0 / 0.0143 ms | 平均延迟降至 1/197 |
| `workspace-file-io` `stat` 单次调用（200 次，中位 / p95 / 平均） |    2.7 / 2.9 / 2.7299 ms | 0.0 / 0.0 / 0.0153 ms | 平均延迟降至 1/178 |
| 常驻多路复用进程 RSS                                             |                        — |         7.28–7.39 MiB |                  — |

| 真实 TS 客户端组合（auth + file-io + catalog + tools-policy + bot-projection） | 常驻 `tavro-rust` 进程数 |  合计 RSS |    200 次调用延迟中位 / p95 |
| ------------------------------------------------------------------------------ | -----------------------: | --------: | --------------------------: |
| 优化前（`f68282fa8`）                                                          |                        5 | 34.86 MiB | 0.0 / 0.0 ms（最大 0.2 ms） |
| 优化后（当前实现）                                                             |                        1 |  7.88 MiB | 0.0 / 0.0 ms（最大 0.2 ms） |

常驻服务进程数由 5 个降至 1 个，合计 RSS 下降 77.4%（34.86 MiB 降至 7.88 MiB）；原有服务客户端调用延迟保持同一水平，单次 IPC 开销没有可测回退。

## 5. 六道门禁与验证结果

最终代码状态下六道门禁均在本地执行并通过，没有改动 `docs/milestones/RUST-03.md`、`parcel-watcher` 或 `CcSwitchProtocolBridge`。

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全工作区通过，包含新增的 `multiplex` 与 `base64` 单元测试。
- `node config/scripts/native-build/build-rust-runtime.mjs`：通过，release 二进制 SHA-256 为 `4de4a5818f564ef46f7c5888b20250bf64dd1b975a8fa473d32d3a84246eea2d`；`tavro-rust capabilities` 输出 104 项能力且去重后仍为 104 项，`desktop.*` 仍为 13 项。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- 修改与新增的 20 个 TS 文件经 `oxfmt --check` 与 `oxlint`：全部通过，0 警告 0 报错。
- 域 2、域 10 与新增多路复用真实二进制 Vitest 回归：42 个测试文件、132 项测试全部通过。新增 [rust-multiplex-client.test.ts](../../src/main/rust-runtime/rust-multiplex-client.test.ts) 覆盖共享常驻实例收敛、并发请求 ID 关联、超时取消与重建、AbortSignal 取消、有界行读取与帧错误后恢复、stdin EOF 优雅退出、父进程退出零孤儿以及缺失二进制显式报错。

## 6. 证据文件与边界声明

结构化证据位于 [assets/2026-12-15-rust-perf-multiplexed-daemon](assets/2026-12-15-rust-perf-multiplexed-daemon/)：`domain2-6-before-after.json`、`domain2-6-vs-ts-baseline.json` 与 `runtime-multiplex-benchmark.json` 均记录最终二进制 SHA-256、主机负载、样本明细与一致性校验结果。

本次完成了 Rust 常驻多路复用服务、TS 常驻桥接客户端、域 2 Claude/Codex/Muse/rollups 热路径与域 10 高频服务客户端的切换及实测验证。未重新执行 Electron 安装包构建与整应用进程树测量，因此 Electron 稳态 5 个常驻 `tavro-rust` 进程降至 1 个的结论来自使用真实 TS 客户端模块和真实 release 二进制的同源对比基准；OpenCode SQLite、Antigravity 批量协议与 watcher/协议桥接不在本次修改范围内。
