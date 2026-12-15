# 性能优化 #2：Rust 原生文件监听替换 Node parcel-watcher 进程验收报告

日期：2026-12-15  
分支：`cDragonFly69/rust-perf-native-watcher`（基于 `cDragonFly69/rust-104b-macos-package-baseline` 切出，未推送）  
范围：在 `tavro-workspace` 与 `tavro-cli` 新增 Rust 原生文件监听子命令 `workspace-file-watch` 与能力 `workspace.file-watch`，并把桌面/运行时文件监听子进程的启动入口从 Node `parcel-watcher-process-entry.js` 切换为 `tavro-rust workspace-file-watch`。未修改域 2 用量扫描、域 10 `tavro-desktop`、`CcSwitchProtocolBridge` 与 `docs/milestones/RUST-03.md`，未触碰 `/Users/dragonfly/codeproject/Tavro` 或 `/Applications/Tavro.app`。

## 1. 一句话结论

原 Node `parcel-watcher` 子进程已由独立 Rust 原生监听进程替代，实测稳态 RSS 中位数从 63.59 MB 降至 9.30 MB（下降约 54.29 MB，约 85.4%），预热订阅耗时从 134.57 ms 降至 4.09 ms，文件变更送达中位数约 23–24 ms；按独立审查结论完成的 1 个 P0、3 个 P1 与 3 个 P2 加固修复均已落地，6 道门禁、371 项 Rust 测试与 10 个 Vitest 文件共 70 项测试全部通过。

## 2. 实现架构与边界

Rust 侧新增 `native/tavro-rust/crates/tavro-workspace/src/file_watch.rs`，CLI 新增 `workspace-file-watch` 子命令与 `workspace.file-watch` 能力（能力清单由 103 项增至 104 项且无重复）。该进程经 stdin 接收主机 NDJSON 指令（`subscribe`、`unsubscribe`、`cancel-subscribe`），经 stdout 输出与既有 `WatcherToHostMessage` 完全同构的 NDJSON 消息（`subscribe-started`、`subscribed`、`subscribe-failed`、`events`、`overflow`、`watch-error`、`unsubscribed`、`delivery-health`），因此上层监督器、崩溃熔断与恢复逻辑保持原样复用。

本机 Cargo 离线缓存没有 `notify`、`fsevents`、`inotify`、`kqueue` 等外部监听 crate；仓库已缓存的 `regex` 已加入 `tavro-workspace` 依赖并写入 `Cargo.lock`，用于解析和匹配主机下发的 `ignoreGlobs`。macOS 原生后端使用 `libc` 的 kqueue `EVFILT_VNODE` 封装，递归监听目录与文件并对目录结构做局部差异重扫；非 macOS 平台提供有界递归快照轮询作为可编译的 Rust 后备实现。选择 kqueue 而非 FSEvents 同时规避了本机 `fseventsd` 异常：测量时该守护进程常驻约 12.9 GB RSS、占用约 64%–103% CPU，导致 Node `fs.watch` 与 `@parcel/watcher` 在本机均无法在测试窗口内稳定送达事件，而 kqueue 可稳定送达。

防 `BUG-001` 类容量风险的有界设计如下。订阅数上限为 64，超过时返回 `subscribe-failed`；跨线程事件通道容量为 1024，回调只做忽略过滤与 `try_send`，满队列时置溢出位而不阻塞或无限缓存；每个订阅的待发送事件按路径合并并限制在 `maxEventsPerBatch`（默认 5000，硬上限 20000），超限时清空明细并合并为 `overflow` 目录级刷新事件，且 200 ms 窗口内只发一次；事件在写入待发送队列前已在 watcher 回调中原地按 `ignore`、`ignorePaths`、`ignoreGlobs` 过滤，并按 20 ms 防抖窗口合批。父进程关闭 stdin 时，服务立即跳出事件循环、释放全部 kqueue watcher 并清理临时 canary 目录，进程以 0 退出码结束且无子进程残留。

主机侧把 `src/main/ipc/filesystem/watcher-process/child-lifecycle/parcel-watcher-child-launch.ts` 的 `fork(entryPath)` 改为通过 `@tavro/process-host` 的 `spawnProcess` 启动 `tavro-rust workspace-file-watch`，由新增的 `rust-watcher-child-transport.ts` 在 stdio 管道上完成 NDJSON 编解码并暴露既有的子进程事件接口。这里使用 `@tavro/process-host` 的 `spawnProcess` 而不是 `RustNdjsonWorker`，原因是监听事件是异步主动推送流，而 `RustNdjsonWorker` 是严格 FIFO 的请求响应模型；传输层保持相同的 NDJSON 帧约定、8 MiB 单行上限与显式错误处理。`parcel-watcher-entry-path.ts` 改为解析 `tavro-rust` 可执行文件，缺失文件或不可执行时显式返回 `entry_missing`；监督器默认关闭 `useInProcessVitestFallback`，不存在静默回退到 Node `parcel-watcher` 的路径。`subscribeThroughWatcherSupervisor` 已改为调用 `watcherProcessEntryExists(entryPath)`，目录或不可执行路径同样稳定返回 `entry_missing`。

## 3. 独立审查加固项修复

针对审查指出的 1 个 P0、3 个 P1 与 3 个 P2，以下加固已全部完成并为每项补充了 Rust 单测或 TS Vitest 回归。macOS kqueue 后端现在通过 `getrlimit(RLIMIT_NOFILE)`、当前 `/dev/fd` 打开数和 512 个 FD 安全余量计算全局监听 FD 预算（上限 16384）与单订阅预算（上限 4096）；预算耗尽或 `open`/`kevent` 返回 `EMFILE`/`ENFILE` 时立即停止继续打开 FD，记录 stderr 并发出 `Rescan` 触发 `overflow` 刷新事件，根目录预算不足则直接返回 `subscribe-failed`，关闭 watcher 时全部 FD 计数归还清零。

非 macOS `snapshot_backend` 修复了把借用 `&Path` 移入线程导致的编译错误，改为在 `thread::spawn` 前持有 `PathBuf`，并把模块纳入 `cfg(any(not(target_os = "macos"), test))` 在 macOS 上直接编译与单测覆盖。快照扫描与浅监听的文件指纹统一改用 `symlink_metadata`，不跟随符号链接目录，避免符号链接逃逸或成环；浅监听 `include` 逐段拒绝 `ParentDir`、`RootDir`、`Prefix`、绝对前缀与盘符前缀，并对每个已存在前缀做规范化并校验仍位于规范化 `watch_root` 内部。`PendingBatch` 在 `order` 达到上限时压缩去重并在仍超限时溢出，`prepare_wire_events` 改用 `events.remove` 消除重复下发；`IgnoreRules` 将含分隔符的相对 `ignore` 拼接到根路径并对已有 `ignorePaths` 做 `canonicalize`，修复 `/var` 与 `/private/var` 别名路径匹配。

## 4. 性能优化前后实测对比

测量脚本在 3 轮独立进程中分别启动原始 Node `parcel-watcher-process-entry.ts`（经 esbuild 打成 CJS，使用随仓库 Electron 以 `ELECTRON_RUN_AS_NODE=1` 执行，匹配原宿主 fork 契约）与最终 release `tavro-rust workspace-file-watch`。临时工作区包含 15 个目录共 300 个源文件、1 个种子文件，以及 150 个被忽略的 `node_modules` 文件和 60 个被忽略的 `.git` 文件；活跃期在 2.5 秒窗口内创建工作区下 400 个文件并持续采样 RSS。原始数据见 [measurement.json](assets/2026-12-15-rust-perf-native-watcher/measurement.json)。

| 指标                                   |        优化前 Node parcel-watcher |           优化后 Rust workspace-file-watch |                             变化 |
| -------------------------------------- | --------------------------------: | -----------------------------------------: | -------------------------------: |
| 稳态 RSS 中位数                        |      63.59 MB（3 轮 63.52–63.73） |                       9.30 MB（9.20–9.34） |            约 -54.29 MB / -85.4% |
| 活跃期 RSS 中位数 / 单轮峰值最大值     |               63.52 MB / 63.73 MB |                        10.19 MB / 10.36 MB |           约 -53.3 MB / -53.4 MB |
| 冷启动到订阅完成（spawn → subscribed） |         99.06 ms（95.31–1537.90） |                      9.63 ms（8.63–58.58） |                  中位数约 -90.3% |
| 预热订阅耗时（send → subscribed）      |         134.57 ms（41.23–160.45） |                       4.09 ms（4.04–5.22） |                        约 -97.0% |
| 文件创建事件送达延迟                   | 0 / 15 次送达（单次 600 ms 超时） | 24 / 24 次，中位数 22.87 ms（20.74–27.61） | 本机优化前不可测，优化后稳定送达 |
| 文件修改事件送达延迟                   | 0 / 15 次送达（单次 600 ms 超时） | 12 / 12 次，中位数 24.39 ms（20.30–26.51） | 本机优化前不可测，优化后稳定送达 |
| 退出后残留进程                         |                                 0 |                                          0 |                       均为零孤儿 |

需要如实记录的是，本机 `fseventsd` 处于异常状态（PID 534，RSS 约 12.9 GB，CPU 约 64%，已运行 34 天），独立探针 `fs.watch` 在 600 ms 内同样未送达任何事件；优化前 Node `parcel-watcher` 的 15 次延迟试次全部在 600 ms 超时，活跃期文件风暴事件只在更晚时间部分到达（457 条延迟事件），无法作为有效的送达延迟。新的 Rust kqueue 后端不依赖 `fseventsd`，36 次事件延迟试次全部稳定送达。

## 5. 门禁与回归结果

以下 6 道门禁均在最终代码状态与最终 release 二进制上执行并通过，原始摘要见 [verification.txt](assets/2026-12-15-rust-perf-native-watcher/verification.txt)，能力清单见 [capabilities.json](assets/2026-12-15-rust-perf-native-watcher/capabilities.json)。

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：退出码 0，零警告。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：退出码 0，工作区全部测试通过，共 371 项通过、0 失败；`file_watch` 模块共 12 项单元测试，新增覆盖 FD 预算上限与释放、根预算不足显式报错、`EMFILE`/`ENFILE` 分类、浅监听路径穿越与符号链接拒绝、快照不跟随符号链接目录、快照线程编译运行、`PendingBatch` 去重与 `order` 有界、`IgnoreRules` 相对斜杠与别名路径。
3. `node config/scripts/native-build/build-rust-runtime.mjs`：退出码 0，产物 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `aa56061ef0e505e68a97ca9e08fd5e9a68411130e1f011bed326e1cd8540348c`）；`capabilities` 输出 104 项、去重后 104 项，包含 `workspace.file-watch` 并保留全部 103 项既有能力。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：退出码 0，零报错。
5. 修改/新增的 6 个 TS 文件通过 `oxfmt --check` 与 `oxlint`，零警告零报错。
6. 真实二进制 Vitest 回归 `src/main/ipc/filesystem/watcher-process/rust-file-watch.test.ts` 已扩展到 9 项场景：能力清单、创建/修改/重命名/删除/嵌套目录与忽略规则、浅监听 include、文件风暴有界合并 overflow 后继续送达、订阅数上限与 stdin 关闭零孤儿退出、活跃递归监听 stdin 关闭零孤儿退出、缺失二进制显式 `entry_missing`、目录与不可执行入口同样 `entry_missing`、及降低 `ulimit -n` 时 FD 预算不足显式 `subscribe-failed`。连同既有文件监听与域 5 测试共 10 个文件、70 项测试全部通过。

本次交付为本地追加提交，未执行 push；提交内容包含上述加固源码、测试、报告与证据文件。

## 6. 已知限制与后续

本机离线缓存缺少 `notify` crate，本次没有引入新外部 crate，只启用了已在锁文件中的 `regex`。macOS 的全局监听 FD 预算由 `RLIMIT_NOFILE` 推导并设有 16384 全局上限与 4096 单订阅上限，达到上限时停止打开新监听 FD 并通过 `Rescan`/`overflow` 显式降级刷新，不会耗尽进程 FD；超大仓库未来若需进一步降低文件描述符占用，可在健康系统上评估 FSEvents 或 `notify` 后端。非 macOS 平台当前使用递归快照轮询后备实现，已在 macOS 上通过条件编译直接单测其扫描与线程逻辑，但尚未在 Linux/Windows 实机验证，后续应补 inotify 与 Windows 原生后端实机测试。

旧 Node 入口 `parcel-watcher-process-entry.js` 仍保留在构建入口与 tavrod 分发清单中以免触碰本任务边界外的打包配置，但宿主不再拉起它；tavrod 独立部署模板目前尚未随包分发 `tavro-rust`，因此其原生预检现在会因缺失二进制显式报错而不会静默回退 Node，后续需在分发打包任务中把 `tavro-rust` 纳入 tavrod 模板并清理旧入口及 `@parcel/watcher` 打包依赖。

## 7. 证据文件

完整前后对比原始测量见 [measurement.json](assets/2026-12-15-rust-perf-native-watcher/measurement.json)，门禁摘要见 [verification.txt](assets/2026-12-15-rust-perf-native-watcher/verification.txt)，最终二进制能力清单见 [capabilities.json](assets/2026-12-15-rust-perf-native-watcher/capabilities.json)。
