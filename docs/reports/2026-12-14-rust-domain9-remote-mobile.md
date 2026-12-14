# 域 9 远程与移动端拆分设计与 9.1 Rust 迁移报告

日期：2026-12-14
分支：`cDragonFly69/rust-91-remote-mobile`
基线：`abf245991`

## 1. 盘点、隔离边界与防回归核对

当前 Tavro 远程与移动端能力分布在四组模块中。`src/shared/execution-host/` 定义执行主机标识（`local` / `ssh:<id>` / `runtime:<id>`）、未解析归属哨兵（`runtime:unresolved-owner`）及 worktree 归属路由裁决；`src/main/ssh/` 负责 OpenSSH 配置解析与 Include 展开、别名占领判定、主机密钥校验、SFTP/远程命令协议包装、多路复用通道及断线重连阶梯；`src/main/wsl/` 负责 WSL 发行版发现、UNC/drvfs 路径转换、`/proc/mounts` Windows 驱动器过滤与受控 `wsl.exe` 命令通道；`src/shared/remote-runtime/` 负责跨端共享控制面协议、配对（pairing）以及移动端/Web 端 E2EE v2 帧编解码与密钥调度。

本批次严格遵守隔离边界：仅修改 `native/tavro-rust/Cargo.toml`、`native/tavro-rust/crates/tavro-remote/`、`native/tavro-rust/crates/tavro-cli/`、`src/main/ssh/`、`src/main/wsl/` 与本项测试和报告文档，未触碰域 5（`tavro-workspace` / `ipc/filesystem`）、域 6（`tavro-runtime` / `daemon/`）、域 7（`tavro-usage` / `rate-limits`）、域 8（`tavro-tools`）及 `docs/milestones/RUST-03.md`。

设计前已对照 `docs/bug-checklist.md` 完成防回归核对，在 `tavro-remote` 中固化四项硬约束：

- **编码与空白语义对齐（BUG-006）**：实现 `is_js_whitespace` 与 `js_trim`，严格遵循 ECMAScript `WhiteSpace`/`LineTerminator` 定义，不裁剪 `U+0085`（NEL），避免 Rust `str::trim()` 与 JS `String.prototype.trim()` 在 HostName 与配置解析上出现偏差。
- **路径安全与符号链接防护（BUG-010）**：拒绝空段、`.`、`..`、`/`、NUL 字节及 Windows 保留设备名（`CON`/`PRN`/`AUX`/`NUL`/`COM1-9`/`¹²³`/`LPT1-9`/`¹²³`）、控制字符与尾随空格/点；WSL worktree 基准路径折叠 `.`/`..` 且防止越界根 `/`；`realpathAcrossWslDriveMount` 保持宿主 `realpath` 语义，将越出盘符的 junction 原样交由上层 allow-list 裁决，不篡改目标路径。
- **有界容量与防爆内存（BUG-001）**：对单行 stdio 请求（16 MiB）、SSH 配置体（16 MiB / 65,536 Host / 65,536 别名组）、`/proc/mounts`（4 MiB / 8,192 挂载点）和路由仓库行（100,000 行）设置显式上限，越界即返回错误。
- **显式失败契约**：宿主通过 `@tavro/process-host` 调用 `tavro-rust`，缺失二进制、超时、非零退出或非法 JSON 一律抛出 `RustRemoteBridgeError` / `RustWslPathBridgeError`，不在 `loadUserSshConfigWithText` 或 `loadUserSshConfigAliasClaims` 中静默吞错或回退旧实现。

## 2. 域 9 拆分设计（9.1–9.5）

域 9 按纯计算边界、状态机复杂度与跨端协议层次拆分为五个可独立验证的子项：

- **9.1 执行主机路由与 SSH/WSL 路径与命令协议核心（本次交付）**：新增 `native/tavro-rust/crates/tavro-remote` 并在 `tavro-cli` 注册 `remote-routing`、`remote-ssh-config`、`remote-wsl-path` 三个有界 JSON-stdio 子命令，迁入执行主机 ID 解析/规范化/fail-closed 归属路由、OpenSSH 配置与别名占领解析、`~`/`__PROGRAMDATA__` 路径展开、远程/SFTP 路径安全校验与转义、WSL UNC/drvfs 路径转换与 `/proc/mounts` 过滤逻辑；宿主保留 SSH socket 与 WSL 子进程生命周期所有权。
- **9.2 SSH 配置 Include 递归展开、Host-Key 验证与命令封装协议**：迁入 `ssh-config-include-expander` 的词法有序 glob 展开与环路检测、`ssh-identity-file-tokens` 的 `%x`/`${ENV}` 单趟展开、`ssh-host-key-verifier` / `known_hosts` 匹配逻辑，以及 `ssh-posix-command-wrapper` 的有界 `printf %b` 分块与 gzip+base64 压缩封装。
- **9.3 断线重连状态机、退避阶梯与多路复用调度器**：迁入 `src/main/ssh/connection/reconnect/`（`ssh-reconnect-ladder`、`ssh-reconnect-error-classification`、`ssh-host-sleep-hold`）与 `src/main/ssh/protocol/ssh-multiplexer-writer-lane-scheduler.ts` 的确定性状态机、错误分类、指数退避与车道公平调度，由 TS 宿主驱动计时器与真实 socket I/O。
- **9.4 移动/Web RPC 帧协议、共享控制面与 E2EE v2 编解码**：迁入 `src/main/ssh/protocol/remote-frame-protocol.ts` 与 `src/shared/remote-runtime/e2ee/`（`mobile-e2ee-v2-framing`、`paired-e2ee-v2-key-schedule`、`paired-e2ee-compressed-frame`）的二进制帧编解码、压缩阈值策略与密钥派生状态机，确保桌面宿主机、Web 端与移动端共享同一套向量测试。
- **9.5 全链路跨端验收与节点兼容收敛**：在保持 `tavrod` 远程宿主 Node 兼容契约的前提下，完成 macOS/Linux/Windows 桌面端对 SSH/WSL 远程宿主的端到端冒烟、断网重连恢复、移动端 E2EE 配对回放与安装包产物验收。

## 3. 9.1 实现与宿主接线摘要

Rust 侧在 `native/tavro-rust/crates/tavro-remote` 新增五个零外部依赖（仅依赖工作区 `serde`、`serde_json`、`thiserror`）的核心模块：

- `src/text.rs`：实现 `is_js_whitespace`、`js_trim`、`encode_uri_component` 与 `decode_uri_component`，对齐 ECMAScript 空白与百分号编解码边界。
- `src/execution_host.rs`：实现 `parse_execution_host_id`、`canonical_execution_host_id`、`parse_routable_execution_host_id` 与 `resolve_worktree_execution_host`，保留未编码 `|` 拒绝、`runtime:unresolved-owner` 不可路由哨兵及 `ambiguous`/`malformed`/`unknown` 失败关闭语义。
- `src/ssh_config.rs`：实现 `parse_ssh_config`、`parse_ssh_config_alias_claims`、`ssh_config_may_claim_alias`、`resolve_ssh_config_home_path`、`assert_safe_remote_path_segment`、`validate_remote_home`、`to_sftp_remote_path` 与 `quote_sftp_batch_argument`。
- `src/wsl_paths.rs`：实现 `parse_wsl_unc_path`、`is_wsl_share_path`、`to_windows_wsl_drive_path`、`wsl_unc_drive_fs_path`、`remap_drive_realpath_to_unc`、`resolve_wsl_repo_worktree_base_path`、`fold_wsl_unc_path_case_insensitive_parts`、`unc_route_key`、`parse_windows_drive_mount_points` 与 `without_windows_drive_mount_dirs`。
- `src/protocol.rs`：实现有界 16 MiB 单行 JSON-stdio 服务端 `serve_remote_routing`、`serve_remote_ssh_config` 与 `serve_remote_wsl_path`，并注册到 `tavro-cli` 及 `capabilities` 能力清单（`remote.execution-host-routing`、`remote.ssh-config`、`remote.wsl-paths`）。

TypeScript 宿主侧新增桥接并替换对应生产入口：

- `src/main/ssh/config/rust-remote-ssh-bridge.ts`：通过 `@tavro/process-host` 的 `runProcessSync` / `runProcess` 调用 `tavro-rust remote-routing` 与 `remote-ssh-config`，缺失二进制或非零退出时抛出 `RustRemoteBridgeError`。
- `src/main/ssh/config/ssh-config-parser.ts`、`ssh-config-alias-claim.ts`、`src/main/ssh/system-transport/file-transfer/system-ssh-sftp-path.ts`：将配置解析、别名占领判定及 SFTP 路径/参数转义切换至 Rust 桥接，并在捕获块中显式重抛 `RustRemoteBridgeError`。
- `src/main/wsl/filesystem/rust-remote-wsl-bridge.ts`：通过 `@tavro/process-host` 调用 `tavro-rust remote-wsl-path`，缺失二进制时抛出 `RustWslPathBridgeError`。
- `src/main/wsl/filesystem/wsl-unc-drive-fs-path.ts`、`wsl-share-path-resolution.ts`、`wsl-guest-windows-drive-path.ts`：将 UNC 驱动器映射、drive-to-UNC realpath 回写、WSL 共享前缀判定与 `/proc/mounts` 过滤切换至 Rust 桥接，同时保留宿主 `realpath` 生命周期与缓存。

## 4. 验证与构建结果

所有验证均在最终代码状态下于本机（macOS arm64，Rust 1.100.1，Node v26.12.1）执行通过：

- **Rust Clippy**：`cargo clippy --workspace --all-targets -- -D warnings` 零警告通过。
- **Rust 全工作区测试**：`cargo test --workspace` 共 146 项测试全部通过（其中 `tavro-remote` 新增 12 项单元测试）。
- **Release 构建与能力声明**：`pnpm build:rust-runtime` 产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `d58a49625116bd49077f526e1ca6d876de5168a65d675d6daa2196e1349f1ca4`）；`tavro-rust capabilities` 已声明 `remote.execution-host-routing`、`remote.ssh-config` 与 `remote.wsl-paths`。
- **TypeScript 格式化、Lint 与类型检查**：`oxfmt --write`、`oxlint`（9 个新增/修改 TS 文件，0 警告 0 错误）与 `config/tsconfig.node.json` 全量类型检查全部通过。
- **真实二进制 Vitest E2E 与等价测试**：`TAVRO_BACKGROUND_LAUNCH=1 vitest run` 执行 5 个测试文件共 22 项测试全部通过（耗时 888 ms），包含新增 `src/main/ssh/config/rust-remote-domain9.test.ts`（5 项：执行主机路由等价性、fail-closed 归属判定、BUG-006 `U+0085` 与 `__PROGRAMDATA__` 边界、BUG-010 路径安全与 `/proc/mounts` 过滤、缺失二进制显式失败契约）以及既有 `ssh-config-loader.test.ts`（7 项，含 150,000 行 Include 压测）、`system-ssh-sftp-path.test.ts`（5 项）、`wsl-unc-drive-fs-path.test.ts`（4 项）与 `wsl-guest-windows-drive-path.test.ts`（1 项）。

## 5. 下一步 9.2 建议

建议下一步围绕 **9.2（SSH 配置 Include 递归展开、Host-Key 验证与命令封装协议）** 推进：先将 `ssh-config-include-expander` 的有界 glob/环路检测与 `ssh-identity-file-tokens` 迁入 `tavro-remote`，再接入 `ssh-host-key-verifier` 与 `ssh-posix-command-wrapper`，进一步减少 TS 宿主在冷启动与高频远程命令调用时的路径/文本处理开销。
