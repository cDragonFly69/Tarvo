# Claude 跨文件合并与报表范围聚合

Claude 的跨文件累计、受保护缓存重建和范围聚合已接入 Rust，兼容检查通过；纯累计量合并仍明显变慢，因此这项重构尚未验收完成。

## 做完了什么

跨文件会话及每日总量复用单文件投影的 Rust 聚合器，旧 TS 聚合循环已移除。保留首次位置、最后非空模型、稳定排序、小数累计顺序、TTL 和长上下文份额。历史事件在宿主按原输入顺序复制和过滤，不重复传输；持久格式仍为原对象结构。

24 小时报表内部改为异步，单个子进程同时生成会话、每日和小时桶。模型小时曲线复用这批桶，消除每个模型再次扫描事件。对外 service 原本就是异步契约，价格表和最终展示行仍由原宿主生成。

缓存继续复用原有容量限制，并增加进行中查询复用、源数组代际检查和失败清理。扫描更新后，旧查询可以返回它所读取的快照，但不能覆盖新缓存。旧缓存重建失败保留开关和已验证源文件，并显示明确错误。

## 没做完什么

纯累计量合并仍有第二次子进程传输，其开销超过旧内存循环，当前测量慢 142.1%。紧凑输入与输出已减少开销，但尚未消除根因；后续需将跨文件累计并入持有文件投影的 Rust 生命周期，避免把已回传的总量再次序列化。RUST-03 的 2.5b.2、2.5b 和完整用量域均保持未勾选，不需要用户补充授权。

Node 父进程内存三个场景都增加，且尚未计入 Rust 子进程。没有验证完整扫描到 UI 的延迟、全应用内存、Windows/Linux、远程或移动端。其余 provider 和整链缓存仍按原清单待办，本轮没有修改 Pi/知识领域实现，也没有替换日常安装包。

最终整仓门禁为 23/54 项失败，四套类型工程通过，81 项选中单测通过、1 项 Gemini 回环监听 `EPERM` 失败；未报告本轮源码的新诊断。初轮为 25/44 项失败、82 项选中测试通过和 2 项 Gemini 失败，其中另一个是并行修改期间的 `assert is not defined`。检查集合随并行门禁修复改变，不能把数量差异当成本轮修复成果。

## 性能与证据

基准比较冻结的 2.5b.1 生产实现与本轮实现，输入为 10 万条合成事件、1 万会话、10 个文件投影。每个场景每版 8 轮，交替执行，48 个完整输出 SHA-256 一致；时间包含新子进程启动、管道传输和聚合，不包含夹具加载、文件发现、价格展示或 UI。

| 场景             | 旧中位耗时 | 新中位耗时 |    耗时变化 | 旧/新 Node 峰值 RSS |
| ---------------- | ---------: | ---------: | ----------: | ------------------: |
| 纯累计量合并     |    37.5 ms |    90.8 ms | 增加 142.1% |   257.8 / 292.7 MiB |
| 保留全部事件合并 |   142.0 ms |   114.8 ms |  减少 19.2% |   429.0 / 469.5 MiB |
| 报表范围聚合     |   169.2 ms |   140.6 ms |  减少 16.9% |   385.5 / 388.5 MiB |

中位数采用中间两值均值。纯累计量 p95 从 38.4 增到 172.4 ms，保留事件从 144.2 降到 117.1 ms，范围聚合从 171.9 降到 142.9 ms。RSS 是工作进程从启动到计时结束的峰值，包含夹具加载，不包含 Rust 子进程，也不是常驻内存。各阶段百分比不能相加，这不是最初通用用量基准的重测。

结果、命令、源码及运行时指纹集中在 [验证清单](assets/2026-12-08-claude-rust-rollups/verification.json)。具体证据如下。

- [最终基准与全部原始样本](assets/2026-12-08-claude-rust-rollups/benchmark-final.json)：三个场景的完整输出、时间和父进程 RSS。
- [Node 专项](assets/2026-12-08-claude-rust-rollups/node-tests-final.txt)：13 文件、38 项通过，覆盖固定旧结果、恢复、字段/计数溢出、窗口边界、异步代际与其他 provider 回归。
- [Rust 专项](assets/2026-12-08-claude-rust-rollups/rust-tests-final.txt)：用量 crate 13 项通过；[clippy](assets/2026-12-08-claude-rust-rollups/clippy-final.txt) 与 [release 构建](assets/2026-12-08-claude-rust-rollups/build-final.txt)通过。
- [冻结源码清单](assets/2026-12-08-claude-rust-rollups/baseline.json)与 [14 组合并、4 组查询固定期望](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-rollups.json)：新实现没有参与生成期望。
- [首次失败](assets/2026-12-08-claude-rust-rollups/tests-initial.txt)：捕获脚本对重复对象的小时映射写错。随后只修正输入映射，全部固定期望保持不变，原夹具保存在 `fixture-initial.json`。
- [初版](assets/2026-12-08-claude-rust-rollups/benchmark-initial.json)、[紧凑输入](assets/2026-12-08-claude-rust-rollups/benchmark-compact-input.json)、[紧凑输出](assets/2026-12-08-claude-rust-rollups/benchmark-compact-output.json)：保留回退和优化过程，初版规模不同，不能直接作最终比例。
- [最终门禁](assets/2026-12-08-claude-rust-rollups/gate-final.txt)：完整失败列表单独保留，未修改其他领域来制造通过记录。

## 自己复核

在仓库根使用 Node 24、pnpm 12.18.0、Rust 1.100 和 GNU timeout。此机器的工具链如下；其他机器改为已有工具链路径。输入仅为合成夹具。

```sh
export PATH=/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 node config/scripts/native-build/build-rust-runtime.mjs
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml -p tavro-usage --locked --offline --no-run
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml -p tavro-usage --locked --offline
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/claude-usage/claude-rust-rollups.test.ts src/main/usage/reporting/range-query/usage-window-accounting.test.ts src/main/usage/reporting/range-query/usage-snapshot-cache.test.ts --maxWorkers=2
timeout 900 node config/scripts/performance/rust-runtime/claude-rollup-benchmark.mjs --records 100000 --sessions 10000 --pairs 8 --runtime native/tavro-rust/.build/darwin-arm64/tavro-rust --output /private/tmp/tavro-claude-rollups-review.json
timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

基准会自动核对冻结源码和每个完整结果，失败即中止，不覆盖本报告的历史证据。没有运行中的测试子进程或新调试浏览器需要用户回收。

## 参考

本轮归属 [RUST-03 2.5b.2](../milestones/RUST-03.md)，需求为 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)。生产入口是 [扫描器](../../src/main/claude-usage/scanner.ts)、[缓存恢复](../../src/main/claude-usage/persisted-projection-validation.ts)与 [Claude Store](../../src/main/claude-usage/store.ts)，Rust 实现见 [跨文件/范围入口](../../native/tavro-rust/crates/tavro-usage/src/claude_aggregation.rs)。

共享 Cargo/CLI 中的 Pi 接入保持。CLI 新增 `claude-rollups` 后已结束编辑；生产开发运行时已重建，后续集成须重新核对指纹。未提交、推送或替换安装包。
