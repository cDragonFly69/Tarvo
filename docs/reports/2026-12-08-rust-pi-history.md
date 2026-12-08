# RUST-03 Pi 历史活动分支 Rust 重构报告

日期：2026-12-08。范围：RUST-REQ-012、RUST-03 第 4.1 项。

## 1. 一句话结论

Pi 历史的活动分支和压缩选择已迁入 Rust，原有消息、顺序和来源校验保持一致。合成完整调用链的三个场景均提速，但大正文的宿主内存仍增加；会话域其余功能和整仓验收没有完成。

## 2. 做完了什么

**历史选择。** 私有临时 SQLite 保存完整分支树，沿最后有效记录的父链选择当前历史。最近一次压缩先输出摘要，再保留指定祖先范围和后续消息；Pi v1 的解析后索引及 v2+ 身份、重复和环路拒绝沿用原规则。旧 TypeScript 索引算法已删除，正文和持久身份继续由已有解码器处理。

**有界导入与回收。** 读取每个文件块后等待 Rust 管道排空；每页最多 256 行、原始文本目标 128 KiB，单条最多 16 MiB。取消会等待真实子进程退出；协议截断、超限和失败不会变成成功的空历史。来源仍在投影发布前验证，journal 的持久格式和所有权未迁移。

**兼容与性能。** 旧生产实现生成 17 组固定输出，覆盖分支、压缩、v1、缺失父节点、重复/环路、Unicode、孤立 UTF-16、深嵌套和重复 JSON 键。正文原样通过 Rust；索引字段使用与原 Node SQLite 相同的孤立 surrogate 替换语义。移除主线程 18 处同步 SQLite 旧基线。

## 3. 没做完什么

journal 持久化、修订、索引、搜索、恢复及其他 provider 历史仍使用现有宿主实现，属于第 4.2/4.3 项。这个子项没有覆盖这些功能，无需用户调整配置即可继续按清单推进。

大正文场景的 Node 峰值 RSS 中位数增加 15.4%；子进程 RSS 没有计入，因此不能声称全应用内存下降。此次测量包括文件读取、分支索引、投影、消息解码与完整结果哈希，不包括 journal 写入或桌面操作。Windows/Linux、远程和移动端缺少实机证据。

整仓最终检查仍有 25/44 项失败，涉及其他工作和既有规则基线；四套类型工程通过，选中单测 83 通过、1 项 Gemini 回环监听因 `EPERM` 失败。修正本轮脚本 lint 和失效 SQLite 基线后，最终诊断没有指向本轮文件。未提交、推送或替换日常安装包。

## 4. 证据

测试调用真实实现和真实 Rust 子进程，所有输入均为合成数据。仓库测试脚本会分派 Bun/Node worker，因此另以 Node 24 直接运行相同三个文件，16 项均通过，见 [直接 Node 记录](assets/2026-12-08-rust-pi-history/node-test-node-runtime.txt)。没有读取用户会话、凭据或数据库。

| 验证        | 结果                                                                               | 持久证据                                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust 不变量 | 5 项通过：父链、最近压缩、v1 索引、行/字节分页、拒绝和协议截断                     | [测试日志](assets/2026-12-08-rust-pi-history/rust-test-final.txt)                                                                                                                         |
| Node 专项   | 3 文件/16 项通过；含 17 组固定输出、600 行跨页、大记录、来源验证、原偏移与取消回收 | [测试日志](assets/2026-12-08-rust-pi-history/node-test-final.txt)、[固定样本](../../native/tavro-rust/crates/tavro-history/tests/fixtures/pi-history.json)                                |
| 静态与构建  | clippy `-D warnings`、本轮 lint、macOS arm64 release 构建通过                      | [clippy](assets/2026-12-08-rust-pi-history/clippy-final.txt)、[lint](assets/2026-12-08-rust-pi-history/lint-final.txt)、[构建](assets/2026-12-08-rust-pi-history/release-build-final.txt) |
| 整仓门禁    | 25/44 失败，类型通过；本轮无新增诊断                                               | [最终日志](assets/2026-12-08-rust-pi-history/gate-final.txt)                                                                                                                              |

每场景每版预热一次，然后 8 轮交替执行；48 个完整消息、身份、字节消费和顺序的 SHA-256 全部相同。中位数取排序后中间两个样本的平均值，p95 使用 nearest rank。

| 场景                         | 旧 TS 中位耗时 | Rust 中位耗时 | 耗时减少 | Node RSS 变化 |
| ---------------------------- | -------------: | ------------: | -------: | ------------: |
| 10 万消息与 2 万旁支         |      1037.1 ms |      762.5 ms |    26.5% |        -15.6% |
| 同量历史，压缩后保留约千条   |       685.4 ms |      431.9 ms |    37.0% |        -12.2% |
| 2 万条 4 KiB 正文与 4 千旁支 |       920.1 ms |      728.2 ms |    20.9% |        +15.4% |

完整样本见 [最终基准](assets/2026-12-08-rust-pi-history/benchmark-final.json)，标准中位数汇总见 [统计校正](assets/2026-12-08-rust-pi-history/benchmark-summary.json)。初版摘要采用偶数样本的下中位数；原始样本保留不改，只重新计算摘要。脚本已改为标准中位数，测量代码和数据没有改变。

首轮使用 1 MiB 分页，大正文耗时和内存回退；改为 128 KiB 后复测和最终测量均提速，父进程内存仍高于旧版。保留 [初轮](assets/2026-12-08-rust-pi-history/benchmark-initial.json)与[分页复测](assets/2026-12-08-rust-pi-history/benchmark-pages.json)，不以最终数据覆盖失败。Rust 初轮 clippy 的可选值解包及测试夹具中的孤立 UTF-16 读取问题已修正，原日志保留。

首轮门禁覆盖了并行中的 Claude 新协议，却指定较早的独立二进制，造成额外五项协议失败；最终取消路径覆盖、由现有脚本重建当前运行时后，这五项通过。比较 [首轮](assets/2026-12-08-rust-pi-history/gate-initial.txt)与最终门禁可复核，不能把此环境不匹配称为 Claude 回归。

测量使用的 Rust 二进制 SHA-256 为 `83328a3eb249a42b5306d98c5575f0cd6683eb8b1fbf8804e526c7a8291885f4`。测量后的宿主源码哈希全部一致；[完整性检查](assets/2026-12-08-rust-pi-history/measurement-integrity.json)、[基线源码](assets/2026-12-08-rust-pi-history/baseline-sources/)、[参与测量的仓内源码](assets/2026-12-08-rust-pi-history/measured-sources/)及[验证清单](assets/2026-12-08-rust-pi-history/verification.json)均持久保留。

## 6. 怎么自己复核

从仓库根运行，准备 Node 24、pnpm 12.18.0、Rust 1.100、GNU timeout 和已安装的锁定依赖。构建当前运行时后再测，避免宿主与二进制协议版本不一致；脚本只创建并清理自己的临时文件。

```sh
timeout 900 cargo build --release --manifest-path native/tavro-rust/Cargo.toml --locked -p tavro-rust
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --locked -p tavro-history
timeout 900 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --locked -p tavro-history --all-targets -- -D warnings
TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/release/tavro-rust" TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/native-chat/agent-session-journal/history-import/journal-pi-history.test.ts src/main/native-chat/transcript-streaming/transcript-stream-lines.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts --maxWorkers=2
TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/release/tavro-rust" PI_BENCH_ROUNDS=8 PI_BENCH_OUTPUT=/tmp/pi-history-review.json timeout 900 node config/scripts/performance/rust-runtime/pi-history-benchmark.mjs
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

本机独立构建使用 `/private/tmp/tavro-history-target`，Cargo 与 Rustup 缓存在 `/private/tmp/tavro-rust-toolchain`。这些临时二进制可以重建，报告不依赖它们作为唯一证据。Windows 使用对应 `.exe` 路径并提供 timeout 兼容入口。

## 7. 参考

执行入口是 [RUST-03 第四项](../milestones/RUST-03.md)，协议与限制见 [Rust README](../../native/tavro-rust/README.md)，复用记录见 [来源登记](../source-provenance.md)。核心位于 [tavro-history](../../native/tavro-rust/crates/tavro-history/src/pi_branch.rs)，生产适配位于 [Pi collector](../../src/main/native-chat/agent-session-journal/history-import/journal-pi-active-branch.ts)。

三路分工继续保持：原聊天推进 Claude 用量，本聊天完成 Pi 子项，知识聊天已完成同一快照读取修复并继续兼容工作。各自的完成范围以独立报告和实际验证为准；本轮改动保留在 `tavro-main`，不覆盖其他聊天的工作。
