# 知识卡片 ID 字符串往返修复

日期：2026-12-09。范围：[RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)、[RUST-03](../milestones/RUST-03.md) 的 3.2。完成人为“Tavro Rust：知识与文本记忆兼容重构”聊天，配置模型 `gpt-6-astra`，推理等级 `max`；[配置记录](assets/2026-12-09-rust-knowledge-id-roundtrip/chat-metadata.json)来自聊天元数据。

## 1. 结论

合法的数字、布尔形状字符串 ID 现在能新建、读取和再次编辑。知识专项已通过；本次后续改动尚待统一构建与门禁，完整知识兼容及平台验收仍未完成。

## 2. 做完了什么

原渲染器把 ID 裸写成 YAML。新建 `0` 时，写入后的再次读取得到数字而不是字符串；旧记录中的 `'001'` 原本可读，编辑后裸写也会失败。两条真实 SQLite 回归在修复前均失败，日志保留。

生产修复只有一行：ID 复用标题、来源等字段已有的 `serde_json::to_string`，写成带引号的 YAML 字符串。普通 ID 也采用相同写法，没有增加第二套类型判断或宽松解析。已有记录的 ID 校验、修订号、事务与来源所有权继续使用原实现。

两个新增不变量覆盖 17 种 ID 的新建、关闭后重开、读取与再次编辑，以及 3 种旧引号或显式字符串标签写法。它们核对持久 YAML 的 ID 类型、解析后完整卡片、修订 before 原始文本和原始来源内容。原有完整渲染断言仅调整 ID 加引号的固定期望。

本批只修改 `native/tavro-rust/crates/tavro-knowledge/src/card.rs`、新增 `native/tavro-rust/crates/tavro-knowledge/tests/id_roundtrip.rs`，并调整 `native/tavro-rust/crates/tavro-knowledge/tests/persistence.rs`。与上批标签修复分开的[源码补丁](assets/2026-12-09-rust-knowledge-id-roundtrip/source-changes.diff)和最终快照已保存。

## 3. 没做完什么

首次在共享工作区执行 `cargo test --locked` 被清单与锁文件不一致挡住，尚未运行测试。本聊天没有修改共享 Cargo 文件，改用本域源码的临时副本验证；97 个依赖包的版本与校验和保持一致，仅裁剪无关工作区的依赖边。统一工作区构建仍需由协调聊天完成，用户无需处理临时目录。

本批不修复旧 TypeScript 写入器，也不把已有非字符串 ID 强制转成字符串；后者可能改变已有身份。标准运行时、CLI、Electron 和全仓门禁尚未针对本次 ID 改动重建验证。3.3 客户端另有任务负责，没有重复执行。

集合标签、日期/二进制对象键、孤立 UTF-16 和各平台文件语义仍有待验收或主动拒绝边界。Windows/Linux、远程、移动端和完整桌面没有本批证据，因此 3.2 保持未完成。

## 4. 证据

验证使用合成临时数据库、真实知识存储和解析器，没有接触真实用户资料。源码及测试制品指纹见[验证清单](assets/2026-12-09-rust-knowledge-id-roundtrip/verification.json)，[冻结复核](assets/2026-12-09-rust-knowledge-id-roundtrip/freeze-check.txt)确认临时副本与当前本域源码一致。

| 检查             | 结果                                               | 原始证据                                                                                |
| ---------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 共享工作区首轮   | 清单/锁不一致；测试未开始                          | [阻塞日志](assets/2026-12-09-rust-knowledge-id-roundtrip/workspace-lock-blocked.txt)    |
| 修复前实际不变量 | 2 项运行并失败：新建 `0`、编辑 `'001'`             | [失败日志](assets/2026-12-09-rust-knowledge-id-roundtrip/invariant-before.txt)          |
| 修复后本域测试   | 33 项通过，包含 2 项新增不变量；单进程硬超时 60 秒 | [测试日志](assets/2026-12-09-rust-knowledge-id-roundtrip/knowledge-tests-after.txt)     |
| Clippy           | 所有本域目标通过，`-D warnings`                    | [日志](assets/2026-12-09-rust-knowledge-id-roundtrip/knowledge-clippy.txt)              |
| 临时副本依赖     | 97 个包的版本、checksum 一致，没有新增依赖边       | [对照](assets/2026-12-09-rust-knowledge-id-roundtrip/standalone-dependency-parity.json) |

上批日期/二进制专项在修改 ID 前已封存：31 项 Rust、3 项宿主集成、Clippy 和脚本 lint 通过，独立候选 SHA-256 为 `5a7121b0dcc531739f47d44dbb5c790fcc8bac765e9a0e751ad16d1a49ac4303`。267 条分类包含 50 条路径（44 等价、6 主动拒绝）、177 条 YAML 对照（137 双向写入、1 只读、39 共同拒绝）、3 条 YAML 主动拒绝、6 条宿主 Unicode 拒绝和 31 条其他对照。新增标签固定期望 47 组中，37 组双向写入、10 组共同拒绝。

更早的数值专项为 220 条分类，已修复超大八/十六进制转换少 4096 的一次舍入问题。两批证据不能累加为独立覆盖总数，也不能称全部双向等价；267 条候选先于本次 ID 改动，不作为当前完整运行时的验收。日期/二进制报告见[标签专项](2026-12-09-rust-knowledge-tag-json.md)，数值报告见[知识语义补验](2026-12-09-rust-knowledge-semantics.md)。

## 5. 怎么复核

使用本机已缓存的 Rust 工具链。共享 Cargo 清单与锁恢复一致后，可以直接对仓库执行以下命令；这不会重建标准运行时，也不会启动桌面应用。

```sh
export PATH="/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export CARGO_BUILD_JOBS=2
export CARGO_NET_OFFLINE=true
export TAVRO_BACKGROUND_LAUNCH=1

timeout 60 cargo test --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --target-dir /private/tmp/tavro-knowledge-compat-target -- --test-threads=2
timeout 60 cargo clippy --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --all-targets --target-dir /private/tmp/tavro-knowledge-compat-target -- -D warnings
```

本次实际使用临时 crate 副本，命令与退出码保存在[命令清单](assets/2026-12-09-rust-knowledge-id-roundtrip/checks.json)。副本中的 25 份文件及哈希见[输入清单](assets/2026-12-09-rust-knowledge-id-roundtrip/standalone-inputs-after.json)，临时锁前后原件也随证据保存；这些属于有明确边界的本域验证，不能替代工作区构建。

## 6. 交接

源码、测试、报告及证据已冻结，后续统一验收由协调聊天执行。按其最新要求，本聊天没有并行编辑共享 RUST-03；已提供[可直接登记的完成记录](assets/2026-12-09-rust-knowledge-id-roundtrip/milestone-entry.md.txt)，包含完成人、配置模型、推理等级、通过项和限制。

本批复用仓库已有序列化与持久化实现，没有新增依赖或外部源码，没有提交、推送、替换安装包或修改旧证据。
