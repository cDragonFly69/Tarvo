# RUST-03 Muse 原始用量解析迁移

日期：2026-12-08。需求：RUST-REQ-012。范围：清单 2.3，原始解析、跨批次身份、生产扫描与性能对照。

## 1. 一句话结论

Muse 原始记录解析已迁入 Rust，生产扫描代码已切换，旧 TypeScript 解析器已删除。固定输出和真实扫描专项验证通过；两次完整基准中，纯用量明显提速，带正文略有改善，保留子记录接近持平，尾延迟仍有波动。完整应用迁移与整仓门禁仍未完成，没有替换日常安装包。

## 2. 做完了什么

**保留现有用量含义。** Rust 解析原始记录、保留帧的一层子记录、模型与工作目录上下文，以及 token 数值和时间。字符串和对象子记录均支持；缺失模型、异常字段、重复 JSON 键、Unicode 空白和微秒取整按保存的旧实现逐步对照。极端有效日期仍保留 JavaScript Date 的范围。

**重复事件有稳定身份。** 内容相同的记录继续用 `#0`、`#1` 等 occurrence 区分，计数保留在同一 Rust 进程内，跨批次不重置。宿主继续负责跨文件归属、父子会话继承和缓存；删除原归属文件后，副本能重新认领事件。

**解析与聚合共用有界管道。** Codex/Muse 共用 `--raw-records` 协议，token 事件留在 Rust，宿主仅接收身份字段并合批回写归属。每批最多 2048 行，单行及整批输入最多 8 MiB；Muse 的目标批次缩为 128 KiB，减少保留帧展开后一次性进入 Node 的对象数量。

**出错不会伪造成功。** 保留帧展开与批次事件数据有 16 MiB 估算上限；原始行超限、token 总量溢出、损坏协议和子进程失败明确抛出。扫描失败清理本文件的暂存归属；文件消失或不可读仍按既有策略等待下一次扫描。畸形日志行继续按原规则跳过，不另设 TypeScript 解析回退。

## 3. 没做完什么

**完整应用重构尚未完成。** OpenCode 数据库原始读取、其他 provider、目录发现、缓存、worker 及其他功能域仍在清单中。该阶段只迁移 Muse 原始解析；用户无需补充授权，继续按清单推进。

**性能证据限于合成文件扫描。** 测量包括读取、原始解析、去重、归属、Rust 聚合和结果解码；不包括目录发现、worker 启动或 GUI。RSS 仅为 Node 父进程，未包含 Rust 子进程。没有使用用户日志，不声称整个应用提速或内存同比下降。

**整仓门禁未通过。** 修正本轮 JSON 格式后的 [最终复跑](assets/2026-12-08-muse-rust-parser/gate-completion.txt)仍有 42 项检查中的 25 项失败，四套 TypeScript 工程检查通过。剩余格式与 lint 来自其他界面/报告；其余包括旧路径和导入规则，以及 Gemini 协议测试监听端口时的 `EPERM`。本轮文件没有新诊断，不能用专项通过替代整仓通过。

**跨平台实机仍未验收。** 当前验证主机为 macOS arm64，启动继续使用仓内跨平台进程封装；未取得 Linux/Windows 实机结果，也没有打包、安装、提交或推送。

## 4. 证据

保存的旧解析器生成了 [35 组固定状态迁移](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/muse-records.json)，Rust 比较每一步完整事件和上下文；Node 再通过真实协议比较身份、上下文与完整聚合结果。溢出单列失败检查，不将非法数值混入成功结果。

真实文件检查覆盖跨批次 2050 次相同事件、fork 副本、部分尾行、保留帧中模型变化、父目录改变后子会话重归属、删除归属文件后重新认领和超限失败。共 26 项 Rust 测试、Node 24 下 5 文件/17 项专项检查通过；日志为 [Rust](assets/2026-12-08-muse-rust-parser/rust-tests.txt)、[Node](assets/2026-12-08-muse-rust-parser/node-tests.txt)。[构建日志](assets/2026-12-08-muse-rust-parser/build.txt)与 [clippy 日志](assets/2026-12-08-muse-rust-parser/clippy.txt)一并保留。

基准复用已有交替顺序与统计脚本。每个场景包含 10 万计费事件，每版各 8 轮，两次完整测量的结果哈希均一致；同一轮前后使用相同 Rust 二进制。两版区别为保存的 TS 原始解析/逐事件输入与当前 Rust 原始批次输入，通用聚合和归属逻辑相同。

| 扫描场景            | 首次 8 轮中位耗时：旧 / 新 | 最终源码复测中位耗时：旧 / 新 | 复测 Node RSS：旧 / 新 |
| ------------------- | -------------------------: | ----------------------------: | ---------------------: |
| 纯用量              |           511.8 / 383.8 ms |              648.0 / 442.9 ms |      226.4 / 216.2 MiB |
| 每事件前 4 KiB 正文 |           752.5 / 733.1 ms |              870.9 / 836.4 ms |      234.0 / 223.5 MiB |
| 每行四个保留子记录  |           512.5 / 495.8 ms |              570.7 / 572.7 ms |      232.7 / 214.8 MiB |

原始样本、执行顺序及源码/二进制指纹见 [首次完整基准](assets/2026-12-08-muse-rust-parser/benchmark-final.json)与 [最终源码复测](assets/2026-12-08-muse-rust-parser/benchmark-verified.json)。纯用量耗时减少 25.0%–31.7%，正文减少 2.6%–4.0%；保留帧从快 3.3% 到慢 0.35%，不能宣称稳定提速。复测正文最慢样本由 1396.8 变为 4339.4 ms，保留帧由 616.8 变为 772.4 ms；环境记录随原始样本保留，尚不能把波动归因于单一因素。

初轮保留帧慢 2.6%、父进程 RSS 增长约 21%；缩小目标批次并移除逐事件临时数组后，内存下降，中位耗时接近持平。中间结果保留为 [初轮](assets/2026-12-08-muse-rust-parser/benchmark-initial.json)、[512 KiB 批次](assets/2026-12-08-muse-rust-parser/benchmark-bounded-batches.json)与 [128 KiB 初测](assets/2026-12-08-muse-rust-parser/benchmark-smaller-batches.json)，不只保留最好样本。

此前“保留全部事件”和“1 万会话”的核心基准与本次文件扫描口径不同，不能相加。[Codex 共享协议回归](assets/2026-12-08-muse-rust-parser/codex-regression-benchmark.json)的 32 个完整结果哈希一致；纯用量中位数 603.0→543.8 ms，正文 976.6→986.4 ms，父进程 RSS 均增长。比较基线仍为最初 TS 解析器，不能据此认定相对 2.2 代码的性能变化；历史 2.2 证据保持独立。

## 6. 用户怎么自己复核

从仓库根使用 Node 24、pnpm 12.18.0、Rust 1.100 和 GNU timeout。本机受管工具链需将 `.dravion/orca-toolchain/node_modules/.bin` 和 `/private/tmp/tavro-rust-toolchain/cargo/bin` 加入 PATH，并设置 `CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo`、`RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup`。其他主机使用等价的已安装工具链和锁定依赖。

```sh
timeout 900 pnpm build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline --no-run
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/muse-usage/muse-rust-records.test.ts src/main/muse-usage/scanner-deduplication.test.ts src/main/codex-usage/codex-rust-resume.test.ts src/main/usage/rollups/rust-usage-aggregation.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node config/scripts/performance/rust-runtime/raw-usage-parser-benchmark.mjs --provider muse --events 100000 --pairs 8 --output /tmp/tavro-muse-comparison.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

基准只生成并清理自己的合成文件，每个 worker 硬超时 60 秒。固定期望只在主动执行捕获脚本时更新，日常测试不重新计算旧实现答案。

## 7. 参考

执行状态见 [RUST-03](../milestones/RUST-03.md)，需求见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)，来源见 [登记](../source-provenance.md)。命令、退出码及交付时指纹保存在 [verification.json](assets/2026-12-08-muse-rust-parser/verification.json)，代码快照见 [source-changes.patch](assets/2026-12-08-muse-rust-parser/source-changes.patch)。后续 OpenCode 阶段会继续扩展共享聚合与协议，当前源码哈希因此可能不同，本阶段证据不覆盖。

主要入口是 [Rust Muse 解析](../../native/tavro-rust/crates/tavro-usage/src/muse_record.rs)、[共享批次协议](../../native/tavro-rust/crates/tavro-usage/src/raw_record_input.rs)和 [Muse 扫描器](../../src/main/muse-usage/scanner.ts)。修改保留在 `tavro-main` 工作区，其他聊天的改动继续保留。
