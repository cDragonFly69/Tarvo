# RUST 性能优化 #4：持久终端守护进程整进程迁为纯 Rust

日期：2026-12-15
分支：`cDragonFly69/rust-perf-terminal-daemon`（基于 `cDragonFly69/rust-104b-macos-package-baseline` `f68282fa859207d8a42295577dabb9b5b5026319` 切出，未推送）
范围：`native/tavro-rust` 的 `tavro-runtime` 与 `tavro-cli`、共享 `Cargo.lock`（无新增第三方依赖）、持久终端守护进程拉起与协议相关 TS 宿主代码、真实二进制回归单测、基准脚本与报告。

## 1. 结论

本次实现了纯 Rust 持久终端守护进程子命令 `tavro-rust terminal-daemon`，并将原拉起 Node `daemon-entry.js` 的 TS 宿主入口全部切换为拉起该 Rust 二进制，缺失或不可执行时 fail-closed 显式报错，不保留静默回退。最终代码状态下六道门禁全部通过，104 项能力保留了原有全部 103 项并仅新增 `runtime.terminal-daemon`。实测稳态常驻 RSS 从 Node 基线的 67.28 MiB 降至 7.31 MiB，下降 89.13%；8 个活跃会话下从 73.36 MiB 降至 8.69 MiB，下降 88.16%；64 MiB 连续输出时吞吐从 20.91 MiB/s 提升到 24.52 MiB/s，峰值 RSS 从 89.91 MiB 降至 11.44 MiB，背压场景下 p95 帧转发延迟从 0.73 ms 降至 0.24 ms。

## 2. 前置核对与基线

前置报告 [2026-12-14-rust-domain10-4b-macos-package-baseline.md](2026-12-14-rust-domain10-4b-macos-package-baseline.md) 实测 `Tavro Agents.app/daemon-entry.js` 常驻占用 47–63 MB RSS。本次在同一主机上用当前 HEAD 的 `out/main/daemon-entry.js`（SHA-256 `4e387d64d83b825443b44d035e4346758a1d59b6c5e054c39c05000b55fe15af`，按生产启动参数附加 `--max-semi-space-size=4`）作为 Node 基线，与 release `tavro-rust` 配对测量；Node 基线空闲 RSS 实测 67.28 MiB、8 会话 73.36 MiB，与前置报告记录的量级一致（本次时段主机负载较高）。

已按任务列出的五项防回归约束核对实现：有界容量与背压（BUG-001）、跨平台路径与端点（BUG-005）、符号链接与权限校验（BUG-010）、缺失二进制 fail-closed（BUG-021）、进程生命周期与零孤儿（BUG-022）。需要说明的是，本仓库当前 `docs/bug-checklist.md` 中部分编号对应的是其他业务缺陷；本次按任务说明的约束语义执行，并以第 3 节设计与第 5 节真实二进制回归测试作为证据。

## 3. 架构与实现

### 3.1 纯 Rust 守护进程

`tavro-runtime` 新增 [terminal_daemon.rs](../../native/tavro-rust/crates/tavro-runtime/src/terminal_daemon.rs) 与 [terminal_daemon_pty.rs](../../native/tavro-rust/crates/tavro-runtime/src/terminal_daemon_pty.rs)，`tavro-cli` 注册 `terminal-daemon` 子命令并在 `capabilities` 增加 `runtime.terminal-daemon`。PTY 创建、读写循环、resize、信号发送、滚动缓冲、Unix Domain Socket 监听、多客户端 attach/detach 与帧转发全部在 Rust 进程内完成，不依赖 Node 或 node-pty。PTY 使用 `openpty`（macOS）或 `posix_openpt/grantpt/unlockpt/ptsname`（其他 Unix）后 `fork`、`setsid`、`ioctl(TIOCSCTTY)`、`dup2` 与 `execve`；`TIOCSCTTY` 在 Linux 使用 `libc::Ioctl` 以兼容 glibc/musl，macOS 使用 `c_ulong` 请求类型，master/slave 描述符立即设置 `FD_CLOEXEC`（Linux `posix_openpt` 同时传入 `O_CLOEXEC`），子进程在 `dup2` 后关闭多余描述符并清除 stdio 的 `FD_CLOEXEC`，避免并发 `fork` 泄漏其他会话的 slave fd。滚动缓冲直接复用既有 `PtyScrollbackBuffer`（单会话 512 KiB 上限），快照与断线重连回放由 `scrollbackAnsi` 与 `outputSequence` 提供。

复用的纯 Rust 模块同时包含 `endpoint_ownership` 的 `.p<hex>` 私有绑定与原子发布逻辑、`daemon_health` 的端点目录信任判定，以及 `pty_scrollback` 的 UTF-8 边界与环形淘汰实现。守护进程不引入新 crate，`Cargo.toml` 与 `Cargo.lock` 无依赖变更。

### 3.2 协议、鉴权与安全兼容

守护进程保持协议版本 63 的既有 TS 客户端协议：`hello` 控制/流双连接、token 校验、`daemonIdentity`（pid、startedAtMs、launchNonce、entryPath、appVersion、spawnerExecPath）、流侧 `binary-v1` 协商（保留 NDJSON 回退）、控制侧 NDJSON 请求响应及 `notify_` 前缀无响应语义。已实现 `createOrAttach`（含 `attachOnly`、`historySeed`/分片传输、launchAgent、paneKey）、`write`、`resize`、`signal`、`kill`（含 fenced 终止）、`detach`、`listSessions`、`getCwd`、`getSize`、`getSnapshot`、`takePendingOutput`、`clearScrollback`、`resetInputModes`、`setLaunchNote`、`setSessionBackground`、`pausePty`/`resumePty`、`reportFocusLost`/`requestRepaint`、`closeStartupQueryAuthority`、`setColorQueryReplyColors`、`ping`、`ptySpawnHealth`、`asyncIoHealth`、`systemResolverHealth`、`fullDiskAccessStatus`、`terminalLimitStatus`/`setTerminalLimit`、`shutdownIfIdle` 与 `shutdown`，未知请求返回既有 `Unknown request type` 文本。数据事件使用 `binary-v1` DATA 帧或 NDJSON，退出、输入关闭与错误事件保持既有结构。

安全边界与 TS 服务端保持一致并加强：socket、token 与 PID 文件的父目录统一校验为当前用户拥有的非符号链接私有目录，规范 socket、token 与 PID 目标若为符号链接一律拒绝；token 与 PID 文件先写入同目录带唯一随机后缀的私有临时文件（`O_NOFOLLOW`、`O_EXCL`、`0600`，并用 `File::set_permissions` 即 `fchmod` 固定权限），再原子 `rename` 覆盖目标，因此前序守护进程被 `SIGKILL` 或崩溃残留的旧 PID/token 文件不会再阻断重启；socket 绑定后同样收紧为 0600。`hello` 身份显式声明 `providerSpawn=false`，不因 `TAVRO_PROVIDER_HOST=1` 虚报未实现的 `probeProviderCwd`/`spawnProvider` 能力，macOS launchd 任务也不再注入该变量。token 比较使用定长常量时间比较；启动沿用既有 endpoint 所有权判定，占用时返回退出码 20，失去或不确定时拒绝服务且不删除他人端点。优雅退出时仅当 inode 归属仍属于本进程、token 内容匹配且 PID 记录匹配自身 pid 与 launchNonce 时清理对应文件。

### 3.3 有界容量与背压

所有输入与内存路径都有硬上限：连接数上限 128、会话数上限 128、单行 NDJSON 上限 16 MiB、单会话滚动缓冲 512 KiB、单会话待取输出 2 MiB、单客户端写队列 2 MiB，会话 ID 与历史种子分片同样受长度与数量约束。生产代码路径不使用 `unwrap()`/`expect()`，互斥锁通过 `lock_or_recover` 恢复中毒状态，避免 `Mutex` 中毒引发 panic。PTY 写入改为 `poll(POLLOUT)` 分片等待并设 2 秒总超时，每轮检查会话存活、终止请求与守护进程关闭状态，遇到 `EAGAIN` 不再无限自旋，超时返回明确的 `TimedOut` 错误；初始命令写入前先释放全局 `create_lock`，避免阻塞写入拖死全局会话创建。PTY 读取使用非阻塞排空，并在写队列达到 1 MiB 高水位时暂停该会话的 PTY 读取，降至低水位后恢复；慢客户端持续积压 3 秒后仅断开该慢连接并解除会话背压，其他会话各自拥有独立线程与队列，不受阻塞。缓冲超限时丢弃最旧滚动内容、标记待取输出溢出或移除最慢客户端，不会无限增长。

### 3.4 生命周期与零孤儿

每个会话拥有独立的 PTY 读取线程与进程回收线程；master fd 由 `RwLock<Option<OwnedFd>>` 持有，读取、写入与 resize 在读锁内使用 fd，回收线程先 join 读取线程再获取写锁关闭并置空，消除原始 fd 复用竞态。回收线程在进程锁内用非阻塞 `waitpid(WNOHANG)` 轮询并标记 `root_reaped`，信号发送与回收通过同一把锁串行化，根进程回收后只对所属进程组发送 `SIGKILL`，避免对已回收 PID 重复 `kill`/`waitpid` 误伤复用 PID。异常启动路径会 join 已启动的读取线程、回收子进程并在写锁内关闭 master，同时设置 `root_reaped` 与退出状态；新会话先注册客户端 attach 再启动 reader 线程，杜绝首包丢失；客户端断连时清理其未完成的 history seed transfer。`kill` 先发送 `SIGTERM`，在限定时间内未退出则升级 `SIGKILL`；守护进程收到 `SIGTERM`/`SIGINT`/`SIGHUP` 或 RPC `shutdown`/`shutdownIfIdle` 时停止 accept、关闭连接、先 `SIGTERM` 全部会话进程组再 `SIGKILL` 剩余组并等待回收，最后清理自身 socket、token 与 PID 文件。

### 3.5 TS 宿主切换与 fail-closed

新增 [rust-daemon-host.ts](../../src/main/daemon/launch/rust-daemon-host.ts) 负责解析并校验 `tavro-rust` 可执行文件，缺失、非普通文件或在 Unix 上不可执行时抛出 `RustTerminalDaemonUnavailableError`。`createOutOfProcessLauncher` 先检查端点目录私有性，再在 adopt 或启动之前执行该校验，缺失即显式失败，绝不回退 Node。`spawnDaemonChildProcess` 改为直接 `spawn` Rust 二进制并传入 `terminal-daemon` 参数与 `--ready-stdout`，使用普通 stdout/stderr 管道而非 Node IPC；`launchDaemonChild` 从有界 stdout 行读取就绪身份与占用错误，识别 `DAEMON_EXIT_ENDPOINT_OCCUPIED`，并保留启动失败清理与终止逻辑。为遵守单文件 300 行预算，就绪行解析与子进程终止分别拆分为 [daemon-ready-stdout.ts](../../src/main/daemon/launch/daemon-ready-stdout.ts) 与 [daemon-child-termination.ts](../../src/main/daemon/launch/daemon-child-termination.ts)，由原模块重导出保持调用方兼容。

macOS 稳定 launchd 启动路径同步切换：`materializeMacDaemonBundle` 不再复制 Node helper 应用包，而是把 Rust 二进制按内容 SHA-256 命名复制到私有 `daemon-host/macos` 目录并以该副本作为 plist `ProgramArguments[0]`，继续保留既有私有目录、launchd job label、陈旧副本回收与 PID 归属校验，并移除 `TAVRO_PROVIDER_HOST=1` 注入以与 `providerSpawn=false` 保持一致。PID 进程命令行匹配函数同时识别 `daemon-entry` 与 `terminal-daemon`，使既有 adopt/清理身份校验继续工作。`tavro-cli` 在首段 `match` 中提前分派并返回 `TerminalDaemon`，守护进程全生命周期不再持有 `stdout.lock()`；`Capabilities` 中的 `runtime.terminal-daemon` 仅在 Unix 下宣告，与子命令的 `#[cfg(unix)]` 门控一致。

### 3.6 独立复审加固项对照

针对独立只读代码审查对首个提交 `60155d08e` 提出的 5 项 P1 与 6 项 P2，已逐项修复并补充回归测试。主要变化如下：PID/token 写入改为同目录唯一随机临时文件加 `O_NOFOLLOW`、`0600`、`fchmod` 与原子 `rename`，并校验异目录父目录和目标文件非符号链接；`hello` 始终诚实返回 `providerSpawn=false`，launchd 不再注入 `TAVRO_PROVIDER_HOST`；`write_pty_all` 改为 `poll(POLLOUT)` 分片等待与 2 秒有界超时并检查会话/守护进程停止状态，初始命令写入前先释放 `create_lock`；master fd 改由 `RwLock<Option<OwnedFd>>` 保护，读写/resize 持读锁、回收与异常清理持写锁关闭；`TIOCSCTTY` 在 Linux 使用 `libc::Ioctl` 兼容 musl/glibc，macOS master/slave 与 Linux master/slave 路径立即设置 `FD_CLOEXEC`；`tavro-cli` 在获取 stdout 锁前分派 `TerminalDaemon` 且能力列表仅在 Unix 宣告 `runtime.terminal-daemon`；新会话先 attach 再启动 reader，客户端断连清理其未完成 seed transfer；异常启动路径 join reader，回收线程在进程锁内用 `WNOHANG` 轮询并维护 `root_reaped`，信号与回收串行化避免重复 `kill`/`waitpid`。

## 4. 实测对比基准

基准脚本 [terminal-daemon-benchmark.mjs](../../config/scripts/performance/rust-runtime/terminal-daemon-benchmark.mjs) 使用真实 release 二进制与真实 `out/main/daemon-entry.js`，在 macOS arm64（Apple M4 Max，Node v26.12.1）上依次运行 Node 与 Rust 场景。测量期间主机负载较高，起始 `loadavg` 为 39.83 / 53.86 / 64.78，因此延迟与吞吐数据只代表该时段；内存数据在多个稳定采样点上保持一致。原始数据见 [benchmark.json](assets/2026-12-15-rust-perf-terminal-daemon/benchmark.json)，Rust release 二进制 SHA-256 为 `a3c5344626290e97d7cc518f056cbdfd319097dd570693d45c064de686dde6a6`（20,242,480 字节）。

| 测量项                                        | Node `daemon-entry.js` 基线 | Rust `tavro-rust terminal-daemon` |                   对比 |
| --------------------------------------------- | --------------------------: | --------------------------------: | ---------------------: |
| 空载常驻 RSS（中位，含 1 对已连接空闲客户端） |     67.28 MiB（68,896 KiB） |             7.31 MiB（7,488 KiB） |            下降 89.13% |
| 8 个活跃会话常驻 RSS（中位）                  |     73.36 MiB（75,120 KiB） |             8.69 MiB（8,896 KiB） |            下降 88.16% |
| 64 MiB 连续输出耗时                           |                  3,060.6 ms |                        2,609.7 ms |            缩短 14.73% |
| 连续输出吞吐                                  |                 20.91 MiB/s |                       24.52 MiB/s | 提升 17.28%（1.17 倍） |
| 连续输出期间守护进程峰值 RSS                  |     89.91 MiB（92,064 KiB） |           11.44 MiB（11,712 KiB） |            下降 87.28% |
| 连续输出期间 p95 帧转发延迟（并发探针回显）   |       0.73 ms（562 次探针） |             0.24 ms（497 次探针） |            降低 67.86% |
| 连续输出期间 p95 帧间隔                       |                     2.20 ms |                           0.14 ms |            降低 93.60% |
| 连续输出期间中位帧延迟                        |                     0.26 ms |                           0.18 ms |            降低 31.86% |

连续输出负载为在 `/bin/sh` 会话中执行 `head -c 67108864 /dev/zero | tr "\0" x`，客户端完整接收 67,108,982 / 67,108,951 字节（含 shell 回显与完成标记）。Node 基线 3,370 帧，Rust 65,506 帧；Rust 对每次 PTY 可读排空后立即转发，形成较小但更及时的帧，未做 2 ms 缓冲合并，因此在相同负载下同时取得更短耗时、更高吞吐与更低延迟。峰值 RSS 采样间隔 30 ms，只统计守护进程本体，不包含其拉起的 shell 会话子进程。

## 5. 六道门禁与验证结果

最终代码状态下六道门禁均在本地实际执行并通过，未修改 `docs/milestones/RUST-03.md`、`parcel-watcher`、`CcSwitchProtocolBridge`、域 2 用量扫描、`agent-session-domain.db` 或主进程冷启动调度。

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全部通过，共 370 项测试（含 terminal daemon 相关 11 项 Rust 单元测试：有界 outbox、待取输出溢出、原子私有文件覆盖与符号链接拒绝、`providerSpawn=false`、断连清理 seed transfer、binary-v1 DATA 帧布局、UTF-8 增量解码、信号映射、尺寸归一化、CLOEXEC 校验，以及阻塞非阻塞 fd 上 `write_pty_all` 有界超时与取消）。
3. `node config/scripts/native-build/build-rust-runtime.mjs`：通过，release 二进制 SHA-256 为 `a3c5344626290e97d7cc518f056cbdfd319097dd570693d45c064de686dde6a6`；`tavro-rust capabilities` 输出 104 项且去重后 104 项，与基线中 103 项原能力比对缺失为 0，新增项仅为 `runtime.terminal-daemon`（证据见 [capabilities.json](assets/2026-12-15-rust-perf-terminal-daemon/capabilities.json)）。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
5. `oxfmt --check` 与 `oxlint`：覆盖全部 10 个修改/新增 TS 文件及 1 个基准脚本，全部通过，0 警告 0 报错。
6. 持久终端守护进程真实二进制 Vitest 回归：新增 [rust-terminal-daemon.test.ts](../../src/main/daemon/rust-terminal-daemon.test.ts) 9 项测试与既有的 `rust-daemon-lifecycle.test.ts`、`rust-daemon-admission.test.ts`、`daemon-socket-endpoint-path.test.ts` 共 21 项全部通过；额外执行 `src/main/daemon` 全目录 32 个测试文件共 212 项全部通过。新增用例覆盖会话创建、写入、resize 后 `stty size` 实测、断线重连与滚动缓冲回放、大流量输出与内存上界、慢流客户端背压隔离/驱逐、残留 PID/token 文件原子覆盖启动、`TAVRO_PROVIDER_HOST=1` 下 `providerSpawn=false`、客户端断连清理未完成 seed transfer、新会话首包不丢失、缺失与不可执行二进制显式报错、优雅退出零残留进程以及 socket/token/pid 文件清理。

## 6. 跨平台边界与声明

本次守护进程服务端面向 Unix 平台实现：macOS 使用 `openpty`，其他 Unix 使用 `posix_openpt` 路径（`TIOCSCTTY` 在 Linux 使用 `libc::Ioctl` 兼容 glibc 与 musl）；Windows 侧提供诚实编译边界（`terminal_daemon_stub.rs` 返回明确错误，`terminal-daemon` 子命令与 `runtime.terminal-daemon` 能力仅在 Unix 注册/宣告），TS 宿主在 Windows 仍走同一 fail-closed 二进制校验，不会回退 Node `daemon-entry.js`。Windows Named Pipe 服务端与 ConPTY 实现、Linux AppImage 挂载内 Rust 二进制的持久化搬迁与打包签名未在本次完成，需要在对应平台环境补验。macOS launchd 稳定副本路径已切换为 Rust 二进制，但真实的打包安装包启动未在本次重跑，只验证了 TS 宿主直接拉起真实 release 二进制的完整链路。

## 7. 证据文件

结构化实测数据位于 [benchmark.json](assets/2026-12-15-rust-perf-terminal-daemon/benchmark.json)，能力清单位于 [capabilities.json](assets/2026-12-15-rust-perf-terminal-daemon/capabilities.json)。本次所有变更仅保留在本地工作区分支并已本地提交，未执行 push，未触碰 `/Users/dragonfly/codeproject/Tavro` 或 `/Applications/Tavro.app`。
