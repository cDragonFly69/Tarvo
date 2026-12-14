# RUST-03 域 2.6 用量全链路端到端验收与域 2 收口报告

日期：2026-12-14。需求：RUST-REQ-012。范围：清单 2.6（五家用量提供方旧新整链返回值与持久源缓存对照、扫描到 UI 视图模型呈现延迟、进程树 RSS 实测与缺失二进制 fail-closed 验收）及域 2 收口。

## 1. 一句话结论

五家已迁移用量提供方（Claude、Codex、OpenCode、Muse、Antigravity，含 Antigravity 外部 SQLite/protobuf 数据库与 Tavro journal）在冷扫、热缓存命中与全五家增量追加三个场景下，旧纯 TS 基线（`a5430cad4`）与当前 Rust 整链的 `getSnapshot` 返回值、持久源缓存与 UI 视图模型输出哈希 100% 一致；本次实测同步发现并修复了 Muse 扫描器在缺失 `tavro-rust` 二进制时静默吞掉 `spawn ENOENT` 的缺陷，最终代码状态下全部六道门禁通过。

## 2. 实测环境与方法

本轮对照基准在 macOS arm64（Apple M4 Max，14 核，运行环境 Node `v26.12.1`，注：当前机器未安装独立 Node 24 二进制；测量期间主机 `loadavg` 为 `40.2–43.4`）下执行，使用同一 release `tavro-rust` 二进制（SHA-256 `2da793c72fbdaddc404df41ff38c4c969e67c965b50a054e4bae7828d9c1df06`）。脚本 [usage-domain2-6-full-chain-benchmark.mjs](../../config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-benchmark.mjs) 从迁移前纯 TS 基线提交 `a5430cad4806a9e501a24a45d9ac86838983745a` 与当前 `HEAD` 分别构建独立工作线程与服务包，以 6 对平衡交叉顺序（每场景 12 样本，合计 36 样本）驱动完整链路。

测试语料在隔离 `HOME`、`XDG_DATA_HOME`、`TAVRO_USER_DATA_PATH` 与 `OPENCODE_DB` 下覆盖全部五家提供方：

- Claude：10 个 JSONL 会话文件，共 1,000 轮次（含缓存读写与流式修订），增量阶段追加 2 文件 100 轮次。
- Codex：10 个 rollout JSONL 文件，共 1,000 条累计 token 差分事件，增量阶段追加 2 文件 100 事件。
- Muse：10 个 `session.jsonl` 文件，共 1,000 条无价表事件（验证 `estimatedCostUsd: null` 语义），增量阶段追加 2 文件 50 事件。
- OpenCode：SQLite `opencode.db` 含 50 条 `session_v2` 记录，增量阶段新增 10 条会话。
- Antigravity：Tavro `agent-session-domain.db` journal 含 50 轮次，加上 `~/.gemini/antigravity/conversations` 下 10 个外部 SQLite/protobuf 会话库共 500 步（含已知模型 `1026`/`1036`、未知模型 `9999` 的 `costUsd: null` 语义与跨库去重键），增量阶段新增 10 条 journal 与 2 个外部库共 50 步。

每轮样本完整执行三段链路并分段计时：第一段经 `createUsageService` 并发调用五家 `:refresh`（真实 worker 线程与 `tavro-rust`）；第二段经同一 IPC 服务并发调用五家 `:getSnapshot`；第三段调用渲染层视图模型函数 `buildUsageOverview`、`buildUsageModelRows`、`mergeHourlyUsage` 与 `usageViewData` 生成最终 UI 投影。扫描期间以 30 ms 周期通过 `/bin/ps` 采样父进程及全部后代进程 RSS，停机调用 `usageService.stop()` 后复查残留子进程数。

## 3. 五家整链对照与延迟、进程树 RSS 实测

全部三个场景、36 组样本中，旧纯 TS 基线与当前 Rust 整链在五家 `getSnapshot` 输出、五家持久源缓存以及最终 UI 视图模型上均达到字节级哈希一致（冷扫与热缓存总计 `1,304,200` tokens / `150` 会话，增量追加后 `1,368,490` tokens / `170` 会话，`hasPartialCost: true` 与 Muse/Antigravity 未知费用语义完整保留），且 `usageService.stop()` 后残留 `tavro-rust` 子进程数均为 `0`。原始数据保存在 [benchmark-full-chain.json](assets/2026-12-14-rust-domain2-6-closure/benchmark-full-chain.json)。

| 场景（6 对平衡交叉） | 整链中位 基线 / Rust | 整链 p95 基线 / Rust | 分段中位（扫描 / IPC / UI）Rust | 稳态进程树 RSS 基线 / Rust | 活跃峰值进程树 RSS 基线 / Rust（Rust 子进程峰值） | 五家快照、UI 与缓存一致 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 冷扫（5 家 42 源含外部库） | 216.0 / 269.8 ms (+24.91%) | 254.3 / 320.4 ms (+25.99%) | 265.7 / 3.5 / 0.6 ms | 88.8 / 90.1 MiB (+1.46%) | 88.8 / 92.4 MiB (+4.05%，26.4 MiB / 峰值 6 进程) | 5/5 快照、UI、5/5 缓存全一致 |
| 热缓存命中（5 家） | 121.8 / 120.3 ms (-1.23%) | 157.6 / 135.0 ms (-14.34%) | 119.9 / 0.2 / 0.2 ms | 128.6 / 123.7 MiB (-3.81%) | 128.6 / 123.7 MiB (-3.81%，0.0 MiB / 峰值 1 进程) | 5/5 快照、UI、5/5 缓存全一致 |
| 增量追加（5 家同步写入） | 312.9 / 197.5 ms (-36.88%) | 371.4 / 246.2 ms (-33.71%) | 196.6 / 0.7 / 0.2 ms | 138.9 / 128.5 MiB (-7.49%) | 138.9 / 134.8 MiB (-2.95%，8.7 MiB / 峰值 3 进程) | 5/5 快照、UI、5/5 缓存全一致 |

测量结果说明了三点特征：

- 日常增量与热刷新显著收益：五家同步增量追加整链中位耗时下降 36.88%（p95 下降 33.71%），热缓存命中中位下降 1.23%（p95 下降 14.34%）；IPC `getSnapshot`（0.2–3.5 ms）与 UI 视图模型投影（0.2–0.6 ms）零回退。
- 小文件冷扫的固定进程启动边界：当前合成冷扫包含 30 个仅 100 行的 JSONL 文件，按文件拉起短生命周期 `tavro-rust` 子进程的固定 `posix_spawn` 成本使小语料冷扫慢约 53.8 ms；在大语料与多库高负载下（如域 2.5b.2 Claude 10 万条与域 2.5c.1 Antigravity 20 库 1 万步快 26.76%–28.47%），Rust 吞吐优势占主导。
- 进程树内存无常驻膨胀：短生命周期 Rust 子进程在扫描结束后立即退出，三场景稳态常驻 Rust RSS 均为 `0 MiB`，热缓存与增量稳态进程树合计 RSS 分别比纯 TS 基线低 3.81% 与 7.49%；冷扫活跃瞬间并发峰值最多 6 个 `tavro-rust` 子进程（26.4 MiB），合计峰值进程树 92.4 MiB。

## 4. 发现并修复的缺陷

在新增全链路 fail-closed 测试验证缺失 `tavro-rust` 二进制行为时，发现 `museUsage` 在二进制缺失时未向上报错而是静默返回空扫描结果。根因在于 [src/main/muse-usage/scanner.ts](../../src/main/muse-usage/scanner.ts) 的文件解析 `catch` 块将所有 `ENOENT`、`EACCES`、`EPERM` 一律按“日志文件扫描中途被删除或无权限”跳过，未区分打开日志文件的错误与拉起 `tavro-rust` 子进程的 `spawn` 错误。

已在 [src/main/muse-usage/scanner.ts](../../src/main/muse-usage/scanner.ts) 中收紧忽略条件，仅当错误并非 `spawn` 系统调用且错误路径为空或等于当前 Muse 日志路径时才按消失文件跳过，其余 `ENOENT`/`EACCES`/`EPERM`（包括 `tavro-rust` 二进制缺失或不可执行）一律显式抛出。同时新增端到端回归测试 [src/main/usage/usage-full-chain-e2e.test.ts](../../src/main/usage/usage-full-chain-e2e.test.ts)，覆盖五家提供方经 `UsageService` 到 UI 视图模型的冷扫/热扫/增量一致性、未知费用保真、停机零孤儿进程以及缺失二进制时五家全部显式失败。

## 5. 六道门禁与验证结果

最终代码状态下未触碰 `docs/milestones/RUST-03.md` 或域 3/4/10 代码，全部六道门禁通过：

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全工作区通过，0 失败。
- `node config/scripts/native-build/build-rust-runtime.mjs` 与 `tavro-rust capabilities`：通过，release 二进制 SHA-256 为 `2da793c72fbdaddc404df41ff38c4c969e67c965b50a054e4bae7828d9c1df06`。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- `oxfmt` / `oxlint`（覆盖 `src/main/muse-usage/scanner.ts`、`src/main/usage/usage-full-chain-e2e.test.ts`、`config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-benchmark.mjs`、`config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-fixtures.mjs`）：通过，0 警告 0 报错。
- 域 2 全量真实二进制 Vitest 回归（16 个测试文件、52 项测试）：全部通过（4.10 s）。

## 6. 边界声明与遗留范围

本轮收口完成了 macOS arm64 下 Node 宿主 + Worker + `tavro-rust` 子进程树到渲染层 UI 视图模型的完整端到端对照与验证。Electron 打包桌面应用整进程树（含 Chromium 渲染与 GPU 进程）以及 Windows/Linux 实机、远程主机和移动端验收仍归属后续域 10，不在本报告结论中替代。
