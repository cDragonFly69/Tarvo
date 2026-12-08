# RUST-03 知识读取快照与兼容验证

日期：2026-12-08。范围：RUST-03 第 3.1 项及常见格式对照。

## 1. 一句话结论

知识卡片详情和来源读取已能保持同一版本，避免读取途中出现外部提交时混用旧正文与新历史，或在旧归属检查后读到替换的来源内容。常见格式和新旧实现双向读写专项通过；知识域的完整迁移验收仍未完成。

## 2. 做完了什么

详情读取现在把正文、来源元数据与修订历史放在同一 SQLite 读事务中。外部提交不会改变正在返回的版本，下一次请求可以看到更新。生产修改位于 `native/tavro-rust/crates/tavro-knowledge/src/store.rs`。

来源读取把卡片归属检查、正文读取和哈希校验放在同一快照中。搜索刷新、详情和来源共用原有事务完成与回滚入口；保存仍使用原写事务，不增加嵌套事务。

兼容脚本直接使用迁移前的 TypeScript 生产存储和当前生产桥接读取同一份合成数据库，验证双向修改、来源、修订及搜索缓存。脚本还覆盖 BOM/CRLF、块标题、显式字符串标签、Unicode 转义、未知扩展字段，以及重复键、别名、null 标题和非有限数值的拒绝。

## 3. 没做完什么

完整 YAML 标签与特殊数值、孤立 UTF-16 输入仍未穷尽。它们超出本次读取事务修复范围，未修改解析器或声明所有旧数据均已兼容；后续需要按固定旧实现逐项扩充样本，无需用户改变配置。

本次验证运行于 macOS arm64，未运行真实 Agent 应用、远程主机、移动端或 Windows/Linux，也未进行性能基准。需要相应环境才能取得这些证据；本轮无需用户提供真实知识库。

整仓门禁仍未通过。四套 TypeScript 工程通过，但 42 项检查中有 25 项失败，涉及其他改动和规则基线；选中单测 83 项通过、1 项 Gemini 回环监听因 `EPERM` 失败。本轮验证脚本的类型规则问题已修正，最终诊断没有指向本轮文件。

## 4. 证据

并发回归使用两个真实 SQLite 连接，在查询间由 authorizer 精确触发外部提交，没有依靠等待时间或模拟数据库。修复前两个用例分别返回了错误的历史版本和来源正文，修复后均通过。

| 检查            | 结果与证明范围                                             | 证据                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 修复前回归      | 2 项失败，复现混合历史与来源内容问题                       | [原失败记录](assets/2026-12-08-knowledge-snapshot-compatibility/snapshot-before.txt)                                                                                                        |
| 知识域测试      | 18 项通过，包含快照、缓存、CAS、回滚、旧库导入、路径和脱敏 | [测试记录](assets/2026-12-08-knowledge-snapshot-compatibility/knowledge-tests.txt)                                                                                                          |
| 新旧实现对照    | 36 组通过，包括 10 种 YAML 输入；仅证明所列合成样本        | [完整结果与源码哈希](assets/2026-12-08-knowledge-snapshot-compatibility/knowledge-equivalence.json)、[YAML 固定结果](assets/2026-12-08-knowledge-snapshot-compatibility/yaml-baseline.json) |
| Rust 检查与构建 | 知识 crate 的 clippy `-D warnings` 与开发运行时构建通过    | [clippy](assets/2026-12-08-knowledge-snapshot-compatibility/clippy.txt)、[构建](assets/2026-12-08-knowledge-snapshot-compatibility/build-debug.txt)                                         |

旧实现固定在 Git `972794430564d141f0a714001d9f06db35613d0b`。实际打包的 12 份源码保存到同名证据目录的 `baseline-sources/`，Node 与依赖版本、运行时 SHA-256 一并记录。首轮源码留证因临时目录别名而为空，修复为真实路径后重跑；[初轮结果](assets/2026-12-08-knowledge-snapshot-compatibility/knowledge-equivalence-initial.json)保留，不作为完整来源证据。验证脚本的初轮 lint 问题也已修正，[诊断](assets/2026-12-08-knowledge-snapshot-compatibility/lint-initial.txt)保留。

整仓门禁的失败完整保存为 [最终记录](assets/2026-12-08-knowledge-snapshot-compatibility/gate-final.txt)，原始首轮见 [初轮记录](assets/2026-12-08-knowledge-snapshot-compatibility/gate.txt)。它们包含同时进行的其他工作，不能当成本次知识修复新增失败的清单。命令与退出码、源码指纹汇总在 [验证清单](assets/2026-12-08-knowledge-snapshot-compatibility/verification.json)。

## 6. 怎么自己复核

从仓库根运行，需要 Cargo/Rust、Node 24、已安装的 pnpm 12.18.0 依赖、Git、tar 和 GNU timeout。Cargo 离线缓存必须完整；基线 Git 对象必须在本地。脚本只创建并清理自身临时数据库与源码副本，输出目录可用第二个参数指定。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --offline --locked -p tavro-knowledge -j 2 -- --test-threads=2
timeout 900 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --offline --locked -p tavro-knowledge --all-targets -j 2 -- -D warnings
timeout 900 cargo build --manifest-path native/tavro-rust/Cargo.toml --offline --locked -p tavro-rust -j 2
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs native/tavro-rust/target/debug/tavro-rust /tmp/tavro-knowledge-review
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --maxWorkers=2 --timeout=1
```

本机 Cargo 使用 `/private/tmp/tavro-rust-toolchain/cargo/bin`，对应 `CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo`、`RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup`；Node 24 位于 `.dravion/orca-toolchain/node_modules/.bin`。其他机器使用其自身工具链，不依赖这些临时路径。

## 7. 参考

需求来源为 RUST-REQ-012／R97，进度见 [RUST-03](../milestones/RUST-03.md)。实现和不变量分别见 [存储入口](../../native/tavro-rust/crates/tavro-knowledge/src/store.rs)及[快照回归](../../native/tavro-rust/crates/tavro-knowledge/src/store/read_snapshot_tests.rs)；复用来源见 [crate 来源记录](../../native/tavro-rust/crates/tavro-knowledge/SOURCE_PROVENANCE.md)。

改动留在 `tavro-main` 工作区，未提交、推送、替换已安装应用或更改真实 Agent 配置。其他聊天的已有改动保留。
