# RUST-03 3.2 知识与文本记忆完整语义验收报告

日期：2026-12-09。范围：RUST-03 第 3.2 项（完整 YAML 标签、特殊数值、孤立 UTF-16 输入和各平台路径语义验收）。基线提交：`1d0461818`。

## 1. 一句话结论

知识库 Rust 实现与宿主桥接已完成四类语义边界的对照审计、修复与验证，覆盖 196 组真实子进程双向对照与 53 项 Rust 全工作区测试。本轮未触碰域 2 用量代码，未推送代码，也未覆盖 `/Applications/Tavro.app`。

## 2. 四类语义边界发现与修复

对照固定在 Git `972794430564d141f0a714001d9f06db35613d0b` 的旧生产实现（`yaml 2.9.1`、`zod 4.6.7`、旧存储与旧库导入器），本轮系统梳理并修复了四类边界差异。所有不兼容输入均采用等价实现或明确安全拒绝，不引入静默 fallback。

### 2.1 完整 YAML 标签、锚点、合并键与块标量

旧实现采用 YAML 1.2 core schema 且禁用别名（`maxAliasCount: 0`）与重复键（`uniqueKeys: true`）。审计发现 `serde_yaml` 在带引号/块标量的显式核心标签与 YAML 1.1 非 JSON 扩展标签上存在行为分歧，已在 [yaml_header.rs](../../native/tavro-rust/crates/tavro-knowledge/src/yaml_header.rs) 中修复：

- 显式核心标签（`!!null ""`、`!!bool "true"`、`!!float |-`、`!!int |-`、`!!int >-`、verbatim `!<tag:yaml.org,2002:...>`）在非 plain 标量形态下统一按核心标量规则规范化，避免 `serde_yaml` 误拒。
- 非 JSON 的 YAML 1.1 扩展标签（`!!timestamp`、`!!binary`、`!!set`、`!!omap`、`!!pairs` 及其 `tag:yaml.org,2002:` 完整 URI）改为明确拒绝，防止旧版解析为 `Date`/`Buffer`/`Set`/`Map` 后在 Rust 侧被静默当成字符串接受。
- 锚点（无别名、标签前后任意顺序）、合并键 `<<` 按 YAML 1.2 字面键保留、文档结束标记 `...` 允许而多文档头拒绝、`%TAG` 指令触发 frontmatter 闭合与未知标签保留字符串语义均与旧实现一致。

### 2.2 特殊数值与安全整数边界

旧实现将所有数值按 JavaScript IEEE 754 `f64` 解析并经 `JSON.stringify` 落盘。审计发现超大整数、溢出浮点与 `personalMemory` 内 `-0.0` 存在三处差异，已在 [yaml_header.rs](../../native/tavro-rust/crates/tavro-knowledge/src/yaml_header.rs) 与 [card.rs](../../native/tavro-rust/crates/tavro-knowledge/src/card.rs) 修复：

- 超过 `u64::MAX` 的十进制/八进制/十六进制整数（如 `personalMemory` 中的 `999999999999999999999999999999`）按 `f64` 语义规范化，消除 `serde_yaml` 的 `u128` 反序列化失败；`revision` 字段继续严格限制在正安全整数 `1..=9007199254740991`。
- 溢出 `f64` 的科学计数法字面量（如 `1e309`）规范化为 `.inf`/`-.inf`，与 `.nan`/`.inf`/`-.inf` 一样在 `importance` 上拒绝、在 `personalMemory` 落盘 JSON 时序列化为 `null`。
- `render_knowledge_card` 序列化 `personalMemory` 前递归将 `-0.0` 归一化为 `0`，消除 `serde_json` 输出 `-0.0` 与旧实现 `JSON.stringify(-0) === "0"` 的往返差异。

### 2.3 孤立 UTF-16 代理项与 Unicode 边界

审计暴露出一个严重稳定性问题：宿主向常驻 `tavro-rust serve` 发送含孤立 UTF-16 代理项的 JSON-RPC 请求时，`serde_json` 返回 `id: null` 的 `-32700` 解析错误，导致 `RustKnowledgeRuntime` 误判为未匹配响应并 `SIGKILL` 终止整个子进程。

- 宿主桥接 [rust-knowledge-runtime.ts](../../src/main/tavro-tools/knowledge/rust-knowledge-runtime.ts) 在写入管道前通过 `String.prototype.isWellFormed()` 递归校验入参，孤立代理项仅拒绝当前请求（错误码 `-32602`），保持常驻子进程存活且后续请求正常。
- [rpc.rs](../../native/tavro-rust/crates/tavro-cli/src/rpc.rs) 增补单测确认直接传入含 `\ud800` 的原始 JSON-RPC 帧时返回 `-32700` 且存储实例保持健康。
- 持久化 YAML 中的孤立代理转义（如 `title: "\ud800"`）由 Rust 明确拒绝，避免如 `node:sqlite` 那样静默替换为 `U+FFFD`；单/双 BOM、CRLF/LF、正文裸 `\r`、NFC/NFD 保留、非 ASCII 扩展键及 UTF-16 摘要切分均完成往返验证。

### 2.4 各平台路径语义

对照旧实现 `tavro-tool-files.ts` 与 `cross-platform-path.ts`，审计发现两处跨平台路径语义缺口，已在 [file_access.rs](../../native/tavro-rust/crates/tavro-knowledge/src/file_access.rs) 与 [Cargo.toml](../../native/tavro-rust/crates/tavro-knowledge/Cargo.toml) 修复：

- 在所有平台统一拒绝 Windows 盘符相对/绝对前缀（`C:\...`、`C:/...`、`C:...`），同时继续拒绝 UNC（`\\server\share`、`//server/share`）、设备前缀、路径穿越（`..`）、空段、尾部斜杠、NUL 字节及任何内部符号链接。
- 新增基于 NFC 的跨平台路径比较规范化 `normalize_path_for_comparison`：在 macOS/POSIX 保持大小写敏感并允许 NFC/NFD 等价（修复此前 macOS APFS 上 `notes/card.md` 误读 `notes/Card.md` 的差异），在 Windows 盘符与非 WSL UNC 路径上折叠大小写并剥离 `\\?\` / `\\?\UNC\` 前缀，在 WSL UNC 路径上仅折叠发行版名而保留 Linux 尾部大小写敏感。
- 验证了符号链接根目录别名（如 `/var` 指向 `/private/var` 或显式目录软链）在规范化边界后仍可读取真实子文件，同时拒绝内部符号链接。

## 3. 验证与证据

所有验证均在 `darwin-arm64` 本机使用 Node `v24.22.3`、pnpm `12.18.0`、Cargo `1.100.1` 与合成临时数据完成。验证清单汇总在 [verification.json](assets/2026-12-09-rust-knowledge-semantics/verification.json)。

| 检查项            | 结果                     | 证据与范围                                                                                                                                                                                                                                 |
| ----------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rust 全工作区单测 | 53 项通过                | 含 `tavro-knowledge` 28 项、`tavro-cli` 1 项、`tavro-history` 5 项、`tavro-usage` 19 项（零修改）与路径规范化单测                                                                                                                          |
| Rust Clippy       | 0 警告 0 错误            | `cargo clippy --workspace --all-targets -- -D warnings`                                                                                                                                                                                    |
| Release 构建      | 通过                     | macOS arm64 release `tavro-rust`，SHA-256 `0ddcf8e7bb9b7d581e878f2a5b4c62ce14c490f9778b9d8ab9ea63591749a1b0`                                                                                                                               |
| 双向对照矩阵      | 196 组通过，0 差异       | [equivalence](assets/2026-12-09-rust-knowledge-semantics/knowledge-equivalence.json)、[YAML 夹具](assets/2026-12-09-rust-knowledge-semantics/yaml-baseline.json)、[路径结果](assets/2026-12-09-rust-knowledge-semantics/legacy-paths.json) |
| Node 专项与类型   | 3/3 通过；`tc:node` 通过 | `legacy-knowledge-import.test.ts`（含孤立 UTF-16 不崩溃回归）、`oxfmt`、`oxlint`、`pnpm tc:node`                                                                                                                                           |
| 改动门禁          | 通过                     | `pnpm check:changed --base=HEAD`                                                                                                                                                                                                           |

## 4. 边界与未覆盖项

本次验证运行于 macOS arm64，Windows NTFS/UNC 与 Linux ext4 的路径规范化逻辑已由跨平台单测覆盖，但尚未在 Windows/Linux 实机文件系统运行。真实 MCP 客户端（Claude/Codex/Antigravity）接入、远程主机与移动端验收归属 `3.3`，保持未勾选。

## 5. 复核命令

```sh
timeout 180 cargo test --manifest-path native/tavro-rust/Cargo.toml --offline --locked --workspace -j 2 -- --test-threads=2
timeout 180 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --offline --locked --workspace --all-targets -j 2 -- -D warnings
timeout 180 cargo build --manifest-path native/tavro-rust/Cargo.toml --offline --locked --release -p tavro-rust -j 2
TAVRO_BACKGROUND_LAUNCH=1 timeout 120 node --no-warnings config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs native/tavro-rust/target/release/tavro-rust docs/reports/assets/2026-12-09-rust-knowledge-semantics
TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/release/tavro-rust" timeout 60 pnpm test src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2
timeout 900 pnpm check:changed --base=HEAD
```
