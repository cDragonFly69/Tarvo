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

**真实二进制回归测试与并发基准脚本。** 新增 `src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts` 覆盖真实二进制的分块 SSE 不整包缓冲、403 短路与缺失二进制显式失败；既有桥接测试全部走真实 Rust 二进制。并发基准脚本、结果与证据保存在 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/`。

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
./node_modules/.bin/oxfmt --check src/main/cc-switch/cc-switch-protocol-bridge.ts src/main/cc-switch/cc-switch-bridge-rust.ts src/main/cc-switch/cc-switch-protocol-conversion.ts src/main/cc-switch/cc-switch-protocol-bridge.test.ts src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts
./node_modules/.bin/oxlint src/main/cc-switch/cc-switch-protocol-bridge.ts src/main/cc-switch/cc-switch-bridge-rust.ts src/main/cc-switch/cc-switch-protocol-conversion.ts src/main/cc-switch/cc-switch-protocol-bridge.test.ts src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/cc-switch src/main/codex/structured/journal/codex-structured-journal-items.test.ts
```

Rust Clippy 全工作区零告警；`cargo test --workspace` 全量通过，其中新增 `tavro-models` 5 项单元测试通过，`tavro-runtime` 71 项、`tavro-cli` 6 项等既有测试全部通过。首次运行 Rust 全量测试时共享机负载过高导致既有 `process_tree` 测试的 `ps` 采集超时，复跑通过。TypeScript 类型检查 0 报错，`oxfmt` 与 `oxlint` 0 警告 0 报错。Vitest 共 22 个测试文件、89 项用例全部通过（16.99 秒），覆盖全部 `cc-switch` 测试与 BUG-013 既有的 Codex 结构化日志去重/脱敏测试；新增的 3 项真实二进制测试包含分块 SSE 首块不等整包、同回合 403 重试仅 1 次到上游、缺失二进制明确抛错不回退。

### 构建产物

release 二进制由 `build-rust-runtime.mjs` 构建为 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `bb1701fd6f895e3a0cc508c8e3f24a47ab9f608f38f6e83382109eae151417eb`，大小 23,089,488 字节。`tavro-rust capabilities` 输出 104 项能力，新增 `models.ccswitch-bridge` 且原有 103 项全部保留，完整输出见 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/capabilities.json`。

父进程退出自动关闭端口验证结果见 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/parent-exit-check.txt`：父进程存活时端口可连接，强制结束父进程后同一端口变为关闭状态且无残留 `models-ccswitch-bridge` 进程。

### 并发流式基准

基准使用独立的 Node 子进程模拟 SSE 上游（每路 80 个 16 KiB 分块，首个分块立即写出，后续每 4 毫秒一块，单次共 63,131,376 字节）与独立客户端子进程（48 路并发），宿主进程分别运行旧 Node 转发实现与新的 Rust 转发桥接。每种模式取 3 个全新宿主进程、每个进程 1 次预热加 2 次实测，共 6 次实测，下表取中位数，完整样本与最小/最大值见 `docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/benchmark-results.json`。

| 指标（48 路并发，中位数） | 旧 Node 转发 | 新 Rust 转发 |
| :--- | ---: | ---: |
| 首字节延迟 TTFB P50 | 18.265 ms | 17.732 ms |
| 首字节延迟 TTFB P95 | 18.729 ms | 18.420 ms |
| 吞吐 | 142.894 MB/s | 152.072 MB/s |
| 流耗时均值 | 400.979 ms | 377.062 ms |
| 父进程事件循环延迟 P99 | 3.465 ms | 1.675 ms |
| 父进程事件循环延迟最大值 | 8.786 ms | 2.864 ms |
| 父进程事件循环利用率 | 0.376 | 0.034 |
| 父进程用户态 CPU 时间 | 191.945 ms | 4.006 ms |
| 父进程内核态 CPU 时间 | 45.924 ms | 3.867 ms |
| 父进程 RSS 峰值 | 155.149 MB | 51.569 MB |
| 父进程单轮 RSS 增量 | 0.344 MB | 0.008 MB |

结果说明 Rust 转发在首字节延迟与吞吐上小幅改善，同时把父进程事件循环利用率从 37.6% 降到 3.4%，用户态 CPU 时间从约 192 ms 降到约 4 ms，父进程 RSS 峰值从约 155 MB 降到约 52 MB，符合消除多路流式输出对 Node 主进程占用与 GC 抖动的目标。

基准脚本可通过以下命令复现：

```sh
./node_modules/.bin/tsx --conditions=tavro-source docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/benchmark-run.mjs
```

## 6. 怎么自己复核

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

## 7. 参考

- 已有协议桥接测试：`src/main/cc-switch/cc-switch-protocol-bridge.test.ts`、`src/main/cc-switch/cc-switch-protocol-replay.test.ts`、`src/main/cc-switch/protocol/model-gemini-protocol.test.ts`
- 新增 Rust 桥接测试：`src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts`
- 历史问题与修复记录：`docs/bug-checklist.md` 的 BUG-013 与 `docs/reports/2026-12-14-codex-bridge-403-e2e-fix.md`
- Rust 桥接实现：`native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs`、`native/tavro-rust/crates/tavro-cli/src/main.rs`
- TS 宿主接入：`src/main/cc-switch/cc-switch-protocol-bridge.ts`、`src/main/cc-switch/cc-switch-bridge-rust.ts`、`src/main/cc-switch/cc-switch-protocol-conversion.ts`
- 基准证据目录：`docs/reports/assets/2026-12-15-rust-perf-ccswitch-bridge/`
- 呈现规范：`docs/reporting.md`

---

本次改动已本地提交在当前分支 `cDragonFly69/rust-perf-ccswitch-bridge`，未修改 `docs/milestones/RUST-03.md`，未触碰 `parcel-watcher`、域 2/10 多路复用、`tavro-desktop` 或工作区之外的仓库/应用。
