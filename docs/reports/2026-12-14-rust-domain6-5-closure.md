# 域 6.5 进程宿主原生收敛与域 6 全量契约验收报告

日期：2026-12-14
分支：`cDragonFly69/rust-65-closure`
基线：`da286be32`

## 1. 范围与隔离边界

本次工作在域 6.1–6.4 的基础上，完成 `@tavro/process-host` 纯本地进程探测/终止/收口逻辑向 `native/tavro-rust/crates/tavro-runtime` 与 `tavro-cli` 的收敛，并在 TypeScript 宿主侧完成统一桥接与域 6 全量契约验收。同时保持 `src/packages/process-host/src/posix-lsof-probe.ts`（`RELAY_LSOF_PROBE_JS`）等 Node 18 remote-host 远程 SSH 契约兼容不变。

全部改动严格限定在 `native/tavro-rust/crates/tavro-runtime/`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/rust-runtime/`、`src/main/pty/process-retirement/`、`src/main/daemon/` 及本报告文件内。未触碰域 5（`tavro-workspace` / `ipc/filesystem`）、域 7（`tavro-usage` / `rate-limits`）以及 `docs/milestones/RUST-03.md`。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

在设计与实现阶段逐项对照 `docs/bug-checklist.md`：

- **有界容量**：`runtime-process-host` NDJSON 单行请求上限 8 MiB；`ps` 输出上限 `256 KiB`（PTY 进程表 `1 MiB`）；`lsof` 目录探测上限 `8 KiB`，Unix Socket 探测上限 `1 MiB`；`sysctl`/procfs 读取上限 `1 KiB` / `1 MiB`；均按 UTF-8 边界与 `Head` 截断。
- **超时与取消回收**：所有子进程探测与 `taskkill` 调用均在独立进程组（Unix）或 `CREATE_NO_WINDOW`（Windows）下执行并受显式超时约束；超时即强杀整个进程组并等待读取线程回收，不留孤儿进程；`controlled_process.rs` 在非 Unix 平台补齐 `terminate_windows_process_tree` 树级强杀收口。
- **错误显式上报**：缺失 `tavro-rust` 二进制时由 `RustNdjsonWorker` / `spawnProcess` 显式抛错，不做静默回退；非 Windows 平台调用 `terminate_windows_process_tree` 显式返回错误；无效 JSON 或未知操作返回结构化 `ok: false` 错误。
- **类型与编码检查**：TypeScript 桥接层与测试全部通过 `oxfmt`、`oxlint` 与 `config/tsconfig.node.json` 类型检查。

## 3. Rust 核心实现与宿主接入

- **Rust 核心（`tavro-runtime` + `tavro-cli`）**：
  - `native/tavro-rust/crates/tavro-runtime/src/process_host_ops.rs`：实现 `capture_pty_process_table`（带 `PsDialect` 缓存）、`read_linux_session_id`、 `probe_pty_foreground_group`（含 TTY 归一化与自身 PID 保护）、`read_terminal_ps`、`read_terminal_process_rows`、`probe_lsof_directory`、`probe_lsof_unix_socket`（含 `/proc/net/unix` 交叉校验与进程组静默等待）、`terminate_windows_process_tree` 与 `probe_system_pty_limit`。
  - `native/tavro-rust/crates/tavro-runtime/src/process_host_protocol.rs`：实现 `ProcessHostService` 与 `serve_runtime_process_host` 持久化 NDJSON 服务端。
  - `native/tavro-rust/crates/tavro-runtime/src/controlled_process.rs`：非 Unix 平台终止收口增加 `terminate_windows_process_tree` 进程树强杀。
  - `native/tavro-rust/crates/tavro-cli/src/main.rs`：追加注册 `runtime-process-host` 子命令并在 `capabilities` 中声明 `runtime.process-host`。
- **TypeScript 宿主桥接**：
  - `src/main/rust-runtime/rust-process-host-protocol.ts` 与 `src/main/rust-runtime/rust-process-host-client.ts`：基于 `RustNdjsonWorker` 封装 `RustProcessHostClient`。
  - `src/main/pty/process-retirement/windows-process-tree-kill.ts`、`posix-pty-process-table.ts`、`posix-pty-foreground-group.ts`、`terminal-process-rows.ts`：将本地 `taskkill.exe`、`ps` 进程表、前景进程组与终端进程行探测收敛至 `RustProcessHostClient`（保留 darwin `libproc` 进程内快速路径与单测注入接口）。
  - `src/main/daemon/executable-host/macos/macos-daemon-bundle-retirement.ts` 与 `src/main/daemon/admission/system-pty-limit.ts`：将 `/usr/sbin/lsof` 目录占用检查与 `sysctl`/procfs PTY 上限探测收敛至 `RustProcessHostClient`。
  - `src/main/rust-runtime/rust-process-host.test.ts`：面向真实 `tavro-rust` 二进制的域 6.5 E2E 测试（含 `6.1`–`6.5` 能力声明、缺失二进制显式失败、`ps`/`sysctl`/`lsof` 真实 Unix Socket 探测及跨平台错误边界）。

## 4. 验证与构建结果

以下检查均在最终代码修改后于本机完成并通过：

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 零警告通过。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全工作区测试全部通过（`tavro-runtime` 58 项单元测试全部通过）。
- **Release 构建与校验和**：`cargo build --release --manifest-path native/tavro-rust/Cargo.toml --bin tavro-rust` 成功构建并更新 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `75eef4b8521083e9f10767f035bced424e924d28ce82ccfbf6624b7832dcd413`。
- **TypeScript 格式化、Lint 与类型检查**：`oxfmt --write`、`oxlint`（0 警告 0 错误）与 `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json`（零错误）全部通过。
- **Vitest 真实二进制 E2E 与回归测试**：`TAVRO_BACKGROUND_LAUNCH=1 vitest run --config config/vitest.config.ts src/main/rust-runtime/rust-process-host.test.ts src/main/daemon/rust-daemon-admission.test.ts src/main/daemon/rust-daemon-lifecycle.test.ts src/main/pty/scrollback/rust-pty-scrollback.test.ts src/main/pty/process-retirement/rust-runtime-exec.test.ts src/main/pty/process-retirement/windows-exited-root-tree-kill.test.ts src/main/pty/process-retirement/pty-descendant-termination.test.ts --maxWorkers=2` 共 7 个测试文件 42 项测试全部通过（域 6.5 新增 3 项 + 域 6.4 回归 5 项 + 域 6.3 回归 5 项 + 域 6.2 回归 5 项 + 域 6.1 回归 7 项 + `windows-exited-root-tree-kill` 5 项 + `pty-descendant-termination` 12 项）。
