# 域 6.3 终端守护进程生命周期、端点所有权与崩溃恢复 Rust 迁移报告

日期：2026-12-14
分支：`cDragonFly69/rust-63-daemon-lifecycle`
基线：`abf245991`

## 1. 范围与隔离边界

本次工作在域 6.1（执行运行时内核）与域 6.2（PTY scrollback 与 producer-pause 流控）的基础上，将终端守护进程的端点所有权协议、存活健康检查、进程作用域监听（Linux cgroup / macOS login-session death watch）以及 `DaemonSession` 检查点快照持久化与崩溃重连读取迁入 `native/tavro-rust/crates/tavro-runtime`，并通过 `tavro-cli` 暴露持久化 NDJSON 协议子命令 `runtime-daemon-lifecycle` 供 TypeScript 宿主桥接。

全部改动严格限定在 `native/tavro-rust/crates/tavro-runtime/`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/rust-runtime/`、`src/main/daemon/` 及本报告文件内。未触碰域 5（`tavro-workspace` / `ipc/filesystem`）以及 `docs/milestones/RUST-03.md`，也未修改已有 6.1/6.2 CLI 子命令契约。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

在设计与实现阶段逐项对照 `docs/bug-checklist.md`：

- **有界容量**：`runtime-daemon-lifecycle` 单行请求上限 8 MiB，受管 `MacosLoginSessionWatchState` 实例上限 256，检查点序列化与读取均受 `DEFAULT_CHECKPOINT_MAX_BYTES`（16 MiB）与 `HARD_MAX_CHECKPOINT_BYTES`（32 MiB）约束，健康检查响应行上限 1 MiB。
- **高优通道不阻塞**：端点探活（500ms 超时）、健康检查握手（3000ms 超时）与 `DaemonEndpointOwnershipState` 校验均独立执行，不被大批量 scrollback 重放阻塞。
- **错误不静默吞掉**：缺失 `tavro-rust` 二进制时由 `RustNdjsonWorker` / `spawnProcess` 显式抛错，不做静默回退；未知 `watchId`、超限检查点、不可信 socket 目录或不可判定探活均返回显式错误或 `inconclusive` / `unverifiable` 状态。
- **UTF-8 边界与类型检查**：检查点流与 NDJSON 行读取均执行 UTF-8 校验，重连恢复通过 6.2 `RustPtyFlowController` 的 UTF-8 字符边界切片输出。

## 3. Rust 核心实现与协议设计

`tavro-runtime` 新增五个模块：

- `native/tavro-rust/crates/tavro-runtime/src/endpoint_ownership.rs`：实现 `.p<hex>` 私有绑定路径生成、`probe_socket_connect` 探活（区分 `connected`、`missing`、`refused`、`unknown`）、3 轮 `hard_link` + 死亡连续性双重验证 + 原子 `rename` 端点接管协议 `publish_daemon_endpoint`、`dev+ino` 所有权状态检查 `read_daemon_endpoint_ownership_state`，以及 `parse_daemon_pid_file` / `salvage_pid_from_corrupt_daemon_record`。
- `native/tavro-rust/crates/tavro-runtime/src/daemon_health.rs`：实现受信任目录检查 `daemon_socket_dir_is_trusted`、Unix socket `hello` + `ptySpawnHealth` 握手健康检查 `check_daemon_health`、信号探活 `inspect_process_signal` 与 Linux `/proc/<pid>/stat` 第 22 字段启动时间戳比对 `inspect_daemon_record_process`（防止 PID 复用误判）。
- `native/tavro-rust/crates/tavro-runtime/src/process_scopes.rs`：实现 `daemon_scope_unit_name`、`terminal_slice_name`、`parse_pty_process_ceiling`（最小上限 64）、`cgroup_is_inside_user_manager`、`check_scope_unit_ownership`，以及确定性状态机 `MacosLoginSessionWatchState`（保留连续 3 次 PAM 拒绝、`minimumRejectionSpanMs`、睡眠/App Nap 间隙窗口重置以及 `resolverHealth == "unhealthy"` 门槛）。
- `native/tavro-rust/crates/tavro-runtime/src/daemon_session_snapshot.rs`：实现 `TerminalCheckpointFile` 校验、私有权限（`0o600`）`.tmp` 原子写 + `rename` 持久化与 `OCKL`（v1）`output.log` 代际头写入 `write_checkpoint_atomic`，以及有界检查点读取 `read_checkpoint`。
- `native/tavro-rust/crates/tavro-runtime/src/daemon_lifecycle_protocol.rs`：实现 `DaemonLifecycleService` 与 `serve_runtime_daemon_lifecycle` 持久化 NDJSON 服务端，覆盖端点发布/探活/所有权、PID 解析与抢救、健康检查、cgroup 作用域、macOS 登录监听状态机与检查点读写共 19 项操作。

`native/tavro-rust/crates/tavro-cli/src/main.rs` 追加注册 `runtime-daemon-lifecycle` 子命令，并在 `capabilities` 的 `implemented` 列表中声明 `runtime.daemon-lifecycle`。

## 4. TypeScript 宿主接入

- `src/main/rust-runtime/rust-daemon-lifecycle-client.ts`：基于 `RustNdjsonWorker`（底层调用 `@tavro/process-host` `spawnProcess` 与 `resolveRustRuntimePath`）封装强类型异步客户端 `RustDaemonLifecycleClient`。
- `src/main/daemon/endpoint/publication/rust-daemon-endpoint-lifecycle.ts`：提供 `RustDaemonEndpointLifecycle` 及端点绑定、原子发布、所有权轮询与 PID 解析桥接。
- `src/main/daemon/health/rust-daemon-health.ts`：提供 `checkDaemonHealthViaRust`、`inspectDaemonRecordProcessViaRust` 与 `readTerminalDaemonLivenessViaRust`。
- `src/main/daemon/process-scopes/rust-daemon-process-scopes.ts`：提供 Linux cgroup 作用域辅助函数与 Rust 状态机驱动的 `RustMacosLoginSessionDeathWatch`。
- `src/main/daemon/sessions/daemon-session-rust-recovery.ts`：提供 `DaemonSessionRustRecovery`，将 `DaemonSession` 的原子检查点落盘（`checkpointWrite`）与重连恢复读取（`checkpointRead`）接入 6.2 的 `RustPtyFlowController`（`appendOutput`、`readTail`、`getStats`），缺失 `tavro-rust` 二进制时显式失败。
- `src/main/daemon/rust-daemon-lifecycle.test.ts`：面向真实编译产物的 5 项端到端测试。

## 5. 验证与构建结果

以下检查均在最终修改后于本机（macOS arm64，`rustc 1.100.1`，Node `v26.12.1`）全部通过：

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 零警告通过。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全工作区测试全部通过（其中 `tavro-runtime` 40 项测试全部通过，含本次新增 15 项单元测试）。
- **Release 构建与校验和**：`cargo build --release --manifest-path native/tavro-rust/Cargo.toml --bin tavro-rust` 成功构建并更新 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `e36a9f6802291691d0fa9d2345e53dca8e6638602f6b09c3b337d19867cfdb55`。
- **TypeScript 格式化、Lint 与类型检查**：`oxfmt --write`、`oxlint`（0 警告 0 错误）与 `tsc --noEmit -p config/tsconfig.node.json`（零错误）全部通过。
- **Vitest 真实二进制 E2E 测试**：`TAVRO_BACKGROUND_LAUNCH=1 vitest run src/main/daemon/rust-daemon-lifecycle.test.ts src/main/pty/scrollback/rust-pty-scrollback.test.ts src/main/pty/process-retirement/rust-runtime-exec.test.ts --maxWorkers=2` 共 3 个测试文件 17 项测试全部通过（域 6.3 新增 5 项 + 域 6.2 回归 5 项 + 域 6.1 回归 7 项）。
