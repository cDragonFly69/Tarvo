# RUST-03 Claude 原始用量与流式去重迁移

日期：2026-12-08。需求：RUST-REQ-012。范围：清单 2.5a，原始记录、文件内去重、兼容与合成扫描测量。

## 1. 一句话结论

Claude 原始用量解析和同一轮的流式修订去重已接入 Rust，保留既有增量恢复与计费口径。流式修订、含正文两种合成场景分别快 13.0% 和 6.9%；普通用量及保留事件场景仍慢 0.9% 和 1.8%，没有达到全面提速。完整应用重构仍未完成，日常安装包未替换。

## 2. 做完了什么

**同一轮只记一次。** 五类 token 各自取最大值，后续记录不覆盖首次会话、模型、工作区、分支和时间戳。message/request、message 单独身份、uuid 回退及匿名记录的旧规则保持，fork 副本仍由原宿主认领。

**正文无需在 Node 解析。** 同一打开文件的固定范围按字节块送入 Rust，等待写入背压。Rust 复用有界 JSONL reader，选择所需字段并跳过正文，去重后用紧凑数组返回；宿主核对实际消费字节数，保留原文件快照、检查点和读取后验证。旧 TS 原始解析和无调用入口已删除。

**计费和增量状态保持同一权威。** 1 小时缓存写入先限制在总写入内，再参与逐列最大值。TS 原投影继续修正已拥有轮次，保留首次归属、长上下文阈值跨越、零缓存读取轮数、完整性指纹和旧结果不变性；没有复制价格表。进程启动、超时、输出限制、取消和错误传播统一抽到共享用量进程入口。

## 3. 没做完什么

**Claude 聚合仍在 TS。** 当前还要把全部去重记录传回宿主，因此普通场景仍有耗时及父进程内存增加。清单新增 2.5b，继续迁移聚合/投影并消除这部分传输，同时保留唯一价格表和增量所有权。Antigravity、Devin、插件与整链缓存仍是待办，不需要用户再授权。

**完整门禁尚未通过。** 四套 TypeScript 工程检查通过，42 项门禁仍有 25 项失败，涉及其他界面/报告改动、旧路径规则、本地化与导入边界。选中单测 81 通过，1 项 Gemini 协议测试因回环监听 EPERM 失败；本轮源码没有新诊断。待相关改动修复或在允许监听的环境复验，不需用户为本轮再授权。

**输入边界有所收紧。** 原读取器没有行大小上限；现在单行最多 8 MiB，唯一 turn 的保留大小估算最多 256 MiB，宿主输出最多 256 MiB，超限整文件失败。畸形 JSON 和非 assistant 行仍跳过；已识别用量的错误类型、非有限 token 或总量溢出明确报错，不继续 JavaScript 隐式类型转换。合法负数、分数、空值和未规范化元数据仍保留。

只在 macOS arm64 与 Node 24 实测，没有安装、提交或推送；不含真实用户日志、凭据和数据库。

## 4. 证据

11 组 [固定旧输出](../../native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-records.json) 来自保存的旧生产解析器，覆盖 TTL、流式最大值、三类身份、匿名记录、空值、负数、分数、快筛、重复字段及尾行。Rust 在四种读取缓冲边界下对照全部字段，Node 使用真实文件和 Rust 进程复核 CRLF、跨批重复、恢复、前缀替换、fork、超限和完整性。

最终 30 项 Rust 测试、10 文件 31 项 Node 专项、clippy 和 macOS release 构建通过，命令与源码/运行时指纹保存在 [验证清单](assets/2026-12-08-claude-rust-parser/verification.json)。[Rust 日志](assets/2026-12-08-claude-rust-parser/rust-tests-completion.txt)、[Node 日志](assets/2026-12-08-claude-rust-parser/node-tests-completion.txt)、[构建](assets/2026-12-08-claude-rust-parser/build-final.txt)与[最终门禁](assets/2026-12-08-claude-rust-parser/gate-completion.txt)支持不同层面的结论。

性能使用 10 万条合成记录、1 万会话，每场景每版 8 轮，串行交替执行。64 个完整结果哈希一致，包括去重记录、投影、计费字段、所有权和检查点；[最终测量](assets/2026-12-08-claude-rust-parser/benchmark-final.json)保留每轮顺序、耗时及全部源码指纹。

| 场景                   | 旧中位耗时 | 当前中位耗时 |     变化 | Node 父进程峰值 RSS 中位数 |
| ---------------------- | ---------: | -----------: | -------: | -------------------------: |
| 纯用量，历史事件不保留 |   343.3 ms |     346.3 ms |  慢 0.9% |          290.5 → 314.4 MiB |
| 保留全部事件，1 万会话 |   477.9 ms |     486.7 ms |  慢 1.8% |          356.8 → 381.5 MiB |
| 每轮五次流式修订       |   255.5 ms |     222.4 ms | 快 13.0% |          231.5 → 195.7 MiB |
| 每行带 4 KiB 正文      |   728.6 ms |     678.7 ms |  快 6.9% |          382.6 → 390.0 MiB |

计时覆盖文件快照读取、解析、进程启动、传输、去重、原有归属/聚合/检查点和完整性计算；不含目录发现、worker、Electron UI 或 Rust 子进程 RSS。四场景最慢样本分别为 353.1→373.2、514.2→531.3、276.0→228.2、777.2→694.8 ms，尾延迟和内存没有全面改善。每轮五次修订对应 2 万个唯一 turn，其余场景为 10 万个，不能直接横向比较四行。

初版曾明显回退；[初版](assets/2026-12-08-claude-rust-parser/benchmark-initial.json)、[紧凑传输版](assets/2026-12-08-claude-rust-parser/benchmark-compact.json)、[直接字节流版](assets/2026-12-08-claude-rust-parser/benchmark-stream.json)均保留。最终版进一步消除每行临时字段容器，表格只使用最终源码样本，没有选择最好的一轮。此前 Codex/Muse/OpenCode 的历史证据保持，不相加性能百分比。

## 6. 用户怎么自己复核

从仓库根使用 Node 24、pnpm 12.18.0、Rust 1.100 与 GNU timeout。本机工具链需将 `.dravion/orca-toolchain/node_modules/.bin` 和 `/private/tmp/tavro-rust-toolchain/cargo/bin` 加入 PATH，设置 `CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo`、`RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup`；其他主机使用等价已安装工具链。

```sh
timeout 900 pnpm build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline --no-run
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/claude-usage/claude-rust-records.test.ts src/main/claude-usage/rolling-usage-resume.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node config/scripts/performance/rust-runtime/claude-record-benchmark.mjs --records 100000 --sessions 10000 --pairs 8 --output /tmp/tavro-claude-comparison.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

基准仅创建和清理自己的临时合成文件。固定期望生成脚本只在明确更新基线时运行，日常测试不会覆盖答案；离线 Cargo 命令要求依赖已缓存。

## 7. 参考

执行状态见 [RUST-03 完成记录](../milestones/RUST-03.md)，原始规则来源见 [源码登记](../source-provenance.md)。生产入口为 [文件解析](../../src/main/claude-usage/transcript-record-parser.ts)，协议解码为 [Claude 桥接](../../src/main/claude-usage/rust-claude-records.ts)，共享生命周期为 [用量进程](../../src/main/usage/rollups/rust-usage-process.ts)。工作保留在 `tavro-main` 的未提交工作区。
