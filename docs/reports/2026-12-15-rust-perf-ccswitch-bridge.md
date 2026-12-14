# 性能优化 #3：CC-Switch 协议桥接数据面下沉 Rust 报告

日期：2026-12-15
范围：性能优化 #3（`CcSwitchProtocolBridge` 本地 HTTP/SSE 流式转发与头透传）及 BUG-013 语义兼容
结论：本地协议桥接的原生转发与环回监听已由 `tavro-rust` 承担，缺失二进制会显式失败，6 道门禁全部通过。

## 1. 一句话结论

现在可以用。`CcSwitchProtocolBridge` 的公开环回端口、鉴权、请求头与原始请求体透传、SSE 分块流式转发、`BoundedMap(128)` 403 短路缓存已经运行在独立的 Rust 进程中，父进程不再参与原生数据面拷贝。协议转换路径保留在宿主侧内部适配服务中，只接受 Rust 认证后的内部转发请求，不存在静默回退到旧 Node 转发服务的路径。全部静态检查、Rust 测试、构建与 Vitest 回归测试均通过。

## 2. 做完了什么

**原生流式转发下沉到 Rust。** 新增 `tavro-rust models-ccswitch-bridge` 子命令和 `models.ccswitch-bridge` 能力声明，Rust 在 `127.0.0.1` 临时端口监听 HTTP/1.1，负责路由鉴权、防浏览器 `Origin` 与伪造 `Host`、`timingSafeEqual` 令牌校验、64 路连接上限、512 条路由上限、32 MiB 请求与响应上限、64 KiB 错误体上限、15 秒请求头超时和 10 分钟模型请求超时。实现位于 `native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs` 和 `native/tavro-rust/crates/tavro-cli/src/main.rs`。

**完整保留 BUG-013 语义。** 原生透传保留 Codex 0.177.4 的全部官方请求头（`session-id`、`thread-id`、`conversation_id`、`x-client-request-id`、`x-codex-*`、`x-openai-*` 等）与原始 UTF-8 请求体，继续阻断 `cookie`、`host` 等敏感或逐跳头并由桥接层独占覆盖鉴权头。同一 `(pathname, model, thread_id, turn_id)` 的明确 403 官方客户端拒绝会写入上限 128 的有界短路缓存，后续重试不再命中上游。Gemini 原生请求也保留自定义头、真实 key 替换、错误脱敏与分块转发。任何日志与错误消息都不输出 API Key、令牌或原始鉴权头。

**TS 宿主桥接零静默降级。** 新增 `src/main/cc-switch/cc-switch-bridge-rust.ts` 负责拉起、读取就绪端口、下发路由、优雅关闭和退出监控；`src/main/cc-switch/cc-switch-protocol-bridge.ts` 拒绝在二进制缺失或启动失败时启动桥接并明确抛错；原生路径全部由 Rust 处理，非原生协议转换才通过带随机内部密钥的 `x-tavro-bridge-internal` 请求转入 `src/main/cc-switch/cc-switch-protocol-conversion.ts`，该内部服务仅监听 `127.0.0.1` 且校验内部密钥与回环 Host。父进程退出后 Rust 通过标准输入 EOF 和父 PID 监控关闭监听端口，实测端口释放。

**审查加固（P1 + 5 项 P2）。** 原生转发路径现在与 Electron 代理策略和系统根证书对齐。Rust 侧 `reqwest` 切换到 `rustls-tls-native-roots` 并启用 `system-proxy` 与 `socks` 能力，联网拉取了 `rustls-native-certs`、`security-framework`、`system-configuration` 等依赖并更新了 `Cargo.lock`；`RouteConfig` 新增 `proxyURL` 与 `proxyBypass` 透传，宿主新增 `src/main/cc-switch/cc-switch-bridge-network.ts` 同步解析 `managedClaudeProxy`、桌面托管代理、应用代理设置、环境代理与 macOS 系统代理，可表示的代理配置直接交给 Rust 转发并保持本地环回目标绕过代理，遇到 `<local>`、`<-loopback>`、`127.*` 通配、PAC 或作用域代理等 Electron 专有绕行语义时通过受保护的内部适配转发；内部适配请求始终使用无代理本地客户端；代理策略变化通过 `onProxySessionReadinessChanged` 重新下发路由模式。Rust 侧同时消除了全部 6 处 `Mutex::lock().unwrap()` 锁中毒 panic，严格拒绝非 UTF-8 非空 `Origin` 头，`route_for` 在 500ms 截止时间内循环等待多路由注册唤醒，Gemini GET 不再附加空请求体并透传上游真实状态码，`redact()` 补充脱敏 `delegate_secret` 与代理凭据，`serve_ccswitch_bridge()` 改用 `runtime.shutdown_timeout` 防止父进程退出时被阻塞的 stdin 线程拖住，`read_request_body()` 仅对 `LengthLimitError` 返回 413 而其他流错误返回 400。

**真实二进制回归测试与并发基准脚本。** `src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts` 覆盖真实二进制的分块 SSE 不整包缓冲、403 短路、缺失二进制显式失败、宿主代理透传、Electron 专有规则回退内部适配以及 Gemini GET 无请求体与状态码透传；`src/main/cc-switch/cc-switch-bridge-network.test.ts` 覆盖代理策略分支与绕过规则归一化；既有桥接测试全部走真实 Rust 二进制。并发基准脚本、结果与证据保存在 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/`。

## 3. 没做完什么

**跨协议转换未迁入 Rust。** 非同协议的原生转换、模型协议编解码、Replay 存储与 SSE 终态翻译仍留在 Node 宿主内部适配服务中，由 Rust 认证后转发进入。未迁移的原因是本次任务聚焦本地 HTTP/SSE 数据面转发与头透传，协议转换涉及大量既有 Codec 与状态存储，超出本次隔离边界；当前行为与改造前一致，不需要用户额外操作，如后续要继续降低转换路径的主进程占用，需要单独排期迁移转换器。

**未做外部真实供应商压测。** 本次按要求使用本地模拟 SSE 上游完成并发基准，没有连接真实第三方中转或账号环境。共享构建机当时负载较高，数据取 6 次实测的中位数并同时保留最小值与最大值；如果需要在真实网络环境中复测，需要用户提供可用中转与账号。

## 4. 证据

### 测试与门禁

6 道门禁均在最终代码状态运行并通过：

```sh
cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace
node config/scripts/native-build/build-rust-runtime.mjs
./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json
./node_modules/.bin/oxfmt --check src/main/cc-switch/cc-switch-protocol-bridge.ts src/main/cc-switch/cc-switch-bridge-rust.ts src/main/cc-switch/cc-switch-protocol-conversion.ts src/main/cc-switch/cc-switch-bridge-network.ts src/main/cc-switch/cc-switch-protocol-bridge.test.ts src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts src/main/cc-switch/cc-switch-bridge-network.test.ts
./node_modules/.bin/oxlint src/main/cc-switch/cc-switch-protocol-bridge.ts src/main/cc-switch/cc-switch-bridge-rust.ts src/main/cc-switch/cc-switch-protocol-conversion.ts src/main/cc-switch/cc-switch-bridge-network.ts src/main/cc-switch/cc-switch-protocol-bridge.test.ts src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts src/main/cc-switch/cc-switch-bridge-network.test.ts
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/cc-switch src/main/codex/structured/journal/codex-structured-journal-items.test.ts
```

Rust Clippy 全工作区零告警；`cargo test --workspace` 全量通过，其中 `tavro-models` 10 项单元测试全部通过（包含新增的代理转发与绕过、非 UTF-8 Origin 拒绝、路由并发注册等待、请求体错误分类、脱敏代理与内部密钥），`tavro-runtime` 71 项、`tavro-cli` 6 项等既有测试全部通过。TypeScript 类型检查 0 报错，`oxfmt` 与 `oxlint` 0 警告 0 报错。Vitest 共 23 个测试文件、98 项用例全部通过（19.94 秒），覆盖全部 `cc-switch` 测试与 BUG-013 既有的 Codex 结构化日志去重/脱敏测试；桥接真实二进制测试文件共 6 项用例，覆盖分块 SSE 首块不等整包、同回合 403 重试仅 1 次到上游、缺失二进制明确抛错不回退、宿主代理透传、Electron 专有绕过规则回退内部适配，以及 Gemini GET 无请求体与上游状态码透传。

### 构建产物

release 二进制由 `build-rust-runtime.mjs` 构建为 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `8e65ca039fb74bb6fa18b64895cfa726e80e3055d4f2ed2168e5332e5486db7b`，大小 23,175,376 字节。`tavro-rust capabilities` 输出 104 项能力，新增 `models.ccswitch-bridge` 且原有 103 项全部保留，完整输出见 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/capabilities.json`。

父进程退出自动关闭端口验证结果见 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/parent-exit-check.txt`：父进程存活时端口可连接，强制结束父进程后同一端口变为关闭状态且无残留 `models-ccswitch-bridge` 进程。

### 并发流式基准

基准使用独立的 Node 子进程模拟 SSE 上游（每路 80 个 16 KiB 分块，首个分块立即写出，后续每 4 毫秒一块，单次共 63,131,376 字节）与独立客户端子进程（48 路并发），宿主进程分别运行旧 Node 转发实现与新的 Rust 转发桥接。每种模式取 3 个全新宿主进程、每个进程 1 次预热加 2 次实测，共 6 次实测，下表取中位数，完整样本与最小/最大值见 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/benchmark-results.json`。

| 指标（48 路并发，中位数） | 旧 Node 转发 | 新 Rust 转发 |
| :--- | ---: | ---: |
| 首字节延迟 TTFB P50 | 33.347 ms | 27.623 ms |
| 首字节延迟 TTFB P95 | 37.555 ms | 30.232 ms |
| 吞吐 | 122.238 MB/s | 135.036 MB/s |
| 流耗时均值 | 457.471 ms | 418.147 ms |
| 父进程事件循环延迟 P99 | 9.015 ms | 4.261 ms |
| 父进程事件循环延迟最大值 | 19.931 ms | 6.224 ms |
| 父进程事件循环利用率 | 0.546 | 0.235 |
| 父进程用户态 CPU 时间 | 209.468 ms | 4.479 ms |
| 父进程内核态 CPU 时间 | 55.801 ms | 3.901 ms |
| 父进程 RSS 峰值 | 148.994 MB | 53.147 MB |
| 父进程单轮 RSS 增量 | 4.016 MB | 0.000 MB |

结果说明 Rust 转发在首字节延迟 P50 与吞吐上均有改善（P50 从约 33.3 ms 降到约 27.6 ms，吞吐从约 122 MB/s 升到约 135 MB/s），同时把父进程事件循环利用率从 54.6% 降到 23.5%，事件循环延迟 P99 从约 9.0 ms 降到约 4.3 ms、最大值从约 19.9 ms 降到约 6.2 ms，用户态 CPU 时间从约 209 ms 降到约 4.5 ms，父进程 RSS 峰值从约 149 MB 降到约 53 MB，符合消除多路流式输出对 Node 主进程占用与 GC 抖动的目标。

基准脚本可通过以下命令复现：

```sh
./node_modules/.bin/tsx --conditions=tavro-source docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/benchmark-run.mjs
```

## 5. 怎么自己复核

在仓库根目录（工作区）先构建 release 二进制，再运行门禁与回归测试：

```sh
node config/scripts/native-build/build-rust-runtime.mjs
native/tavro-rust/.build/darwin-arm64/tavro-rust capabilities
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/cc-switch/cc-switch-protocol-bridge.test.ts src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts src/main/cc-switch/cc-switch-protocol-replay.test.ts src/main/cc-switch/protocol/model-gemini-protocol.test.ts
```

重新跑并发基准对比数据：

```sh
./node_modules/.bin/tsx --conditions=tavro-source docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/benchmark-run.mjs
```

## 6. 参考

- 已有协议桥接测试：`src/main/cc-switch/cc-switch-protocol-bridge.test.ts`、`src/main/cc-switch/cc-switch-protocol-replay.test.ts`、`src/main/cc-switch/protocol/model-gemini-protocol.test.ts`
- 新增桥接测试：`src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts`、`src/main/cc-switch/cc-switch-bridge-network.test.ts`
- 历史问题与修复记录：`docs/bug-checklist.md` 的 BUG-013 与 `docs/reports/2026-12-14-codex-bridge-403-e2e-fix.md`
- Rust 桥接实现：`native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs`、`native/tavro-rust/crates/tavro-cli/src/main.rs`
- TS 宿主接入：`src/main/cc-switch/cc-switch-protocol-bridge.ts`、`src/main/cc-switch/cc-switch-bridge-rust.ts`、`src/main/cc-switch/cc-switch-protocol-conversion.ts`、`src/main/cc-switch/cc-switch-bridge-network.ts`
- 基准证据目录：`docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/`
- 呈现规范：`docs/reporting.md`

---

首次实现已提交为 `c7dbfd8b9cdd9409dae5c8828b8d1a4e2973852f`，本次 P1/P2 审查加固作为紧随其后的本地提交提交在同一分支 `cDragonFly69/rust-perf-ccswitch-bridge`，未修改 `docs/milestones/RUST-03.md`，未触碰 `parcel-watcher`、域 2/10 多路复用、`tavro-desktop` 或工作区之外的仓库/应用。
