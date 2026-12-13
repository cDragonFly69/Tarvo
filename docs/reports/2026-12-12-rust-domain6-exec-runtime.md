# 域 6 执行运行时拆分设计与 6.1 Rust 迁移报告

日期：2026-12-12
分支：`cDragonFly69/rust-6-exec-runtime`
基线：`77d40e28f`

## 1. 盘点与边界范围

当前 Tavro 执行运行时分散在四组宿主模块中。`@tavro/process-host`（`src/packages/process-host/`）负责无 Electron 依赖的受控子进程启动、有界输出缓冲、取消信号、Windows 命令行转义与进程树强杀，且通过 `engines` 与构建配置保留 Node 18 远程宿主兼容性；`src/main/pty/` 负责 `node-pty` 子进程回收（`process-retirement/`）、环境注入、滚动回溯快照与 shell 启动探测；`src/main/daemon/` 负责常驻终端守护进程、`.p<hex>` 端点所有权、无头仿真与会话输出管线；`src/main/runtime/session-lifecycle/` 与 `src/main/crash-reporting/process-exits/` 负责会话关闭裁决、重启恢复投影与自发起 tree-kill 归因。

为避免与并发推进的域 4（会话历史/journal/搜索）及域 5（文件访问/监听/Git 工作树）产生冲突，本批次仅聚焦执行运行时边界，不触碰任何域 4、域 5 代码及 `docs/milestones/RUST-03.md`。

## 2. 域 6 拆分设计（6.1–6.5）

域 6 按依赖深度与平台隔离度拆分为五个可独立验证的子项：

- **6.1 受控子进程执行、有界输出缓冲与进程树探测/回收内核（本次交付）**：在 `native/tavro-rust/crates/tavro-runtime` 实现 `BoundedOutputSink`（`head`/`tail` 截断）、POSIX 进程表解析与防环后代收集（`parse_process_table`、`collect_descendant_rows`、`has_unambiguous_start_time`、`parse_linux_proc_stat_session_id`）、POSIX 进程组静默判定与双阶段回收（`SIGTERM` 宽限期后 `SIGKILL` 进程组）、以及带超时/输出超限即杀/stdin-EOF 取消的状态机 `run_controlled_process`。在 `tavro-cli` 注册 `runtime-run` 与 `runtime-probe-tree` 子命令，并接入 `src/main/pty/process-retirement/` 与 `src/main/rust-runtime/`。
- **6.2 PTY 原生宿主、终端仿真与会话输出管线**：迁移 `src/main/pty/scrollback/`、`src/main/daemon/pty-subprocess/`、`src/main/daemon/emulation/` 与 `session-output-pipeline` 中的 PTY 主从句柄生命周期、背压暂停/继续（`session-producer-pause`）与有界回滚缓冲区，确保会话重连与输出不丢失。
- **6.3 终端守护进程生命周期、端点所有权与崩溃恢复**：迁移 `src/main/daemon/endpoint/`、`.p<hex>` 原子 `link`→存活探测→`rename` 接管协议、`daemon/health/`、`daemon/process-scopes/`（cgroup / macOS login-session 死亡监听）与优雅重启恢复。
- **6.4 运行时入场控制、进程增长熔断与崩溃/重启归因**：迁移 `src/main/daemon/admission/`（`terminal-spawn-gate`、`host-terminal-ledger`、`process-growth-breaker`）与 `self-initiated-tree-kill-log` 归因记录。
- **6.5 `@tavro/process-host` 全量原生替换与跨平台验收**：在保持 Node 18 remote-host 契约的前提下，收敛 Windows `taskkill`/Job Object、POSIX `lsof` 探测与本地子进程屏障到 `tavro-runtime`，完成 macOS/Linux/Windows 三平台与 Electron/CLI 全链路验收。

## 3. 6.1 实现与宿主接线摘要

Rust 侧新增独立 crate `native/tavro-rust/crates/tavro-runtime`，包含以下模块：

- `src/output_sink.rs`：实现 `BoundedOutputSink` 与 `OutputCapture`（`Head` / `Tail`），精确跟踪 `total_bytes` 与 `truncated()` 状态，对齐 `@tavro/process-host` 的 `createOutputSink` 语义。
- `src/process_table.rs`：实现 `parse_process_table`、`collect_descendant_rows`、`parse_lstart_ms`、`has_unambiguous_start_time` 与 `parse_linux_proc_stat_session_id`，保留重复根歧义拒绝、僵尸根隔离、环路保护及同秒 PID 复用防护。
- `src/process_tree.rs`：实现 `run_ps_bounded`（32 MiB 上限与超时强杀）、`process_group_exists`、`is_posix_process_group_quiet`、`reap_process_tree` 与 stdio JSON 处理器 `run_probe_tree_stdio`。
- `src/controlled_process.rs` 与 `src/protocol.rs`：实现独立进程组（`process_group(0)`）子进程生命周期状态机（`Completed`、`TimedOut`、`Cancelled`、`OutputLimitKilled`、`SpawnFailed`），监听 stdin 关闭/字节输入以立即取消并回收整棵进程树。

TypeScript 宿主侧新增并更新以下接线：

- `src/main/pty/process-retirement/rust-process-tree-probe.ts`：通过 `@tavro/process-host` 的 `spawnProcess` 调用 `tavro-rust runtime-probe-tree`，提供 `captureProcessTableViaRust`、`captureDescendantSnapshotViaRust`、`isPosixProcessGroupQuietViaRust` 与 `reapProcessTreeViaRust`。
- `src/main/pty/process-retirement/pty-descendant-fresh-table.ts`：保留 Darwin `libproc` 进程内快速路径，在其不可用或超时时直接路由到 `captureProcessTableViaRust`，移除原有的 `execFile('ps')` 兜底路径。
- `src/main/rust-runtime/rust-controlled-process.ts`：提供 `runControlledProcessViaRust`，将 `AbortSignal` 映射为 `stdin.end()` 以驱动 Rust 侧立即取消与进程组回收。

## 4. 验证与构建结果

以下检查均在最终修改后于本机（macOS arm64，Rust 1.100.1，Node v26.12.1）全部通过：

- **Rust Clippy**：`cargo clippy --workspace --all-targets -- -D warnings` 零警告通过。
- **Rust 全工作区测试**：`cargo test --workspace` 共 82 项测试全部通过（其中 `tavro-runtime` 新增 12 项单元测试）。
- **Release 构建与能力声明**：`cargo build --release` 成功产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `76cc2359e0727d74f4c8da1c79ef7bc3f5aab15461bf4fe72dbfe3a3defbc74f`）；`tavro-rust capabilities` 已包含 `runtime.controlled-process` 与 `runtime.process-tree-probe`。
- **TypeScript 类型检查、格式化与 Lint**：`pnpm tc:node`、`oxfmt --write` 与 `oxlint`（5 个新增/修改 TS 文件，0 警告 0 错误）全部通过。
- **真实子进程 E2E 与单元测试**：`TAVRO_BACKGROUND_LAUNCH=1 npx vitest run src/main/pty/process-retirement/rust-runtime-exec.test.ts src/main/pty/process-retirement/pty-descendant-termination.test.ts` 共 2 文件 19 项测试全部通过，覆盖真实 OS 进程表采集、真实 `sh -c "sleep 30 & wait"` 后代捕获与整树回收、`tail` 有界输出、`AbortSignal` 取消回收、输出超限强杀、超时强杀及 `readFreshProcessTable` 回退接线。

## 5. 下一步 6.2 建议

建议下一步围绕 **6.2（PTY 原生宿主、终端仿真与会话输出管线）** 推进：先冻结 `src/main/daemon/__fixtures__/pty-transcripts/` 的真实终端转录夹具，将 `daemon-session-scrollback-window` 与 `session-output-pipeline` 中的有界回滚缓冲及背压暂停/继续状态机迁入 `tavro-runtime`，再逐步对接 `pty-subprocess` 的流式读写与重连恢复。
