# Tavro 与 Rust 核心性能对比

日期：2026-12-07。范围：RUST-REQ-006、RUST-REQ-008，以及 RUST-01 已实现的用量与知识核心。

## 1. 结论

当前 Rust 核心在常见用量聚合、知识读取和保存上减少了耗时，多数场景也降低了服务进程内存，但还没有达到全面更快的目标。重复知识搜索、保留全部事件和大量会话聚合出现退步。完整 Rust 桌面应用尚未实现，因此本次不能给出整个 Tavro 的性能提升百分比。

## 2. 已完成的对比

本次在同一台机器上串行测量 11 个场景，每个场景两版各运行 7 轮，共 154 个计时样本。每轮交替运行顺序，全部保留原始样本；没有在测量中修改生产实现，也没有关闭原版已有缓存。

### 用量统计

下表耗时是启动进程、流式读取 JSONL、执行聚合并序列化完整结果的总时间中位数。输入为合成的规范化事件，默认 100 个会话；“1 万会话”一行专门提高分组数量。RSS 为进程峰值内存的中位数，1 MiB = 1,048,576 字节。

| 场景                          | 原版耗时 ms | Rust 耗时 ms | 耗时变化          | 原版 RSS MiB | Rust RSS MiB |
| ----------------------------- | ----------: | -----------: | ----------------- | -----------: | -----------: |
| Codex，1 万事件，会话聚合     |       57.73 |        23.93 | 减少 58.5%        |        58.28 |        10.03 |
| Codex，10 万事件，会话聚合    |      184.06 |       155.58 | 减少 15.5%        |        62.25 |        10.06 |
| Codex，100 万事件，会话聚合   |     1451.33 |      1394.66 | 减少 3.9%，波动大 |        69.67 |        10.02 |
| Codex，10 万事件，按日聚合    |      157.48 |       134.54 | 减少 14.6%        |        57.98 |         6.75 |
| Codex，10 万事件，全部保留    |      288.68 |       459.89 | 增加 59.3%        |       332.11 |       417.50 |
| Codex，10 万事件、1 万会话    |      296.22 |       327.40 | 增加 10.5%        |       281.22 |       312.16 |
| OpenCode，10 万事件，会话聚合 |      177.11 |       122.00 | 减少 31.1%        |        62.39 |         9.42 |
| Muse，10 万事件，会话聚合     |      150.17 |        88.60 | 减少 41.0%        |        61.52 |         9.31 |

10 万事件的三类 provider 会话聚合，峰值 RSS 分别减少 83.8%、84.9%、84.9%。但保留全部事件、大量会话的 RSS 分别增加 25.7% 和 11.0%。逐行输入没有消除输出对象与分组状态的内存增长；小规模场景包含进程启动收益，不能作为纯聚合吞吐提升。

### 知识库

每轮从相同的合成数据库副本开始，包含 1,000 张卡片，每张正文 1,024 字节。首次搜索后再预热 20 次，搜索、读取各计时 1,000 次，保存计时 100 次。表内耗时为每轮平均请求耗时的中位数，包含相同 NDJSON 客户端的序列化和管道往返，不是单个请求延迟的 p50。

| 场景                     | 原版 ms/次 | Rust ms/次 | 耗时变化                      | 原服务 RSS MiB | Rust 服务 RSS MiB |
| ------------------------ | ---------: | ---------: | ----------------------------- | -------------: | ----------------: |
| 未变更数据库上的重复搜索 |      0.232 |      2.065 | 为原来的 8.90 倍，增加 790.4% |          78.59 |             10.34 |
| 重复读取同一卡片         |      0.181 |      0.081 | 减少 55.3%                    |          88.34 |             10.12 |
| 修改并保存同一卡片       |      0.697 |      0.340 | 减少 51.3%                    |          81.02 |             11.73 |

知识服务峰值 RSS 分别减少 86.8%、88.5%、85.5%，只统计被测子进程，不含两版共有的 Node 测量客户端。原应用内的知识库并非这个独立 Node 服务；原服务的运行时基础内存不能直接换算成整个应用能节省的内存。

新建知识服务到首次搜索响应的中位数，在搜索组为原版 69.95 ms、Rust 10.19 ms，减少 85.4%。它包含进程启动、加载代码、打开数据库和第一次查询，未清空文件系统缓存，不是桌面冷启动时间。

### 退步与波动

原版知识搜索通过 `PRAGMA data_version` 复用最近卡片缓存；Rust 当前每次重新统计、读取最近 60 张卡片、校验哈希并解析 Markdown/YAML。这是源码可见的额外工作，与重复搜索退步相符；尚未通过剖析逐项分配耗时，不能把全部差值归给某一行代码。

Rust 的保留事件路径为每条事件构造动态 JSON 对象，大量会话也会增加分组和结果对象。它们是待调查的分配路径，本轮没有分配剖析，不能把语言本身认定为根因。现有数据已经证明这些场景需要修复，不能用其他场景的收益抵消。

本机存在其他工作负载，负载信息见环境证据。百万事件组原版范围为 1330.12–1552.91 ms，Rust 为 1318.91–2721.83 ms；知识读取每轮总时间原版为 174.00–255.86 ms，Rust 为 76.53–285.75 ms。所有慢样本均保留，未做显著性检验，3.9% 的中位数变化不能作为稳定加速结论。

## 3. 尚未完成的范围

桌面启动、窗口交互、浏览器、终端、原始日志扫描、增量缓存、真实账号、远程与移动端均未比较，因为当前 Rust 项目尚未提供相应完整实现。需要先完成这些功能的迁移和等价验证，才有两套可比较的完整应用；本次模块测量不需要用户补充数据或操作。

本轮固定实现并记录性能，没有同时修复已发现的退步。知识搜索的缓存与失效机制、用量保留路径的内存分配仍未达到性能目标。当前证据只来自 macOS，也不代表 Windows/Linux 已验证。

## 4. 证据与方法

机器为 Apple M4 Max（Mac16,6）、14 个逻辑 CPU、36 GiB 内存，系统报告 macOS 27.2.1 arm64。原版使用 Node 24.22.3，Rust 使用 rustc 1.100.1 的 release 构建，配置为 thin LTO、单 codegen unit。生产源码、Cargo 文件、适配器、二进制与原版 bundle 的 22 项哈希在两个阶段及最终核验时一致。

原版由固定只读基线中的真实生产模块构建，未改写成简化业务替身。测量后核验两个 bundle 引用的 22 个原生产模块，均与当前 Tavro 对应文件及来源清单一致；这不覆盖原仓库中无关的并发修改。

用量每个场景先深比较完整 JSON，比较进程退出后才开始计时，八个场景全部一致。计时阶段两版读取同一输入并将完整 JSON 写入 `/dev/null`。输入含 3 种模型、10 个项目，固定时钟为 2026-12-07 00:00 UTC，事件均在前一天中午，因此保留事件场景保留全部输入。

知识库使用相同的真实 Node 管道适配器。原版测试 worker 直接调用原 `KnowledgeStore`，保留 recent/data_version 和语句缓存。两版均使用 WAL、FULL synchronous、foreign_keys 和 trusted_schema=OFF；准备数据库、复制、预热、校验、退出不计入请求耗时。

每个知识样本都核对完整首次搜索及末次结果，保存还检查修订递增、正文、原始来源、历史数量，并让原实现读取落库结果。42 个正式知识样本均通过；临时数据库、种子库和服务进程已清理。全程使用合成业务数据，未访问用户 profile，也未写原 Tavro 仓库。

| 证据                                                                                                                                                                                                                                                       | 证明的范围                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [用量汇总](assets/2026-12-07-performance-comparison/usage-summary.json)                                                                                                                                                                                    | 八个场景的中位数、范围与百分比                                 |
| [知识汇总](assets/2026-12-07-performance-comparison/knowledge-summary.json)                                                                                                                                                                                | 三种操作的请求耗时、首响应和服务 RSS                           |
| [百万事件样本](assets/2026-12-07-performance-comparison/codex-sessions-1m.json)、[保留事件样本](assets/2026-12-07-performance-comparison/codex-retained-100k.json)、[大量会话样本](assets/2026-12-07-performance-comparison/codex-many-sessions-100k.json) | 原始慢样本和退步，没有剔除异常值                               |
| [搜索样本](assets/2026-12-07-performance-comparison/knowledge-search.json)、[读取样本](assets/2026-12-07-performance-comparison/knowledge-read.json)、[保存样本](assets/2026-12-07-performance-comparison/knowledge-save.json)                             | 每轮请求数、测量口径和完整结果检查                             |
| [用量环境](assets/2026-12-07-performance-comparison/environment-usage.json)、[知识环境](assets/2026-12-07-performance-comparison/environment-knowledge.json)                                                                                               | 硬件、负载、顺序和生产文件哈希                                 |
| [原源码对应检查](assets/2026-12-07-performance-comparison/source-alignment.json)                                                                                                                                                                           | 22 个被测原生产模块与固定来源一致                              |
| [测量脚本冒烟](assets/2026-12-07-performance-comparison/knowledge-harness-smoke.json)、[最终核验](assets/2026-12-07-performance-comparison/verification.json)                                                                                              | 六组小规模真实运行；154 个原始样本与汇总一致，五个脚本语法通过 |

其余用量原始记录也在同一证据目录。历史五轮单场景报告保留原样，本报告扩大了工作负载范围，两次数据不能混合计算平均提升率。耗时减少百分比按 `(原版中位数 - Rust 中位数) / 原版中位数 × 100%` 计算。

## 6. 自行复核

以下命令从 `tavro-rust` 根执行，需要 macOS、Python 3.11 或更新版本、GNU timeout、Node 24 和 Rust 工具链。还需要来源清单对应的外部只读基线、原项目已安装的 Node 依赖；它们只用于对照，不是 Rust 运行依赖，缺失时脚本明确失败。

```sh
cd /Users/dragonfly/codeproject/tavro-rust
TAVRO_BENCH_NODE=/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin/node
TAVRO_COMPARE_DEPS=/Users/dragonfly/codeproject/Tavro
TAVRO_COMPARE_BASELINE=/private/tmp/tavro-rust-source-baseline

timeout 900 cargo build --release --locked
TAVRO_BACKGROUND_LAUNCH=1 LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8 \
  timeout 60 "$TAVRO_BENCH_NODE" scripts/compare-usage.mjs \
  "$TAVRO_COMPARE_DEPS" "$TAVRO_COMPARE_BASELINE"
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 "$TAVRO_BENCH_NODE" \
  scripts/compare-knowledge.mjs "$TAVRO_COMPARE_DEPS" "$TAVRO_COMPARE_BASELINE"

timeout 900 python3 scripts/compare-performance.py \
  --node "$TAVRO_BENCH_NODE" --phase usage --samples 7
timeout 900 python3 scripts/compare-performance.py \
  --node "$TAVRO_BENCH_NODE" --phase knowledge --samples 7
```

本机实际编译器为 `/private/tmp/tavro-rust-toolchain/cargo/bin/cargo`，对应 `CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo`、`RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup`。已构建且哈希匹配时可直接执行最后两个命令。重复执行会更新同名测量 JSON，应先保存需要保留的历史证据。

单个被测后端进程限时 60 秒，总套件由 `timeout 900` 包裹。macOS 的 `/usr/bin/time -l` 需要允许读取系统统计；沙箱拒绝时明确失败。本轮正式数据来自获准的沙箱外统计，不把缺失 RSS 当作零。

## 7. 参考

阶段记录见 [RUST-01](../milestones/RUST-01.md)，验收目标见 [RUST-REQ-006/008](../requirements.md)，来源见[来源说明](../source-provenance.md)。本次只改测量脚本、报告和入口文档，生产代码与被测二进制保持原样，未提交或推送。

复现入口为[串行套件](../../scripts/compare-performance.py)、[用量测量](../../scripts/benchmark-usage.py)、[原版用量包装器](../../scripts/benchmark-node-usage.cjs)、[知识测量](../../scripts/benchmark-knowledge.mjs)和[原版知识包装器](../../scripts/benchmark-knowledge-worker.cjs)。缓存差异可在 Rust 的[存储实现](../../crates/tavro-knowledge/src/store.rs)和来源清单对应的原知识存储中核对。
