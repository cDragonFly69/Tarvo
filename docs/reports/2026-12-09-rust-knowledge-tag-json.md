# 知识 YAML 日期与二进制标签兼容修复

日期：2026-12-09。范围：[RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)、[RUST-03](../milestones/RUST-03.md) 的 3.2 知识格式兼容。分支保持 `tavro-main`；本批不提交、不推送、不替换日常安装包。

## 1. 结论

个人记忆中的日期、二进制标签现在能按旧实现的 JSON 结果保留并继续编辑，专项验证通过。仍有明确拒绝的兼容边界，完整产品验收未完成；不能据此宣布知识域完整迁移。

## 2. 做完了什么

旧实现会把 `!!timestamp` 解析成 Date、把 `!!binary` 解析成 Buffer，再通过原卡片写入器的 `JSON.stringify` 持久化。修复前，Rust 一律拒绝这两类标签。本批先固定旧解析、JSON 转换、写回原文和再次读取结果，再修复同一条生产解析路径。

日期写回为 UTC 毫秒字符串，二进制写回为 `{"type":"Buffer","data":[...]}`。日期保留旧版的省略时间、时区、0–99 年调整、日期字段溢出、小数秒和扩展年份行为；二进制保留 Node Buffer 的 URL 字母表、缺省补位、忽略非字母字符、提前 padding 与 UTF-16 低字节行为。这些是旧格式兼容规则，不是新增容错默认值。

转换只用于 `personalMemory` 内部和保留原文的未知扩展字段。标题、创建时间等已知字段继续按原类型拒绝，整个 `personalMemory` 不能直接是日期或二进制值。标签用于集合时沿用旧版集合语义；别名和重复键仍拒绝，修订 before 原文继续逐字保留。

实现复用原 scanner、serde_yaml、chrono 和现有卡片写入器，没有新增依赖。临时标签标识避开原文标签，包括百分号编码的名称；普通 JSON 键不参与标签替换。命名空间一次收集后选取空位，避免构造标签使其反复扫描全文。上一批八/十六进制一次舍入逻辑未改动。

## 3. 尚未完成

`!!set`、`!!omap`、`!!pairs`、孤立 UTF-16 输入和原路径收紧仍是待核对或主动拒绝边界。本批新增记录日期与二进制作为对象键的旧新差异：旧版会把日期转为依赖宿主时区的字符串键、把二进制转成文本键，Rust 继续明确拒绝；没有把这两组计入等价通过。

真实 MCP 客户端、Windows/Linux 文件系统、远程、移动端和完整桌面未运行，因为本批只处理知识解析与持久化边界。完整 gate、CLI/Electron 整合构建由协调聊天统一执行，本批不改共享里程碑或门禁基线，也不借用上一批门禁结果证明当前源码。

一次 `pnpm test` 的前置脚本无视测试运行时覆盖路径，自动调用 `ensureHostRustRuntime` 重建了标准 `.build`。该事实及 release 日志已保留；它使用的是最后一次审查修正之前的源码，因此当前标准制品不能当作本批最终源码制品。后续复验直接调用原测试运行器，没有再次重建标准制品；日常安装包没有变化，无需用户恢复资料。

## 4. 证据与证明范围

最终结果以带 `reviewed` 的记录为准。所有测试只用临时合成资料，数据库和 Rust 子进程已关闭；源码、运行时和命令指纹保存在[验证清单](assets/2026-12-09-rust-knowledge-tag-json/verification.json)，最终复核见[冻结记录](assets/2026-12-09-rust-knowledge-tag-json/freeze-check.txt)。

| 检查                    | 结果                                                 | 证据                                                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 修复前真实标准运行时    | 38 组新增夹具中 28 组旧版接受但 Rust 拒绝            | [原失败](assets/2026-12-09-rust-knowledge-tag-json/reproduction-before.txt)、[固定旧输出](assets/2026-12-09-rust-knowledge-tag-json/before-runtime/yaml-baseline.json)                                                                             |
| 修复前持久化不变量      | 1 项失败，1 项边界通过                               | [日志](assets/2026-12-09-rust-knowledge-tag-json/invariant-before.txt)                                                                                                                                                                             |
| 最终 Rust 知识测试      | 31 项通过，含既有舍入、事务和路径回归；硬超时 60 秒  | [日志](assets/2026-12-09-rust-knowledge-tag-json/knowledge-tests-reviewed.txt)                                                                                                                                                                     |
| 最终 Clippy 与脚本 lint | 均通过，无新增豁免                                   | [Clippy](assets/2026-12-09-rust-knowledge-tag-json/knowledge-clippy-reviewed.txt)、[lint](assets/2026-12-09-rust-knowledge-tag-json/scripts-lint-reviewed.txt)                                                                                     |
| 独立开发构建            | 通过；73 个输入前后不变                              | [构建](assets/2026-12-09-rust-knowledge-tag-json/build-isolated-reviewed.txt)、[前](assets/2026-12-09-rust-knowledge-tag-json/build-reviewed-inputs-before.json)、[后](assets/2026-12-09-rust-knowledge-tag-json/build-reviewed-inputs-after.json) |
| 旧新完整读写            | 267 条分类断言通过；102 个源码输入与制品哈希前后一致 | [结果与指纹](assets/2026-12-09-rust-knowledge-tag-json/after-reviewed/knowledge-equivalence.json)、[旧新写回结果](assets/2026-12-09-rust-knowledge-tag-json/after-reviewed/yaml-baseline.json)                                                     |
| 宿主集成                | 1 文件 3 项通过，真实独立 Rust 子进程                | [日志](assets/2026-12-09-rust-knowledge-tag-json/node-integration-reviewed.txt)                                                                                                                                                                    |

267 条应分类解读：50 组路径中 44 组等价、6 组主动拒绝；177 组 YAML 对照中 137 组双向写入、1 组最大修订只读、39 组共同拒绝；另外 3 组 YAML 主动拒绝、6 组宿主 Unicode 拒绝和 31 组搜索等对照。新增固定期望夹具共 47 组，其中 37 组完成双向写入、10 组共同拒绝，不能说全部记录双向等价。

最终独立运行时 SHA-256 为 `5a7121b0dcc531739f47d44dbb5c790fcc8bac765e9a0e751ad16d1a49ac4303`，构建输入指纹为 `b7fc07ec1e218b50c9dd1a31a0d13caf687a8c5a74a5fe233ca33bcb7c7a8b16`。该二进制位于临时 Cargo target，随缓存清理；仓库证据保留源码快照、差异和重建命令，不依赖临时文件才能审阅。

专项执行时 HEAD 为 `45921ea1b`，102 个输入在该轮前后一致。封存期间共享仓库已推进到 `98700fab8`，用量聊天仍在修改 Antigravity 协议与测试；这些后续变化不包含在本批运行时内。知识域源码与脚本仍对应最终专项，当前整仓制品需要由协调聊天重新构建验收，不能将本批专项解释为整仓无漂移。

中间失败没有覆盖：初次 Clippy 指出可合并的条件分支，修正后通过，见[原日志](assets/2026-12-09-rust-knowledge-tag-json/knowledge-clippy.txt)。意外标准重建的 37.19 秒 release 日志见[前置测试输出](assets/2026-12-09-rust-knowledge-tag-json/node-integration-final.txt)，其制品 SHA-256 为 `eb6c5147a95fbd8f88e1a1555f0b543ec1936876e327d31e1193b574a6043d1f`；[观察记录](assets/2026-12-09-rust-knowledge-tag-json/standard-runtime-observation.json)明确其不对应最终源码。12 月 8 日及上一批舍入证据保持原样。

## 5. 怎么复核

使用项目 Node 24、pnpm 12.18.0 和已缓存的 Rust 工具链。下面只构建独立临时运行时；输出目录必须换成新的目录。集成复核直接调用现有测试运行器，前提是项目依赖和 Node 原生模块已经准备好，避免 `pnpm test` 的原生准备步骤自动重建标准制品。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export CARGO_BUILD_JOBS=2
export TAVRO_BACKGROUND_LAUNCH=1
export TAVRO_RUST_RUNTIME_PATH=/private/tmp/tavro-knowledge-compat-target/debug/tavro-rust

timeout 60 cargo test --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --target-dir /private/tmp/tavro-knowledge-compat-target -- --test-threads=2
timeout 60 cargo clippy --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --all-targets --target-dir /private/tmp/tavro-knowledge-compat-target -- -D warnings
timeout 900 cargo build --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-rust --target-dir /private/tmp/tavro-knowledge-compat-target
timeout 60 node --no-warnings config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs "$TAVRO_RUST_RUNTIME_PATH" /private/tmp/tavro-knowledge-json-tag-recheck
timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2
```

## 6. 来源与交接

日期规则改编自 `yaml` 2.9.1 的 ISC 许可源码，已核对固定上游标签并保留原文及版权。来源和哈希见[清单](assets/2026-12-09-rust-knowledge-tag-json/source-provenance.json)，登记见[crate 来源](../../native/tavro-rust/crates/tavro-knowledge/SOURCE_PROVENANCE.md)与[全仓来源](../source-provenance.md)。

本批差异见[源码补丁](assets/2026-12-09-rust-knowledge-tag-json/source-changes.diff)。源码、脚本和本报告已完成冻结核验，停止修改并释放构建窗口；共享阶段状态由协调聊天合并本报告，3.2 继续保持部分完成。
