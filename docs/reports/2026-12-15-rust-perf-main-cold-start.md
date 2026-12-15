# RUST 性能优化 #5：主进程热路径与冷启动瘦身

日期：2026-12-15  
分支：`cDragonFly69/rust-perf-main-cold-start`（基于 `cDragonFly69/rust-104b-macos-package-baseline` `f68282fa8` 切出，本地提交，未推送）  
范围：`native/tavro-rust/crates/tavro-history`、`tavro-desktop`、`tavro-cli` 与主进程启动调度、会话域投影接入、插件源同步延后触发相关的 TS 代码、测试、基准脚本和报告。

## 1. 一句话结论

本次把 `agent-session-domain.db` 的会话列表投影、未读/状态聚合与增量游标读取下沉到 `tavro-rust agent-session-list`，并把启动期菜单与窗口 bounds 的多次同步进程调用收敛为一次 `desktop-startup-handshake`；插件市场源抓取、团队策略初始对账与插件自动更新改为首屏水合完成后触发，打开插件市场仍即时按需执行。最终代码状态下六道门禁全部通过，2000 条合成会话的投影结果与 TS 参考实现 100% 一致，单页投影主进程 JS 堆分配由 16.65 MB 降至 0.37 MB，启动同步 `tavro-rust` 进程创建由 2 次降至 1 次，首屏阶段插件源 `git clone` 次数为 0。复审提出的 4 项 P1 与 2 项 P2 已全部修复并补充针对性回归测试。

## 2. 前置核对

先阅读了 [域 10.4b 验收报告](2026-12-14-rust-domain10-4b-macos-package-baseline.md) 与 [bug 清单](../bug-checklist.md)。10.4b 实测冷启动 `ready-to-show` 中位 2.42 s、`renderer-startup-hydration-done` 中位 5.35 s，主进程稳态 170–205 MB RSS，启动期出现插件市场源临时 `git` 抓取进程（约 25 MB）以及 5 个常驻 `tavro-rust` 子进程合计约 27 MB。

代码核对确认了三个具体热路径：`loadAgentSessionStoreRows` 每次打开会扫描整张 `agent_session_records` 并在 JS 中逐行 `JSON.parse` 大记录；主窗口创建与原生菜单初始化各自通过 `runProcessSync` 拉起一次 `tavro-rust`（`desktop-window-bounds`、`desktop-menu-tray`），两条分支并行启动时会产生多次同步进程创建；`main-process-plugins.ts` 的插件源抓取、团队策略初始对账和插件自动更新只靠固定 `setTimeout` 延后，未绑定首屏水合状态。

设计时按 `BUG-001` 与 `BUG-021` 约束执行：SQL 读取、记录 JSON 大小、标签页/背景元数据、游标长度与批量握手请求数全部有硬上限；缺失 `tavro-rust` 二进制、数据库文件、非法游标、非法请求或 Rust 返回失败时全部显式抛错，不静默回退到旧路径。同时复核了 `BUG-006`、`BUG-022` 的历史经验，Rust 投影对损坏 JSON、非法记录形状、超大记录与类型不匹配行逐行容错并在结果中保留 `unreadableReason`，不使整表查询失败。

## 3. 架构与实现

### 3.1 `agent-session-domain.db` 投影与增量聚合下沉 Rust

`tavro-history` 新增 `session_list` 模块（[session_list.rs](../../native/tavro-rust/crates/tavro-history/src/session_list.rs)）与可选字段校验模块（[session_record_validation.rs](../../native/tavro-rust/crates/tavro-history/src/session_record_validation.rs)），`tavro-cli` 注册 `agent-session-list --database <path>` 子命令与 `session.domain-list` capability（能力总数由 103 增至 105，原有 103 项全部保留）。服务以只读连接打开数据库，支持逐行 NDJSON 协议与 `close` 退出，请求操作包括 `list` 与 `changes`。

有界约束如下：单行请求上限 64 KiB，分页默认 100/最大 500 行且 SQL 只读取 `limit + 1` 行；单条 `record_json` 上限 1 MiB，超限行不进入 JSON 解析并标记 `record_too_large`；`changes` SQL 先按 1 MiB 字节上限门控后才执行 `json_valid`/`json_extract`，并将 `event_updated_at` 钳制为非负安全整数（超出范围归零），保证生成的 `chg` 游标必可被解析；标签页最多读取 2000 行、背景会话元数据最多 128 KiB/1000 项；游标长度不超过 64 字节并严格校验格式与安全整数范围。生产路径不使用 `unwrap()`/`expect()`，损坏输入只影响对应行。

投影字段包含 `sessionId`、`readable`/`unreadableReason`、`provider`、`conversationName`、`location`、时间戳、`lastTurn`、`sleptAt`、`neverStarted`、`forkedFromSessionId`/`forkedFromPlainName`、`tabId`/`tabPosition`、`background`、`status` 与 `unread`。排序在 `list` 下按 `rowid` 递增，在 `changes` 下按 `(event_updated_at, rowid)` 递增；游标分别为 `list:<rowid>` 与 `chg:<updatedAt>:<rowid>`。状态枚举为 `idle/working/done/failed/interrupted/unconfirmed/unreadable`，已结算且带结果（`done`/`failed`）的会话计为未读，响应同时返回 `readable`、`unreadable`、`unread` 与各状态计数聚合。Rust 可选字段校验补齐 `ccSwitch`/`ccSwitchReset`、`usageLimitContinueCancel`、`rewind`（含完整嵌套项校验）、`providerContextBoundary`（含 `afterFence <= runtimeFence`）与 `conversationCommand`，与 TS 持久化记录校验保持一致。

TS 侧保留一份同规则的参考投影 [agent-session-domain-list-projection.ts](../../src/main/runtime/agent-session/records/agent-session-domain-list-projection.ts)（辅助规则拆到 `agent-session-domain-list-types.ts` 与 `agent-session-domain-list-row-projection.ts`），并新增 [rust-agent-session-domain-client.ts](../../src/main/rust-runtime/rust-agent-session-domain-client.ts) 提供同步分页/游标读取和常驻 NDJSON 会话（`AgentSessionDomainRustSession`）。主进程 `RuntimeStructuredAgentHost` 的命名快照读取已接入该 Rust 投影：仅在 profile 存在 `agent-session-domain.db` 时调用，显式传入 `limit: 500` 避免默认 100 页宽导致过多同步进程启动，结果映射到既有命名快照字段；二进制/数据库/投影失败显式抛 `AgentSessionDomainRustUnavailableError`，不静默降级。

共享 NDJSON 传输（[rust-ndjson-stdio-process.ts](../../src/main/ai-vault-search/storage/rust-ndjson-stdio-process.ts)）补充了有界请求超时、`close()` 超时后的 `SIGKILL` 强杀兜底与子进程异常退出/超时后的自动重建恢复；仅在显式关闭或缺失二进制等不可恢复的 spawn 错误时持续 fail-closed。

### 3.2 启动期单次批量握手

`tavro-desktop` 新增 [startup_handshake.rs](../../native/tavro-rust/crates/tavro-desktop/src/startup_handshake.rs)，`tavro-cli` 注册 `desktop-startup-handshake` 子命令与 `desktop.startup-handshake` capability。该命令在一个进程内接收最多 16 条 `{id, command, payload}` 请求，复用现有 `window-bounds`、`menu-tray`、`notification-policy` 处理器并返回逐项结果；单行请求上限 1 MiB，未知命令、超量请求或某项失败都会显式返回 `ok: false`。

TS 侧新增 [rust-desktop-startup-handshake-client.ts](../../src/main/rust-runtime/rust-desktop-startup-handshake-client.ts)，按命令与稳定序列化 payload 缓存批量结果，缓存读取发生在二进制路径解析与进程启动之前，因此已预热的启动查询不会再次拉起进程；未匹配的 payload 仍走原有独立子命令。`primeDesktopStartupQueries`（[desktop-startup-handshake.ts](../../src/main/startup/desktop-startup-handshake.ts)）在 `initializeMainProcessReady` 中、`i18n/menu` 与窗口创建两个并行分支启动前执行一次握手，预计算菜单规则与已保存窗口 bounds 的可见区判断。`rust-window-bounds-client.ts`、`rust-menu-tray-client.ts`、`rust-notification-policy-client.ts` 优先消费缓存，未命中时保持原路径与原独立子命令 100% 兼容。

### 3.3 非首屏后台任务延后与按需触发

渲染层在 `use-app-startup-hydration.ts` 的水合完成点调用新增的 `window.api.app.rendererStartupHydrated()`，经 preload 与主进程 IPC 写入 [renderer-startup-hydration.ts](../../src/main/startup/renderer-startup-hydration.ts) 的一次性水合完成信号；诊断 IPC 收到 `renderer-startup-hydration-done` 时也会触发同一信号。

[deferred-startup-task.ts](../../src/main/startup/deferred-startup-task.ts) 提供可测试的延后调度器：任务在收到水合信号或安全兜底定时器（`unref`）后异步执行一次，支持按名称注册、立即触发、取消（含已入队尚未执行的 `running` 状态）与错误隔离；`cancelAllDeferredStartupTasks()` 会在 `desktop-core-shutdown.ts` 的退出流程中统一取消所有延后任务。插件市场源抓取、团队策略初始对账和插件自动更新分别注册为 `plugin-marketplace-seed`、`team-plugin-policy-reconcile`、`plugin-auto-update` 延后任务；[plugin-marketplace-startup.ts](../../src/main/startup/plugin-startup/plugin-marketplace-startup.ts) 封装了启用判断、在线判断、延后、按需触发与退出清理状态，`main-process-plugins.ts` 在 `DesktopCore` 上登记清理回调并在退出时释放 `marketplaceStartup.dispose()` 与自动更新任务句柄。

用户主动打开插件市场时，`plugin-marketplaces.ts` 的 `ensureOfficialSeed` 在立即拉取前调用 `cancelDeferredStartupTask('plugin-marketplace-seed')`，保证按需路径即时执行且不会在水合后重复触发。插件设置切换为启用时也走同一按需入口。

### 3.4 边界声明

本轮未修改 `parcel-watcher`、`CcSwitchProtocolBridge`、持久终端守护进程 `daemon-entry.js`、域 2 用量扫描与 `docs/milestones/RUST-03.md`；未推送，未触碰 `/Users/dragonfly/codeproject/Tavro` 或 `/Applications/Tavro.app`。所有修改均为本地提交。

## 4. 实测对比基准

### 4.1 环境与二进制

基准在 macOS arm64（Node `v26.12.1`）上使用最终 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 执行，SHA-256 为 `1bf78f0cd5a30580d67d99392deecb37c6cd2ed4427907b43aaa254e9b006267`。`capabilities` 输出 105 项且去重后仍为 105 项，原有 103 项全部保留，新增 `session.domain-list` 与 `desktop.startup-handshake`。测量期间主机 `loadavg` 约为 52–62，因此同时记录中位数、p95、最小值与均值，原始样本见 [benchmark.json](assets/2026-12-15-rust-perf-main-cold-start/benchmark.json)。

### 4.2 会话列表投影与增量聚合

脚本 [main-cold-start-benchmark.ts](../../config/scripts/performance/rust-runtime/main-cold-start-benchmark.ts) 生成 2000 条真实形状的 `agent_session_records`（含 provider handle 链、lease、options、lastTurn、tab 索引与背景元数据）并驱动 TS 参考投影与 Rust 投影；逐页响应与 `changes` 响应均以深度比较确认 100% 一致（4 页、2000 行，`parity.identical = true`）。每个 arm 在独立子进程中测量，保留结果后记录主进程 JS 堆增量。

| 场景（2000 条会话，单页 200 条）               | 耗时中位 / p95  | 主进程 JS 堆增量中位 | 进程创建 | 结果一致 |
| ---------------------------------------------- | --------------: | -------------------: | -------: | -------- |
| 原 TS 全量记录加载 `loadAgentSessionStoreRows` | 15.07 / 15.98 ms | 16,654.8 KB | 0 | 基线 |
| TS 参考投影单页                                 | 2.96 / 3.39 ms | 2,991.6 KB | 0 | 基线 |
| Rust 投影单页（短进程）                         | 7.69 / 7.97 ms | 369.2 KB | 1 | 一致 |
| Rust 常驻会话投影单页                           | 2.64 / 3.71 ms | —（常驻会话） | 1（常驻） | 一致 |
| TS 参考投影全量分页                             | 21.78 / 23.71 ms | 7,854.6 KB | 0 | 基线 |
| Rust 投影全量分页（短进程 4 页）                | 43.00 / 49.20 ms | 3,314.8 KB | 4 | 一致 |
| Rust 常驻会话全量分页                           | 21.83 / 23.64 ms | —（常驻会话） | 1（常驻） | 一致 |
| TS 参考投影增量 `changes`                       | 10.99 / 14.75 ms | 3,015.9 KB | 0 | 基线 |
| Rust 投影增量 `changes`（短进程）               | 14.34 / 17.07 ms | 370.8 KB | 1 | 一致 |
| Rust 常驻会话增量 `changes`                     | 8.07 / 8.34 ms | —（常驻会话） | 1（常驻） | 一致 |

单页 Rust 投影的主进程 JS 堆增量相对原 TS 全量记录加载下降 97.8%（16.65 MB 降至 0.37 MB），相对 TS 参考投影单页下降 87.7%；常驻会话单页耗时中位 2.64 ms，常驻增量读取 8.07 ms（比 TS 参考 `changes` 低 26.6%），常驻全量分页 21.83 ms 与 TS 参考全量分页 21.78 ms 持平。短进程全量分页需要 4 次进程启动，适用于不需要常驻会话的一次性调用；刷新路径可使用 `AgentSessionDomainRustSession` 复用同一常驻 NDJSON 进程。

### 4.3 启动期同步调用收敛

同一基准脚本以真实二进制分别执行原独立查询与单次批量握手各 30 次，并用包装二进制日志核对实际进程创建次数。

| 方式                                                         | 耗时中位 / p95 / 均值 / 最小 | 进程创建 | 包装日志子命令 |
| ------------------------------------------------------------ | ---------------------------: | -------: | -------------- |
| 优化前：`desktop-menu-tray` + `desktop-window-bounds` 各一次 | 9.32 / 10.82 / 9.57 / 8.51 ms | 2 | 2 条独立记录 |
| 优化后：`desktop-startup-handshake` 单次批量                 | 4.66 / 5.74 / 4.82 / 4.47 ms | 1 | `desktop-startup-handshake` 1 条 |

批量握手将启动期同步进程创建由 2 次降为 1 次，中位耗时下降 50.0%，p95 下降 46.9%，最小值下降 47.5%。预热后的 `rustEvaluateMenuState` / `rustRectHasVisibleAreaOnAnyDisplay` 在缺失二进制环境下仍可直接命中缓存返回，未命中 payload 则显式抛错。

### 4.4 非首屏后台任务延后触发验证

基准脚本用真实 `PluginMarketplaceService` 与 PATH 中的 `git` 探针（记录并立即退出失败，模拟真实 `git clone` 启动）验证插件源同步时机，并记录原始命令日志。

| 阶段                                     | `git clone` 尝试次数 | 说明                                                   |
| ---------------------------------------- | -------------------: | ------------------------------------------------------ |
| 启动首屏阶段（水合前，约 30 ms 观察窗口） | 0 | 不再提前拉起插件源 `git` 进程                         |
| 首屏水合信号后                           | 2 | 官方与社区插件源各 1 次（触发到首次克隆约 481 ms）     |
| 主动打开插件市场（水合前按需调用）       | 2 | 立即触发（约 44 ms）；水合后未重复触发，延后定时器已取消 |

Vitest 回归另覆盖了兜底定时器（无水合信号时按定时器触发）、插件功能关闭时不拉取、离线时不触发后台抓取、按需触发后水合不重复执行、排队中的水合任务在 dispose 时取消，以及团队策略/自动更新延后任务注册、运行态取消与 `cancelAllDeferredStartupTasks` 退出清理。

## 5. 复审加固项

复审结论中的 4 项 P1 与 2 项 P2 已逐项修复。Rust 会话记录校验补齐了 5 项可选字段的完整类型与约束（含 `providerContextBoundary.afterFence <= runtimeFence`），并用新增负向 parity 测试对每项损坏字段确认 Rust 与 TS 均判定为 `current_shape_invalid`。

`changes` SQL 现先按 1 MiB 字节上限门控再调用 `json_valid`/`json_extract`，超限行统一产生 `event_updated_at=0` 并保留 `record_too_large`；负 `updatedAt` 与非负安全整数钳制使生成的 `chg` 游标可往返解析，Rust 单测覆盖超大损坏/合法行与负时间戳游标。

延后任务现支持取消已入队的 `running` 状态，新增 `cancelAllDeferredStartupTasks()` 并在 `desktop-core-shutdown.ts` 的插件停止阶段统一调用；`main-process-plugins.ts` 通过 `DesktopCore.pluginDeferredStartupCleanup` 释放插件市场与自动更新延后句柄，并在初始化晚于退出完成时阻止重新注册。共享 NDJSON 传输新增有界请求超时、`close()` 超时后的 `SIGKILL` 强杀兜底与异常退出/超时后的自动重建，显式关闭或永久 spawn 错误持续 fail-closed；新增测试覆盖超时重建、崩溃重建、关闭强杀与缺失二进制持续失败。

`RuntimeStructuredAgentHost.conversationProjectionRows()` 已显式传入 `limit: 500`，避免 2000 会话触发 20 次同步进程启动；`load_tab_context` 在缺少 `agent_session_tabs` 表时仍读取 `background_sessions`，Rust 与 TS 测试共同覆盖该边界。

## 6. 六道门禁与验证结果

最终代码状态下六道门禁在本地全部通过。

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全工作区 368 项通过、0 失败，包含新增的 `session_list`（7 项）与 `startup_handshake`（2 项）测试。
- `node config/scripts/native-build/build-rust-runtime.mjs`：通过，release 二进制 SHA-256 为 `1bf78f0cd5a30580d67d99392deecb37c6cd2ed4427907b43aaa254e9b006267`；`capabilities` 输出 105 项且去重后仍为 105 项，包含 `session.domain-list` 与 `desktop.startup-handshake`，原有 103 项全部保留。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- 36 个修改/新增 TS 文件经 `oxfmt --check` 与 `oxlint`：全部通过，0 警告 0 报错。
- 真实二进制 Vitest 回归 6 个测试文件、31 项测试全部通过：`agent-session-domain-list-rust.test.ts`（投影/增量/分页/失败边界/常驻会话/与现有 TS 存储及命名快照 parity/可选字段负向 parity/缺 tabs 表背景保留，8 项）、`rust-desktop-startup-handshake-client.test.ts`（4 项）、`deferred-startup-task.test.ts`（水合触发、兜底定时器、立即触发、取消、错误隔离、注册表、运行态取消与退出批量取消，8 项）、`plugin-marketplace-startup.test.ts`（延后/按需即时且不重复/兜底/禁用与离线/排队 dispose 取消，5 项）、`rust-ndjson-stdio-process.test.ts`（请求超时重建、崩溃重建、关闭超时强杀、缺失二进制持续 fail-closed，4 项，使用真实子进程）与 `rust-session-journal.test.ts`（既有客户端回归，2 项）。

## 7. 证据文件与边界说明

结构化基准证据位于 [assets/2026-12-15-rust-perf-main-cold-start](assets/2026-12-15-rust-perf-main-cold-start/)：`benchmark.json` 记录最终二进制 SHA-256、主机负载、全部 arm 的耗时/堆增量样本、parity 结果、进程创建日志验证与插件源 `git` 启动日志；`capabilities.json` 为最终 release 二进制的完整能力清单（105 项）。

本轮完成了 Rust 会话域投影服务、启动批量握手、首屏水合后延后调度与按需触发及全部复审加固项，并在真实 release 二进制上完成组件级基准与回归验证。未重新执行 Electron 安装包构建或整应用 `ready-to-show` / `renderer-startup-hydration-done` / 进程树 RSS 复测，因此 2.42 s 首屏与 5.35 s 水合在整应用层面的最终变化需在后续安装包复测中确认；禁改模块（`parcel-watcher`、`CcSwitchProtocolBridge`、`daemon-entry.js`、域 2 用量扫描）与 `docs/milestones/RUST-03.md` 均未触碰。
