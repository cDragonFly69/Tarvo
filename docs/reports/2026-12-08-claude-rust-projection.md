# Claude 文件聚合与增量投影迁入 Rust

## 结论

Claude 单文件扫描已由同一 Rust 进程完成解析、去重、聚合和增量修正，完整结果保持一致。本轮五类合成场景的中位耗时均下降，但完整应用重构和整仓门禁仍未完成。

## 做完了什么

去重后的原始 turn 不再整批回传 Node。Rust 先读取宿主指定的快照字节范围，只返回去重键和唯一的时间戳、路径、模型；宿主回写认领、归属、模型阈值后，Rust 返回最终投影。保留事件采用紧凑数组传输，宿主还原为原持久结构。

增量恢复保留首次元数据、逐列 token 最大值、原会话/位置修正、TTL、长上下文份额、零缓存次数及稳定顺序。恢复种子的 JSON 解析启用精确浮点往返，修复初轮小数 token 的末位舍入差异。价格与模型别名仍由原 TS 价格表统一管理，持久投影版本仍为 3。

子进程继续复用原有背压、超时、输出上限和取消逻辑。并发读文件期间任一文件失败，所有已打开的投影进程都会回收；损坏、截断或冲突协议不能返回部分成功。保留窗口按每个文件投影开始时的时间统一解释。

## 性能结果

相对于本轮开始时的 2.5a 生产实现，使用 10 万原始行、1 万会话，每场景每版各 8 轮交替执行。80 个完整投影、文件边界和检查点结果哈希一致；统计包含文件读取、子进程启动、解析、去重、归属、聚合、输出解码和完整性计算。

基线使用冻结的 2.5a 宿主源码，两版共用本轮 Rust 二进制。基线调用保留的 `claude-records`，当前调用 `claude-projection`；源码和运行时指纹随每轮数据保存。

| 场景                   | 迁移前中位耗时 | 当前中位耗时 | 耗时减少 | Node 峰值 RSS 中位数，前 / 后 |
| ---------------------- | -------------: | -----------: | -------: | ----------------------------: |
| 纯用量，历史事件不保留 |       366.1 ms |     322.3 ms |    12.0% |             315.0 / 165.4 MiB |
| 保留全部事件，1 万会话 |       536.9 ms |     469.2 ms |    12.6% |             382.6 / 353.9 MiB |
| 每轮五次流式修订       |       242.5 ms |     226.7 ms |     6.5% |             197.9 / 144.5 MiB |
| 每行 4 KiB 正文        |       736.5 ms |     669.6 ms |     9.1% |             392.3 / 363.2 MiB |
| 每条记录时间戳不同     |       544.2 ms |     538.7 ms |     1.0% |             382.7 / 376.1 MiB |

修订场景实际为 2 万唯一 turn，其余为 10 万，不能横向直接比较。纯用量 p95 为 418.7 / 429.4 ms，未改善；保留全部事件 p95 为 657.3 / 554.1 ms。时间戳全部不同的场景接近持平，不能据此宣称所有真实会话都有显著提速。

RSS 仅测量 Node 父进程，不包含 Rust 子进程，不能作为整个应用内存下降的证据。目录发现、扫描 worker、跨文件合并、UI 和大型增量恢复的耗时不在本次性能测量内。以上比例不能与前一阶段百分比相加，也不代表最初两项通用聚合基准的重新测量。

## 没做完什么

Claude 跨文件合并、缓存重建与同步报表范围查询仍调用 TS 聚合函数，已列为 RUST-03 2.5b.2；整个 2.5b 继续未勾选。Antigravity、Devin/动态插件及其他功能域保持待办，继续按清单实施不需要用户额外授权。

整仓门禁仍有 25/42 项失败，涉及其他聊天的界面改动、历史路径规则、导入边界、本地化等。选中单测 74 项通过、1 项 Gemini 回环监听因 `listen EPERM 127.0.0.1` 失败；没有改动其他工作来制造通过。四套 TypeScript 工程通过，本轮文件在最终门禁中无新增诊断。

本次只验证 macOS arm64 运行时，没有验证完整 Electron 应用、Windows/Linux 实机或替换日常安装包。没有创建分支、提交或推送。

## 证据

固定输出在迁移前采集，共 12 组输入、14 次完整投影，覆盖修订、非法日期、归属、fork 拒绝、旧状态恢复和小数累加。测试不会重新生成期望结果；初轮浮点差异及修复后的日志均保留。

- [固定投影夹具](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-projection.json)；[专项 Node 验证](assets/2026-12-08-claude-rust-projection/node-tests-compact.txt)：10 文件、31 项通过。
- [Rust 验证](assets/2026-12-08-claude-rust-projection/rust-tests.txt)：32 项通过；[clippy](assets/2026-12-08-claude-rust-projection/clippy-final.txt) 和 [release 构建](assets/2026-12-08-claude-rust-projection/build-final.txt) 通过。
- [最终完整基准](assets/2026-12-08-claude-rust-projection/benchmark-final.json)、[初版测量](assets/2026-12-08-claude-rust-projection/benchmark-initial.json) 和 [初轮浮点差异](assets/2026-12-08-claude-rust-projection/node-tests-initial.txt)。
- [最终门禁](assets/2026-12-08-claude-rust-projection/gate-completion.txt)、[命令与指纹](assets/2026-12-08-claude-rust-projection/verification.json)、[本阶段变化补丁](assets/2026-12-08-claude-rust-projection/source-changes.patch) 和 [逐文件比较基线](assets/2026-12-08-claude-rust-projection/source-changes-bases.json)。

初版原样返回保留事件，四场景中位耗时减少 1.2%–11.7%；之后压缩最终事件传输，得到上表结果。初版源码和原始样本保留，不覆盖先前报告。Rust 二进制 SHA-256 为 `4fdc496581f2b86a00511ed81894d1e9927280d673077ce48c9abf6899ac5d2c`。

## 自己复核

在仓库根目录使用 Node 24、pnpm 12.18.0、当前 Rust 工具链及 GNU timeout。先构建运行时，再运行测试；测试进程硬超时为 60 秒，编译单独执行。基准只生成临时合成文件，不读取个人会话。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
timeout 900 pnpm build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline --no-run
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/claude-usage/claude-rust-records.test.ts src/main/claude-usage/rolling-usage-resume.test.ts src/main/claude-usage/source-cache-compression.test.ts src/main/claude-usage/worktree-change-rescan.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node config/scripts/performance/rust-runtime/claude-projection-benchmark.mjs --records 100000 --sessions 10000 --pairs 8 --output /tmp/tavro-claude-projection.json
```

本机 Node/Pnpm 的 PATH 前缀为 `.dravion/orca-toolchain/node_modules/.bin`，Rust 的 `CARGO_HOME` / `RUSTUP_HOME` 分别为 `/private/tmp/tavro-rust-toolchain/cargo` 和 `/private/tmp/tavro-rust-toolchain/rustup`。这些仅是本机工具链位置，不是证据存放处。不要在常规验证时执行带 `--capture` 的固定期望生成器。

## 参考

本项追溯至 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208) 和 [RUST-03 清单](../milestones/RUST-03.md)。宿主入口是 [文件投影](../../src/main/claude-usage/transcript-usage-projection.ts)，Rust 入口是 [字节范围协议](../../native/tavro-rust/crates/tavro-usage/src/claude_projection_input.rs)，复用范围见 [来源登记](../source-provenance.md)。
