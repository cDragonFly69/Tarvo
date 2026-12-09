# RUST-03 域 2 用量全链路收尾（2.5d 与 2.6）

日期：2026-12-09。需求：RUST-REQ-012。范围：清单 2.5d（Devin 与动态插件 provider 契约边界）与 2.6（目录发现、归属、增量缓存与 worker 端到端等价及规模基准）。

## 1. 一句话结论

Devin 与动态插件 provider 的宿主契约边界已明确收口并补齐 fail-closed 防护，五大内置 provider（Claude、Codex、OpenCode、Muse、Antigravity）经由共享 `UsageScanWorkerClient`、真实 worker 线程与 `tavro-rust` 运行时的端到端等价、增量缓存、工作树重归属失效及三层规模基准全部通过。未触碰知识库（域 3）源码，未推送代码，未覆盖日常安装包。

## 2. 做完了什么

**明确 2.5d 宿主契约边界与 fail-closed 防护。** 核查 `usage-provider-contract.ts`、`usage-provider-store-lifecycle.ts`、`usage-scan-worker-protocol.ts`、`session-scanner-devin-parser.ts`、`devin-dialect.ts` 与插件贡献体系后，确认 Devin 当前仅在 AI Vault 会话索引（ATIF 包含式缓存 token 与 `sessions.db` 元数据，无费用列）与 ACP 交互方言中出现，未注册进 `usage-service.ts`，动态插件亦无用量 manifest 贡献项。宿主契约层新增 `isPluginUsageProviderId` 与 `isHostOnlyUsageProviderId` 显式区分 `devin` 和 `plugin:${string}`，`usage-scan-worker-protocol.ts` 静态限定 `UsageScanWorkerProviderId` 仅包含四个内置扫描 provider；同时核实 `tavro-rust usage --provider` 通过 clap 枚举在 CLI 边界直接拒绝 `devin` 与 `plugin:*`，避免任何静默套用 Codex/Muse/Claude 口径或把账号额度 API 混入用量日志管线。

**对齐共享基础能力并保留 provider 独立语义。** 2.5d 边界不变量测试 `usage-provider-contract-boundary.test.ts` 验证：Devin 与动态插件 provider 保留各自的字段结构、缺失 token 置 `null`、费用未知置 `costUsd: null` 与 `hasUnpricedUsage: true` 语义；复用宿主统一的 `createUsageWorktreeResolver` 归属、`UsageSourceCacheRef` sidecar 持久化与工作树重命名局部失效；扫描失败写入 `lastScanError` 且不破坏旧有效投影，`AbortSignal` 取消不污染错误态，未声明 `usageLogProvider` 时 `getUsageLog` 显式拒绝。

**收口 2.6 目录发现、归属、增量缓存与 worker 端到端链路。** 新增真实 worker 线程与真实 `tavro-rust` 二进制端到端测试 `usage-scan-worker-e2e.test.ts`，在隔离 `HOME`/`XDG_DATA_HOME`/`TAVRO_USER_DATA_PATH`/`OPENCODE_DB` 下并发驱动 Claude、Codex、Muse、OpenCode、Antigravity 五大 provider：验证并发冷扫、热缓存命中与 `projectionBasis` 增量投影等价、文件追加增量扫描与空缓存全量冷扫字节级等价、工作树改名触发局部重归属、损坏 sidecar 与残缺 JSONL 隔离恢复、独占 `splitCacheFile` 迁移、缺失 Rust 二进制 fail-closed 拒绝以及 `dispose()` 调度器回收。

**完成三层端到端与规模基准。** 新增 `usage-domain2-e2e-benchmark.mjs` 与 `usage-domain2-e2e-fixtures.mjs`，分别独立测量核心层（`tavro-rust` 直跑与 `/usr/bin/time -l` 子进程峰值 RSS）、跨进程 IPC 层（Node `parseCodexUsageFile` 管道批解析）与完整五 provider 扫描 worker 端到端链路（冷扫、热缓存命中、4 文件增量追加），每场景运行 8 轮共 40 个样本，原始数据保存在 [benchmark-final.json](assets/2026-12-09-rust-usage-domain2-closure/benchmark-final.json)。

## 3. 没做完什么

**全应用桌面内存与跨平台实机验收留待后续域。** 本次三层基准明确区分 Rust 独立子进程峰值 RSS（11.6 MiB）与 Node 扫描宿主进程峰值 RSS（93.5–149.8 MiB），不将独立子进程 RSS 视作完整 Electron 应用内存下降。基准在 macOS arm64 合成语料上运行，且测量期间主机负载较高（`loadavg` 41.7–46.2），Windows/Linux 与真实桌面安装包实机验收归属域 10。

**整仓门禁 1.5 保持独立状态。** 本轮仅勾选 `2.5d`、`2.5` 与 `2.6`，不勾选 `1.5` 或域 3–10 任何子项。

## 4. 验证与性能

Rust 全工作区测试（50 项通过、0 失败）、`cargo clippy --workspace --all-targets -- -D warnings` 及 macOS arm64 release 运行时构建（SHA-256 `9f02d21b4a276835a24353d2f0ce288099919b36b3361f12b0f8ffc31b2f0564`）全部通过。Node 专项 15 文件 / 50 项测试、`pnpm tc:node`、`oxfmt`/`oxlint`（0 警告 0 错误）与改动门禁 `pnpm check:changed --base=HEAD` 全部通过。

三层基准每场景 8 轮（共 40 样本），所有同场景输出哈希一致，五 provider 冷扫与热缓存命中输出哈希完全一致（`dc762a5fdae45646e4de19555dbb7257c7e69cefafde7b04e94075a3c23dadee`）。

| 层级与场景                                                    | 中位耗时 | p95 耗时 |      最小 / 最大 |      峰值 RSS（中位） | 哈希一致           |
| ------------------------------------------------------------- | -------: | -------: | ---------------: | --------------------: | ------------------ |
| 核心层：`core-rust-codex-10k`（1 万事件 / 100 会话）          |  20.8 ms |  35.8 ms |   19.6 / 35.8 ms |  Rust 子进程 11.6 MiB | 8/8 一致           |
| 跨进程 IPC：`ipc-node-to-rust-10k`（1 万事件）                |  69.4 ms |  73.2 ms |   68.2 / 73.2 ms |  Node 父进程 93.5 MiB | 8/8 一致           |
| 完整链路：`e2e-worker-cold-5-providers`（52 源 / ~7.1k 事件） | 221.9 ms | 242.2 ms | 216.2 / 242.2 ms | Node+Worker 120.2 MiB | 8/8 一致           |
| 完整链路：`e2e-worker-warm-5-providers`（热缓存 + 投影增量）  |  98.9 ms | 106.2 ms |  93.7 / 106.2 ms | Node+Worker 147.1 MiB | 8/8 一致（同冷扫） |
| 完整链路：`e2e-worker-incremental-append`（4 文件 +200 事件） | 125.6 ms | 132.1 ms | 115.2 / 132.1 ms | Node+Worker 149.8 MiB | 8/8 一致           |

热缓存命中相对冷扫中位耗时减少 55.4%（p95 减少 56.2%），4 文件增量追加相对冷扫中位耗时减少 43.4%（p95 减少 45.5%）。热缓存与增量场景在同进程内先执行冷扫再测二次扫描，因此其进程历史峰值 RSS（147.1–149.8 MiB）包含冷扫阶段的分配高水位，不代表稳态常驻增长。

## 5. 用户怎么复核

从仓库根执行以下命令即可复现本轮构建、测试、三层基准与改动门禁。

```sh
timeout 300 node config/scripts/native-build/build-rust-runtime.mjs
timeout 120 cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets --locked --offline -- -D warnings
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 90 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/main/usage/provider-lifecycle/usage-provider-contract-boundary.test.ts \
  src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts \
  src/main/usage/cache/usage-source-cache-file.test.ts \
  src/main/usage/provider-lifecycle/usage-refresh-persistence.test.ts \
  src/main/usage/rollups/rust-usage-lifecycle.test.ts \
  src/main/usage/rollups/rust-usage-aggregation.test.ts \
  src/main/usage/scan-worker/usage-scan-projection.test.ts \
  src/main/usage/worktree-attribution/usage-attribution-invalidation.test.ts \
  src/main/antigravity-usage/antigravity-rust-usage.test.ts \
  src/main/antigravity-usage/store.test.ts \
  src/main/claude-usage/claude-rust-records.test.ts \
  src/main/claude-usage/claude-rust-rollups.test.ts \
  src/main/codex-usage/codex-rust-resume.test.ts \
  src/main/muse-usage/muse-rust-records.test.ts \
  src/main/opencode-usage/opencode-rust-sqlite.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 300 node config/scripts/performance/rust-runtime/usage-domain2-e2e-benchmark.mjs \
  --rounds 8 --output /tmp/tavro-usage-domain2-e2e-benchmark.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 300 pnpm check:changed --base=HEAD
```

## 6. 参考

需求见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)，清单见 [RUST-03](../milestones/RUST-03.md)。命令、退出码、指纹与日志路径保存在 [verification.json](assets/2026-12-09-rust-usage-domain2-closure/verification.json)。核心改动位于 [usage-provider-contract.ts](../../src/main/usage/provider-lifecycle/usage-provider-contract.ts)、[usage-provider-contract-boundary.test.ts](../../src/main/usage/provider-lifecycle/usage-provider-contract-boundary.test.ts)、[usage-scan-worker-e2e.test.ts](../../src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts) 与 [usage-domain2-e2e-benchmark.mjs](../../config/scripts/performance/rust-runtime/usage-domain2-e2e-benchmark.mjs)。
