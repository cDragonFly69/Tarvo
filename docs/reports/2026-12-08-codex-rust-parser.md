# RUST-03 Codex 原始用量解析迁移

日期：2026-12-08。需求：RUST-REQ-012。范围：执行清单 2.2，代码、兼容验证与原始扫描基准。

本报告保留 2.2 交付时的测试、基准和源码指纹。随后 2.3 将私有批次协议归一为 `--raw-records`，协议模块改名为 `raw_record_input.rs`；后续共享协议的回归证据见 [Muse 报告](2026-12-08-muse-rust-parser.md)，不覆盖本报告的历史样本。

## 1. 一句话结论

Codex 的原始记录解析和累计 token 差分已经由 Rust 执行，桌面扫描入口已切换，副本去重与断点恢复的专项检查通过。两个合成文件扫描场景的中位耗时分别减少 6.1% 和 4.7%；内存与尾延迟未全面改善。完整应用重构和整仓门禁仍未完成，也没有替换日常安装包。

## 2. 做完了什么

**解析只有一套生产实现。** 已迁移 session/turn 上下文、model 优先级、total/last token 差分、陈旧快照与压缩回退、长上下文计数和 fork 去重身份。旧 TypeScript 解析器和差分函数已删除；保存的旧源码只供复现，不进入产品。

**原始记录和聚合共用进程。** 每批最多 2048 行、目标 2 MiB，单行及每批输入硬上限为 8 MiB。Node 按文件读取块交付字节，Rust 返回去重和归属需要的字段；token 事件留在 Rust，宿主合批回写归属。等待管道背压、取消及进程退出继续复用已有生命周期。

**检查点与去重所有权保持原边界。** 使用同一个打开的文件执行读取、验证和检查点；CRLF 按原始字节计数。未终止的上下文行不进入已提交上下文，未终止的事件抑制恢复点；延迟归属仍推进累计量。只有最终文件验证和 Rust 聚合均成功才提交事件键。

## 3. 没做完什么

**全链路性能仍未验收。** 文件仍由 Node 读取并经过管道传给 Rust，去重和归属也仍在 Node。此次消除了重复完整事件往返、字段名分配和逐字节找换行的开销，但纯用量场景 Node 峰值 RSS 中位数增长 9.8%，且尾延迟没有全面下降。目录发现、归属、缓存与 worker 属于清单 2.6 的整链迁移和测量范围，不将当前两个合成场景当成完整应用结论。

**完整应用尚未重构完。** Muse/OpenCode 原始解析、其余 provider、缓存、其他九类功能与三平台验收均未由本次工作完成。没有修改真实账号/会话，也没有提交、推送、重新打包或安装。

**整仓门禁未通过。** 首轮发现本轮两个空数组类型推断错误，修复后复跑；四套 TypeScript 工程类型检查和选中单测通过，42 项检查仍有 24 项失败，集中在其他聊天的界面/报告、旧 orcad/tavrod 路径基线、本地化及导入规则。未修改这些独立工作来制造通过结果；下一步为对应改动处理人修复后再验，当前不需要用户额外授权。

**输入限制已明确。** 原始行现在最多 8 MiB，超限使本文件扫描失败且不占用去重键；历史读取器此前没有行大小上限。畸形 JSON 仍按原记录规则跳过，无法作为事件的非对象值也跳过。累计数值和时间戳在跨进程返回边界必须满足现有类型，损坏响应明确失败，不回退到另一套解析器。

## 4. 证据

旧实现生成的 [固定输入/输出](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/codex-records.json) 覆盖 5 个场景、53 次状态迁移，每一步比较完整事件与上下文。生成脚本可重跑，但日常测试直接读取固定期望，不在测试时自造答案。

真实 Rust 子进程检查覆盖 CRLF 续读、尾行上下文重读、总量回退、fork 时间戳变化、延期占用、复制后缀基线、前缀重写、超限失败与批次取消。验证命令及输出保存在 [证据目录](assets/2026-12-08-codex-rust-parser/verification.json)。

最终结果为 24 项 Rust 测试、clippy、release 构建通过；Node 24 下 4 文件、13 项真实协议与持久数据不变量检查通过。[Rust 日志](assets/2026-12-08-codex-rust-parser/rust-tests.txt)、[Node 日志](assets/2026-12-08-codex-rust-parser/node-tests.txt)、[构建日志](assets/2026-12-08-codex-rust-parser/build.txt)和[最终门禁日志](assets/2026-12-08-codex-rust-parser/gate-final.txt)均已保留。门禁通过的类型检查不等于整个门禁通过。

性能使用同一个 Rust 二进制，保存的迁移前解析器/读取器与当前入口交替执行，每场景每版 8 轮，共 32 个样本。每次比较完整持久投影，包括事件、去重键和检查点；所有结果相同。[原始结果](assets/2026-12-08-codex-rust-parser/benchmark-final.json)含顺序、源码/二进制哈希及每轮数据。

| 10 万条计费事件的扫描场景     | 迁移前中位耗时 | 当前中位耗时 |          变化 |
| ----------------------------- | -------------: | -----------: | ------------: |
| 仅用量记录                    |       519.0 ms |     487.4 ms | 耗时减少 6.1% |
| 每条事件前夹带 4 KiB 合成正文 |       878.9 ms |     837.7 ms | 耗时减少 4.7% |

计时覆盖固定文件读取、原始解析、去重、归属、Rust 聚合、检查点验证与结果解码；不包含目录发现、worker 启动或 GUI。Node 父进程峰值 RSS 中位数分别由 263.5 变为 289.3 MiB、由 290.1 变为 269.9 MiB，不含 Rust 子进程，不能解释为整应用内存。纯用量场景最慢样本由 545.1 变为 552.9 ms，未声称尾延迟全面改善。

初轮曾出现回退；随后将 token 事件保留在 Rust、按批回写归属、按读取块传字节、借用字段名，并用既有 `memchr` 替代逐字节查找换行。中间测量均保留，最终表只使用 `benchmark-final.json`。双方使用同一个最终 Rust 二进制，归属函数和进程生命周期相同，原始解析器和分行器分别选取保存的基线或当前源码。

之前“保留全部事件”和“1 万会话”的核心优化结果属于另一个测量边界，本次没有推翻或与其相加；本次数据只回答 Codex 原始文件扫描的迁移效果。

## 6. 用户怎么自己复核

从仓库根使用 Node 24、pnpm 12.18.0、Rust 1.100 与 GNU timeout。本机受管工具链需先将 `.dravion/orca-toolchain/node_modules/.bin` 加入 PATH，并设置 `CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo`、`RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup`，将该 Cargo 的 `bin` 加入 PATH；其他主机使用已安装的等价工具链。

```sh
timeout 900 pnpm build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline --no-run
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/codex-usage/codex-rust-resume.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts src/main/usage/rollups/rust-usage-aggregation.test.ts src/main/muse-usage/scanner-deduplication.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 120 node config/scripts/performance/rust-runtime/codex-raw-parser-benchmark.mjs --events 100000 --pairs 8 --output /tmp/tavro-codex-comparison.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

基准只创建并清理自己的临时合成文件。首次在无依赖缓存的机器上构建需先取得锁定依赖；`--offline` 不会下载依赖。整仓门禁有其他聊天的未提交改动时，不能把其失败等同于本轮定向验证失败。

## 7. 参考

迁移顺序见 [RUST-03](../milestones/RUST-03.md)，来源见 [源码登记](../source-provenance.md)。主要实现为 [Rust 原始解析](../../native/tavro-rust/crates/tavro-usage/src/codex_record.rs)、[累计差分](../../native/tavro-rust/crates/tavro-usage/src/codex_delta.rs)、[批次协议](../../native/tavro-rust/crates/tavro-usage/src/raw_record_input.rs)和[桌面扫描入口](../../src/main/codex-usage/codex-rollout-file-parse.ts)。

修改保留在 `tavro-main` 工作区，保留其他聊天已有改动。本报告不代表完整 Rust 重构或性能优化已经完成。
