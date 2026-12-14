# 域 9.3 断线重连状态机、退避阶梯与多路复用调度器 Rust 迁移报告

日期：2026-12-14
分支：`cDragonFly69/rust-93-reconnect-mux`
基线：`14756803e`

## 1. 迁移范围、隔离边界与防回归核对

本阶段将 SSH 断线重连退避阶梯、重连错误分类、宿主机休眠挂起与唤醒后重连抑制窗口状态机，以及多路复用写入车道公平调度与背压准入决策迁入 `tavro-remote` Rust 核心，并通过 `tavro-cli` 的 `remote-ssh-scheduler` 持久 NDJSON 子命令暴露给 TypeScript 宿主。Rust 侧只负责确定性状态转移与调度决策，不持有任何定时器或真实 socket I/O，计时器与传输写入生命周期继续由 TS 宿主驱动。

本批次严格遵守隔离边界：仅改动 `native/tavro-rust/crates/tavro-remote/`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/ssh/` 与本报告，未触碰域 5、域 6、域 7、域 8 及 `docs/milestones/RUST-03.md`，并保持 9.1/9.2 的 `remote-routing`、`remote-ssh-config`、`remote-ssh-protocol` 与 `remote-wsl-path` 契约 100% 兼容。

开工前已对照 `docs/bug-checklist.md` 完成防回归核对并固化以下约束：

- **有界容量上限（BUG-001）**：多路复用调度器默认维持普通车道 2 MiB / 2,048 帧与控制车道 `16 MiB + 13 B` / 512 帧的背压上限，并在 Rust 侧额外施加全局硬上限（8,192 帧、64 MiB）与持久 NDJSON 会话上限（256 个）；错误分类消息体上限为 1 MiB；单行 stdio 请求维持 16 MiB 上限。
- **JS 语义等价（BUG-006）**：错误分类完整保留 `Permission denied` 认证方式匹配、`connect to host ... port ...` 行内边界匹配、`HostKeyVerificationError` 优先拦截及裸 `connection closed by` 不误判为瞬态错误等语义；休眠挂起判定严格区分 `runtime-ssh-` 前缀目标，并保留 `ssh_host_asleep` 错误码与文案。
- **显式失败契约**：TS 宿主通过 `@tavro/process-host` 的 `runProcessSync` 调用 `tavro-rust remote-ssh-scheduler`，缺失二进制、超时、非零退出或非法 JSON 一律抛出 `RustRemoteBridgeError`，在 `ssh-host-sleep-hold.ts` 等入口中不吞错、不静默回退旧 TS 实现。

## 2. Rust 核心与宿主接线摘要

Rust 侧在 `native/tavro-rust/crates/tavro-remote/` 新增五个零额外第三方依赖模块：

- `src/ssh_reconnect_ladder.rs`：实现 `SshReconnectLadderState`、`compute_flap_delay_cap_ms`（`FLAP_DELAY_CAP_MS = 5000`）与 `next`/`mark_connected`/`mark_attempt_failed`/`reset`，区分闪断限幅与连续握手失败放弃阈值，并在稳定连接满 60 秒后仅重置一次退避索引。
- `src/ssh_reconnect_errors.rs`：实现 `classify_ssh_error`，纯 Rust 无正则依赖完成密码短语、认证失败、Agent 回退、瞬态 errno/超时、System SSH 回退、ssh2 算法协商、GSSAPI 回退、瞬态重连与确定性主机失败九项分类。
- `src/ssh_host_sleep_hold.rs`：实现 `SshHostSleepHoldState`（`awake` / `sleeping` / `wake-suppression`）、`evaluate_host_sleep_hold`、`format_ssh_host_asleep_error` 与 `should_retry_after_network_return`（含 5 秒陈旧后台连接阈值），纯时间戳驱动、无内部定时器。
- `src/ssh_mux_scheduler.rs`：实现 `MuxSchedulerState` 与 `check_mux_admission`，保证 `liveness` 最高优先级、每 4 次 `control` 写入至少调度 1 次 `ordinary` 防饥饿、`clear` 按 `liveness` / `control` / `ordinary` 顺序清空并重置计数，以及帧数和字节数双维度有界背压拒绝。
- `src/protocol_scheduler.rs` 与 `tavro-cli/src/main.rs`：注册 `remote-ssh-scheduler` 持久 NDJSON 子命令（同时支持无状态单次状态转移与有界持久会话 `mux_session_*`），并在 `capabilities` 声明 `remote.ssh-reconnect-ladder`、`remote.ssh-reconnect-errors`、`remote.ssh-host-sleep-hold` 与 `remote.ssh-mux-scheduler`。

TypeScript 宿主侧完成桥接封装与生产入口替换：

- `src/main/ssh/config/rust-remote-ssh-bridge.ts` 与 `rust-remote-ssh-scheduler-bridge.ts`：扩展 `invokeRemoteSubcommandSync` 支持 `remote-ssh-scheduler`，统一暴露 9.3 全部状态转移与调度桥接函数。
- `src/main/ssh/connection/reconnect/ssh-reconnect-ladder.ts`、`ssh-reconnect-error-classification.ts` 与 `ssh-connection-reconnect.ts`：将退避阶梯、错误分类与网络恢复陈旧尝试判定切换至 Rust 桥接，保留原有定时器与连接生命周期控制。
- `src/main/ssh/connection/ssh-host-sleep-hold.ts`：将运行时主机休眠挂起判定、宿主机休眠/唤醒抑制状态转移与 `createSshHostAsleepError` 切换至 Rust 桥接，同时保留宿主 `asleepCheck` 回调异常隔离且不吞 `RustRemoteBridgeError`。
- `src/main/ssh/protocol/ssh-multiplexer-writer-lane-scheduler.ts` 与 `ssh-multiplexer-transport-writer.ts`：将车道公平调度、有界队列入队与传输写入背压准入检查切换至 Rust 桥接，TS 侧仅保留对象引用映射与底层传输写入回调。

## 3. 验证与构建结果

所有验证均在最终代码状态下于本机（macOS arm64）执行通过：

- **Rust Clippy**：`cargo clippy --workspace --all-targets -- -D warnings` 零告警通过。
- **Rust 全工作区测试**：`cargo test --workspace` 共 175 项测试全部通过（其中 `tavro-remote` 共 41 项单元测试，含 9.3 新增 16 项退避阶梯、错误分类、休眠唤醒抑制窗口、多路复用公平调度与背压边界、持久 NDJSON 会话测试）。
- **Release 构建与能力声明**：`node config/scripts/native-build/build-rust-runtime.mjs` 产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `1d509061439b61ce7d15d1b874bddd69f728bdfdf79bbb4bde481797dbf28449`；`tavro-rust capabilities` 已输出 9.3 四项新能力并完整保留 9.1 与 9.2 全部能力。
- **TS 格式化、Lint 与类型检查**：`oxfmt --write` 与 `oxlint` 对全部 9 个新增/修改 TS 文件 0 警告 0 错误；`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 零报错通过。
- **真实二进制 Vitest E2E 与回归测试**：`TAVRO_BACKGROUND_LAUNCH=1 vitest run` 执行 9 个测试文件共 50 项测试全部通过（耗时 1.75s），包含新增 `src/main/ssh/config/rust-remote-domain9-3.test.ts`（6 项：退避阶梯与闪断限幅、错误分类等价性、休眠挂起与唤醒抑制窗口、多路复用公平调度与背压拒绝、持久 NDJSON 会话往返、缺失二进制显式抛出 `RustRemoteBridgeError`），以及 9.1/9.2 回归与既有 SSH 套件（`rust-remote-domain9.test.ts`、`rust-remote-domain9-2.test.ts`、`ssh-config-loader.test.ts`、`ssh-host-key-verifier.test.ts`、`ssh-known-hosts-source.test.ts`、`ssh-host-key-store.test.ts`、`ssh-posix-command-wrapper.test.ts`、`system-ssh-sftp-path.test.ts`）。
