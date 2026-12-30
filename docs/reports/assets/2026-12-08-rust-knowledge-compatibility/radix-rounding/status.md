# 知识超大整数舍入修复与制品补证

2026-12-09：已修复个人记忆中的超大八/十六进制整数在编辑写回时丢失低位的问题。当前标准开发运行时的专项验证通过；主动拒绝旧版输入的兼容变化与跨平台产品验收仍未完成。本批不提交、不推送、不替换日常安装包。

## 已完成

使用标准 `.build` 制品真实复现 `0x10000000000000801` 和 `0o2000000000000000004001`：旧版值为 `2^64 + 4096`，Rust 写回后为 `2^64`。修复前制品 SHA-256 为 `0fa69437cde9669e406f3fe622f18723ad3bde8db480111710a3fb9c333efd22`。

私有知识源码改为在整数位层面保留 53 位有效数值、首个舍弃位及其余位是否非零，最后一次就近偶数舍入。原词法规则、CAS/事务与主动拒绝边界未改动，没有新增依赖或共享 Cargo/CLI 改动。

新增持久化不变量在修复前失败，覆盖中点两侧、偶数舍入、远端低位及显式标签；原有知识测试同时通过。对照脚本新增 24 组输入，补齐来源指纹与校验前后漂移检查；YAML 夹具按职责提取到独立模块，未提高行数上限。

## 验证结果

所有输入都是临时合成数据，测试结束清理数据库与子进程。标准构建耗时 39.48 秒，71 个构建输入前后哈希一致；对照运行前后 98 个源码输入和二进制哈希一致。

| 检查               | 结果                               | 原始证据                                                                                           |
| ------------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| 修复前标准制品对照 | 退出 1，仅新增两种数值出现写回差异 | [日志](reproduction-before.txt)、[固定输入与旧输出](before-standard-runtime/yaml-baseline.json)    |
| 修复前 Rust 不变量 | 退出 101，正确检出一个 ULP 的差值  | [日志](invariant-before.txt)                                                                       |
| 修复后知识测试     | 29 项通过，硬超时 60 秒            | [日志](knowledge-tests-final.txt)                                                                  |
| 本域 Clippy        | `-D warnings` 通过                 | [日志](knowledge-clippy.txt)                                                                       |
| 标准开发制品       | release 构建通过，前后无源码漂移   | [日志](build-standard.txt)、[前](build-inputs-before.json)、[后](build-inputs-after.json)          |
| 当前旧新对照       | 220 条检查记录满足各自断言         | [日志](equivalence-current.txt)、[结果及指纹](current-standard-runtime/knowledge-equivalence.json) |
| 宿主集成           | 1 文件 3 项通过，真实 Rust 子进程  | [日志](node-tests-current.txt)                                                                     |
| 脚本静态检查       | 定向 lint、格式通过                | [lint](scripts-lint-final.txt)、[格式](format-final.txt)                                           |

220 条记录应拆分理解，不能称为全部双向零差异。50 组路径中 44 组等价、6 组旧版接受而 Rust 拒绝；130 组 YAML 对照含 100 组双向写入、1 组最大修订只读与 29 组共同拒绝，另有 3 组 YAML 主动拒绝。其余为 6 组宿主 Unicode 拒绝及 31 组搜索、详情、普通写入等对照。

三组 YAML 主动拒绝已补采旧版结果，旧版全部接受：个人记忆中的 timestamp、binary 标签及标题中的孤立代理转义。旧 196 条记录与原验证清单均保留；报告现在明确它们的计数和证明范围。

中间失败也保留：[首次修复复验](knowledge-tests-after.txt)的一条新夹具多写一个十六进制零，修正后通过；[脚本初次 lint](scripts-lint.txt)超过行数上限，按夹具职责拆分后通过。这些日志不代表最终源码状态。

## 当前制品与未完成项

当前标准运行时为 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 `ae91e50a837bd26a924b63b3ffe932148f42d999447f21fdf31222868b517544`。标准 stamp 与源码指纹同为 `8657ddd4c177dfb53b5e9e3968d20d13394878fd94444b3dad9e2457e20bd0e7`；完整源码、命令与证据指纹见[验证清单](verification.json)。

没有运行完整 gate、整套桌面类型或桌面应用。真实 MCP 客户端、Windows/Linux 实机、远程和移动端仍未验收；主动拒绝旧版输入的行为仍是兼容变化。不能以本批数值修复代替整个 3.2 或 3.3 完成。

最终只读核验见[冻结核验记录](final-readonly-review.txt)，包含六份本域源码、98 个验证输入、标准制品、历史 JSON 与报告本地链接。源码、脚本和文档在该记录通过后冻结，构建窗口释放；后续整合构建与门禁由协调聊天执行。

## 复核命令

先启用项目 Node 24 与已有 Rust 工具链。输出目录应改为新的目录，不覆盖当前或历史证据；重建标准开发制品需与其他聊天协调窗口。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export CARGO_NET_OFFLINE=true
export CARGO_BUILD_JOBS=2
export TAVRO_BACKGROUND_LAUNCH=1

timeout 60 cargo test --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --target-dir /private/tmp/tavro-knowledge-compat-target -- --test-threads=2
timeout 60 cargo clippy --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --all-targets --target-dir /private/tmp/tavro-knowledge-compat-target -- -D warnings
timeout 900 pnpm build:rust-runtime
timeout 60 node --no-warnings config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs native/tavro-rust/.build/darwin-arm64/tavro-rust /private/tmp/tavro-knowledge-radix-recheck
TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust" timeout 60 pnpm test src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2
timeout 60 pnpm exec oxlint --deny-warnings config/scripts/runtime-verification/rust-knowledge/knowledge-compatibility-evidence.mjs config/scripts/runtime-verification/rust-knowledge/knowledge-yaml-fixtures.mjs config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs config/scripts/runtime-verification/rust-knowledge/verify-legacy-paths.mjs
```
