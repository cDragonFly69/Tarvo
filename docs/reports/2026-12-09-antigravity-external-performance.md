# RUST-03 Antigravity 外部库协议与性能补证

日期：2026-12-09。需求：RUST-REQ-012。范围：2.5c 外部库私有协议优化及 2.6 性能缺口补证。

## 1. 一句话结论

完整数据与进程生命周期验证通过，但外部库性能尚未全面达标。两组正式样本的 20 库场景仍分别慢 11.86% 和 3.58%；大正文场景中位数改善，但主机负载与尾部耗时波动明显。候选已冻结交给协调聊天统一集成，性能项保持未完成。

## 2. 做完了什么

外部数据库仍返回原始缓存候选和合并记录两份完整语义结果。新增 `compact-v1` 私有编码，用固定列减少重复 JSON 字段名，保留模型映射、来源、时间、全部 token、费用未知值和缺失属性；宿主继续逐字段校验，再还原原有对象。未缩减输出或关闭缓存。

Rust 在跨库合并前借用原始候选序列化，随后移动候选所有权，去掉紧凑路径的整份深复制。缓存编码字节保留到输入结束后才发布，避免违反共享进程管理的输入阶段禁输出约束；每次写入前检查 256 MiB 上限，超限直接失败。最终响应仍受宿主原有 256 MiB 总输出上限约束。

旧 CLI 未发送 `externalStart` 时保留原对象协议；新宿主明确要求 `compact-v1`，必须配套新运行时。共享进程守卫、SQLite 只读事务、跨库合并、定价、目录发现与持久缓存权威均沿用已有实现。宿主还移除了每条记录的条件对象展开，减少临时分配。

基准保留旧结果哈希，新增完整结果与缓存状态哈希，覆盖 `existingDirs`、数据库指纹、原始候选、模型 Map、已解析快照、signature、扫描时间和 dirty 状态。比例由原始浮点样本计算，逐条样本即时写入旁录；失败和源码漂移会保留证据并拒绝成功结果。

本聊天源码冻结范围共九个文件，见 [candidate-freeze.json](assets/2026-12-09-antigravity-external-performance/candidate-freeze.json) 及 [最终源码快照](assets/2026-12-09-antigravity-external-performance/final-sources/)。没有编辑共享 Cargo/CLI、`usage/scan-worker/**`、基线或 RUST-03 清单；共享工作区中的其他改动归对应聊天。

## 3. 没做完什么

20 库性能尚未达到旧 TS 水平，两个正式批次都存在回退。按协调要求，本批已停止继续优化、构建、测试和采样；不能用较好的小样替换正式样本，也不能把历史 24.7% 回退与本次数字直接相减当作同条件收益。下一批需重新协调性能窗口，用户当前无需补充信息。

Node 类型检查本轮未获得通过结果。检查时仅报另一聊天负责的 `usage-scan-worker-e2e.test.ts:228` 两个 nullable 排序错误；协调聊天已告知修复，本聊天遵守冻结要求未重复检查。标准运行时重建、完整构建与统一 gate 由协调聊天验收，本报告不提前声明通过。

未测 Rust 子进程与 Node 同时存活时的总峰值 RSS，也未验证 Windows/Linux、远程、移动端和扫描到桌面 UI 的延迟。256 MiB 写入边界使用同一真实 writer 的小上限测试证明拒绝逻辑，未另外分配 256 MiB 做压力测试。上一版 Rust 的正式对照未执行；冻结文件和诊断保留，不能据此声称本批的独立提速幅度。

## 4. 证据

### 定位与协议验证

最初冻结 26 份源码及 `ae91e50a…` 运行时指纹，见 [initial-verification.json](assets/2026-12-09-antigravity-external-performance/initial-verification.json)。诊断显示原路径既复制候选，又编码缓存与结果；V8 profile 中 JSON 解析、记录构造和 GC 占用明显，见 [profile-before.json](assets/2026-12-09-antigravity-external-performance/profile-before.json) 与 [host-compact.json](assets/2026-12-09-antigravity-external-performance/host-compact.json)。

同一冻结输入的紧凑编码诊断中，20 库返回字节从 6,637,600 减至 2,615,224；噪声场景从 3,376,030 减至 1,327,654，分别减少约 60.6% 和 60.7%。这些是编码体积诊断，见 [profile-compact.json](assets/2026-12-09-antigravity-external-performance/profile-compact.json)，不是最终耗时验收。关闭缓存的诊断样本仅用于定位，未用于正式验收。

最终 Node 24 定向验证为五文件 17 项通过，覆盖旧固定夹具完整缓存/结果、WAL 更新、600+ 候选混合分帧、损坏数据库隔离、协议校验及真实进程失败/取消回收。Rust 为一项字节边界测试、三项外部库/journal/协议测试通过。命令与结果见 [verification.json](assets/2026-12-09-antigravity-external-performance/verification.json)、[node-final.txt](assets/2026-12-09-antigravity-external-performance/node-final.txt) 和 [rust-final.txt](assets/2026-12-09-antigravity-external-performance/rust-final.txt)。

独立 target 的 release 构建、`clippy -D warnings`、定向 oxlint 和源码格式化通过，见 [build-final.txt](assets/2026-12-09-antigravity-external-performance/build-final.txt)、[clippy-candidate.txt](assets/2026-12-09-antigravity-external-performance/clippy-candidate.txt)、[lint-final.txt](assets/2026-12-09-antigravity-external-performance/lint-final.txt)。候选运行时 SHA-256 为 `bd11f1e551b304abcf45359206cde047878fc0e751d6be55234b81667dc27224`。

失败证据保留：首次包名写成 `tavro-cli` 的构建失败、一次格式化并行导致源码漂移的诊断采样拒绝、资产脚本 lint 错误，以及新增真实测试发现的提前输出错误。最后一个错误已改为 EOF 后发布并通过复验，原始日志见 [node-candidate-lifecycle.txt](assets/2026-12-09-antigravity-external-performance/node-candidate-lifecycle.txt)。没有通过放松共享守卫修复。

### 正式性能与波动

两组均为 Node v24.22.3、macOS arm64、同一候选运行时和同一基准脚本，每场景旧 TS 与候选各八轮交替。每组 48 个完整结果/缓存哈希全部一致；两组不合并统计，不丢弃慢样本。

| 批次 / 场景                           | 旧 TS 中位 | 候选中位 | 中位变化 |       旧 / 新 p95 |
| ------------------------------------- | ---------: | -------: | -------: | ----------------: |
| 本聊天：20 库 / 1 万步                |    46.5 ms |  52.1 ms |  +11.86% |    69.5 / 78.5 ms |
| 本聊天：10 库 / 5 千步 / 4 KiB 噪声   |    35.6 ms |  34.0 ms |   -4.62% |    46.6 / 35.5 ms |
| 本聊天：journal 500 会话 / 1 万轮次   |   333.3 ms | 314.3 ms |   -5.70% |  351.0 / 358.3 ms |
| 协调聊天：20 库 / 1 万步              |    43.5 ms |  45.0 ms |   +3.58% |    49.3 / 49.5 ms |
| 协调聊天：10 库 / 5 千步 / 4 KiB 噪声 |    62.1 ms |  55.3 ms |  -10.88% |   185.6 / 84.5 ms |
| 协调聊天：journal 500 会话 / 1 万轮次 |   518.2 ms | 419.6 ms |  -19.02% | 996.0 / 1223.0 ms |

本聊天原始样本见 [benchmark-final-ts.json](assets/2026-12-09-antigravity-external-performance/benchmark-final-ts.json) 与 [逐条旁录](assets/2026-12-09-antigravity-external-performance/benchmark-final-ts.json.samples.ndjson)。协调聊天原始样本见 [antigravity-benchmark-final.json](assets/2026-12-09-rust-followup-acceptance/antigravity-benchmark-final.json)。各批次内部比较保留全部路径和指纹；不同临时目录会改变外部库哈希，不能要求跨批次哈希相同。

本聊天采样时间为北京时间 14:39:54–14:40:07，协调聊天为 14:43:25–14:43:42，两段不重叠。14 核主机的一分钟 load average 分别约 30.0–30.5、34.3–50.8；协调聊天告知首次暂停消息因审批服务断流未送达，不能认定为独占、稳定的性能窗口，也不推断具体负载来源。八样本 nearest-rank p95 等于最大值，不能视作稳定尾部延迟；journal 代码未改，其变化不能归因于本批优化。

本聊天 Node 父进程峰值 RSS 中位变化为 20 库 +2.04%、噪声 -14.87%、journal -4.53%。这些值包含 bundle 加载，读取后立即取峰值，哈希计算在计时和 RSS 采集之后；没有计算 Rust 子进程 RSS，不能宣称应用总内存下降。

计时从已加载 bundle 后的 reader/scan 调用开始，包含目录发现、读取、子进程启动、IPC、解析和缓存构造；每个样本是新 Node 进程与空应用缓存，文件系统页缓存不清理。旧 TS bundle 有 36 个依赖，其中 11 个来自先前冻结的 AG 源码，其余来自当前共享依赖；候选有 55 个依赖。不能把它描述为两份完全冻结的全仓版本。

脚本在结束时核验候选 bundle 源码、七份 AG Rust 源码、运行时、测量脚本和合成数据库字节均未漂移。正式采样前冻结 HEAD 为 `98700fab8…`，本轮收尾时共享 HEAD 已到 `3170b81e…`；本域九份源码指纹仍一致。标准运行时在本次冻结时已为 `eb6c5147…`，与最初基线不同，本聊天只构建临时 target，未更新标准运行时。

### 证据保存边界

合成数据库、临时 bundle 与二进制留在临时目录，不作为长期唯一证据；仓库保存原始样本、输入生成脚本、数据库内容 SHA、源代码快照、构建命令和运行时 SHA。没有复制用户数据库。全部本域证据指纹与最终只读核对见 [verification.json](assets/2026-12-09-antigravity-external-performance/verification.json)。

## 5. 用户怎么复核

以下命令在仓库根执行，使用已安装的 Node 24 与 Rust 工具链；当前协调验收期间不应并行重跑。输出目录使用新临时目录，避免覆盖本轮封存样本。工具链或依赖不同会改变二进制 SHA，以源码与完整结果一致性另行核验。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export TAVRO_BACKGROUND_LAUNCH=1
AG_TARGET=$(mktemp -d /private/tmp/tavro-ag-review-target.XXXXXX)
AG_OUTPUT=$(mktemp -d /private/tmp/tavro-ag-review-evidence.XXXXXX)

timeout 900 cargo build --manifest-path native/tavro-rust/Cargo.toml \
  --locked --offline --release -p tavro-rust --jobs 2 --target-dir "$AG_TARGET"
export TAVRO_RUST_RUNTIME_PATH="$AG_TARGET/release/tavro-rust"
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml \
  --locked --offline -p tavro-usage --lib --test antigravity_usage --jobs 2 --target-dir "$AG_TARGET"
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/main/antigravity-usage/antigravity-rust-usage.test.ts \
  src/main/antigravity-usage/rust-antigravity-usage-codec.test.ts \
  src/main/antigravity-usage/antigravity-usage-reader.test.ts \
  src/main/antigravity-usage/store.test.ts \
  src/main/usage/rollups/rust-usage-lifecycle.test.ts --maxWorkers=2
timeout 60 node config/scripts/performance/rust-runtime/antigravity-usage-benchmark.mjs \
  --pairs 8 --runtime "$TAVRO_RUST_RUNTIME_PATH" --output "$AG_OUTPUT/benchmark.json"
```

## 6. 参考

需求与阶段状态分别见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208) 和 [RUST-03](../milestones/RUST-03.md)。本批完成记录由协调聊天合入共享清单；本聊天不勾选未通过的性能项。历史迁移见 [2.5c 报告](2026-12-09-antigravity-rust-usage.md)，原有整合结果见 [统一验收报告](2026-12-09-rust-integrated-acceptance.md)。

本批改动留在 `tavro-main` 共享工作树，本聊天没有提交、推送或替换日常安装包。生产源码、基准脚本与报告完成后冻结，后续统一构建与 gate 由协调聊天负责。

封存前协调聊天告知标准运行时已重建为 `2a597a8f32569b5d65c2498358f3470567d53037eaa80a5d377ffa8c9f413f17`，相关 worker、CLI/Electron 构建与 smoke 已通过，统一 gate 尚待运行。这是协调交接状态，未拿该二进制替换本报告实际测量的 `bd11f1e5…` 候选证据。
