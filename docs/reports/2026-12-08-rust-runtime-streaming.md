# Rust 重构清单与运行边界改造

日期：2026-12-08。需求为 RUST-REQ-012，执行阶段为 RUST-03。

## 一句话结论

完整重构清单已经建立，首批管道与流式读取改造已落地并通过专项验证；完整 Rust 迁移尚未完成，整仓门禁也仍有失败项。

## 做完了什么

全量重构分为十个有验收标准的功能域，按运行边界、用量、知识、会话数据、工作区、执行运行时、模型账号、工具自动化、远程移动、桌面发布推进。清单中只勾选已有代码和证据的子项，当前完成 1.1–1.4 与 2.1，见 [执行清单](../milestones/RUST-03.md)。

大批量用量输入不再持续塞入 Node 管道队列。调用方逐条等待写入背压，8 MiB 以上的单条事件明确拒绝；输入失败、提前退出或损坏结果都会报错。已经开始汇总的请求仍可取消，取消返回前等待子进程关闭，避免错误地返回空成功。

Muse 和 OpenCode 边读边送入 Rust，移除了完整的归属事件数组。OpenCode 的 SQLite 查询也从 `all()` 改为游标迭代，保留新旧表代际优先级，以及累计量、时间戳消息和尚未写入累计量的消息语义。Codex 只有在真实 Rust 汇总成功后才提交去重占用。

知识与用量进程均使用仓库现有的跨平台进程封装。Rust README 已改为主仓库的真实目录、验证命令与当前状态，CLI 不再声称桌面尚未接入；完整桌面替换标识仍为 false。

## 没做完什么

原始 Codex/Muse 记录解析、OpenCode 数据库读取的 Rust 实现，以及其他功能域仍待迁移。当前完成的是运行边界和输入路径，不能据此声称完成全功能重构。下一项是 RUST-03 的 2.2，需保留累计 token 差分、副本去重和增量检查点的不变量；不需要用户重新授权同一项重构。

整仓门禁复跑后仍是 42 项中 24 项失败。类型检查、选中单测和本轮定向 lint 通过；失败集中在其他未提交界面改动、旧目录对应的规则基线、导入边界、本地化及 React 编译规则。完整日志保留，当前不具备宣称整个仓库可发布的依据，1.5 因而没有勾选。

本轮未执行 Windows/Linux 实机、GUI、打包安装或真实用户数据验证，也没有提交或推送。上述功能需要各自后续阶段的代码与实测证据，不能用本机核心测试代替。

## 证据

最终跨进程性能测量使用 Node 24、同一个 Rust release 二进制、固定合成事件和 Git 基线 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 的旧桥接。每版每项 8 轮，串行交替执行，共 48 个样本；每次比较完整序列化结果的 SHA-256，全部一致。

| 10 万事件场景 | 原桥接中位耗时 | 本轮中位耗时 | 耗时减少 | Node 原峰值 RSS | Node 本轮峰值 RSS | RSS 减少 |
| ------------- | -------------: | -----------: | -------: | --------------: | ----------------: | -------: |
| 100 会话聚合  |       136.3 ms |     115.4 ms |    15.3% |      196.44 MiB |         63.73 MiB |    67.6% |
| 保留全部事件  |       218.2 ms |     194.6 ms |    10.8% |      296.51 MiB |        184.68 MiB |    37.7% |
| 1 万会话聚合  |       194.4 ms |     171.6 ms |    11.7% |      254.68 MiB |        129.48 MiB |    49.2% |

耗时包含 Node 事件生成、管道输入、Rust 汇总与 JSON 解码；RSS 只统计调用方进程，在输出哈希计算前读取。它不包含 Rust 子进程 RSS、原始 provider 扫描或桌面渲染，不能与之前 Rust CLI 的收益直接相加。100 会话场景的本轮最慢样本为 164.4 ms，仍高于旧桥接的 140.3 ms，不宣称尾延迟全面改善。

| 检查      | 结果与证据                                                                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust      | 22 项测试、clippy 全通过：[命令回执](assets/2026-12-08-rust-runtime-streaming/rust-checks.json)、[测试日志](assets/2026-12-08-rust-runtime-streaming/rust-tests.log)  |
| Node 24   | 5 文件/12 项通过，覆盖真实子进程背压/取消/异常、Rust 聚合等价、知识持久化、Muse 去重和 OpenCode 代际：[日志](assets/2026-12-08-rust-runtime-streaming/node-tests.log) |
| 构建      | Rust release 与桌面运行时输出成功：[日志](assets/2026-12-08-rust-runtime-streaming/build.log)                                                                         |
| 最终性能  | 参数、全部样本、源码及二进制指纹：[完整 JSON](assets/2026-12-08-rust-runtime-streaming/pipe-benchmark-final.json)                                                     |
| 本轮 lint | 9 个修改的代码文件零告警/错误，退出码 0：[日志](assets/2026-12-08-rust-runtime-streaming/lint.log)                                                                    |
| 整仓门禁  | 类型检查与选中单测通过，24 项其他检查失败：[复跑日志](assets/2026-12-08-rust-runtime-streaming/gate-final.log)                                                        |

最初的协议测试曾依赖 Bun 的 `writableNeedDrain` 属性，与 Node 实现表现不同；已改为直接验证生产者停止拉取、恢复后完整字节无丢失这个业务不变量。保留初轮性能、最终复测和第一次门禁记录，没有覆盖慢样本或失败日志。

## 用户怎么自己复核

从仓库根执行，需 Node 24、pnpm 12.18.0 和 Rust 1.100 或兼容工具链。基准使用本机平台构建产物，默认不会读取真实日志或账号。

```sh
timeout 900 pnpm build:rust-runtime
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/usage/rollups/rust-usage-lifecycle.test.ts src/main/usage/rollups/rust-usage-aggregation.test.ts src/main/muse-usage/scanner-deduplication.test.ts src/main/opencode-usage/rolling-message-usage.test.ts src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node config/scripts/performance/rust-runtime/rust-usage-pipe-benchmark.mjs --events 100000 --pairs 8 --baseline-ref 4a2272d478fb2c17203dcc7d359fdafb8f7e33ea --output /tmp/tavro-rust-pipe-recheck.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

最后一条当前预计仍因报告所列仓库问题退出非零。基准 JSON 同时记录 Node 版本、平台、顺序、输入规模和源码指纹，重跑后按同一口径比较。

## 参考

需求与状态见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)、[RUST-03 完成记录](../milestones/RUST-03.md)和[源码复用登记](../source-provenance.md)。核心改动为 [用量适配器](../../src/main/usage/rollups/rust-usage-aggregation.ts)、[Codex 扫描](../../src/main/codex-usage/codex-rollout-file-parse.ts)、[Muse 扫描](../../src/main/muse-usage/scanner.ts)、[OpenCode 扫描](../../src/main/opencode-usage/scanner.ts)和[SQLite 迭代](../../src/main/opencode-usage/opencode-usage-row-queries.ts)。
