# 域 6.4 运行时入场控制、进程增长熔断与崩溃/重启归因 Rust 迁移报告

日期：2026-12-14
分支：`cDragonFly69/rust-64-admission-breaker`
基线：`3a8ff7709`

## 1. 范围与隔离边界

本次工作在域 6.1–6.3 的基础上，将终端守护进程的运行时入场控制（`terminal-spawn-gate`、`host-terminal-ledger`）、进程增长熔断器（`process-growth-breaker`）以及崩溃/重启归因（`self-initiated-tree-kill-log`、`automatic-work-run-marker`）迁入 `native/tavro-rust/crates/tavro-runtime`，并通过 `tavro-cli` 追加子命令 `runtime-admission` 供 TypeScript 宿主桥接。

全部改动严格限定在 `native/tavro-rust/crates/tavro-runtime/`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/rust-runtime/`、`src/main/daemon/` 及本报告文件内。未触碰域 5（`tavro-workspace` / `ipc/filesystem`）、域 7（`tavro-usage` / `rate-limits`）以及 `docs/milestones/RUST-03.md`，也未修改已有 6.1–6.3 CLI 子命令契约。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

在设计与实现阶段逐项对照 `docs/bug-checklist.md`：

- **有界容量**：`runtime-admission` 单行请求上限 8 MiB，受管 `gates`、`ledgers`、`growth_states`、`kill_logs` 实例上限各 64；`HostTerminalLedgerEntry` 中 `automaticAdmits` 上限 64；`user_resume_buckets` 上限 1024；`SelfInitiatedTreeKillLog` 环形缓冲上限 32，摘要拼接上限 200 字节；`ProcessGrowthBreaker` 单次最多上报 5 个熔断作用域。
- **高优通道不阻塞**：`interactive` 与 `user-resume`（令牌桶内）入场绕过自动恢复限流与熔断暂停，仅受全局主机终端上限约束；`self-initiated-tree-kill-log` 在淘汰与摘要排序时优先保留 PID 级定向强杀证据（`win-taskkill-tree`）。
- **错误不静默吞掉**：缺失 `tavro-rust` 二进制时由 `RustNdjsonWorker` / `spawnProcess` 显式抛错，不做静默回退；未知 `gateId` / `monitorId` / `ledgerId` / `logId` 或超限请求均返回显式错误；不可读进程表返回 `unknown` 并保留已有连续增长计数。
- **类型与编码检查**：NDJSON 行读取与详情截断均按 UTF-8 边界处理，TypeScript 桥接层全部通过 `oxfmt`、`oxlint` 与 `tsc --noEmit -p config/tsconfig.node.json`。

## 3. Rust 核心实现与协议设计

`tavro-runtime` 新增五个模块：

- `native/tavro-rust/crates/tavro-runtime/src/spawn_admission.rs`：实现 `resolve_spawn_charge`、`decide_spawn_admission`、`apply_spawn_admission`、`settle_spawn_admission`、`release_live_automatic`、`prune_user_resume_buckets`、`with_other_daemons_automatic_work` 与 `TerminalSpawnGateState` 状态机，支持跨守护进程令牌桶合并、自动恢复暂停/临界压力延迟（`defer`）与主机终端上限拒绝。
- `native/tavro-rust/crates/tavro-runtime/src/host_terminal_ledger.rs`：实现 `resolve_max_host_terminals`、`default_host_terminal_ledger_dir`、`parse_host_terminal_ledger_entry`（截断至最新 64 条 `automaticAdmits`）与 `HostTerminalLedger`（`0o600` 原子 `.tmp` 写入与重命名、`STALE_AFTER_MS = 300_000` 过期过滤及进程信号存活性校验）。
- `native/tavro-rust/crates/tavro-runtime/src/process_growth_breaker.rs`：实现 `evaluate_process_growth`（需满足 `min_rising_samples` 与 `sustain_ms` 才触发 `critical`）、`count_descendants_by_root`（支持环检测与 `skip` 排除子树）以及 `sample_os_process_growth`（调用实时 OS 进程表采样）。
- `native/tavro-rust/crates/tavro-runtime/src/crash_attribution.rs`：实现 `SelfInitiatedTreeKillLog`（32 条有界队列、`win-taskkill-tree` 优先淘汰与 `-5000ms..+250ms` 窗口归因摘要）与 `AutomaticWorkRunMarker` / `BootIdentity`（`is_same_boot`、`decide_startup_automatic_work_mode`、Linux `/proc/sys/kernel/random/boot_id` 与 Unix uptime 采集、`0o600` 原子落盘）。
- `native/tavro-rust/crates/tavro-runtime/src/admission_protocol.rs`：实现 `AdmissionService` 与 `serve_runtime_admission` 持久化 NDJSON 服务端。

`native/tavro-rust/crates/tavro-cli/src/main.rs` 追加注册 `runtime-admission` 子命令，并在 `capabilities` 的 `implemented` 列表中声明 `runtime.admission`。

## 4. TypeScript 宿主接入

- `src/main/rust-runtime/rust-admission-protocol.ts` 与 `src/main/rust-runtime/rust-admission-client.ts`：基于 `RustNdjsonWorker`（底层调用 `@tavro/process-host` `spawnProcess` 与 `resolveRustRuntimePath`）封装强类型异步客户端 `RustAdmissionClient`。
- `src/main/daemon/admission/rust-terminal-spawn-gate.ts`：提供 `RustTerminalSpawnGate`，将入场判定、等待队列唤醒、租约提交/放弃与主机上限拒绝接入 Rust 服务端。
- `src/main/daemon/admission/rust-process-growth-breaker.ts`：提供 `RustProcessGrowthBreaker`，桥接 `evaluate`、`sampleOs` 与 `countDescendants`。
- `src/main/daemon/admission/rust-crash-attribution.ts`：提供 `RustSelfInitiatedTreeKillLog` 与 `RustAutomaticWorkMarker`，桥接自发进程树强杀归因与启动运行标记判定。
- `src/main/daemon/rust-daemon-admission.test.ts`：面向真实 `tavro-rust` 二进制的 5 项端到端测试。

## 5. 验证与构建结果

以下检查均在最终代码修改后于本机完成并通过：

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 零警告通过。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全工作区测试全部通过（`tavro-runtime` 含本次新增 11 项单元测试全部通过）。
- **Release 构建与校验和**：`cargo build --release --manifest-path native/tavro-rust/Cargo.toml --bin tavro-rust` 成功构建并更新 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `ace5f6381f5ba0ed3a3d61a8ea19e9bf582f716691543f70fb2c0d36edaf980b`。
- **TypeScript 格式化、Lint 与类型检查**：`oxfmt --write`、`oxlint`（0 警告 0 错误）与 `tsc --noEmit -p config/tsconfig.node.json`（零错误）全部通过。
- **Vitest 真实二进制 E2E 测试**：`TAVRO_BACKGROUND_LAUNCH=1 vitest run src/main/daemon/rust-daemon-admission.test.ts src/main/daemon/rust-daemon-lifecycle.test.ts src/main/pty/scrollback/rust-pty-scrollback.test.ts src/main/pty/process-retirement/rust-runtime-exec.test.ts --maxWorkers=2` 共 4 个测试文件 22 项测试全部通过（域 6.4 新增 5 项 + 域 6.3 回归 5 项 + 域 6.2 回归 5 项 + 域 6.1 回归 7 项）。
