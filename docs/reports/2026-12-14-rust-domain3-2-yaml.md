# RUST-03 域 3.2 完整 YAML 标签、特殊数值与跨平台路径语义补验报告

日期：2026-12-14。范围：RUST-03 域 3.2（`tavro-knowledge` YAML 集合标签、复杂对象键、特殊数值与 JS `Number` 精度对齐，以及 Windows/Linux/macOS 跨平台路径与符号链接边界）。

## 1. 结论

本次在隔离工作区完成域 3.2 的语义审计、边界补齐与六道门禁验证，未修改域 2、域 4、域 10 代码及 `docs/milestones/RUST-03.md`，也未执行推送。`tavro-knowledge` 29 项 Rust 测试、全工作区 `cargo clippy`、`cargo test --workspace`、release `tavro-rust` 构建及 `capabilities` 校验、`tsc --noEmit`、`oxfmt`/`oxlint` 与 Vitest 真实二进制回归 4/4 均已通过。

## 2. 语义补齐清单

### 2.1 YAML 集合标签与复杂对象键

`yaml_header.rs` 对非 JSON 的 YAML 1.1 扩展标签保持显式拒绝，防止旧版 `yaml 2.9.1` 将 `!!set`、`!!omap` 序列化为空对象 `{}` 或与 `!!pairs` 产生隐式结构歧义；同时在 `card.rs` 与测试中补齐了复杂键及标签键的对照覆盖。

- **集合标签边界**：在 `tests/yaml_compatibility.rs` 与 `legacy-knowledge-import.test.ts` 补齐 `!!set`、`!!omap`、`!!pairs` 及其完整 URI（`!<tag:yaml.org,2002:set>` / `omap` / `pairs`）在 `personalMemory`、`tags`、`extra` 字段与映射键位置上的显式拒绝回归。
- **复杂对象键**：验证 mapping 键（`? {a: 1}: val`）、sequence 键（`? [1, 2]: val`）、`null` 键（`null: 1`）以及八/十六进制与十进制同值重复键（`0o10`/`8`、`0x10`/`16`）均被拒绝；标量标签键（`!!str 123`、`!!int "001"`、`!custom 456`）与布尔/浮点键（`true`、`1.5`）按字符串键正确解析并保留。

### 2.2 特殊数值与 JS `Number` 语义一致性

审计发现 `parse_huge_int_as_yaml_float` 此前仅处理超出 `i64`/`u64` 的整数，导致介于 `9007199254740992` 与 `u64::MAX` 之间的十进制、八进制与十六进制整数在 Rust 中保留精确 `u64`/`i64`，与 JavaScript IEEE 754 `f64` 舍入结果不一致。

- **安全整数上限对齐**：在 [yaml_header.rs](../../native/tavro-rust/crates/tavro-knowledge/src/yaml_header.rs) 将 `parse_huge_int_as_yaml_float` 的精确整数判定收紧至 `MAX_JS_INTEGER`（`9_007_199_254_740_991`），使 `9007199254740993`、`-9007199254740993`、`0x20000000000001` 与 `0o400000000000000001` 按 `f64` 舍入为 `9007199254740992` / `-9007199254740992`。
- **JSON 序列化一致性**：在 [card.rs](../../native/tavro-rust/crates/tavro-knowledge/src/card.rs) 将 `normalize_json_negative_zero` 扩展为 `normalize_json_numbers`，在 `parse_knowledge_card` 与 `render_knowledge_card` 中统一将 `-0.0` 归零并将 `[-9007199254740992, 9007199254740992]` 内的整值 `f64` 规范化为整型，消除 `.0` 后缀与往返差异。
- **特殊浮点与进制**：覆盖 `+.inf`、`-.Inf`、`.NaN`、`0o77`、`0x1a`、`999999999999999999999999999999` 与 `-0.0` 的解析、渲染及 `personalMemory` JSON `null`/数值语义。

### 2.3 跨平台路径与符号链接拦截边界

在 [file_access.rs](../../native/tavro-rust/crates/tavro-knowledge/src/file_access.rs) 与 [scoped_files.rs](../../native/tavro-rust/crates/tavro-knowledge/tests/scoped_files.rs) 补齐 Windows、macOS 与 Linux 路径语义及越界拦截测试。

- **逐字前缀大小写无关剥离**：将 `strip_windows_verbatim_prefix` 调整为使用 `eq_ignore_ascii_case(r"\\?\UNC\")`，覆盖 `\\?\Unc\...` 及 `\\?\UNC\wsl.localhost\...` 混合大小写前缀。
- **平台规范化与拒绝矩阵**：单测覆盖 Windows 盘符根目录（`C:\` 保留尾斜杠）与子目录（`C:\Users\Dev\` 去除尾斜杠）、UNC、WSL UNC（仅折叠发行版名而保留 Linux 尾部大小写敏感）、POSIX 合法反斜杠文件名保留、NFC/NFD 统一，以及 `\\.\COM1`、`\outside.md`、`notes\..\notes\card.md`、`.\notes\sub\card.md`、`notes\` 与符号链接越界拦截。
- **宿主缺失二进制失败边界**：在 [legacy-knowledge-import.test.ts](../../src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts) 验证传入不存在的 `tavro-rust` 二进制路径时 `RustKnowledgeRuntime` 显式拒绝请求，不发生静默降级。

## 3. 门禁验证结果

所有检查均在最终代码状态下运行，运行平台为 `darwin-arm64`。

| 门禁项                 | 命令                                                                                                                                                                                                                     | 结果                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Rust Clippy            | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`                                                                                                                     | 通过（零告警）                                     |
| Rust 全工作区测试      | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`                                                                                                                                                    | 通过（含 `tavro-knowledge` 29 项）                 |
| Release 构建与能力校验 | `node config/scripts/native-build/build-rust-runtime.mjs` 与 `native/tavro-rust/.build/darwin-arm64/tavro-rust capabilities`                                                                                             | 通过（含 `knowledge.*` 与 `workspace.local-read`） |
| Node 类型检查          | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`                                                                                                                                                          | 通过（零报错）                                     |
| TS 格式化与 Lint       | `./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint`                                                                                                                                                      | 通过（0 警告 0 错误）                              |
| 域 3 真实二进制 Vitest | `TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust" ./node_modules/.bin/vitest run src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2` | 通过（4/4 用例）                                   |
