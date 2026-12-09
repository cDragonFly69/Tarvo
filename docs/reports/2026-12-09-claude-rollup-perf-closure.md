# Claude 跨文件聚合：2.5b.2 性能收口报告

日期：2026-12-09。范围：RUST-03 2.5b.2（以及 2.5b 收口）；需求 RUST-REQ-012。

## 1. 一句话结论

通过协议 `TCM\x02`、Rust 零克隆索引归并、唯一时间戳排名排序和直出 `TCO\x01`，10 万事件 / 1 万会话 / 10 文件变化 token 场景下纯累计量合并的中位数与 p95 均已快于旧实现（中位 38.3 降至 35.7 ms、p95 39.8 降至 37.9 ms），保留事件与报表聚合保持 54.7% 与 25.5% 的既有提速，48 个完整输出 SHA-256 全部一致，2.5b.2 与 2.5b 达到验收标准。

## 2. 根因定位与优化点

分段测量暴露了此前纯累计量在冷态 worker 下慢于旧实现的两个主要瓶颈：TS 侧编码在冷态耗时约 35.0 ms（占总耗时绝大部分），Rust 侧解码、归并与排序耗时约 19.5 ms（含约 4.5 ms 进程启动）。

- **消除高基数 `sessionId` 对元数据 `Map` 的缓存污染**：此前 1 万个 `sessionId` 与约 30 个元数据字符串共用同一张 `Map`，导致每次查找时间戳和模型都命中 1 万级哈希表。`TCM\x02` 将 `sessionId` 改为内联长度前缀 UTF-8（ASCII 快路径免 `Buffer.byteLength`），元数据表缩减至几十项并留在 L1 缓存。
- **缩减传输体积与管道块往返**：`TCM\x02` 用掩码 bit 0 标记首尾时间戳相同、用标记 2 以 20 字节传输五个非负 u32 整数 token（浮点、负零或超 u32 范围仍回落 40 字节精确 f64）、单位置且与会话累计一致时用 1 字节快路径，常规分块从 64 KiB 调整为 256 KiB（首块 16 KiB 提前触发流水线）。变化 token 输入从 5.20 MB / 82 块降至 3.30 MB / 15 块，TS 冷态编码耗时由 35.0 ms 降至约 24.6 ms。
- **Rust 侧按文本索引直接归并并消除重复排序/哈希**：`claude_merge_input.rs` 改用 `BufRead::fill_buf` 切片快路径读取，使用 `u32` 文本索引和 `FxHasher` 原地归并会话与位置，消除约 60 万次 `String` 克隆；会话排序先对唯一 `lastTimestamp` 用 ICU Collator 排名再按整数排名稳定排序，将 13 万次 Collator 比较降至几十次；输出直接按使用掩码重映射 `TCO\x01` 写入连续缓冲，免去二次 `HashMap<String, usize>` 与中间帧分配。Rust 侧总耗时（含进程启动）由约 20 ms 降至约 14 ms。
- **保持全部数据不变量与向后兼容**：Rust 同时支持 `TCM\x01` 与 `TCM\x02`，`TCO\x01` 输出格式、共享进程生命周期 `rust-usage-process.ts`、Pi 路径、唯一价格表、保留事件原顺序及无 TS 聚合 fallback 均未破坏。

## 3. 性能与内存证据

复测沿用原基准口径：10 万合成事件、1 万会话、10 份文件投影，每场景旧/新各 8 轮交替执行，三场景共 48 个完整规范输出 SHA-256 全部一致。以下为最终变化 token 基准（[benchmark-varied-final.json](assets/2026-12-09-claude-rollup-perf-closure/benchmark-varied-final.json)）：

| 场景         | 旧中位 / p95        | 新中位 / p95        |   中位变化 |   p95 变化 | Node 峰值 RSS 变化 |
| ------------ | ------------------- | ------------------- | ---------: | ---------: | -----------------: |
| 纯累计量合并 | 38.3 ms / 39.8 ms   | 35.7 ms / 37.9 ms   |  减少 6.8% |  减少 4.8% |          减少 4.8% |
| 保留事件合并 | 142.2 ms / 149.1 ms | 64.4 ms / 65.3 ms   | 减少 54.7% | 减少 56.2% |          减少 7.5% |
| 报表窗口聚合 | 170.1 ms / 173.5 ms | 126.7 ms / 139.3 ms | 减少 25.5% | 减少 19.7% |          减少 0.9% |

同批固定 token 8 轮复测（[benchmark-fixed-final.json](assets/2026-12-09-claude-rollup-perf-closure/benchmark-fixed-final.json)）中，纯累计量 37.5 / 35.0 ms（p95 38.8 / 37.0 ms，RSS 减少 6.4%），保留事件 141.1 / 57.9 ms（p95 153.1 / 62.3 ms），报表窗口 168.6 / 124.5 ms（含 1 轮 244.5 ms 系统抖动样本，完整保留）。

Rust 子进程在同份 3.30 MB `TCM\x02` 变化 token 输入上的 `/usr/bin/time -l` 实测（[rust-child-rss.txt](assets/2026-12-09-claude-rollup-perf-closure/rust-child-rss.txt)）为：3 轮最大 RSS 15.9–16.3 MiB、peak memory footprint 11.1–11.5 MiB、墙钟约 10 ms。结合 Node 父进程 RSS 下降 12.4 MiB（纯累计量）与 32.0 MiB（保留事件），两进程合计内存基本持平或更低。

优化前的同机复测基线（含新编译二进制首次执行的 419.2 ms 冷签抖动，[benchmark-before.json](assets/2026-12-09-claude-rollup-perf-closure/benchmark-before.json)）以及两次中间试验（[benchmark-opt1.json](assets/2026-12-09-claude-rollup-perf-closure/benchmark-opt1.json)、[benchmark-varied-alloc-trial.json](assets/2026-12-09-claude-rollup-perf-closure/benchmark-varied-alloc-trial.json)）均完整留存，未丢弃任何样本。

## 4. 正确性与门禁验证

全部专项测试、静态检查和构建均通过，原始日志与 SHA-256 指纹汇总在 [verification.json](assets/2026-12-09-claude-rollup-perf-closure/verification.json)。

- Rust 专项：[rust-tests.txt](assets/2026-12-09-claude-rollup-perf-closure/rust-tests.txt) 16/16 通过，包含新增的 `TCM\x02` 分块边界、截断、非法标记与无效 UTF-8 拒绝测试。
- Node 专项：[node-tests.txt](assets/2026-12-09-claude-rollup-perf-closure/node-tests.txt) 6 文件 / 22 项通过，覆盖全部 14 组合并与 4 组查询固定期望、宽计数、浮点/u32 混合与时间戳切换、孤立 UTF-16 拒绝、缓存代际失效和 Pi 共享生命周期回归。
- 质量检查：`cargo clippy --all-targets -- -D warnings`（[clippy.txt](assets/2026-12-09-claude-rollup-perf-closure/clippy.txt)）、macOS arm64 release 运行时构建、`oxfmt`、`oxlint` 与 `pnpm tc:node` 全部零错误通过。

## 5. 剩余范围说明

本批仅收口 `RUST-03` 的 2.5b.2 与 2.5b。Antigravity（2.5c）、Devin/插件边界（2.5d）、目录发现与端到端扫描（2.6）以及 Windows/Linux、远程和移动端实机验收仍未完成，因此 2.5 与 1.5 保持未勾选。未执行 `git push`，未覆盖 `/Applications/Tavro.app`。

## 6. 复核命令

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 node config/scripts/native-build/build-rust-runtime.mjs
timeout 120 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --offline --locked --all-targets -- -D warnings
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --offline --locked -p tavro-usage
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/claude-usage/claude-merge-codec.test.ts src/main/claude-usage/claude-rust-rollups.test.ts src/main/claude-usage/claude-rust-records.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts src/main/usage/reporting/range-query/usage-window-accounting.test.ts src/main/usage/reporting/range-query/usage-snapshot-cache.test.ts --maxWorkers=2
timeout 900 node config/scripts/performance/rust-runtime/claude-rollup-benchmark.mjs --records 100000 --sessions 10000 --pairs 8 --varied-tokens --runtime native/tavro-rust/.build/darwin-arm64/tavro-rust --output /private/tmp/claude-rollup-closure-recheck.json
```
