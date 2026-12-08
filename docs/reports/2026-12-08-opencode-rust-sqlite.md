# RUST-03 OpenCode 用量 SQLite 迁移

日期：2026-12-08。需求：RUST-REQ-012。范围：清单 2.4，数据库读取、原始解析、两代数据去重及聚合。

## 1. 一句话结论

OpenCode 生产用量扫描已迁入同一个 Rust 进程，旧 TypeScript 查询和行解析器已删除。真实 SQLite 对照及并发快照检查通过；最终源码下，10 万消息、1 万会话的三个合成扫描场景中，中位耗时降低 19.7%–38.5%。这是用量链路的一步，完整应用重构和整仓门禁仍未完成，没有替换日常安装包。

## 2. 做完了什么

**读取使用同一只读快照。** Rust 以只读连接和 `query_only` 打开现有数据库，从 schema 探测到累计量、现代消息、旧代消息都处于同一读事务。扫描期间其他连接提交 WAL 写入，当前扫描仍使用原快照，下一次扫描读取新值；不会创建缺失的数据库或修改表结构。

**保留两代会话的归属和计费含义。** `session_v2` 的元数据优先，旧表填补 NULL，累计 token 按列取最大值。现代消息按会话覆盖旧代消息；无法解析的现代记录仍占据对应代际身份。费用未知保留 null，已知零价保留 0，不把缺少报价当作免费。

**累计量和小时明细只算一次。** 扩展既有 Rust 聚合器为增量累加，累计量负责总账，消息补充小时明细；没有累计量的会话才由消息补入总账。保留明细完整性标志、空事件数组、日期顺序以及费用分组的加法顺序。旧扫描最多三个聚合进程，现在每库只需一个进程。

**宿主只回写身份与归属。** Rust 按批返回 sessionId、时间和 cwd，宿主复用现有工作区归属及跨库认领规则。批次目标为 128 KiB、最多 2048 个事件，原始行最多 8 MiB、单个解析事件最多 16 MiB；消息内容和 token 不再来回穿过 Node 管道。SQLite 内部查询/排序、会话集合及最终保留结果不属于批次内存上限。

取消、损坏协议、重复归属、越界日期、token 溢出及超限输入都会明确失败并回收进程，不能返回部分成功。还修复了旧 schema 查询在只有一个可用元数据列时生成单参数 `COALESCE` 的错误；独立固定断言验证保留旧目录与未知费用。

## 3. 没做完什么

**完整迁移仍在推进。** Claude/Antigravity 等其余 provider、目录发现、缓存、worker 和其余功能域仍在 RUST-03 清单中。当前数据库缓存仍按主文件 mtime/size 判断，WAL 单独变化的缓存失效属于 2.6；本阶段的事务快照不能替代缓存迁移。

**完整应用性能没有验收。** 本次基准包含数据库打开、schema 查询、原始解析、认领、归属、聚合和结果解码，不含目录发现、worker 启动或界面。RSS 只测 Node 父进程，未包括 Rust 子进程，不把此比例当作整个应用内存下降。所有输入均为合成数据，没有访问用户会话库。

**整仓门禁未通过。** 首轮查出本轮归属数组的类型推断问题，已补充明确类型；[修正后门禁](assets/2026-12-08-opencode-rust-sqlite/gate-completion.txt)四套 TypeScript 工程检查通过，本轮文件没有新诊断。42 项检查仍有 25 项失败，主要是其他 UI/报告改动、旧路径规则、导入与本地化；选中测试 82 项通过、1 项因 Gemini 协议测试监听 `127.0.0.1` 的 `EPERM` 失败。没有修改其他聊天的代码来消除这些失败。

**跨平台实机仍待验收。** 本轮专项在 macOS arm64、Node 24 上执行；启动复用已有跨平台进程封装，但 Linux/Windows、SSH/WSL 和完整桌面尚无本轮实机证据。

## 4. 验证与性能

迁移前旧实现捕获了 [8 组完整 SQLite 投影](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/opencode-sqlite.json)，包括迁移前后 schema、累计量和消息覆盖、缺少累计量、旧代保留、嵌套 JSON 字符串、负数/未知费用、扩展年份和分组浮点数。固定输出只在主动捕获时生成，测试不会重新计算旧实现答案。

Node 24 下 7 个文件、23 项专项检查通过，包含真实 Rust 进程、跨批 2050 会话、拒绝重复认领、取消后独占写入、WAL 并发写入、备份与主库来回认领、损坏 JSON/超大行/非法日期/溢出失败，以及 Codex/Muse 共享协议回归。最终源码日志见 [Node](assets/2026-12-08-opencode-rust-sqlite/node-tests-final.txt)。Rust 28 项测试、clippy `-D warnings` 和 release 构建通过，最终源码日志分别为 [测试](assets/2026-12-08-opencode-rust-sqlite/rust-tests-final.txt)、[clippy](assets/2026-12-08-opencode-rust-sqlite/clippy-final.txt)与 [构建](assets/2026-12-08-opencode-rust-sqlite/build-final.txt)。

每个扫描场景包含 10 万消息和 1 万会话，每版各 8 轮，顺序交替；两版使用同一个 Rust 二进制，全部 48 个完整结果哈希一致。旧实现为本阶段开始前已完成流式改造的 TS 扫描器，避免把此前移除全量数组的收益再次计入。

基准之后仅补充宿主类型注解；[类型修正证据](assets/2026-12-08-opencode-rust-sqlite/type-only-fix.json)验证修正前后移除空白的编译 JavaScript 完全相同，Rust 二进制未变，因此保留原始基准而未重新挑选性能样本。

| 场景                  | 旧中位耗时 | 新中位耗时 | 耗时减少 | 父进程 RSS：旧 / 新 |
| --------------------- | ---------: | ---------: | -------: | ------------------: |
| 只有消息              |   872.2 ms |   605.8 ms |    30.5% |   304.6 / 299.5 MiB |
| 累计量加消息          |  1037.8 ms |   638.3 ms |    38.5% |   362.1 / 298.4 MiB |
| 每条消息含 4 KiB 正文 |  2081.2 ms |  1671.2 ms |    19.7% |   307.2 / 299.6 MiB |

三个场景父进程 RSS 中位数分别下降 1.7%、17.6%、2.5%。最慢样本分别由 984.7→638.3 ms、1070.8→661.7 ms、2467.9→1719.0 ms。全部样本、顺序、负载及源码/二进制指纹见 [最终源码基准](assets/2026-12-08-opencode-rust-sqlite/benchmark-verified.json)。修改共享聚合器前的 [首次完整基准](assets/2026-12-08-opencode-rust-sqlite/benchmark-final.json)中位耗时降低 22.3%–40.1%，结果也全部等价；[1 万消息冒烟结果](assets/2026-12-08-opencode-rust-sqlite/benchmark-smoke.json)单独保留，没有混入正式统计。

共享聚合器的独立回归使用同一当前宿主，比较固定 Git 基线 `4a2272d478` 构建的旧 Rust 运行时和当前运行时，覆盖普通会话、保留全部事件及 1 万会话。测量包含 Node 管道输入与结果解码，并非只计 Rust 运算。该基线早于本聊天原始解析迁移，比较不能单独归因于 OpenCode 改动。

初轮 1 万会话中位数由 203.9→216.6 ms，慢 6.2%；把消息覆盖统计移出通用会话对象后为 204.2→215.7 ms，仍慢 5.6%。两轮全部完整输出哈希一致，初轮与中间测量分别保留为 [初轮](assets/2026-12-08-opencode-rust-sqlite/core-regression.json)和 [中间复测](assets/2026-12-08-opencode-rust-sqlite/core-regression-final.json)。最终还移除了通用聚合路径上的运行时分支，结果如下。

最终将有无消息补充按编译期参数区分，并内联通用累加方法。[最终聚合回归](assets/2026-12-08-opencode-rust-sqlite/core-regression-specialized.json)的 48 个完整结果哈希一致，普通 100 会话中位数 156.9→163.0 ms，慢 3.9%；保留全部事件 243.9→245.6 ms，慢 0.7%；1 万会话 213.0→215.7 ms，慢 1.3%。父进程 RSS 基本相近，1 万会话增长 2.2%。不能宣称所有聚合场景性能改善，早期已实现的核心提速与本轮数据库扫描提速分别看待。

## 5. 用户怎么复核

从仓库根使用 Node 24、pnpm 12.18.0、Rust 1.100 和 GNU timeout。本机工具链目录为 `.dravion/orca-toolchain/node_modules/.bin`、`/private/tmp/tavro-rust-toolchain/cargo/bin`；设置相应 PATH、CARGO_HOME 和 RUSTUP_HOME。其他主机使用兼容的已安装工具链与锁定依赖。

```sh
timeout 900 pnpm build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline --no-run
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/opencode-usage/opencode-rust-sqlite.test.ts src/main/opencode-usage/rolling-message-usage.test.ts src/main/usage/rollups/rust-usage-aggregation.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts src/main/codex-usage/codex-rust-resume.test.ts src/main/muse-usage/muse-rust-records.test.ts src/main/muse-usage/scanner-deduplication.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node config/scripts/performance/rust-runtime/opencode-sqlite-benchmark.mjs --events 100000 --sessions 10000 --pairs 8 --output /tmp/tavro-opencode-comparison.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

基准脚本仅创建并清理自身合成数据库，每个 worker 硬超时 60 秒。`capture-opencode-sqlite-fixtures.mjs` 用于主动重新捕获基线，日常验证不要执行它覆盖固定期望。构建与测试分别计时，测试进程最多 60 秒。

## 6. 参考

需求见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)，执行清单见 [RUST-03](../milestones/RUST-03.md)，来源见 [登记](../source-provenance.md)。命令、退出码和指纹保存在 [verification.json](assets/2026-12-08-opencode-rust-sqlite/verification.json)，工作区源码快照见 [source-changes.patch](assets/2026-12-08-opencode-rust-sqlite/source-changes.patch)。主要入口为 [SQLite 读取](../../native/tavro-rust/crates/tavro-usage/src/opencode_sqlite.rs)、[schema 合并](../../native/tavro-rust/crates/tavro-usage/src/opencode_schema.rs)、[原始行解析](../../native/tavro-rust/crates/tavro-usage/src/opencode_record.rs)和 [宿主归属桥接](../../src/main/opencode-usage/rust-opencode-database.ts)。

修改保留在 `tavro-main` 共享工作区；其他聊天的 UI、账号与协议改动未被覆盖。本轮没有提交、推送、安装或打开调试浏览器。
