# 第二波优化 P1：5,000 文件列表、短搜索与 OpenCode SQLite 历史三阶段实测

本轮在隔离分支 `cDragonFly69/rust-perf2-p1-search-files-sqlite-probe`（基于 `0ca49406f` 切出）上，先对 5,000 文件列表、全文短搜索和 OpenCode SQLite 历史单次读取拆分 `spawn / first-batch / total` 三阶段，并在冷启动与预热两种状态下分别计时。实测显示列表与搜索的主要耗时都在 ripgrep 遍历和结果处理，只有 OpenCode 历史读取在每次调用都重复付出进程启动与退出成本，因此本轮只把 OpenCode 历史接入现有 `serve-multiplex` 常驻通道。最终代码通过 Rust、TypeScript、格式、lint 与真实二进制 Vitest 回归，改动已本地提交，未推送。

## 一、测量口径与固定夹具

三阶段脚本为 [workspace-search-history-three-stage-benchmark.mjs](../../config/scripts/performance/rust-runtime/workspace-search-history-three-stage-benchmark.mjs)，同一份脚本和同一套固定夹具复测优化前后。脚本每轮记录累计毫秒数：`spawn_ms` 是调用开始到 Rust 子进程触发 `spawn` 事件（单次进程路径）或请求写入常驻通道（常驻路径）；`first_batch_ms` 是调用开始到收到第一份响应数据或响应批次；`total_ms` 是调用开始到操作完成。原始逐轮明细、每轮输出哈希与主机负载保存在 [baseline-before.json](assets/2026-12-15-perf2-p1-search-files-sqlite-probe/baseline-before.json)、[after-resident.json](assets/2026-12-15-perf2-p1-search-files-sqlite-probe/after-resident.json) 和 [after-short.json](assets/2026-12-15-perf2-p1-search-files-sqlite-probe/after-short.json)。

夹具每次在临时目录中按确定性内容重建。列表与搜索共用一个固定的 5,000 文件树（50 个模块目录，每个目录 100 个 `.ts/.tsx/.md/.json` 文件）；短搜索依次轮换 5 个常见查询 `TODO / error / import / return / const`，每个查询命中数均低于 2,000 上限，结果输出稳定。历史读取使用固定的 OpenCode v2 SQLite 库，包含 1 个会话、600 条消息（300 条用户消息与 300 条助手消息）和 600 条 `session_part` 记录，分别测试 `signal` 与 `limit: 100` 的 `page` 读取。

冷启动样本前会销毁共享常驻客户端，不经过任何预热；预热样本在显式预热 2 轮后连续测量 8 轮，常驻路径可复用既有进程。需要明确的是，Node 进程模块导入和主机内核页缓存无法在无特权条件下清空，因此这里的“冷”指没有可复用的常驻 Rust 通道和进程，不代表冷磁盘缓存。两版 release 二进制分别为基线 `9e595f5ac33cd5d5772cd69b9a0ed109f3b632499a67e75d65c5ca84f0c63a24` 与候选 `0d77c9279fba508d3a170496673bd96a37f599c40d39c32041710cffc281147f`，运行环境为 macOS arm64、Apple M4 Max、Node `v26.12.1`。测量期间主机负载持续偏高，`loadavg` 在 44.7 至 63.4 之间，原始数据因此出现少量离群轮次；所有样本均原样保留。

## 二、三阶段实测结果

下表列出各场景冷启动与预热的中位耗时，单位为毫秒；P95 与每轮明细见上述 JSON 文件。

| 场景与臂 | 状态 | spawn 中位 / P95 | first-batch 中位 / P95 | total 中位 / P95 | spawn 占 total |
| --- | --- | ---: | ---: | ---: | ---: |
| 5,000 文件列表，基线 | 冷 | 0.534 / 3.064 | 13.850 / 51.799 | 15.280 / 54.063 | 4.08% |
| 5,000 文件列表，基线 | 预热 | 0.433 / 0.602 | 13.590 / 14.363 | 14.976 / 15.715 | 2.99% |
| 5,000 文件列表，候选（路径未改） | 冷 | 0.759 / 6.643 | 14.408 / 1552.696 | 15.924 / 1555.617 | 0.81% |
| 5,000 文件列表，候选（路径未改） | 预热 | 0.655 / 0.738 | 14.447 / 15.595 | 16.032 / 17.077 | 4.20% |
| 全文短搜索，基线 | 冷 | 0.760 / 1.030 | 52.292 / 54.648 | 54.191 / 59.226 | 1.44% |
| 全文短搜索，基线 | 预热 | 0.805 / 1.977 | 52.535 / 74.796 | 53.913 / 75.924 | 1.65% |
| 全文短搜索，候选（路径未改） | 冷 | 1.125 / 1.340 | 51.735 / 57.835 | 53.209 / 58.422 | 2.07% |
| 全文短搜索，候选（路径未改） | 预热 | 1.107 / 1.660 | 62.885 / 144.201 | 64.260 / 147.006 | 1.59% |
| OpenCode 历史 signal，基线单次进程 | 冷 | 0.445 / 0.803 | 4.533 / 11.141 | 5.242 / 11.986 | 8.38% |
| OpenCode 历史 signal，基线单次进程 | 预热 | 0.442 / 0.524 | 4.438 / 4.919 | 5.015 / 5.524 | 8.59% |
| OpenCode 历史 signal，候选显式短进程臂 | 冷 | 0.726 / 1.974 | 5.578 / 10.191 | 6.409 / 10.894 | 13.06% |
| OpenCode 历史 signal，候选显式短进程臂 | 预热 | 0.643 / 0.719 | 4.880 / 6.872 | 5.581 / 7.543 | 11.07% |
| OpenCode 历史 signal，候选常驻 | 冷 | 0.651 / 3.101 | 5.230 / 11.162 | 5.236 / 11.188 | 16.16% |
| OpenCode 历史 signal，候选常驻 | 预热 | 0.015 / 0.030 | 0.357 / 0.511 | 0.359 / 0.512 | 4.35% |
| OpenCode 历史 page，基线单次进程 | 冷 | 0.466 / 0.546 | 5.886 / 8.049 | 6.607 / 8.844 | 6.91% |
| OpenCode 历史 page，基线单次进程 | 预热 | 0.436 / 0.511 | 5.709 / 6.376 | 6.484 / 7.030 | 6.78% |
| OpenCode 历史 page，候选显式短进程臂 | 冷 | 0.597 / 0.707 | 6.292 / 7.346 | 7.048 / 8.161 | 8.32% |
| OpenCode 历史 page，候选显式短进程臂 | 预热 | 0.671 / 1.365 | 7.375 / 8.126 | 8.628 / 9.208 | 9.54% |
| OpenCode 历史 page，候选常驻 | 冷 | 0.730 / 0.908 | 6.854 / 8.189 | 6.864 / 8.259 | 10.79% |
| OpenCode 历史 page，候选常驻 | 预热 | 0.031 / 0.043 | 1.950 / 2.696 | 1.954 / 2.703 | 1.54% |

三阶段拆解对决策的含义如下。

**文件列表与短搜索没有接入常驻通道。** 两个路径的 `spawn_ms` 只占 `total_ms` 的 0.8% 至 4.2%，其余时间主要消耗在 ripgrep 遍历、匹配和结果序列化上。列表预热总耗时约 15 至 17 毫秒，短搜索约 54 至 64 毫秒，且这两项在本轮没有修改生产代码，前后两轮差异来自主机高负载波动。作为补充，使用旧 5.2 脚本在同一候选二进制和真实仓库上复测的 [结果](assets/2026-12-15-perf2-p1-search-files-sqlite-probe/supplementary-legacy-52-latest.json) 显示：文件列表相对旧 ripgrep 路径仍高 22.44%（27.974 对 34.251 毫秒），全文检索为 -5.98%，Markdown 列表为 +7.75%。即使列表存在旧路径回退，其三阶段中进程启动也不是主要耗时，按任务红线不硬改该路径。

**OpenCode 历史读取确实由进程生命周期主导，并已接入常驻复用。** 候选二进制上，同一份显式短进程臂的预热 signal 中位为 5.581 毫秒，常驻复用后降到 0.359 毫秒（-93.57%，P95 从 7.543 降到 0.512 毫秒）；page 从 8.628 毫秒降到 1.954 毫秒（-77.35%，P95 从 9.208 降到 2.703 毫秒）。常驻预热时 `spawnedProcesses` 全部为 0，说明 8 次调用复用同一个常驻进程。由于常驻 `first-batch` 已包含 SQLite 打开、查询和序列化，5.581 与 0.359 毫秒之间约 5.2 毫秒的差值就是单次进程的创建、动态加载、初始化、`Done` 帧与退出等待成本，占单次读取总耗时的大部分。冷启动首次调用仍需启动常驻进程，因此 signal 冷启动中位 5.236 毫秒与基线 5.242 毫秒基本持平，page 冷启动 6.864 毫秒与基线 6.607 毫秒相近；优化收益主要出现在复用的预热调用中，不能夸大为整包提速。

## 三、实际改动与安全边界

本轮只把 OpenCode SQLite 历史读取接入既有常驻多路复用通道，其余场景保持原路径。

**Rust 侧共享单次处理函数。** 在 [opencode_history.rs](../../native/tavro-rust/crates/tavro-history/src/opencode_history.rs) 中抽出 `handle_opencode_history_request`，让一次性的 `opencode-history` 子命令与常驻通道共用同一套请求解析、响应封装和错误序列化，并从 [lib.rs](../../native/tavro-rust/crates/tavro-history/src/lib.rs) 导出。在 [multiplex.rs](../../native/tavro-rust/crates/tavro-cli/src/multiplex.rs) 中为 `serve-multiplex` 增加 `opencode-history` 服务的 `call` 操作，返回与旧单次协议完全相同的 `opencodeSignal / opencodePage / opencodeError` JSON 对象；原有子命令、能力清单与协议均保持不变。

**TS 侧默认走共享常驻客户端。** [rust-opencode-history.ts](../../src/main/native-chat/transcript-history/opencode/rust-opencode-history.ts) 的默认路径改为通过 `getRustMultiplexClient()` 发送 `opencode-history/call` 请求，并复用现有通道的请求 ID 关联、120 秒超时、`AbortSignal` 取消与缺失进程 fail-closed 行为。仍保留显式注入 `spawnProcess` 时的单次进程路径，供测试与前后对比基准使用；生产调用方不注入时不会回退到单次进程。

取消语义只在 TS 侧立即拒绝并移除待决请求，同时通过 `id` 忽略迟到响应；`serve-multiplex` 在单线程循环中同步执行查询，不创建后台任务或会话，因此被取消的请求不会在 Rust 侧留下任务或会话配额。缺失二进制或被销毁进程时，通道直接拒绝请求并显式报错，不返回空结果也不静默回退。新增的真实二进制 Vitest 用例覆盖了以下行为：常驻路径与单次路径对 signal、page、缺失库错误和不存在会话返回完全深度一致结果；重复读取复用同一个常驻进程 PID；调用前已取消的信号在创建进程前拒绝；在途取消立即以调用方原因拒绝，随后调用仍可正常完成且 `pendingRequestCount` 归零、PID 不变；常驻二进制路径不存在时明确失败。Rust 单测同时验证多路复用 envelope 与单次处理函数对错误请求返回完全相同的对象，并拒绝非法 op 与非法 params。

## 四、门禁与回归结果

最终代码状态下各项门禁均通过。Rust 侧 `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets --offline -- -D warnings` 零告警；`cargo test --workspace --offline` 共 47 个测试套件、420 项通过、0 失败、0 忽略；`node config/scripts/native-build/build-rust-runtime.mjs` 生成 release 二进制，SHA-256 为 `0d77c9279fba508d3a170496673bd96a37f599c40d39c32041710cffc281147f`，大小 24,634,432 字节，`capabilities` 保持 109 项且 109 项唯一，包含 `history.opencode-sqlite` 与 `runtime.multiplex`，原始输出见 [capabilities.json](assets/2026-12-15-perf2-p1-search-files-sqlite-probe/capabilities.json)。

TS 与脚本侧，`tsc --noEmit -p config/tsconfig.node.json` 零错误；修改和新增的 3 个 TS/MJS 文件通过 `oxfmt --check`，`oxlint` 为 0 warning、0 error。真实二进制 Vitest 回归先运行 7 个相关文件共 37 项全部通过（含新增的 OpenCode 历史常驻、取消、一致性与缺失二进制用例，以及原有文件搜索、文本搜索帧协议和多路复用生命周期用例），随后补充运行 5 个搜索契约与布局文件结果为 4 个文件 7 项通过、1 个文件按平台跳过，0 失败。基准三种状态下所有场景与查询的输出哈希彼此一致。

## 五、未覆盖场景与边界

本轮没有运行 Electron 桌面应用或安装包验收，因此不声称整窗或整包体验变化；`serve-multiplex` 在真实桌面进程里通常已由文件认证、目录探测等服务预热，但这一状态未在桌面宿主内单独测量。跨平台方面只在 macOS arm64 实测，Linux、Windows、WSL 与远程主机未复跑。OpenCode 夹具是合成的 v2 SQLite 数据库，未使用真实用户库，未覆盖超大分页、并发读写的取消竞争或进程崩溃恢复；取消验证的是调用方立即拒绝和无会话泄露，不是让同步 SQLite 查询中途停止。文件列表与短搜索有意未接入常驻通道，短查询相对旧 ripgrep 路径的回退未在固定测试树上重新单测；旧 5.2 脚本补测只覆盖真实仓库上的完整检索与列表场景。主机 `loadavg` 偏高导致个别样本明显离群（列表冷启动样本中出现 1555.617 毫秒，搜索预热样本中出现 147.006 毫秒），报告保留全部逐轮数据并以中位数为主、P95 仅作附带观察。
