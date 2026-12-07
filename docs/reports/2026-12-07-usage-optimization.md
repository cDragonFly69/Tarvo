# Rust 用量核心性能与内存优化报告

日期：2026-12-07。范围：修复 [性能对比基线](2026-12-07-performance-comparison.md) 中 `tavro-usage` 在“保留全部事件”与“1 万会话聚合”两个场景下的耗时与峰值 RSS 退步，并验证全部 8 个用量场景的完整输出等价性。

## 1. 结论

本次重构移除了用量解析、聚合与输出路径上的动态 JSON 对象构造和多余哈希表分配，未新增任何第三方依赖。优化后，Rust 版在全部 8 个用量场景中均显著快于原版 Node 24，且峰值 RSS 下降 87.8% 至 92.9%，全部场景通过完整 JSON 深比较。

两个原退步场景的变化最为明显。保留全部事件（10 万事件）从慢 59.3%、高 25.7% RSS 转为快 56.6%（2.30 倍）、低 92.9% RSS；1 万会话聚合（10 万事件）从慢 10.5%、高 11.0% RSS 转为快 55.6%（2.25 倍）、低 91.3% RSS。

## 2. 优化前后对比

所有数据均在同一台 Apple M4 Max 上使用相同串行 7 轮交替脚本采集，每轮保留原始样本。表中“优化前”引自基线报告，“优化后”引自本次证据目录；1 MiB = 1,048,576 字节。

| 场景                          | 原版耗时 ms | 优化前 Rust ms | 优化后 Rust ms | 优化后耗时变化      | 原版 RSS MiB | 优化前 Rust RSS MiB | 优化后 Rust RSS MiB | 优化后 RSS 变化 |
| ----------------------------- | ----------: | -------------: | -------------: | ------------------- | -----------: | ------------------: | ------------------: | --------------- |
| Codex，1 万事件，会话聚合     |       56.92 |          23.93 |          16.17 | 减少 71.6%（3.52x） |        58.50 |               10.03 |                7.14 | 减少 87.8%      |
| Codex，10 万事件，会话聚合    |      171.87 |         155.58 |          89.63 | 减少 47.8%（1.92x） |        62.03 |               10.06 |                7.14 | 减少 88.5%      |
| Codex，100 万事件，会话聚合   |     1320.17 |        1394.66 |         822.73 | 减少 37.7%（1.60x） |        69.02 |               10.02 |                7.14 | 减少 89.7%      |
| Codex，10 万事件，按日聚合    |      132.88 |         134.54 |          80.94 | 减少 39.1%（1.64x） |        57.50 |                6.75 |                6.83 | 减少 88.1%      |
| Codex，10 万事件，全部保留    |      280.50 |         459.89 |         121.75 | 减少 56.6%（2.30x） |       332.98 |              417.50 |               23.77 | 减少 92.9%      |
| Codex，10 万事件、1 万会话    |      269.77 |         327.40 |         119.70 | 减少 55.6%（2.25x） |       283.42 |              312.16 |               24.75 | 减少 91.3%      |
| OpenCode，10 万事件，会话聚合 |      216.05 |         122.00 |         103.58 | 减少 52.1%（2.09x） |        62.11 |                9.42 |                7.14 | 减少 88.5%      |
| Muse，10 万事件，会话聚合     |      171.15 |          88.60 |          89.27 | 减少 47.8%（1.92x） |        61.50 |                9.31 |                7.14 | 减少 88.4%      |

百万事件场景的稳定性也明显改善。优化前 Rust 的 7 轮耗时范围为 1318.91–2721.83 ms，本次收窄到 809.01–861.31 ms，中位数由 1394.66 ms 降至 822.73 ms。

## 3. 主要改动

改动仅限 `tavro-rust` 仓库中的 5 个源码文件，未触及原 Tavro 仓库，也未修改 `Cargo.lock`。

- 取消 `Event` 上的 `#[serde(flatten)]`：在 [event.rs](../../crates/tavro-usage/src/event.rs) 与 [metric.rs](../../crates/tavro-usage/src/metric.rs) 中以无堆分配的 `RawField` 枚举显式解析各 provider 扩展字段，避免每条事件反序列化时构造中间缓冲和 `BTreeMap<String, Value>`，同时保持原有字段类型校验与错误文案不变。
- 字符串驻留与强类型直出序列化：在 [aggregation.rs](../../crates/tavro-usage/src/aggregation.rs) 中引入 `StringInterner`（4 字节 `StrId`）和强类型的 `RetainedEvent`、`LocationBucket`、`ModelBucket`、`LocationModelBucket`、`DailyBucket`、`Session`，直接实现 `serde::Serialize`，彻底消除每条保留事件和每个分组桶的 `serde_json::Map` 与重复字符串克隆。
- 小桶线性扫描自动升级：在 [aggregation.rs](../../crates/tavro-usage/src/aggregation.rs) 中用 `SmallBuckets` 替代每个会话内置的 3 个 `HashMap`，分组数不超过 16 时直接线性扫描 `Vec`，超过阈值再升级为 `HashMap`，在 1 万会话场景下消除了 3 万次空表与小表分配。
- 热路径消除重复开销：按日分组键改为 `(StrId, StrId, StrId)` 元组以消除每条事件的 `format!`；保留窗口判断缓存最近一次 RFC3339 时间戳结果；排序前对相同 `StrId` 直接返回 `Ordering::Equal` 跳过 ICU 排序器调用。
- 减少 I/O 拷贝与系统调用：在 [jsonl.rs](../../crates/tavro-usage/src/jsonl.rs) 中单行位于当前读缓冲内时直接零拷贝切片反序列化，在 [main.rs](../../crates/tavro-cli/src/main.rs) 中将输入与输出缓冲提升至 64 KiB。

## 4. 验证与证据

优化后的 release 二进制已通过全部 Rust 单元与集成测试、72 组原版 Node 等价校验以及 8 组 7 轮串行性能测量。原基线证据保留在 `assets/2026-12-07-performance-comparison/` 未被覆盖，本次测量原始样本保存在独立目录。

| 证据                                                                               | 内容                                             |
| ---------------------------------------------------------------------------------- | ------------------------------------------------ |
| [本次用量汇总](assets/2026-12-07-usage-optimization/usage-summary.json)            | 8 个场景的中位数、最小/最大值、提速比与 RSS 降幅 |
| [保留全部事件样本](assets/2026-12-07-usage-optimization/codex-retained-100k.json)  | 10 万事件全保留的 7 轮原始样本与完整等价标记     |
| [1 万会话样本](assets/2026-12-07-usage-optimization/codex-many-sessions-100k.json) | 10 万事件、1 万会话的 7 轮原始样本与完整等价标记 |
| [百万事件样本](assets/2026-12-07-usage-optimization/codex-sessions-1m.json)        | 100 万事件的 7 轮原始样本                        |
| [环境与文件哈希](assets/2026-12-07-usage-optimization/environment-usage.json)      | 硬件、系统负载、源码与二进制 SHA-256 指纹        |

## 5. 复现命令

以下命令在 `/Users/dragonfly/codeproject/tavro-rust` 根目录执行，依次完成测试、release 构建、72 组原版等价校验和 7 轮用量基准测试。

```sh
cd /Users/dragonfly/codeproject/tavro-rust
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export PATH="/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
TAVRO_BENCH_NODE=/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin/node

cargo test --locked
cargo build --release --locked
TAVRO_BACKGROUND_LAUNCH=1 LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8 \
  "$TAVRO_BENCH_NODE" scripts/compare-usage.mjs \
  /Users/dragonfly/codeproject/Tavro /private/tmp/tavro-rust-source-baseline
python3 scripts/compare-performance.py \
  --node "$TAVRO_BENCH_NODE" --phase usage --samples 7 \
  --output-dir docs/reports/assets/2026-12-07-usage-optimization
```
