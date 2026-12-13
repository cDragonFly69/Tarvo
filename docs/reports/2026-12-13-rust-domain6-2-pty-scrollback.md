# 域 6.2 PTY scrollback 缓冲与 producer-pause 流控 Rust 迁移报告

日期：2026-12-13
分支：`cDragonFly69/rust-62-pty-scrollback`
基线：`f2fa1a7e7`

## 1. 范围与隔离边界

本次工作在域 6.1 执行运行时内核的基础上，将 PTY 有界滚动缓冲区（scrollback）与生产者暂停（producer-pause）流控状态机迁入 `native/tavro-rust/crates/tavro-runtime`，并通过 `tavro-cli` 暴露持久化 NDJSON 协议接口供 TypeScript 宿主桥接。

为避免与并发分支冲突，全部改动严格限定在 `native/tavro-rust/crates/tavro-runtime`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/pty/scrollback/` 及本报告文件内。未触碰域 4（`tavro-history`）、域 5（`tavro-workspace`）及 `docs/milestones/RUST-03.md`。

## 2. Rust 核心实现与协议设计

`tavro-runtime` 新增三个独立模块，保持原有 PTY 字节界限、高/低水位迟滞区间与无静默降级语义：

- `native/tavro-rust/crates/tavro-runtime/src/pty_scrollback.rs`：实现有界环形字节缓冲 `PtyScrollbackBuffer`（默认 512 KiB，硬上限 16 MiB），维护单调递增的流偏移（`start_offset` / `end_offset`）与丢弃字节统计（`dropped_bytes` / `truncated`）。淘汰头部旧数据时自动跳过孤立 UTF-8 续字节，跨分片写入时保留尾部不完整多字节序列以便重组；`read_slice` 与 `read_tail` 在切片首尾均按 UTF-8 字符边界对齐并准确回报 `gap_bytes`。另提供与原 TS 快照截断等价的 `trim_trailing_utf8_bytes` 与 `decode_from_first_utf8_boundary`。
- `native/tavro-rust/crates/tavro-runtime/src/producer_pause.rs`：实现时钟注入的确定性状态机 `SessionProducerPauseState`（保留 5 秒客户端防卡死保险丝 `PRODUCER_PAUSE_FAILSAFE_MS` 与 60 秒流背压停滞看门狗 `STREAM_BACKPRESSURE_STALL_WATCHDOG_MS`，且重复背压不会推迟已启动的停滞看门狗）以及多客户端多会话水位裁决器 `StreamBackpressureController`（保留全局 4 MiB / 1 MiB 与单会话 64 KiB / 32 KiB 迟滞水位、可丢弃后台会话过滤及停滞释放集合）。
- `native/tavro-rust/crates/tavro-runtime/src/pty_scrollback_protocol.rs`：实现 `PtyScrollbackService` 与 `serve_runtime_pty_scrollback` 持久化 NDJSON 服务端（单行上限 8 MiB、受管会话上限 256），支持 `create_session`、`destroy_session`、`append`、`read_tail`、`read_slice`、`ack_consumed`、`clear_scrollback`、`resize_limit`、`pause`、`resume`、`tick`、`release`、`stats`、`trim_utf8_tail` 与 `evaluate_backpressure`。任何未知会话或非法请求均显式返回 `{ ok: false, error }`，不做静默降级。

`native/tavro-rust/crates/tavro-cli/src/main.rs` 注册了 `runtime-pty-scrollback` 子命令，并在 `capabilities` 输出的 `implemented` 列表中声明 `runtime.pty-scrollback` 与 `runtime.producer-pause`。

## 3. TypeScript 宿主桥接

TypeScript 宿主侧在 `src/main/pty/scrollback/` 新增桥接客户端、流控控制器与真实二进制集成测试：

- `src/main/pty/scrollback/rust-pty-scrollback-client.ts`：基于 `RustNdjsonWorker` 复用持久化 `tavro-rust runtime-pty-scrollback` 子进程，封装全部 15 项操作的强类型异步接口，并对返回字段执行显式校验。
- `src/main/pty/scrollback/rust-pty-flow-controller.ts`：提供 `RustPtyFlowController`，将 `SubprocessHandle` 的 `pause` / `resume` 与 Rust 侧滚动缓冲及水位状态机绑定。收到 Rust 返回的 `nextDeadlineMs` 时统一调度单一看门狗定时器；当流停滞看门狗触发 `shedBacklog` 时，严格按先丢弃积压回调、再恢复生产者的顺序执行，与原有 `SessionProducerPause` 行为一致。
- `src/main/pty/scrollback/rust-pty-scrollback.test.ts`：针对真实编译产物执行端到端测试，覆盖能力声明、有界缓冲 UTF-8 截断与分片读取、高低水位暂停/恢复迟滞、停滞看门狗先泄洪后恢复顺序、全局/单会话背压裁决以及未知会话显式报错。

## 4. 验证与构建结果

以下检查均在最终修改后于本机（macOS arm64，Rust 1.100.1，Node v26.12.1）全部通过：

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 零警告通过。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 共 117 项测试全部通过（其中 `tavro-runtime` 25 项，本次新增 13 项覆盖 scrollback 截断、UTF-8 边界、高低水位 pause/resume、双看门狗及 NDJSON 协议测试）。
- **Release 构建与校验和**：`cargo build --release --manifest-path native/tavro-rust/Cargo.toml --bin tavro-rust` 成功构建 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `e11eaef1ab926faf68d454e8982e3270d71e31b291ba9ee5d9b3ea83cd57620f`。
- **TypeScript 检查与格式化**：`oxfmt --write`（3 个新增文件）、`oxlint`（0 警告 0 错误）与 `tc:node`（`config/tsconfig.node.json` 零错误）全部通过。
- **Vitest 真实二进制 E2E 测试**：`TAVRO_BACKGROUND_LAUNCH=1 ./node_modules/.bin/vitest run src/main/pty/scrollback/rust-pty-scrollback.test.ts src/main/pty/process-retirement/rust-runtime-exec.test.ts --maxWorkers=2` 共 2 文件 12 项测试全部通过（域 6.2 新增 5 项 + 域 6.1 回归 7 项）。

## 5. 下一步 6.3 建议

建议 6.3 沿两条线推进：先将 `src/main/daemon/endpoint/` 中的 `.p<hex>` 原子 `link` 探活与 `rename` 端点接管协议、`daemon/health/` 存活检测以及 `daemon/process-scopes/` 进程作用域监听迁入 `tavro-runtime`，再把现有 `DaemonSession` 的异步快照落盘与流式重连读取逐步切至 `RustPtyFlowController`，实现守护进程重连与崩溃恢复的全链路 Rust 化。
