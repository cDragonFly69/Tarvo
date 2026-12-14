# 域 9.2 SSH 配置 Include 递归展开、Host-Key 验证与命令封装协议 Rust 迁移报告

日期：2026-12-14
分支：`cDragonFly69/rust-92-ssh-protocol`
基线：`dc9229250`

## 1. 迁移范围、隔离边界与防回归核对

本阶段将 OpenSSH 配置递归 `Include` 展开、`IdentityFile` 单趟 Token 展开、`known_hosts` 解析匹配与 Host-Key 信任裁决、以及 POSIX 远程命令 `printf %b` 分块与 gzip+base64 压缩封装迁入 `tavro-remote` Rust 核心，并通过 `tavro-cli` 的 `remote-ssh-protocol` 子命令暴露给 TypeScript 宿主。宿主继续保有网络 socket、子进程生命周期、系统密钥存储读写及缓存策略，Rust 侧只承担确定性纯计算与有界文件展开。

本批次严格遵守隔离边界：仅改动 `native/tavro-rust/Cargo.lock`、`native/tavro-rust/crates/tavro-remote/`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/ssh/` 与本报告，未触碰域 5、域 6、域 7、域 8 及 `docs/milestones/RUST-03.md`，同时保持 9.1 的 `remote-routing`、`remote-ssh-config` 与 `remote-wsl-path` 契约 100% 兼容。

开工前已对照 `docs/bug-checklist.md` 完成防回归核对并固化以下约束：

- **有界容量与环路检测（BUG-001）**：`Include` 展开强制限制单文件 1 MiB、单次 glob 256 项、递归深度 32 层、总展开文件 512 个与总输出 16 MiB，并以 `fs::canonicalize` 活动栈终止直接或符号链接环路；`known_hosts` 限制 16 MiB 与 65,536 条记录；`IdentityFile` Token 输入/输出各限 64 KiB；远程命令封装限制 8 MiB；单行 stdio 请求维持 16 MiB 上限。
- **空白与编码语义等价（BUG-006）**：`Include` 指令解析、`split_quoted_arguments` 与 `known_hosts` 行解析均使用 `is_js_whitespace` / `js_trim`，保留 `U+0085` 与 ECMAScript 空白语义；Base64 解码严格校验 canonical 填充与末尾零位，拒绝非规范编码。
- **显式失败契约**：TS 宿主通过 `@tavro/process-host` 的 `runProcessSync` 调用 `tavro-rust remote-ssh-protocol`，缺失二进制、超时、非零退出或非法 JSON 一律抛出 `RustRemoteBridgeError`；`ssh-host-key-verifier.ts` 与 `ssh-known-hosts-source.ts` 显式重抛 `RustRemoteBridgeError`，禁止静默吞错或回退旧实现。

## 2. Rust 核心与宿主接线摘要

Rust 侧在 `native/tavro-rust/crates/tavro-remote/` 新增四个核心模块（仅复用工作区已有 `sha2 = "0.10"`，未引入新的外部压缩或加密依赖）：

- `src/ssh_include.rs`：实现 `expand_ssh_config_includes`、`parse_include_directive` 与 `glob_segment_matches`，支持 `Include=` / 引号路径 / `${ENV}` / 本地 `%` Token 展开、词法码点有序 glob 展开、重复非环路 Include 缓存复用及深度/文件/字节预算保护。
- `src/ssh_tokens.rs`：实现 `expand_identity_file_tokens`，严格单趟扫描 `%x`（`%%`/`%d`/`%u`/`%i`/`%l`/`%L`/`%h`/`%n`/`%p`/`%r`）与 `${ENV}`，替换结果不二次扫描，未定义变量或未知 Token 原样保留。
- `src/ssh_host_keys.rs`：实现规范 Base64 编解码、纯 Rust SHA-1 / HMAC-SHA1（用于 `|1|salt|hash` 条目常时间匹配）、OpenSSH `SHA256:...` 指纹、SSH 线格式 key blob 完整性校验、双阶段 `match_known_hosts`（全局 `@revoked` 优先、pass 0 明文阻断回退、`@cert-authority` 保留 `ca-only`）、`order_server_host_key_algorithms`（推广 `ssh-rsa` 与 `rsa-sha2-*`）及 `decide_host_key` 裁决机。
- `src/ssh_command_wrap.rs`：实现 `quote_posix_shell`、1,024 字节有界 `encode_posix_printf_records`、纯 Rust RFC 1952 Gzip + RFC 1951 Dynamic Huffman/LZ77 压缩器及 `wrap_remote_command_for_posix_shell`（超过 8,000 字节且压缩更短时自动切换 gzip+base64 封装并保留 `TAVRO_COMMAND_DECODER_UNAVAILABLE` / 退出码 125 契约）。
- `src/protocol.rs` 与 `tavro-cli/src/main.rs`：注册 `remote-ssh-protocol` 子命令并在 `capabilities` 声明 `remote.ssh-include-expand`、`remote.ssh-identity-tokens`、`remote.ssh-host-keys` 与 `remote.ssh-posix-command-wrap`。

TypeScript 宿主侧新增协议桥接并完成生产入口替换：

- `src/main/ssh/config/rust-remote-ssh-protocol-bridge.ts`：复用 `rust-remote-ssh-bridge.ts` 导出的 `invokeRemoteSubcommandSync` 封装 9.2 全部协议请求，保持每个桥接文件符合 300 行 `oxlint` 上限。
- `src/main/ssh/config/ssh-config-include-expander.ts` 与 `ssh-identity-file-tokens.ts`：切换至 Rust 桥接，保留原函数签名与告警透传。
- `src/main/ssh/host-keys/ssh-known-hosts.ts`、`ssh-host-key-decision.ts`、`ssh-host-key-verifier.ts` 与 `ssh-known-hosts-source.ts`：切换 `known_hosts` 解析/匹配、指纹、算法排序与信任裁决至 Rust 桥接，并在错误边界显式重抛 `RustRemoteBridgeError`。
- `src/main/ssh/remote-exec/ssh-posix-command-wrapper.ts`：将 `wrapRemoteCommandForPosixShell` 切换至 Rust 桥接。

## 3. 验证与构建结果

所有验证均在最终代码状态下于本机（macOS arm64）完成，结果全部通过：

- **Rust Clippy**：`cargo clippy --workspace --all-targets -- -D warnings` 零告警通过。
- **Rust 全工作区测试**：`cargo test --workspace` 共 159 项测试全部通过（其中 `tavro-remote` 共 25 项单元测试，含 Include 词法排序/环路/深度上限、Token 单趟展开、hashed/revoked/wildcard `known_hosts` 匹配、RSA 算法提升、POSIX `printf %b` 分块与真实 `gzip -dc` 往返解压校验）。
- **Release 构建与能力声明**：`node config/scripts/native-build/build-rust-runtime.mjs` 产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `ca10c4734ad98a944fe9b7b3acff9210c78bd808e36d587611ac21bc45f14ee7`；`tavro-rust capabilities` 已输出 9.2 四项新能力及 9.1 原有三项能力。
- **TS 格式化、Lint 与类型检查**：`oxfmt --write` 与 `oxlint` 对全部 10 个新增/修改 TS 文件 0 警告 0 错误；`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 零报错通过。
- **真实二进制 Vitest E2E 与既有 SSH 测试**：`TAVRO_BACKGROUND_LAUNCH=1 vitest run` 执行 8 个测试文件共 44 项测试全部通过，包含新增 `src/main/ssh/config/rust-remote-domain9-2.test.ts`（5 项，含 9.2 全链路真实二进制 E2E 与缺失二进制显式抛出 `RustRemoteBridgeError` 断言）、9.1 回归 `rust-remote-domain9.test.ts`、以及既有 `ssh-config-loader.test.ts`、`ssh-host-key-verifier.test.ts`、`ssh-known-hosts-source.test.ts`、`ssh-host-key-store.test.ts`、`ssh-posix-command-wrapper.test.ts` 与 `system-ssh-sftp-path.test.ts`。
