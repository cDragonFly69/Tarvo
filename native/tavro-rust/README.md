# Tavro Rust

这是 Tavro 主仓库中的 Rust 工作区，源码位于 `native/tavro-rust/`。知识库、三类用量聚合、Claude 文件投影和 Pi 历史分支选择已接入 Electron，CLI 同时提供私有管道和只读 MCP；完整 Rust 桌面重构仍在进行。

后续执行顺序、验收标准与完成记录统一见 [RUST-03 重构清单](../../docs/milestones/RUST-03.md)。原平级目录已经合并，旧报告中的路径属于交付时的历史记录。

## 当前能力

下面区分已接入的 Rust 核心和仍由原宿主执行的功能。现有前端与调用协议继续复用，不能用核心测试代替整个应用验收。

| 模块              | 已实现                                                                                                | 尚未完成的迁移或验收                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `tavro-usage`     | Codex/Muse 原始记录、Codex 累计差分、OpenCode 只读 SQLite、Claude 原始解析、文件投影、跨文件/报表聚合 | Claude 纯累计量合并性能回退、其余 provider、归属、增量缓存 |
| `tavro-knowledge` | SQLite 保存、搜索、读取、来源、修订、旧库导入，Electron IPC 已接入                                    | 完整格式兼容、真实数据及多平台验收                         |
| `tavro-history`   | Pi 历史临时树索引、活动父链、压缩保留范围及有界分页                                                   | journal 持久化、其他历史域、搜索、恢复与多平台验收         |
| `tavro-rust`      | usage/serve/mcp/capabilities；五个只读知识/记忆工具                                                   | 窗口、浏览器、Code、PTY 和完整应用运行时                   |
| 桌面接入          | 跨进程适配器、运行时定位、知识进程退出绑定、构建和 macOS 打包记录                                     | 所有功能域与 Windows/Linux 实机验收                        |

## 构建与验证

以下命令从 Tavro 仓库根执行。使用 Node 24、pnpm 12.18.0、Rust 1.100 或兼容版本以及 GNU timeout；构建不依赖已删除的平级目录。

```sh
timeout 900 pnpm build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --no-run
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/usage/rollups/rust-usage-aggregation.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2
```

`build:rust-runtime` 将二进制放到 `native/tavro-rust/.build/<platform>-<arch>/`。Windows 使用 `tavro-rust.exe`，其他平台使用 `tavro-rust`；测试可以用 `TAVRO_RUST_RUNTIME_PATH` 显式选择待验二进制。

macOS Apple Silicon 上可执行下面的只读能力检查。其他主机需使用相应的平台目录。

```sh
native/tavro-rust/.build/darwin-arm64/tavro-rust capabilities
```

`desktopReplacementComplete` 继续为 `false`。当前应用接入说明见 [切入报告](../../docs/reports/2026-12-07-rust-backend-cutover.md)，打包证据见 [macOS 报告](../../docs/reports/2026-12-08-rust-refactor-mac-package-release.md)。报告中的构建验证不代表当前日常安装包已经被替换。

## 数据与协议边界

`usage --input <file>` 或 `usage --input -` 接收已确定会话和项目归属的 JSONL。原始 provider 日志不能直接传给此命令。调用入口为 [用量适配器](../../src/main/usage/rollups/rust-usage-aggregation.ts)，聚合输出继续遵循原 TypeScript 契约。

Codex/Muse 桌面扫描使用 `usage --input - --provider codex --raw-records` 或 `--provider muse --raw-records` 的内部批量协议。`@codex` / `@muse` 头携带解析上下文、行数及尾行标记，后接原始行；Rust 返回事件身份和下一上下文，宿主用 `@attribute` 行回写获准事件的项目归属。token 数据留在同一 Rust 进程中聚合。单行及每批输入最多 8 MiB，每批最多 2048 行；Codex 以 2 MiB、Muse 以 128 KiB 为合批目标，超过目标的单行仍受 8 MiB 硬限制约束。

Muse 支持保留帧中的字符串和对象子记录；原始行可展开成多条事件，返回独立的事件索引和原始行索引。内容重复的 occurrence 计数跨批保留在 Rust 中；宿主继续管理跨文件副本归属。保留帧展开及整个批次的事件数据按 16 MiB 估算上限约束，超限明确失败。该协议不能直接接收普通日志；旧的私有 `--codex-records` 参数已统一为 `--raw-records`，需随宿主一起重建运行时。

文件打开、去重所有权与缓存仍在宿主中。Codex 的快照验证和检查点仍使用原文件句柄，验证和聚合均成功才提交去重键；Muse 文件失败时清理本文件的暂存归属，运行时/协议错误向上抛出。兼容检查与性能口径见 [Codex 迁移报告](../../docs/reports/2026-12-08-codex-rust-parser.md)和 [Muse 迁移报告](../../docs/reports/2026-12-08-muse-rust-parser.md)。

OpenCode 使用 `usage --input - --provider opencode --projection retained --opencode-database <path>`。Rust 以只读连接和 `query_only` 打开现有数据库，schema、两代会话、累计量及消息查询均处于同一读事务；不创建数据库或迁移表结构。宿主发送 `@next` 请求身份批次，按会话认领后以 `@attribute` 回写归属；下一次 `@next` 丢弃未认领项并继续读取。终态 `done: true` 后宿主关闭 stdin，Rust 返回完整聚合。异常和提前断开不会返回部分成功。

OpenCode 每批最多 2048 个事件，以 128 KiB 估算大小为目标；原始行上限 8 MiB、单个解析事件上限 16 MiB。SQLite 内部查询/排序以及必须保留的结果和会话集合不包含在批次上限中。现代消息按会话覆盖旧代消息；会话累计量负责总量，消息负责小时明细，没有累计量的会话才从消息补入总量。数据库发现、跨文件所有权、主库文件指纹缓存仍由宿主管理，WAL 缓存失效属于 RUST-03 2.6。协议变更需同时重建宿主和 Rust 运行时。

`serve --database <absolute-path>` 通过 stdin/stdout 提供知识库 JSON-RPC，不监听网络端口。桌面使用 [知识适配器](../../src/main/tavro-tools/knowledge/rust-knowledge-runtime.ts)；写操作超时视为结果未知，不自动重试。

Claude 生产扫描使用 `claude-projection --fallback-session-id=<basename> --input-bytes=<N> --locale=<host-locale>`。stdin 先传已打开文件的 N 字节快照，再发送 `@prepare`；Rust 仅返回去重键和唯一时间戳/cwd/model，以及字节和行边界。宿主验证快照后以 `@project <JSON 字节数>` 和对应 JSON 回写所有权、归属、模型阈值及恢复种子，关闭 stdin 后取得最终投影。原始 turn 和 token 留在同一进程，保留事件通过紧凑数组传输，宿主解码回原 v3 持久结构。

Claude 的逐列最大值、原位置增量修正、TTL、长上下文份额、零缓存次数及遇见顺序由 Rust 维护；阈值来自唯一价格表。日期和 48 小时保留窗口由宿主以每次投影开始时的时间统一解释；ICU 使用宿主 locale 排序。文件检查点、完整性哈希及价格仍由 TS 执行。`claude-records` 保留为原始解析诊断/固定夹具入口，不再由生产扫描调用。

`claude-rollups --locale=<host-locale> --projection=sessions|daily` 处理已归属事件，事件输入继续使用 JSONL tuple；`--merge` 处理文件累计量，采用下述二进制私有协议。输入累计最多 256 MiB，JSON 单行和二进制文本各最多 8 MiB；宿主按块等待背压，输出最多 256 MiB。Rust 复用文件投影的聚合与排序，日桶和小时桶在同一进程完成。保留事件在宿主按输入顺序复制、统一过滤，不再往返；持久格式不变。错误、超限、计数越界和 token 溢出明确失败，没有 TS 聚合 fallback。

Claude `getSnapshot` 内部改为异步，对外仍复用原异步 service 契约。缓存有界保留结果，复用同窗口进行中的查询，源数组更新后丢弃旧查询的缓存写入；失败不缓存。价格及最终展示行仍由宿主生成。2026-12-09 完成 `TCM\x02` 与 Rust 索引直归并/排名排序优化，纯累计量、保留事件与报表范围聚合在中位数、p95 与 Node 父进程 RSS 上均优于旧实现；具体口径、历史回退和全部样本见 [性能收口报告](../../docs/reports/2026-12-09-claude-rollup-perf-closure.md)与[历史性能报告](../../docs/reports/2026-12-08-claude-rollup-performance.md)。

合并输入支持 `TCM\x01` 与 `TCM\x02`（宿主默认发送 `TCM\x02`）；记录种类 1 为 session、2 为 daily，0 为结束且随后必须 EOF。整数为 u32 LEB128；元数据文本 0 为 null、`0xffffffff` 后跟长度和 UTF-8 新文本，其余为从 1 开始的请求内引用。`TCM\x02` 中 sessionId 直接以长度前缀 UTF-8 传输（避免高基数字符串污染元数据表），session 掩码 bit 0 标记首尾时间戳相同，token 向量新增标记 2 传输五个非负 u32 LE 整数（浮点、负零或超 u32 范围仍回落标记 1 五个 LE f64，标记 0 复用前值），单位置且与会话累计一致时用 1 字节快路径标记。位置元数据 0 后定义四个文本，其余复用此前位置引用。计数超过小整数范围时用哨兵和 LE f64，必须是非负 JavaScript 安全整数。宿主提前发送头部，随后首块 16 KiB、常规块 256 KiB；大文本可独占块，空输入不启动进程。Rust 侧直接按文本索引归并、按唯一时间戳排名排序并直出 `TCO\x01`，消除重复字符串克隆与二次哈希。

两类 rollup 输出均以 `TCO\x01` 开始，u32 LE 长度后为 UTF-8 JSON 字符串表，再依次是 session、daily、hourly 的 u32 LE 行数与记录。文本列为 u32 表索引，`0xffffffff` 表示 null；计数和五类 token 为 LE f64，长上下文用 0/1 标记。字段顺序与 `claude_rollup_frames.rs` 一致；末尾必须只有一个换行。宿主验证表、引用、行长、计数、有限数值和结束位置后一次构造结果。输入/输出限额是协议字节界限，不是两进程总 RSS 上限；双方需一同重建，旧二进制不兼容时明确失败。

单行最多 8 MiB，唯一 turn 估算上限 256 MiB，恢复上下文和每次输出上限各 256 MiB。畸形 JSON/非 assistant 行沿用跳过语义，非法类型、非有限 token、聚合溢出、截断/冲突协议明确失败。并发读取的任一文件失败时回收其余已打开投影进程。超时、取消、背压和输出上限共用 `rust-usage-process.ts`，没有第二套进程管理。兼容、性能及验证限制见 [文件投影报告](../../docs/reports/2026-12-08-claude-rust-projection.md)。

`mcp` 提供只读知识与授权文本记忆读取，配置见 [接入说明](../../docs/knowledge-mcp.md)和[来源清单示例](examples/memory-sources.example.json)。不会自动读取私有会话数据库或修改真实 Agent 配置。

`pi-history` 接收私有定长协议：`@record <lineIndex> <fallbackIdBytes> <lineBytes>` 后依次传两个 UTF-8 字段；`@project` 建立活动分支并返回首批，`@next` 继续，全部消费后关闭 stdin 并核验 `piHistoryDone`。行号必须是 JavaScript 安全整数；记录上限 16 MiB、fallback 身份上限 64 KiB，头部最多 128 字节。宿主累计排队上限 32 MiB，按 64 KiB 写入并遵守背压；每页最多 256 行、原始文本目标 128 KiB，超目标的单记录独占一页。SQLite 缓存目标 4 MiB，完整树写入私有临时文件；这些不是进程总 RSS 上限。

Pi v1 的解析后索引、v2+ 的父链、重复/环路拒绝与缺失父节点语义沿用旧实现。正文原样存储并回交原解码器，包含转义 Unicode、孤立 UTF-16 和深嵌套正文；来源验证、身份和 journal 持久化继续属于宿主。超限、协议截断及子进程失败明确传播，取消等待进程关闭。运行时与宿主需要一起重建；兼容和性能限制见 [Pi 历史报告](../../docs/reports/2026-12-08-rust-pi-history.md)。

宿主分行器按原始输入字节计算恢复位置，非法 UTF-8 仍由既有解码器替换显示，不把替换字符的 UTF-8 长度计入原文件偏移。Pi fallback 身份、Codex 普通/压缩父历史前缀及截断边界的专项和性能限制见 [恢复位置修复](../../docs/reports/2026-12-08-rust-history-byte-integrity.md)。

## 性能与历史证据

保留事件及大量会话两个退步已经优化，七轮结果和完整 JSON 对照见 [用量优化报告](../../docs/reports/2026-12-07-usage-optimization.md)。知识重复搜索、读取和保存的证据见 [知识/MCP 报告](../../docs/reports/2026-12-07-knowledge-mcp-memory.md)。这些是核心进程测量，不代表完整应用的提速或内存下降比例。

原始迁移记录保留在 [RUST-01](../../docs/milestones/RUST-01.md)和 [RUST-02](../../docs/milestones/RUST-02.md)。旧独立项目的 `scripts/verify.py` 和对照脚本未随当前工作区保留；当前可运行的验证入口以上面的主仓库命令为准，不能照搬历史命令宣称已重新验证。

## 许可

保留 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)，来源登记见 [主仓库清单](../../docs/source-provenance.md)和[知识核心来源](crates/tavro-knowledge/SOURCE_PROVENANCE.md)。历史 NOTICE 的材料缺口仍需在完整分发验收时核实，不因核心构建成功而视为许可证审计完成。
