# RUST-03 域 2.5c.1 Antigravity 外部库性能收口报告

日期：2026-12-14。需求：RUST-REQ-012。范围：清单 2.5c.1，消除 Antigravity 外部 SQLite/protobuf/并查集合并链路在 20 库高负载场景下的耗时与尾延迟回退。

## 1. 一句话结论

通过零拷贝流式 protobuf 解码、多库并行只读扫描、去除候选数据克隆、并查集原地合并以及 `TAG\x01` 紧凑二进制响应协议，Antigravity 20 库冷扫场景在两轮 8 对实测中分别比冻结 TS 基线快 26.76% 与 28.47%，p95 尾延迟分别下降 30.70% 与 56.11%，且全部场景输出哈希 100% 一致。

## 2. 瓶颈定位与优化点

优化前 20 库冷扫（1 万步）在每轮调用中存在四处主要开销。旧版 `decode_protobuf_fields` 为每条 step 与嵌套消息分配多个 `HashMap<u64, Vec<FieldValue>>` 与 `Vec<u8>` 切片拷贝，单次 20 库扫描产生约 20 万次堆分配；外部库读取在 Rust 侧单线程串行执行；`antigravity_protocol.rs` 对全部 1 万条 `UsageCandidate` 执行 `data.clone()` 并以冗长 JSON 回传 `readResults` 与 `files`（约 5–6 MiB），再由 Node 侧执行 `JSON.parse` 与逐字段校验；`antigravity_dedupe.rs` 在合并时克隆整条 `AntigravityUsageRecord`。

针对上述瓶颈实施了五项等价优化：

- **零拷贝流式 protobuf 解码**：在 [antigravity_protobuf.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_protobuf.rs) 使用 `scan_protobuf_fields` 直接遍历 `&[u8]` 切片并写入栈上结构体与 `FirstField<T>` 槽位，移除 `HashMap`、`Vec<FieldValue>` 与 `to_vec()` 拷贝；在 [antigravity_sqlite.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_sqlite.rs) 改用三布尔标记检查 `sqlite_master` 并跳过已排序表的重复排序。
- **多库并行只读扫描**：在 [antigravity_protocol.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_protocol.rs) 对 4 个及以上的 `readDb` 任务使用 `std::thread::scope`（最多 4 线程）并行打开只读 SQLite 连接并解码，按原始 `index` 顺序汇总。
- **消除 `data.clone()` 与原地合并**：在 [antigravity_protocol.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_protocol.rs) 先借用 `&pending_by_index` 编码 `readResults`，再消费 `pending_by_index` 进入 `resolve_antigravity_candidates`；在 [antigravity_dedupe.rs](../../native/tavro-rust/crates/tavro-usage/src/antigravity_dedupe.rs) 预分配哈希表容量并在 `merge` 中使用 `std::mem::swap` / `std::mem::take` 原地替换记录。
- **`TAG\x01` 紧凑二进制响应与批写**：在 `antigravity_protocol.rs` 新增 `config: binary-v1` 选项，以字符串驻留表 + varint + little-endian `f64` 编码 `TAG\x01` 二进制响应（同时保留默认 JSON 响应以兼容既有 Rust 单测）；在 [rust-antigravity-usage-binary-codec.ts](../../src/main/antigravity-usage/rust-antigravity-usage-binary-codec.ts) 实现带边界校验的解码器，并在 [rust-antigravity-usage.ts](../../src/main/antigravity-usage/rust-antigravity-usage.ts) 按 64 KiB 分批写入请求帧。

## 3. 20 库实测基准对比

基准在 macOS arm64（Apple Silicon，14 核，Node `v26.12.1`，注：当前环境未安装 Node 24 二进制）下使用同一 release `tavro-rust`（SHA-256 `4544a0a174f6cc54231d0985b6746796800681ea3ae3c00be8b10a8ae9e4f6ca`）运行 `antigravity-usage-benchmark.mjs --pairs 8`。所有场景每轮 8 对样本输出 SHA-256 全部一致（`allHashesMatch: true`）。

| 场景 | 优化前 Rust 中位 | 优化后 R1 基线 / Rust 中位 | R1 中位变化 | R1 p95 基线 / Rust | R2 基线 / Rust 中位 | R2 中位变化 | R2 p95 基线 / Rust |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 外部库 20 库 / 1 万步（冷扫） | 84.9 ms | 41.1 / 30.1 ms | -26.76% | 45.6 / 31.6 ms (-30.70%) | 42.5 / 30.4 ms | -28.47% | 73.6 / 32.3 ms (-56.11%) |
| 外部库 10 库 / 4 KiB 噪声载荷 | 54.2 ms | 39.6 / 25.8 ms | -34.85% | 54.6 / 32.9 ms (-39.74%) | 39.1 / 26.9 ms | -31.20% | 43.8 / 39.4 ms (-10.05%) |
| Journal 500 会话 / 1 万轮次 | 339.8 ms | 463.5 / 303.8 ms | -34.46% | 721.3 / 386.4 ms (-46.43%) | 359.1 / 338.0 ms | -5.88% | 1574.1 / 1136.9 ms (-27.77%) |

Node 父进程峰值 RSS 在 20 库冷扫中由基线 90.2 MB 降至 70.5 MB（-21.9%），在 4 KiB 噪声场景中由 87.1 MB 降至 62.7 MB（-28.0%）。原始基准数据保存在 [benchmark-before.json](assets/2026-12-14-rust-domain2-5c1-perf/benchmark-before.json)、[benchmark-final-r1.json](assets/2026-12-14-rust-domain2-5c1-perf/benchmark-final-r1.json) 与 [benchmark-final-r2.json](assets/2026-12-14-rust-domain2-5c1-perf/benchmark-final-r2.json)。

## 4. 门禁与测试结果

最终代码状态下全部六道门禁通过，未修改 `docs/milestones/RUST-03.md` 或域 3/4/10 代码：

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets --locked --offline -- -D warnings`：通过，0 告警。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --offline`：全工作区通过（含 `tavro-usage` 36 项单测与 19 项集成测试）。
- `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities`：通过，release 二进制 SHA-256 为 `4544a0a174f6cc54231d0985b6746796800681ea3ae3c00be8b10a8ae9e4f6ca`。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- `oxfmt` / `oxlint`（覆盖 `rust-antigravity-usage.ts`、`rust-antigravity-usage-binary-codec.ts`、`rust-antigravity-usage-codec.ts`）：通过，0 警告 0 报错。
- 域 2 真实二进制 Vitest 回归（7 个测试文件、20 项测试）：全部通过（2.48s）。
