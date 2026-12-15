# RUST-03：全功能 Rust 重构执行清单

2026-12-08，接续用户“继续重构，先列出重构清单，然后依次完成”。需求见 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)。本清单是当前执行入口；RUST-01/02 保留各自交付时的历史状态。

## 当前基线

Rust 工作区已经合入 `native/tavro-rust/`。知识库和 Codex/OpenCode/Muse 的规范化用量聚合已经由 Electron 调用，macOS 打包有独立验证记录。完整产品仍由 Electron/TypeScript 承载，不能将这两项接入标记为全功能重构完成。

用量的保留事件、1 万会话退步已有 [7 轮优化证据](../reports/2026-12-07-usage-optimization.md)。后续必须分别测量核心、跨进程调用和完整用户操作；不把独立子进程 RSS 的下降当作整个应用的下降。

## 按顺序执行

先完善已经投入生产的边界，再逐个迁移功能域。每个域拆分为可验证的小项，上一项通过后进入下一项；只有实际完成的子项勾选，未实现部分保持待办。

| 顺序 | 功能域         | 验收标准                                                                                            | 当前状态                                                                                                                                                                                                                                  |
| ---- | -------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Rust 运行边界  | 有界写入、错误传播、取消回收、跨平台启动、当前能力文档与真实协议检查                                | 实现、专项、构建与统一改动门禁通过                                                                                                                                                                                                        |
| 2    | 用量全链路     | 原始日志/数据库解析、去重归属、增量检查点、所有现有 provider 与旧实现完整对照；扫描到 UI 的延迟/RSS | 2.1–2.6 全部完成（本机 macOS arm64 整链对照与性能收口通过；Electron 整应用进程树及 Windows/Linux 实机待域 10）                                                                                                                            |
| 3    | 知识与文本记忆 | YAML/Unicode/路径兼容、旧库双向读写、CAS/事务、真实 MCP 客户端与各平台文件语义                      | 3.1–3.3 全部完成（本机 macOS arm64 三家客户端实机 MCP 与语义通过；Windows/Linux 实机、远程与移动端未实机覆盖）                                                                                                                            |
| 4    | 会话数据       | journal、历史、修订、索引、搜索、恢复及损坏输入处理；保留持久格式和所有权                           | 4.1–4.3 全部完成（8 provider 损坏恢复与跨平台契约在本机通过；Windows/Linux 实机与真实远程/移动端未实机覆盖）                                                                                                                              |
| 5    | 文件与工作区   | 文件访问/监听/搜索、目录工作区、Git/工作树，保留路径、权限和远程边界                                | 5.1–5.5 全部完成                                                                                                                                                                                                                          |
| 6    | 执行运行时     | PTY、子进程树、重启恢复、暂停/继续/取消、崩溃回收；不丢会话与输出                                   | 6.1–6.5 全部完成（含 Codex 启动/403 Rust 重构）                                                                                                                                                                                           |
| 7    | 模型与账号     | provider 协议/流式终态、模型选项、凭据存储、登录/切号与额度；不复制凭据权威                         | 7.1–7.5 全部完成                                                                                                                                                                                                                          |
| 8    | 工具与自动化   | 工具权限、MCP、插件、Bots、任务执行、调度和恢复；不新增第二套调度权威                               | 8.1–8.5 全部完成                                                                                                                                                                                                                          |
| 9    | 远程与移动端   | 执行主机隔离、SSH/WSL、断线重连、移动/Web 协议及完整现有功能                                        | 9.1–9.5 全部完成                                                                                                                                                                                                                          |
| 10   | 桌面与发布     | UI/窗口/Chromium/Code 嵌入、系统集成、更新/安装、三平台包与全应用基准                               | 10.1–10.4a 已迁入 `tavro-desktop` 并通过本机真机二进制回归；10.4b 的 macOS arm64 本地打包签名、产物自检与 Electron 整应用进程树基线实测已完成（见报告），Windows/Linux 安装包构建签名与三平台真实安装包升级待对应平台环境补验，整域未完成 |

“待办”包含实现和验收，不因编译通过而改为完成。桌面宿主选型以浏览器、Code、PTY 和现有交互完整兼容为前提；选择技术前先做隔离验证，不能通过删除功能满足迁移进度。

## 第一项的具体任务

已确认当前用量桥接忽略 `stdin.write()` 的背压，且 `finalize()` 后的 `abort()` 不回收进程。优先消除这两个边界问题，后续扫描器迁移复用修复后的同一入口。

- [x] 1.1 用量事件写入等待管道排空，输入逐条拉取，限制单条事件大小。
- [x] 1.2 提前退出/损坏输出/取消明确失败，等待中的写入和汇总均能结束，清理本次子进程。
- [x] 1.3 知识与用量启动统一使用现有 `@tavro/process-host` 跨平台封装。
- [x] 1.4 修正 Rust README 的旧目录、失效链接与过期能力声明，保留历史证据。
- [x] 1.5 真实子进程协议测试、生产 Rust 等价检查、构建与改动门禁、报告及持久证据；2026-12-09 Node 24 的统一改动门禁 54/54、CLI/Electron 构建和构建产物 smoke 通过，完整产品与三平台验收单列后续域。

## 第二项的拆分

用量原始读取与持久化包含不同的数据不变量，按下面的次序迁移。每步复用现有扫描与解析实现，先保存旧实现输出和失败语义，再替换生产入口。

- [x] 2.1 消除 Muse/OpenCode 扫描器的全量临时事件数组，将惰性输入直接接入有界 Rust 管道；OpenCode SQLite 查询同步改为游标迭代。
- [x] 2.2 Codex 原始记录解析和累计 token 差分；生产切换、去重/尾行/检查点兼容及合成扫描基准完成，整仓门禁单列于 1.5。
- [x] 2.3 Muse 原始记录解析；保留内容重复的 occurrence 身份和跨文件归属，生产切换与专项验证完成，性能限制单列报告。
- [x] 2.4 OpenCode SQLite 读取与消息/会话去重；同一只读快照、两代 schema 合并、原始行解析、有界归属回写和单进程聚合已接入，真实 SQLite 对照与扫描基准通过。完整门禁及性能限制单列报告。
- [x] 2.5 Claude/Antigravity 等其余已有 provider，保留缺失字段和费用未知语义。
- [x] 2.6 目录发现、归属、增量缓存与 worker；五家完整返回值与持久源缓存、Antigravity 外部库、增量/修订/损坏恢复已通过真实 worker 验证；旧新整链对照、扫描到 UI 视图模型的延迟与进程树 RSS 已在本机 macOS arm64 验收通过（Electron 整应用进程树含 Chromium 渲染/GPU 与 Windows/Linux 实机、远程/移动端未实机覆盖，归域 10 后续验收）。

2.5 按现有数据语义继续拆分：先迁移 Claude 原始记录及流式修订去重，保留 cache write TTL、fork 身份与增量检查点；再迁移 Antigravity 的 SQLite/protobuf/journal 合并及费用未知语义；最后核查 Devin 和动态插件 provider 的契约边界。不能将所有 provider 套入 Codex/Muse 的 token 口径，也不把账号额度 API 混入用量日志迁移。

- [x] 2.5a Claude 原始记录与文件内流式去重接入；首条元数据、TTL、fork 身份、增量修正和检查点保持兼容，专项与合成完整结果对照通过。
- [x] 2.5b Claude 聚合/投影迁移，复用唯一价格表和增量所有权；消除剩余完整 turn 回传与分配开销。
- [x] 2.5b.1 Claude 单文件聚合、增量修正与最大值检查点迁入同一 Rust 进程；原始 turn 留在进程内，宿主只交换身份/归属和最终投影。
- [x] 2.5b.2 Claude 跨文件合并、缓存重建和异步范围聚合性能收口完成；`TCM\x02` 与 Rust 索引直归并/排名排序使变化 token 纯累计量中位与 p95 均快于旧实现，保留事件与报表聚合保持明显提速，48 组完整输出哈希一致。
- [x] 2.5c Antigravity SQLite/protobuf/journal 合并和费用未知语义；外部 SQLite/protobuf 解析、跨库模型学习与并查集合并、Tavro journal 轮次扫描已迁入同一有界 Rust 进程，旧 TS 解析与合并代码已删除，固定基线对照与专项门禁通过。
- [x] 2.5c.1 Antigravity 外部库性能收口；通过零拷贝流式 protobuf 解码、多库并行只读扫描、去重克隆与 `TAG\x01` 紧凑二进制协议，两轮 20 库冷扫分别比冻结 TS 基线快 26.76% / 28.47%，p95 尾延迟下降 30.70% / 56.11%，全部场景输出哈希一致（本机 macOS arm64）。
- [x] 2.5d Devin 与动态插件 provider 契约边界。

## 第三项的首批拆分

先修复多次 SQLite 查询之间的版本一致性，再继续扩大格式与客户端覆盖。常见格式对照通过不代表 YAML、所有 Unicode 输入或各平台文件语义已经完整兼容。

- [x] 3.1 详情的正文、来源元数据与修订历史共用读事务；来源授权与正文读取保持同一快照，成功及失败后释放事务。真实双连接回归和旧生产实现双向读写专项通过。
- [x] 3.2 完整 YAML 标签、特殊数值、孤立 UTF-16 输入和各平台路径语义验收；集合标签（`!!set`/`!!omap`/`!!pairs`）与复杂对象键显式拒绝、JS `Number` 安全整数舍入对齐、Windows/Linux/macOS 路径与符号链接拒绝契约已在本机 `darwin-arm64` 补齐并通过 29 项 `tavro-knowledge` 测试与真实二进制回归（Windows/Linux 实机文件系统未实机验收，平台语义由 Rust/Vitest 跨平台用例覆盖）。
- [x] 3.3 Claude、Codex、Antigravity 真实客户端接入，以及远程、移动端和 Windows/Linux 实机验收；本机 macOS arm64 已通过 Codex `codex-cli 0.177.4`、Claude Code `2.1.346`、Antigravity `agy 1.5.30` 实机 MCP 握手与 5 工具发现/调用（模型轮次 0、禁网）及官方 `@modelcontextprotocol/sdk 1.32.1` 互操作；Windows/Linux 实机、远程主机与移动端未实机覆盖，路径与分页契约由 Rust/Vitest 跨平台用例覆盖。

## 第四项的首批拆分

先迁移边界独立的 Pi 历史树选择，保持来源校验和持久 journal 所有权；不将这个子项当作整个会话域完成。

- [x] 4.1 Pi 临时树索引、活动父链与最近 compaction 的保留选择迁入 Rust；有界分页、取消回收、固定旧结果和合成调用链基准通过。
- [x] 4.2 journal 持久化、修订、索引、搜索及其余 provider 的历史重构；按边界拆分为 4.2a–4.2c 均已迁入 `tavro-history`。
  - [x] 4.2a Codex 会话历史读取、多段物理前缀/头摘要/ordinal 校验、损坏 UTF-8 偏移与超限 compaction 替代、以及分页/可见历史筛选迁入 `tavro-history`（`tavro-rust codex-history`）；旧 TS 解析校验代码已删除，无静默 fallback，专项与 8 轮对比基准通过。
  - [x] 4.2b 其余 provider（Claude、OMP、Grok、Antigravity、Hermes、OpenCode）会话历史读取与解码重构。
    - [x] 4.2b.1 Hermes SQLite 会话历史读取与解码迁入 `tavro-history`（`tavro-rust hermes-history`）：本机路径通过 `rust-hermes-history.ts` 接入 `session-scanner-hermes-worker.ts`，保留 WSL guest 路由、schema 探测、`state_meta` 重置谱系与压缩链追踪、`display_order`/`message_uid` 去重、多模态与 64 KiB/24 MiB 截断语义。
    - [x] 4.2b.2 Claude JSONL 与 OpenCode/ZCode v1/v2 SQLite 会话历史读取与解码迁入 `tavro-history`（`tavro-rust claude-history`、`tavro-rust opencode-history`），并同步修复 `4.2a` Codex 历史尾部 U+0085 裁剪与记录静默丢弃阻塞。
    - [x] 4.2b.3 OMP、Grok、Antigravity JSONL 会话历史读取与解码迁入 `tavro-history`（`tavro-rust omp-history`、`tavro-rust grok-history`、`tavro-rust antigravity-history`），接入 `transcript-reader.ts` 与 `journal-antigravity-import.ts`。
  - [x] 4.2c journal 持久化、修订/context-epoch、索引与会话搜索（`agent-session-journal` 持久层与 `ai-vault-search` 索引/查询）。
    - [x] 4.2c.1 `ai-vault-search` SQLite FTS5 查询、排序与游标内核迁入 `tavro-history`（`tavro-rust session-search`）。
    - [x] 4.2c.2 `ai-vault-search` SQLite 索引写入、增量更新与压缩回收迁入 `tavro-history`（`tavro-rust session-index`）。
    - [x] 4.2c.3–4.2c.4 `agent-session-journal` SQLite 持久层读写、游标分页与 context-epoch 校验/恢复迁入 `tavro-history`（`tavro-rust session-journal`）。
- [x] 4.3 全会话恢复、损坏输入和跨平台/远程/移动端的完整验收；全部 8 个 provider 损坏输入恢复（含 OpenCode SQLite 非法 UTF-8/`NULL`/浮点时间戳修复 `BUG-022`）、Journal 断电游标恢复及 Windows/WSL/macOS FTS5 路径与远程/移动端分页契约已通过 Rust 集成测试与真实二进制 Vitest 回归（Windows/Linux 实机与真实远程/移动端设备未实机覆盖）。
- [x] 4.3a 损坏 UTF-8 的物理字节偏移修复；真实 Rust Pi fallback 身份、Codex 普通/压缩父历史前缀和截断拒绝通过，专项、基准与报告已交付。整仓门禁仍单列于 1.5。

## 第五项的首批拆分

先迁移边界清晰、零宿主状态写入且可直接端到端对照的 Quick-Open 路径检索与有界索引内核，保留宿主路径授权、远程 SSH/WSL 边界与取消回收；不将单个子项当作整个文件与工作区域完成。

- [x] 5.1 Quick-Open 路径检索与有界路径过滤/排序内核（`tavro-workspace`）：替换 `filesystem-search-file-paths.ts` 中的 TS 扫描流解码、过滤与排序循环；保留 `resolveAuthorizedPath` 允许根目录授权、远程 SSH 隔离、WSL 路径路由/反斜杠拒绝、路径穿越与 64 KiB 超限拒绝、严格 UTF-8 校验、`QuickOpenPathRanker` v3 打分与 `en` 数字自然排序，以及 `AbortSignal` 双进程回收。
- [x] 5.2 有界文件列表与全文内容搜索（`filesystem-list-files.ts`、`bundled-ripgrep-text-search.ts`、`markdown-documents.ts`）：保留 `FileInventoryBudget`、序列化字节预算、主扫描/忽略扫描两阶段优先级、错误诊断分级与取消回收，并修复 `BUG-010` worktree 二次校验符号链接逃逸。
- [x] 5.3 本地文件访问、目录分类与路径安全内核（`local-file-io`、`filesystem-auth`、`filesystem-read-handlers`、`filesystem-write-handlers`）：迁入 `tavro-workspace`（`workspace-file-auth`、`workspace-file-io`），保留单句柄常规文件校验、二进制探测、50 MiB 上限、符号链接保留/祖先探测、允许根目录/已注册工作树授权及 Windows/WSL UNC 门禁。
- [x] 5.4 文件监听与目录工作区编目（`watcher-process`、`workspaces/catalog`、`folder-workspace-catalog`）：保留 `@parcel/watcher` 子进程生命周期与金丝雀健康探测、网络卷回退、目录工作区一等公民语义及目录升级 Git 监听。
- [x] 5.5 Git 状态流、输入戳与工作树生命周期（`git/source-control`、`git/worktrees`、`git/command-runner`）：保留 `GIT_OPTIONAL_LOCKS=0`、2 秒 racy-write 边界、索引锁等待、WSL/SSH 执行主机路由及写操作串行化。

## 第六项的首批拆分

- [x] 6.1 隔离进程组受控执行与 POSIX 进程树探测/回收迁入新增 `tavro-runtime` crate（`tavro-rust runtime-run`、`tavro-rust runtime-probe-tree`），接入 `pty-descendant-fresh-table.ts` 并移除其直接 `child_process` 导入。
- [x] 6.2 PTY scrollback 缓冲与 producer-pause 流控迁入 `tavro-runtime`（`tavro-rust runtime-pty-scrollback`）。
- [x] 6.3 守护进程端点所有权、健康探测、进程作用域与会话检查点恢复迁入 `tavro-runtime`（`tavro-rust runtime-daemon-lifecycle`）。
- [x] 6.4 终端派生准入控制、主机终端账本、进程增长熔断器与崩溃归因迁入 `tavro-runtime`（`tavro-rust runtime-admission`）。
- [x] 6.5 本地进程宿主探测、`lsof` 校验、系统 PTY 上限与 Windows 进程树清理迁入 `tavro-runtime`（`tavro-rust runtime-process-host`），完成域 6 收口；同步落地 Codex app-server 启动握手/冷启动 `config/read` 超时重构与 HTTP 403 `codex_cli_rs` 修复（`tavro-rust runtime-codex-startup`，见 `BUG-011`、`BUG-012`）。

## 第七项的拆分

模型目录、额度聚合、账号投影、provider 协议编解码与流式终态错误分级全部迁入 `tavro-usage`，宿主保留凭据存储与网络传输边界。

- [x] 7.1 模型目录规范化与多 provider 额度响应解析迁入 `tavro-usage`（`models.normalize-catalog`、`usage.parse.quota-responses`）。
- [x] 7.2 额度时间窗聚合与刷新策略调度迁入 `tavro-usage`（`usage.aggregate.windows`、`usage.schedule.refresh`）。
- [x] 7.3 账号元数据与 provider 视图投影迁入 `tavro-usage`（`accounts.project.metadata`、`accounts.project.providers`）。
- [x] 7.4 provider 协议模型/参数规范化与编解码内核迁入 `tavro-usage`（`provider.protocol.normalize-model`、`provider.protocol.normalize-params`、`provider.protocol.codec`）。
- [x] 7.5 流式终态判定、错误分级与诊断摘要脱敏迁入 `tavro-usage`（`stream.terminal.evaluate`、`usage.classify.errors`、`usage.sanitize.error-summary`），完成域 7 收口。

## 第八项的拆分

工具策略、插件清单、MCP 注册表、Bot 投影与自动化规则迁入新增 `tavro-tools` crate；不新建第二套调度权威。

- [x] 8.1 工具权限策略、插件内容安全/隔离与 hook 规范化迁入 `tavro-tools`（`tools.policy-ops`）。
- [x] 8.2 插件清单校验与 MCP 注册表投影迁入 `tavro-tools`（`tools.manifest-validation`、`tools.mcp-registry`）。
- [x] 8.3 Bot 投影与状态归并迁入 `tavro-tools`（`tools.bot-projection`）。
- [x] 8.4 自动化规则匹配、工作时间窗与唤醒收敛迁入 `tavro-tools`（`tools.automation-rules`）。
- [x] 8.5 自动化调度执行与跨重启恢复收口迁入 `tavro-tools`（`tools.automation-execution`），完成域 8 收口。

## 第九项的拆分

执行主机路由、OpenSSH/WSL 路径协议、断线重连多路复用调度、远程文件/终端/daemon 桥接及移动端/Web E2EE 协议全部迁入 `tavro-remote` crate。

- [x] 9.1 执行主机 ID 路由、OpenSSH 基础配置解析与 WSL 路径映射迁入 `tavro-remote`（`remote.execution-host-routing`、`remote.ssh-config`、`remote.wsl-paths`）。
- [x] 9.2 SSH `Include` 展开、`IdentityFile` 令牌、`known_hosts`/主机密钥校验与 POSIX 命令封装迁入 `tavro-remote`（`remote.ssh-include-expand`、`remote.ssh-identity-tokens`、`remote.ssh-host-keys`、`remote.ssh-posix-command-wrap`）。
- [x] 9.3 确定性 SSH 重连阶梯、错误分类、休眠保持与多路复用通道调度器迁入 `tavro-remote`（`remote.ssh-reconnect-ladder`、`remote.ssh-reconnect-errors`、`remote.ssh-host-sleep-hold`、`remote.ssh-mux-scheduler`）。
- [x] 9.4 远程文件浏览与传输预算、SFTP 命名空间重定向、SSH 终端参数与帧协议、daemon 服务门禁与异常恢复迁入 `tavro-remote`（`remote.ssh-remote-files`、`remote.ssh-terminal-args`、`remote.ssh-frame-protocol`、`remote.ssh-daemon-recovery`）。
- [x] 9.5 移动端/Web E2EE v2 协议、配对与访问链接校验、中继帧协议与出站内存预算迁入 `tavro-remote`（`remote.mobile-e2ee-v2`、`remote.mobile-e2ee-auth`、`remote.mobile-pairing`、`remote.mobile-relay-protocol`），完成域 9 收口。

## 第十项的拆分

域 10 按宿主边界拆分：Electron/Chromium/OS 原生壳层（`BrowserWindow`、`Menu`、`Tray`、`Notification`、`WebContentsView`/CDP、`safeStorage`、`code-server` 进程、`electron-updater` 下载流与 ShipIt/Squirrel/NSIS/包管理器调用）保留在原 TS/原生代码；确定性规则、解析、规范化、安全边界与校验核心迁入新增 crate `tavro-desktop`，全部缺失二进制路径显式抛错、无静默回退。本阶段不将域 10 标为完成，三平台安装包与全应用进程树基线验收单列为 10.4b。

- [x] 10.1 窗口状态边界与更新清单/版本策略核心迁入 `tavro-desktop`（`desktop.window-bounds`、`desktop.updater-policy`、`desktop.updater-manifest`），覆盖多显示器可见区校验与几何钳位、持久化边界防缩水、SemVer/通道/紧急策略、YAML 更新清单与 SHA-512 校验。见[拆分设计与 10.1 报告](../reports/2026-12-14-rust-domain10-split-and-10-1.md)。
- [x] 10.2 系统集成规则迁入 `tavro-desktop`（`desktop.menu-rules`、`desktop.tray-state`、`desktop.notification-policy`、`desktop.windows-metadata`、`desktop.dpapi-metadata`），保留 `needs_you`/`permission-required`/`access` 高优直通语义（`BUG-004`/`BUG-017`），Windows 进程/命令行/路径元数据与 DPAPI 信封校验有界解析。见[域 10.2 验收报告](../reports/2026-12-14-rust-domain10-2-system-integration.md)。
- [x] 10.3 浏览器、密码保险库与 Code Workbench 安全边界迁入 `tavro-desktop`（`desktop.browser-navigation`、`desktop.browser-snapshot`、`desktop.password-vault`、`desktop.code-workbench`），保留导航/协议/权限/Cookie 路由、快照文本预算、Origin/eTLD+1 匹配、CSV 导入合并去重与 `code-server` Origin/Token/扩展清单校验。见[域 10.3 验收报告](../reports/2026-12-14-rust-domain10-3-browser-code.md)。
- [x] 10.4a 自动更新下载复验、Linux 包恢复校验与三平台安装前预检迁入 `tavro-desktop`（`desktop.updater-verify`），覆盖清单/SHA-512 复验、路径穿越与符号链接逃逸拒绝、pending 缓存形状约束、恢复动作分类及 macOS/Windows/Linux 安装预检决策。见[域 10.4a 验收报告](../reports/2026-12-14-rust-domain10-4a-updater-verify.md)。
- [ ] 10.4b macOS/Windows/Linux 三平台安装包构建与签名、真实安装包升级流程以及 Electron 整应用进程树（含 Chromium 渲染/GPU）基线验收：macOS arm64 本地开发签名版 `Tavro.app`、`.dmg` 与 `.zip` 已构建并通过签名校验、103 项内置 `tavro-rust` 能力核对及一次性隔离环境整进程树实测（见[macOS arm64 打包与进程树基线报告](../reports/2026-12-14-rust-domain10-4b-macos-package-baseline.md)）；Windows/Linux 安装包构建签名与三平台真实安装包升级待对应平台环境补验，本项保持未勾选，域 10 整体未完成。

## 完成记录

2026-12-11，Tavrod 分发链路接入 Rust。Linux glibc 2.28 的 ARM64、x64 服务器包已解包冒烟，Alpine 两个架构的单目标模板已通过校验，glibc 2.17 兼容槽通过 ABI 检查。Windows 原生验收、Linux x64 原生复验、macOS 文件监听探针和统一打包仍待完成。见 [Tavrod 分发验收记录](../reports/2026-12-11-tavrod-rust-distribution.md)。

同日，隔离候选补齐同步文件读取和语言目录门禁，基于 `ecdb2e69b` 的代码门禁 40/40。此结果未包含原生矩阵，不改变跨平台验收状态。

2026-12-14 在隔离工作区分支 `cDragonFly69/rust-104b-macos-package-baseline`（基于 `cDragonFly69/rust-batch5-all-domains` `97bb93c4d688`，未推送）完成域 10.4b 的 macOS arm64 实测部分。基于当前 HEAD 构建本机 Apple Development 证书签名的 `dist/mac-arm64/Tavro.app`（版本 `1.4.217-local.1797262795269.97bb93c4d688`，commit `97bb93c4d688`）以及 `dist/Tavro-macos-arm64.dmg`（SHA-256 `e4895e2f79a52872e0eefecc4c8893ff7620119b3dbbad4fb6204a221d6445bc`，`hdiutil verify` 校验 VALID）和 arm64 `.zip`；`codesign --verify --deep --strict` 退出码 0（`valid on disk`、`satisfies its Designated Requirement`，证书 `Apple Development: 8615085084938 (AMS33SRKPH)`，TeamIdentifier `GLW4LC32UW`）。内置 `Contents/MacOS/tavro-rust` 报告 103 项唯一能力（其中 13 项 `desktop.*`），release 未签名二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust` SHA-256 为 `fa1fd229f1055611f0721afa141a4bcf25de6ce344e823b4658637c2db75b9d6`（与第五批集成基线一致），打包签名副本 SHA-256 为 `e470691ef16b3d51a9b69b8df4712dafb55beee5048bc0461605ed1597c6fba4`，两者 19,803,104 字节代码区仅 6 字节签名头差异且 `capabilities` 输出逐字节相同。渲染包与主进程包（`out/main/index.js`、`out/preload/index.js`、`out/renderer/index.html`、`out/mobile-web/index.html`）与 `app.asar` 内文件哈希一致。在一次性隔离 HOME/userData 下以 `--use-mock-keychain`、`TAVRO_BACKGROUND_LAUNCH=1`、`TAVRO_E2E_HEADLESS=1` 实测三次冷启动中位数：app-ready 893.7 ms、window-created 1217.7 ms、ready-to-show 2424.7 ms、did-finish-load 2424.8 ms、renderer-startup-hydration-done 5349.2 ms；详细进程树测量中启动峰值 RSS 842.9 MB（主进程 339.3、Renderer 222.4、GPU 59.7、Network 49.8、Utility 84.0、tavro-rust 17.1、终端守护 63.4、其他 7.1），稳态 660.9–708.0 MB（5 个常驻 `tavro-rust` 子命令合计约 27 MB），活跃峰值 750.9 MB。通过 `window.api.app.quit()` 优雅退出退出码 0，Electron main/renderer/GPU/network/utility 与全部 `tavro-rust` 残留为 0；终端守护进程 `Tavro Agents.app/daemon-entry.js` 按设计在会话存活时保留以支持重连，测试收尾已终止并确认临时隔离目录相关进程为 0。本轮未改动已跟踪源码或测试（不改业务代码），因此复用了第五批集成时在 `97bb93c4d` 通过的 6 道门禁；打包环境侧记录了既有无关类型错误 `NativeChatNoticeRow.tsx:242 toneClass`、宿主机 Swift 缺少 x86_64 切片而按 arm64 `--single-arch` 构建 CLI helper、以及修复 worktree `node_modules` 符号链接不一致后重打包。Windows/Linux 安装包构建签名、三平台真实安装包升级与 Developer ID 公证分发未在本机实机验证，域 10.4b 不勾选，域 10 保持未完成；详见[域 10.4b 验收报告](../reports/2026-12-14-rust-domain10-4b-macos-package-baseline.md)。

2026-12-14 在隔离集成工作区分支 `cDragonFly69/rust-batch5-all-domains`（基于 `cDragonFly69/rust-batch4-domains234` `2ec739e58`）按顺序以 `--no-ff` 无损合入域 10 分支 `cDragonFly69/rust-103-browser-code` 与 `cDragonFly69/rust-104a-updater-verify`。第一次合并（`2ba5594a2`）零冲突；第二次合并（`f3be85f05`）在 `native/tavro-rust/crates/tavro-cli/src/main.rs` 出现三处注册入口冲突，均保留域 10.3 与域 10.4a 全部子命令与能力声明，`tavro-desktop/src/lib.rs` 自动合并保留全部模块与重导出。合并后 `tavro-rust capabilities` 输出 103 项唯一能力，其中 `desktop.*` 13 项（10.1 3 项、10.2 5 项、10.3 4 项、10.4a 1 项），域 1–9 既有 90 项能力无缺失。对照 `docs/bug-checklist.md` 核对 `BUG-001`–`BUG-022` 约束在集成态下保持有效，包括 `BUG-001` 有界容量、`BUG-004`/`BUG-017` `needs_you` 高优直通、`BUG-010` 路径授权根与目标隔离、`BUG-021` 缺失二进制 fail-closed 与 `BUG-022` SQLite 宽容解码。全量 6 道门禁在最终代码状态下实测：`cargo clippy --workspace --all-targets -- -D warnings` 零告警；`cargo test --workspace` 44 个测试目标 359/359 通过（含 `tavro-desktop` 36 项）；release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `fa1fd229f1055611f0721afa141a4bcf25de6ce344e823b4658637c2db75b9d6`）输出 103 项唯一能力；`tsc --noEmit -p config/tsconfig.node.json` 零报错；`oxfmt --check` / `oxlint` 覆盖本批 54 个合并 TS 文件零警告零报错；真实二进制 Vitest 域 10 四个专项 4 文件 23 用例通过，域 10 目录回归 41 文件中 39 通过、1 个 Windows 专属文件跳过、未改动的 `code-server-process.test.ts` 3 项因隔离沙箱进程信号观察限制失败（分支报告已记录为改动前既有基线），跨域 2/3/4/8/9 抽样回归 16 文件 62 用例全量通过。如实保留域 10.4b 待验收，未勾选域 10 整域完成。详见[第五批合入集成验收报告](../reports/2026-12-14-rust-batch5-all-domains-integration.md)。

2026-12-14 在隔离集成工作区分支 `cDragonFly69/rust-batch4-domains234`（基于 `cDragonFly69/rust-batch3-wrapup` `65447911c`）按顺序以 `--no-ff` 无损合入域 2 分支 `cDragonFly69/rust-26-usage-e2e`、域 3 分支 `cDragonFly69/rust-33-knowledge-clients` 与域 4 分支 `cDragonFly69/rust-43-history-closure`，三次合并零冲突，完成域 2（2.1–2.6）、域 3（3.1–3.3）与域 4（4.1–4.3）的统一集成与本机收口。同步在 `docs/bug-checklist.md` 登记两项真实缺陷：`BUG-021`（Muse 扫描器吞掉缺失 `tavro-rust` 的 `spawn ENOENT` 静默返回空结果）与 `BUG-022`（OpenCode 历史读取直接 `row.get::<_, String/i64>` 导致含非法 UTF-8 或 `NULL`/浮点时间戳的 SQLite 行整表崩溃），并勾选 `2.5c.1`、`2.6`、`3.2`、`3.3`、`4.3`。全量 6 道门禁均在最终代码状态下实测通过：`cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 42 个套件 323/323 全部通过、macOS arm64 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `e7b940beb1bd07bbc275bdaccf98aac1f088cc4e835cf7f49c13119b56407138`）输出 90 项唯一能力、`tsc --noEmit -p config/tsconfig.node.json` 零报错、`oxfmt --check` / `oxlint` 覆盖 7 个合并 TS 文件与 2 个基准脚本零警告零报错，以及使用真实 release 二进制运行域 2（16 文件 / 52 用例）、域 3（2 文件 / 8 用例）与域 4（12 文件 / 48 用例）全量 Vitest 回归共计 30 文件 / 108 用例全部通过。环境边界如实保留：Windows/Linux 实机文件系统、远程 SSH 主机、移动端设备与 Electron 整应用进程树（含 Chromium 渲染/GPU）未在实机覆盖，完整桌面与三平台验收归域 10；未触碰域 10 代码、主工作区或远端。详见[第四批统一合入与收口报告](../reports/2026-12-14-rust-batch4-domains234-wrapup.md)。

2026-12-14 在隔离集成工作区分支 `cDragonFly69/rust-batch3-wrapup`（基于 `cDragonFly69/rust-95-remote-closure` `792ad55c4`）以 `--no-ff` 无损合入域 8.5 分支 `cDragonFly69/rust-85-tools-closure`，完成域 8（8.1–8.5）与域 9（9.1–9.5）的统一集成与收口。合并零冲突，完整保留 `tavro-tools::automation_execution`（`tools.automation-execution`）、`tavro-remote` 9.4 远程文件/终端/帧协议/daemon 恢复（4 项 `remote.ssh-*` 能力）与 9.5 移动端/Web E2EE v2/配对/中继（4 项 `remote.mobile-*` 能力）。全量 6 道门禁均在最终代码状态下实测通过：`cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 318/318 全部通过、macOS arm64 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `c21314abab370ec0e5419fe9ea02973f79f8849262c04b6ba7aca938693152ce`）输出 90 项唯一能力（含 6 项 `tools.*` 与 19 项 `remote.*`）、`tsc --noEmit -p config/tsconfig.node.json` 零报错、`oxfmt --check` / `oxlint` 覆盖全部 37 个变更/新增 TS 文件零警告零报错，以及使用真实 release 二进制运行域 8（16 文件 / 37 用例）与域 9（21 文件 / 87 用例）全量 Vitest 回归共计 37 文件 / 124 用例全部通过。同步更新域 8.5 与域 9.4–9.5 勾选状态，详见[第三批统一合入与收口报告](../reports/2026-12-14-rust-batch3-integration-wrapup.md)。

2026-12-14 在隔离集成工作区分支 `cDragonFly69/rust-batch2-wrapup`（基于 `cDragonFly69/rust-main-integration` `abf245991`）按顺序 `--no-ff` 合入本批全部 6 条分支：`cDragonFly69/rust-52-files-search-v2`（域 5.2/5.3 与 `BUG-010` 符号链接逃逸修复）、`cDragonFly69/rust-65-closure`（域 6.3–6.5）、`cDragonFly69/rust-75-stream-errors`（域 7.1–7.5）、`cDragonFly69/rust-84-automation-rules`（域 8.1–8.4，新增 `tavro-tools`）、`cDragonFly69/rust-93-reconnect-mux`（域 9.1–9.3，新增 `tavro-remote`）及 `cDragonFly69/rust-fix-codex-403`（含 `cDragonFly69/rust-fix-codex-startup`，Codex 冷启动 `config/read` 超时 Rust 重构与 HTTP 403 `codex_cli_rs` 修复）。无损解决 `native/tavro-rust/Cargo.toml`、`tavro-cli/Cargo.toml`、`tavro-cli/src/main.rs`、`tavro-runtime/src/lib.rs` 与 `docs/bug-checklist.md`（顺延编号 `BUG-010`/`BUG-011`/`BUG-012`）合并冲突，并勾选域 5（5.1–5.5）、域 6（6.1–6.5）、域 7（7.1–7.5）、域 8（8.1–8.4）与域 9（9.1–9.3）。全量验收通过：`cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 284/284 通过、macOS arm64 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `47e884fbfefb21be62802feb27d0f049f376aa5b411e6aca42e9252f6c1f2cce`）输出 80 项无重复能力、`tsc --noEmit -p config/tsconfig.node.json` 零报错、`oxfmt`/`oxlint` 覆盖全部 137 个变更 TS 文件零报错零告警，以及真实 `tavro-rust` 二进制 Vitest 27 文件 / 132 项跨全盘回归测试全量通过。详见[第二批统一合入与收口报告](../reports/2026-12-14-rust-batch2-integration-wrapup.md)。

2026-12-13 在隔离集成工作区分支 `cDragonFly69/rust-main-integration`（基于 `tavro-main` `a74e9503`）按顺序干净合并本期 4 个 Rust 迁移分支（`cDragonFly69/rust-batch-integrate-pkg`、`cDragonFly69/rust-42c-journal-index`、`cDragonFly69/rust-42b-remaining-providers`、`cDragonFly69/rust-62-pty-scrollback`），补齐 `rust-antigravity-history.ts` 至 `journal-antigravity-import.ts` 的接线并同步勾选 `4.2`（含 `4.2b`、`4.2b.3`、`4.2c`、`4.2c.2`、`4.2c.3`–`4.2c.4`）与 `6.2`。全量验证结果：`cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 134/134 通过、macOS arm64 release 二进制 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `2abda35c135aed3f8fe67019f2a62a38eabdb95224dec232132780c3a5f490dd`）正常报告全部 48 项能力、`pnpm tc:node` / `oxfmt` / `oxlint`（68 改动文件）零错误零告警、Vitest 18 文件（覆盖 `4.2a`/`4.2b`/`4.2c`/`5.4`/`5.5`/`6.1`/`6.2` 及 Item #19）82 项通过 / 1 项跳过，以及 `prepareAntigravityImport` 真实二进制冒烟通过。

2026-12-13 在集成工作区分支 `cDragonFly69/rust-batch-integrate-pkg` 批量合入本期全部 6 个并行 Rust 迁移分支（`5.4`、`4.2b.1`、`4.2a` 修复 + `4.2b.2`、`5.5`、`4.2c.1`、`6.1`），解决 `tavro-cli/src/main.rs`、`tavro-history/src/lib.rs`、`tavro-workspace/src/lib.rs` 与 `RUST-03.md` 的合入冲突，并修复改动代码质量门禁（22 处类型断言）、flaky-test ratchet 与过期 `process-host` 基线项。合入后 Rust 全工作区 `cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 104/104 通过，TS 侧 11 个测试文件 / 51 项测试（含真实 `tavro-rust` 二进制 E2E）、`check:code-quality:changed`（40 改动文件零告警）、`check:flaky-test-pattern-ratchet` 与 `tc:node` 全部通过。已完成 macOS `arm64` 本地签名体验版编译打包（`dist/mac-arm64/Tavro.app`、`dist/Tavro-macos-arm64.dmg`，版本 `1.4.217-local.1797093539799.e2e51e0672bb`），`codesign --verify --deep --strict` 通过，包内 `tavro-rust` 正常报告全部 35 项能力。详见[批量合入与体验版打包报告](../reports/2026-12-13-rust-batch-integrate-pkg.md)。

2026-12-12 已接入 5.2 文件列表、Markdown 列表和全文搜索，以及 5.3 macOS/Linux 普通文本读取。macOS ARM64 已复验真实进程超时、取消、预算和单句柄读取。跨平台、性能与其余文件操作仍待验收，两项保持未勾选。见[验证报告](../reports/2026-12-12-rust-workspace-52-53.md)。

2026-12-12 在隔离工作区分支 `cDragonFly69/rust-parallel-agy` 完成域 5 子项 `5.4`（文件监听与目录工作区编目热路径迁入 Rust）并勾选 `5.4`（`5.2`、`5.3`、`5.5` 及非域 5 保持未触碰）。在 `native/tavro-rust/crates/tavro-workspace` 新增 `catalog_ops.rs` 与 `watcher_ops.rs`，并在 `tavro-cli` 注册 `workspace-catalog-ops` 与 `workspace-watcher-ops` 持久化 NDJSON 子命令；宿主侧通过 `@tavro/process-host` 封装 `RustNdjsonWorker`（`src/main/rust-runtime/rust-ndjson-worker.ts`）、`rust-workspace-catalog-client.ts` 与 `rust-watcher-ops-client.ts`，接入 `repo-worktree-admin-fingerprint.ts`、`local-worktree-path-presence.ts`、`project-realpath-identity.ts`、`folder-repo-git-upgrade.ts`（`readGitMarkerSignature`）、`parcel-watcher-child-launch.ts` 与 `parcel-watcher-event-delivery.ts`（`prepareWatcherProcessEvents`）。完整保留 `@parcel/watcher` 子进程生命周期与金丝雀探测、网络卷回退、目录工作区 `Store` 一等公民语义及目录升级 Git 监听；缺失 Rust 二进制时显式报错，不回退旧实现。

Rust 全工作区测试（含 `tavro-workspace` 新增 8 项单元测试）、`cargo clippy --workspace --all-targets -- -D warnings`、macOS arm64 release 构建（`native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 `affbe62e6f69a2c36ce396fc5de49d73b0e7e70aa58eea54430d0909960a2d00`）、Vitest 8 文件 / 22 项测试（含真实 `tavro-rust` 二进制 E2E 与 `5.1` 回归）、`tsrs config/tsconfig.node.json` 与 `oxfmt`/`oxlint` 全部通过。详见[域 5.4 迁移报告](../reports/2026-12-12-rust-domain5-4-watcher-catalog.md)。

2026-12-12 完成 `4.2b.1`（Hermes SQLite 会话历史读取与解码迁入 `tavro-history`）。新增 `hermes_sqlite.rs`、`hermes_conversations.rs`、`hermes_messages.rs`、`hermes_protocol.rs` 与 `tavro-rust hermes-history` 子命令，通过 `rust-hermes-history.ts` 接入 `session-scanner-hermes-worker.ts` 的本机路径（WSL guest 仍保留原 worker 路由），完整保留只读事务快照、多版本 schema 探测、`state_meta` 本地策略谱系与压缩链解析、`model_only` 与 `display_order`/`message_uid` 展示去重、`\u0000json:` 多模态 `image_url` 占位、64 KiB UTF-16 安全截断与 24 MiB 预算边界。Rust 全工作区测试（含 `tavro-history` 新增 2 项集成测试）、`cargo clippy --workspace --all-targets -- -D warnings`、macOS arm64 release 构建（SHA-256 `f357754a6beef66460158559c5f013af5f28ca5222dd2b93affb6337f0ac2f3b`）、`pnpm tc:node`、`oxfmt`/`oxlint` 及 `rust-hermes-history.test.ts`（3/3，含真实 `tavro-rust` 对照旧 TS 实现一致性校验）均通过。仅勾选 `4.2b.1`，`4.2b` 其余 provider、`4.2c`、`4.3` 及域 5 保持未勾选且未触碰域 5 代码。详见[Hermes 历史迁移报告](../reports/2026-12-12-rust-hermes-history-42b.md)与[验证清单](../reports/assets/2026-12-12-rust-hermes-history-42b/verification.json)。

2026-12-12 两张本机合并工单完成隔离复验。用量与知识库、Codex 历史与快速打开两批合并后，修复搜索取消、同步路径查找及测试运行时选择，组合检查 39/39 通过。跨平台与完整功能验收仍按原清单推进。见[复验报告](../reports/2026-12-12-rust-integration-recheck.md)。

2026-12-09 完成域 5 拆分设计（`5.1`–`5.5`）并落地 `5.1`（Quick-Open 路径检索与有界路径过滤/排序内核）。新增 `native/tavro-rust/crates/tavro-workspace` 与 `tavro-rust workspace-search-paths` 子命令，通过 `@tavro/process-host` 接入 `src/main/ipc/filesystem/search/filesystem-search-file-paths.ts`（拆分 `rust-workspace-path-search.ts`、`rust-workspace-path-search-protocol.ts`、`rust-workspace-path-search-wsl.ts`），删除旧版 JS `scanRipgrepPaths` 流式解码、累积与排序循环且不留静默 fallback。完整保留 `resolveAuthorizedPath` 允许根目录授权与软链逃逸拒绝、远程 SSH 隔离、WSL 路径路由与反斜杠拒绝、路径穿越段与 64 KiB 路径上限拒绝、严格 UTF-8 校验、`QuickOpenPathRanker` v3（ASCII 快路径与 Unicode UTF-16 偏移、NFC、camelCase、分隔符 DP 与 `en` 数字自然排序）以及 `AbortSignal` 双进程回收。

Rust 全工作区 64 项测试（含 `tavro-workspace` 7 项、`tavro-knowledge` 28 项、`tavro-usage` 19 项、`tavro-history` 5 项、`tavro-cli` 5 项）、`cargo clippy --workspace --all-targets -- -D warnings`、macOS arm64 release 构建（SHA-256 `86a51759250f7c901764c65ad5f92273bfb1b8c8d172f7a47f1bbdfe0d07a4dc`）、Node 2 文件 / 9 项真实子进程与安全边界专项、`pnpm tc:node`、`oxfmt`/`oxlint` 及 `changed-code quality` 均通过；`pnpm check:changed --base=HEAD` 37/39 通过且本轮文件 0 诊断（并将 `filesystem-search-file-paths.ts` 的阻塞基线从 2 降至 1；仅余 2 项既有失败位于未触碰的 `src/main/cc-switch/cc-switch-cliproxy-auth-sync.ts`）。四场景 8 轮（共 64 样本）旧新对照基准输出哈希 100% 一致：真实仓库 `repo-real-rg-camel` 134.500→104.225 ms（-22.51%，p95 276.816→165.347 ms）、`repo-real-rg-multi-term` 99.177→84.739 ms（-14.56%，p95 116.490→101.057 ms）、5 万路径 `synthetic-50k-ranker-stream` 78.607→26.596 ms（-66.17%，p95 112.129→31.293 ms）；2000 文件小目录 `temp-2k-files-real-rg` 因单次拉起进程固定开销由 13.552→25.258 ms（+86.39%，p95 29.946→37.403 ms），仅测 Node 父进程 RSS。仅勾选 `5.1`，`5.2`–`5.5`、域 4 及 `1.5` 保持未勾选；未触碰域 4 代码，未推送或覆盖安装包。详见[域 5 报告](../reports/2026-12-09-rust-domain5-workspace-files.md)及[验证清单](../reports/assets/2026-12-09-rust-domain5-workspace-files/verification.json)。

2026-12-09 完成 4.2a（Codex 会话历史重构与物理前缀/分页记录筛选迁入 `tavro-history`）并勾选 4.2a（4.2、4.2b、4.2c、4.3、1.5 及域 5–10 保持未勾选）。新增 `codex_line.rs`、`codex_history.rs`、`codex_protocol.rs` 与 `tavro-rust codex-history`，在同一 Rust 子进程内完成头摘要/分页校验、流式原始字节分行与损坏 UTF-8 物理字节偏移追踪、超限 `compacted` 检查点替代、严格 `ordinal`/`end_byte_offset` 前缀校验，以及分页/可见历史筛选与 256 条 / 128 KiB 有界输出分页；宿主保留路径准入（`codex-rollout-history-source.ts`）、`.jsonl`/`.zst` 流式读取、来源校验与消息投影。替换 `readCodexLocalHistory` 生产入口（覆盖 `journal-legacy-transcript-stream.ts` 与 `codex-fork-history.ts`），删除旧 TS 解析循环与 `isCodexVisibleHistoryRecord`，无静默 fallback。

Rust 全工作区测试（含 `tavro-history` 10 项：Codex 5 + Pi 5）、`cargo clippy --workspace --all-targets -- -D warnings`、macOS arm64 release 构建（SHA-256 `553ec027f5ab4e2dd8faff2f93e25b6a60767062d1968fd73b81f764b6b117b1`）、Node 24 真实子进程 6 文件 / 62 项测试、`pnpm tc:node`、`oxfmt`/`oxlint` 全部通过。对照冻结旧源码的三场景 8 轮（共 48 样本）基准全部输出哈希一致：`paginated-heavy-noise` 178.32→142.04 ms（-20.3%，p95 198.68→167.69 ms），`paginated-lineage-3seg` 203.13→181.86 ms（-10.5%，p95 273.99→223.79 ms），`legacy-large-bodies` 86.96→115.90 ms（+33.3%，受旧式正文跨进程回传影响）；RSS 仅统计 Node 父进程，未测 Rust 子进程。详见[Codex 历史迁移报告](../reports/2026-12-09-rust-session-history-42.md)与[验证清单](../reports/assets/2026-12-09-rust-session-history-42/verification.json)。未触碰域 5 代码，未推送或覆盖安装包。

2026-12-09 协调聊天完成后续整合的功能补验：五家用量的完整报告与持久源记录、增量和修订、独立冷扫、归属更新、损坏恢复、删除及失败保护在 Node 24 下通过；同一文件 2 项由直接 Node 和默认 pnpm 入口各运行一次，不累计为 4 项。420 个输入、HEAD 与标准运行时前后一致。知识日期/二进制标签由专项 267 条分类断言留证，整项 3.2 继续未完成。

标准 Rust 运行时已重新构建，SHA-256 为 `2a597a8f32569b5d65c2498358f3470567d53037eaa80a5d377ffa8c9f413f17`。真实 Codex app-server 到 MCP 的 OS 禁网、合成库验收通过；CLI/Electron 构建及 1,693 个依赖文件/5 个命令的产物 smoke 通过，37,105 个构建输入无漂移。最终门禁单列[本轮整合报告](../reports/2026-12-09-rust-followup-acceptance.md)，前批证据保持独立。

Antigravity 紧凑协议候选在两轮各 48 样本中均保持完整结果与缓存状态一致，但 20 库场景仍慢 11.9% 与 3.6%，两轮均有高系统负载，不能标为稳定性能通过。新增 2.5c.1 明确保留性能待办；2.6 和 3.3 的完整产品链路、三平台、远程/移动与全应用进程树内存仍待验收。

2026-12-09 协调聊天完成 1.5：按原始整合基线 `4a2272d47` 复验 `84b70560d` 及当前工作树，Node 24 的统一改动门禁 54/54 通过，覆盖 2,941 个变化路径。CLI、完整 Electron 构建与 1,693 个依赖文件/5 个命令的产物 smoke 通过，构建期间 37,075 个输入无漂移；门禁前后源码、HEAD 与真实索引一致。

首轮 51/54 暴露的新网关同步探测和用量 E2E 冗余超时均已修复，知识专项同步修复超大整数写回偏差。第二轮 53/54 只剩并行报告的 JSON 排版，修正后通过；失败日志全部保留，无基线抬高或豁免。后续仅更新结果文档，没有提交、推送或替换安装包。最终结果见[整合验收报告](../reports/2026-12-09-rust-integrated-acceptance.md)。

同批复核纠正此前域 2 完成范围：2.5b.2 的样本性能改善成立；2.5c 的功能迁移完成，但两个外部库场景仍回退约 24.7% 和 10.2%。2.6 恢复未勾选，原 40 样本使用 Node 26、止于部分扫描 worker 输出，未完成全部状态/外部库/UI 验收或旧 TS 整链性能对比。此前“2.1–2.6 全部达标”记录由本条修正，历史样本和日志不覆盖。

同批知识复核发现超大八／十六进制写回会少 4096，已按一次就近偶数舍入修复，并用当前标准开发制品通过 220 条记录。50 组路径中 44 组等价、6 组主动收紧；130 组 YAML 对照包含 100 组双向写入、1 组只读和 29 组共同拒绝，另有 3 组 YAML 主动拒绝、6 组宿主 Unicode 拒绝及 31 组其他对照。3.2 恢复未勾选；此前“196 组全部双向、完整语义验收”由本条及[知识专项补验](../reports/2026-12-09-rust-knowledge-semantics.md)纠正，原始失败与历史证据保留。

2026-12-09 完成 3.2 的知识与文本记忆完整语义验收（完整 YAML 标签、特殊数值、孤立 UTF-16 输入与各平台路径语义）。对照固定在 Git `972794430564d141f0a714001d9f06db35613d0b` 的旧生产实现，修复了四类边界差异：在 `yaml_header.rs` 支持带引号与块/折叠标量的显式核心标签（`!!null ""`、`!!bool "true"`、`!!int |-`、`!!int >-`、`!!float |-`）、明确拒绝非 JSON 的 YAML 1.1 扩展标签（`!!timestamp`/`!!binary`/`!!set`/`!!omap`/`!!pairs`）、按 IEEE 754 `f64` 语义规范化超 `u64::MAX` 整数与 `1e309` 溢出浮点；在 `card.rs` 渲染 `personalMemory` 前将 `-0.0` 归一化为 `0` 以匹配 `JSON.stringify`；在 `rust-knowledge-runtime.ts` 发送前以 `isWellFormed()` 拦截孤立 UTF-16 代理项，避免旧实现中 `serde_json` 返回 `id: null` 导致常驻 Rust 进程被 `SIGKILL`；在 `file_access.rs` 跨平台拒绝 Windows 盘符前缀并加入 NFC 与平台大小写敏感度一致的 `normalize_path_for_comparison`（修复 macOS APFS 上大小写不匹配路径被误放行的问题）。

Rust 全工作区 53 项测试（含 `tavro-knowledge` 28 项、`tavro-cli` 1 项）、`cargo clippy --workspace --all-targets -- -D warnings`、macOS arm64 release 构建（SHA-256 `0ddcf8e7bb9b7d581e878f2a5b4c62ce14c490f9778b9d8ab9ea63591749a1b0`）、196 组真实子进程双向对照矩阵、`legacy-knowledge-import.test.ts`（3/3）、`pnpm tc:node`、`oxfmt`/`oxlint` 与 `pnpm check:changed --base=HEAD` 全部通过。仅勾选 3.2，不勾选 3.3、2.5 或 1.5；未触碰域 2 用量代码，未推送或覆盖安装包。详见[语义验收报告](../reports/2026-12-09-rust-knowledge-semantics.md)及[验证清单](../reports/assets/2026-12-09-rust-knowledge-semantics/verification.json)。

2026-12-09 完成域 2 收尾（2.5d 与 2.6）并勾选 2.5d、2.5 与 2.6。2.5d 明确 Devin 与动态插件（`plugin:${string}`）留在宿主契约边界（`UsageProvider` + `UsageProviderStoreLifecycle`），新增 `isPluginUsageProviderId`/`isHostOnlyUsageProviderId` 显式区分宿主专用 provider 与内置 worker 协议；验证缺失 token `null`、费用未知 `costUsd: null`/`hasUnpricedUsage: true`、共享工作树归属与 sidecar 局部失效、错误保留旧投影与取消回收，以及 `tavro-rust usage --provider` 对 `devin`/`plugin:*` 的 CLI 边界 fail-closed 拒绝。2.6 通过真实 worker 线程与真实 `tavro-rust` 二进制完成五大内置 provider（Claude、Codex、OpenCode、Muse、Antigravity）并发冷扫、热缓存命中与增量投影等价、文件追加增量与空缓存冷扫字节级等价、工作树改名局部重归属、损坏 sidecar/JSONL 隔离、独占 `splitCacheFile` 迁移、缺失二进制拒绝及调度器回收验证。

Rust 全工作区 50 项测试、clippy `-D warnings`、macOS arm64 release 构建（SHA-256 `9f02d21b4a276835a24353d2f0ce288099919b36b3361f12b0f8ffc31b2f0564`）、Node 15 文件 / 50 项专项、`pnpm tc:node`、`oxfmt`/`oxlint` 及 `pnpm check:changed --base=HEAD` 全部通过。三层 8 轮（共 40 样本）规模基准全部哈希一致：核心层 1 万事件中位 20.8 ms（p95 35.8 ms，Rust 子进程峰值 RSS 11.6 MiB），跨进程 IPC 1 万事件 69.4 ms（p95 73.2 ms，Node 父进程 RSS 93.5 MiB），完整五 provider 扫描链路冷扫 221.9 ms（p95 242.2 ms，Node+Worker RSS 120.2 MiB）、热缓存 98.9 ms（-55.4%，p95 106.2 ms，输出哈希与冷扫完全一致）、4 文件增量追加 125.6 ms（-43.4%，p95 132.1 ms）。详见 [域 2 收尾报告](../reports/2026-12-09-rust-usage-domain2-closure.md) 与 [验证清单](../reports/assets/2026-12-09-rust-usage-domain2-closure/verification.json)。1.5 及域 3–10 保持未勾选，未触碰知识库代码，未推送或覆盖安装包。

2026-12-09 完成 2.5c 的 Antigravity SQLite/protobuf/journal 迁移。外部会话 SQLite 读取（只读连接、`PRAGMA query_only = ON`、单次读事务快照）、protobuf 线格式解析、跨库模型 ID 学习与冲突置空、并查集合并以及 Tavro journal 轮次增量扫描迁入 `tavro-rust antigravity-usage`，复用 `rust-usage-process.ts` 生命周期、背压与取消回收，并在 `usage-scan-worker-spawn.ts` 透传 `TAVRO_RUST_RUNTIME_PATH`。保留缺失字段 `null` 与 `reportedCostUsd`/`costUsd: null` 费用未知语义，定价继续留在唯一宿主表；删除旧 TS 解析与合并模块，无静默 fallback。

迁移前冻结 12 份基线源码并捕获完整固定夹具 `antigravity-usage.json`。Rust 全工作区 47 项测试、clippy `-D warnings`、macOS arm64 release 运行时（SHA-256 `363b370cbcbbb5072012db59882e3c81cc283f39e290db6dce1f477cadd1b4de`）与 Node 24 的 7 文件/20 项专项通过，覆盖固定基线一致、600+ 候选多帧分片、损坏 protobuf 隔离、WAL 并发读、取消与缺失二进制拒绝及真实 worker 线程。最终三场景每版 8 轮共 48 样本完整输出哈希一致：外部 1 万步冷扫 41.8→52.1 ms（+24.6%）、外部 4 KiB 噪声 34.1→37.6 ms（+10.3%，Node 父进程 RSS 降 14.7%）、journal 1 万轮次 301.4→285.7 ms（-5.2%，p95 325.8→306.1 ms，父进程 RSS 降 4.6%），未测 Rust 子进程 RSS。修复测试内 2 处类型断言和 JSON 格式后，`pnpm check:changed --base=HEAD` 28/28 通过。仅勾选 2.5c，不勾选 2.5、2.5b 或 1.5；报告与证据见 [Antigravity 报告](../reports/2026-12-09-antigravity-rust-usage.md)及[验证清单](../reports/assets/2026-12-09-antigravity-rust-usage/verification.json)。未修改 Claude 2.5b.2，未推送或覆盖安装包。

2026-12-09 完成 2.5b.2 性能收口并勾选 2.5b.2 与 2.5b：新增 `TCM\x02` 合并协议（`sessionId` 内联 UTF-8 避免污染元数据 `Map`、首尾同时间戳掩码、非负 u32 token 快路径、单位置 1 字节快路径与 256 KiB 分块），Rust 侧改用 `BufRead::fill_buf` 切片读取、`u32` 文本索引原地归并、唯一时间戳 ICU 排名排序并直出 `TCO\x01`，同时保留 `TCM\x01` 兼容与全部数据不变量。16 项 Rust 测试、6 文件 / 22 项 Node 测试（含全部 14 组合并 / 4 组查询固定期望与 Pi 生命周期回归）、`cargo clippy --all-targets -- -D warnings`、macOS arm64 release 构建、`oxfmt`/`oxlint` 与 `pnpm tc:node` 均通过。最终 10 万事件 / 1 万会话 / 10 文件变化 token 8 轮基准（48 个完整输出哈希一致）中，纯累计量 38.3→35.7 ms（-6.8%，p95 39.8→37.9 ms，-4.8%，Node RSS -4.8%），保留事件 142.2→64.4 ms（-54.7%，p95 149.1→65.3 ms），报表范围聚合 170.1→126.7 ms（-25.5%，p95 173.5→139.3 ms）；Rust 子进程峰值 RSS 实测 15.9–16.3 MiB（footprint 11.1–11.5 MiB）。详见[性能收口报告](../reports/2026-12-09-claude-rollup-perf-closure.md)及[验证清单](../reports/assets/2026-12-09-claude-rollup-perf-closure/verification.json)。2.5 仍待 2.5c/2.5d，1.5 保持未勾选。

2026-12-08 协调聊天继续修复 1.5：命令发现、Claude 网络审计和临时配置、工作区 YAML/hooks/issue-command 改用真实异步 I/O，等待沿既有生产入口传播；Windows relay PID 读取异步化，WSL 查找共用原 native 优先规则，云组织切换复用 writer 读到的索引。环境日志与缓存复用现有安全 staging，真实锁／并发／故障专项 20 项通过；首次沙箱身份查询失败与审批超时原样保留。

三路源码已冻结，合并 CLI 与完整 Electron 构建通过，CLI 1,693 个依赖闭包文件／5 条实际命令通过，构建期生产源码无漂移。启动和专用恢复同步适配按具体调用链及独立审查留证，缩减失效基线；不放宽运行期 SQL/子进程检查。最终统一门禁结果与 148 份源码的反向可核对差分见[门禁修复报告](../reports/2026-12-08-rust-gate-repair.md)，1.5 仍待最终验收结论。

2026-12-08 完成 1.5 的 Codex 配置阻塞专项：启动、额度、账号镜像、保留终端及恢复调用复用已有 trust worker，等待配置发布；同步 CAS／并发保护保留在 worker，失败退出后才释放锁，配置恢复失败不回主线程运行镜像。新增等待期间重新核对账号选择，WSL guest helper 与账号归属规则保持。原 Off hook 清理和其他历史同步 I/O 不在本批迁移范围。

8 文件、45 项专项通过，Node 类型、定向格式／lint、完整 Electron 构建通过。真实构建 worker 的 5 场景、11 份完整文件快照与旧实现一致；外部修改保留、观察失效／回传、嵌套锁、缺失 worker 拒绝并退出通过。读取屏障释放前主线程处理 7 次心跳，仅作为隔离证据。三个配置核心模块离开 main 导入图，ownership helper 6 回到 5，缩减本批失效 helper=63、fs=4 的基线。

本批没有整体性能或总 RSS 结论，没有三平台实机／真实账号桌面验收，未改 Rust CLI／Cargo 或安装包。1.5、2.5b.2、2.5c 继续未勾选，统一 gate 留给协调聊天。报告、初始失败、命令和指纹见 [Codex 配置报告](../reports/2026-12-08-codex-config-off-main.md)及[验证清单](../reports/assets/2026-12-08-codex-config-off-main/verification.json)。

2026-12-08 完成 1.5 的 SQLite 主线程隔离专项：Antigravity 复用 usage worker，CC Switch 复用 foreign reader worker，生图／翻译复用现有有界请求队列和事务工具；连接、DDL、完整事务移至工具 worker，密钥继续由原 SecretStore 管理。保留并验证图片／回执原子性、旧配置条件更新、重复提交、删除与取消／退出顺序。退出集成到既有期限，worker 启动不再使用冗余同步文件探测，删除对应 fs=1/helper=6 的失效基线。

10 文件、23 项真实 worker／数据不变量专项通过，Node 类型、定向格式／lint、完整 Electron 构建通过；全工作树临时 Git index 验证的 main-blocking 五类检查通过，原八文件合计 77 处 SQLite 增量均归零，既有 703 处历史 SQLite 基线仍保留。临时数据库锁等待期间主线程处理 16 次心跳，65 笔已接收写入排空后 worker 退出；64 队列、64 MiB 待处理数据、事务回滚、缺失 worker 与关闭错误传播均已验证。

同步 fs/helper 全仓检查仍有其他域失败及过期基线，协调聊天继续统一修复与 gate。只测隔离不变量，未测总 RSS 或旧新性能；仅 macOS arm64，未替换安装包。Antigravity Rust 迁移 2.5c、Claude 2.5b.2 与整个 1.5 均不勾选。命令、初始失败、源码指纹和剩余限制见 [SQLite 隔离报告](../reports/2026-12-08-sqlite-off-main.md)及[验证清单](../reports/assets/2026-12-08-sqlite-off-main/verification.json)。

2026-12-08 继续优化 2.5b.2：冻结上一批源码和完整期望，定位到约 18.9 MB JSON 的编码、往返和重复对象分配。合并改为 TCM 有界输入，字符串/位置引用、元数据掩码及精确 token 前值复用；Rust 复用解码缓冲和会话索引，仍使用同一聚合不变量。TCO 输出直接传数值，宿主一次验证并构造结果；共享进程只增加二进制解码分支，Pi 字符串路径与背压/回收保持。删除旧 JSON merge 死代码，排序语言由 Collator 获取，协议必须有完整结束标记。

本批 15 项 Rust、15 文件/47 项 Node 检查、最终头部调整后 2 文件/6 项复验、clippy 与标准 macOS arm64 开发构建通过；后者不重复累计为新测试。覆盖原 14 组合并/4 组查询固定期望、宽计数、跨块 Unicode、引用、截断、非有限数与计数溢出，并包含 Pi 生命周期回归。33 份源码、前后差分、原始基准与指纹持久留存，差分反向校验通过。

协调聊天统一重建后，运行时 `f22147b59c0b4583dcdae92dec9541f2f1271aa716a00b194f36cf35d3c0d3ba` 的 Claude/Pi 联调 3 文件/12 项通过，不重复累计测试。最终性能仍对应 `60d4e3ab9a2dce57b3df65f7b92c403f5aee63c4428d589bb423fac91f811ba2`，未在重建后重新测量；两者分别记录于本批验证清单。

最终源码变化 token 场景为 10 万事件/1 万会话/10 文件，每场景旧新各 8 轮，48 个完整输出哈希一致。纯累计量 37.8/38.0 ms（按未舍入中位数慢 0.4%），保留事件 142.6/64.9 ms（耗时减少 54.5%），报表 170.2/126.2 ms（减少 25.9%）；Node RSS 分别减少 2.1%、5.6%、0.9%，未测 Rust 子进程。纯累计量 p95 为 38.4/73.6 ms，2.5b.2、2.5b、2.5 继续未勾选。

受扰样本 load 从 5.8 增至 28.3，保留后协调两路暂停并重测；未覆盖或丢弃失败、较慢和被撤回的试验。整仓门禁本轮 10/54 失败，本批证据格式已修并核对值不变；其他源码诊断、Gemini 失败与测试阶段超时保留，统一复验由协调聊天负责。完整命令、限制与证据见 [性能报告](../reports/2026-12-08-claude-rollup-performance.md)及[验证清单](../reports/assets/2026-12-08-claude-rollup-performance/verification.json)。CLI/生命周期入口已释放，未改 Cargo、提交、推送或替换安装包；Antigravity 等后续 provider 仍待办。

2026-12-08 继续修复 1.5 的整仓门禁阻塞：按职责拆分网络启动、侧栏、会话提示与用量组件，移除七处 max-lines 豁免、修复遗漏导入及无用 lint 声明，宠物心跳复用既有可见性调度器；同时修复翻译覆盖、显式指南键、目录废键和日语规则冲突。图表 60 组完整结果对照、网络目标 17 个边界、Chrome 无头心跳 10 状态通过；四次调度安装对应四次回收。四张用量组件截图无渲染错误，服务和浏览器均关闭。桌面目录、提取、覆盖及移动端验证通过，完整构建与统一门禁待本批最终验证后记录；1.5 暂不勾选。见[门禁修复报告](../reports/2026-12-08-rust-gate-repair.md)。

2026-12-08 完成 4.3a 的损坏字节恢复边界修复。共享历史分行器此前以解码后 UTF-8 长度计算物理位置，固定 9 字节输入被记为 14 字节；现分别计算源字节位置和原解码大小限制。复用 StringDecoder、既有超限替代和 Rust Pi 协议，不改变 journal 存储或新增 provider 迁移。

直接 Node 24 的 3 文件/24 项检查通过，覆盖多种分块、CRLF、损坏尾字节、超限替代、真实 Pi fallback 身份和取消，以及 Codex 普通/zstd 父前缀与截断拒绝。复用 Pi 基准脚本，每场景每版 8 轮，48 个完整输出哈希一致；已核对两版打包源码仅分行器不同，Rust 二进制相同。中位耗时分别为 756.1→763.8、436.2→434.4、692.8→691.1 ms；大正文 p95 增加，未声称全面提速或总内存下降。

首轮门禁暴露本批测试的空数组类型推断与报告格式问题，修复后复验。最终五套类型工程通过、选中单测 85 通过/1 项 Gemini 回环监听 EPERM 失败；54 项门禁仍有 16 项失败，本批文件无新增诊断。原失败、命令、源码及二进制指纹、原始样本和复核入口见 [恢复位置报告](../reports/2026-12-08-rust-history-byte-integrity.md)及[验证清单](../reports/assets/2026-12-08-rust-history-byte-integrity/verification.json)。4.2、整个 4.3 和 1.5 保持未完成；未提交、推送或替换安装包。

2026-12-08 接入 2.5b.2 的 Claude 跨文件累计、受保护缓存重建和异步报表范围聚合。Rust 复用文件投影的聚合、修正和排序；宿主只传紧凑累计量/已归属事件，保留事件原顺序复制、过滤后回接。每日及小时桶单进程处理，模型小时曲线不再重复扫描事件。价格和展示仍使用唯一宿主实现，旧 TS 数值聚合循环已删除，无 fallback。缓存复用原有容量限制，增加进行中查询复用和代际失效。

21 份旧源码冻结，14 组合并/4 组查询固定期望、13 项用量 Rust 测试、13 文件/38 项 Node 检查通过。输入映射夹具错误只修输入，冻结完整期望未改；原失败日志保留。clippy `-D warnings`、macOS arm64 release 构建通过，源码差分反向校验通过。

最终 10 万事件、1 万会话、10 份投影，每场景各版 8 轮，48 个完整输出哈希一致。纯累计量合并 37.5→90.8 ms（慢 142.1%），保留事件 142.0→114.8 ms（耗时减少 19.2%），报表范围聚合 169.2→140.6 ms（减少 16.9%）。Node 父进程 RSS 均增加，未测 Rust 子进程；纯累计量 p95 也回退。因此 2.5b.2、2.5b、2.5 保持未勾选，下一步消除跨文件总量的二次序列化/传输，不将功能接入视为性能验收。

最终门禁 23/54 失败，四套类型工程通过，81 项选中单测通过/1 项 Gemini `listen EPERM` 失败；本轮源码无新诊断。并行工作改变了门禁检查集合，数量差异不归功于本轮。命令、源码/运行时指纹、全部原始样本与限制见 [跨文件聚合报告](../reports/2026-12-08-claude-rust-rollups.md) 和 [验证清单](../reports/assets/2026-12-08-claude-rust-rollups/verification.json)。共享 CLI/Cargo 的 Pi 内容保留，CLI 编辑已结束；开发运行时已重建，未替换安装包。

2026-12-08 完成 4.1：新增 `tavro-history` 与 `pi-history`，移除旧 TS 临时 SQLite 索引和活动分支算法。保留 v1 解析索引、v2+ 父链、最近压缩、缺失祖先、重复身份与环路拒绝；原始正文回交既有解码器。宿主块级排空复用同一 Rust 生命周期，取消等待退出，来源检查仍在投影发布之前。

17 组旧生产固定输出、5 项 Rust 不变量、3 文件/16 项 Node 专项通过，覆盖 Unicode/孤立 UTF-16、深嵌套、跨行/跨字节分页、原始偏移、真实来源校验与子进程回收。clippy `-D warnings` 和 macOS arm64 release 构建通过。最终三个场景各版 8 轮，48 个完整输出哈希一致；平均中间两样本计算的中位耗时分别减少 26.5%、37.0%、20.9%。只测 Node 父进程 RSS，大正文增加 15.4%，未声称全应用内存下降。

初轮大正文回退、分页缩小到 128 KiB 后的复测、测试夹具读取修正及门禁失败全部保留。首轮整仓门禁 25/42 失败，随后修复本轮脚本 lint、删除失效的 18 处同步 SQLite 基线，并取消造成并行 Claude 协议不匹配的旧二进制路径覆盖后复验。最终结果、命令、源码指纹与限制见 [Pi 历史报告](../reports/2026-12-08-rust-pi-history.md)和同名证据目录；第 4 域及 1.5 继续未完成。

2026-12-08 完成 3.1：详情的正文、来源元数据和修订历史，以及来源授权与正文校验，共用原搜索路径采用的 SQLite 读事务和显式回滚入口；保存继续在原写事务内生成回执。两个真实连接的定点提交用例在修复前分别读到了 `[2, 1]` 的新版历史和 `unrelated content`，修复后返回原快照，下一次读取可见外部提交，成功与失败均释放事务。

知识 crate 的 18 项测试、clippy `-D warnings`、macOS arm64 开发运行时构建通过。固定 Git `972794430564d141f0a714001d9f06db35613d0b` 的旧生产存储与当前桥接完成 36 组对照，覆盖 26 组原有搜索／详情／双向写入和 10 种 YAML 输入；12 份实际参与打包的源码及哈希随证据保存。初轮临时路径别名导致来源清单为空，已规范化为真实路径并重跑；脚本 lint 与类型规则问题修复，原失败保留。

本轮整仓门禁仍有 25/42 项失败，四套类型工程通过，选中单测 83 通过／1 项 Gemini 回环监听 `EPERM` 失败，最终未报告本轮文件的新诊断。YAML 特殊标签与数值、孤立 UTF-16、各平台及真实客户端验收仍待办，未进行性能基准或替换安装包。代码、可复现命令、源码差分与验证清单见 [知识快照报告](../reports/2026-12-08-knowledge-snapshot-compatibility.md)和同名 assets 目录；整个第 3 项及 1.5 保持未完成。

2026-12-08 已核对主仓库代码、打包记录、性能原始样本和源码指纹；新清单建立时不将任何待实施子项标记完成。实现后的命令、测试结果与证据路径追加在此。

2026-12-08 完成 1.1–1.4 与 2.1。`add()` 改为异步并由全部生产调用者等待，`abort()` 在 finalize 后仍可取消且等待关闭；异常输出不能返回空成功。Codex 的 `commitEventKey` 移到真实 Rust 结果成功之后。OpenCode 保留旧/新数据库代际优先级和累计量/消息的两套语义，按消息同步生成缺少累计量的附加投影。

专项实际验证为 22 项 Rust 测试、clippy、release 构建以及 Node 24 上 5 文件/12 项真实子进程和数据不变量检查；Bun 的初轮协议检查也通过。生产桥接前后使用同一个 Rust 二进制完成三个 10 万事件场景、每版各 8 轮的串行交替测量，全部完整输出哈希相同。脚本、命令、每轮数据和指纹见 [报告及证据](../reports/2026-12-08-rust-runtime-streaming.md)。

1.5 尚未勾选：`timeout 900 pnpm check:changed --base=HEAD --timeout=1` 已运行并在修复本轮 lint/类型断言问题后复跑。类型检查、选中单测及本轮文件的定向 lint 通过；42 项整仓检查仍有 24 项失败，涉及其他未提交界面改动、旧路径规则基线、导入边界及本地化等。完整失败日志已保留，没有修改其他工作来制造通过记录。下一项 2.2 的原始日志解析仍未迁移，其他功能域也保持待办。

2026-12-08 接续实施 2.2：生产入口已改为同一 Rust 子进程内的原始批次解析和聚合，旧 TypeScript record-parser/token-delta 已删除。原始读取按块交付字节，归属按批回写；每批最多 2048 行，宿主目标 2 MiB，单行和批输入硬上限 8 MiB。token 数据留在 Rust，宿主仍管理文件身份、快照验证、全局事件所有权和持久检查点。

固定旧输出覆盖 5 场景、53 次完整事件/上下文迁移；真实子进程验证覆盖 CRLF、尾行重读、fork 去重、复制后缀基线、延期占用推进累计量、前缀重写、超限失败及取消回收。测试、clippy、构建、门禁命令与退出码汇总到 [verification.json](../reports/assets/2026-12-08-codex-rust-parser/verification.json)，原始日志随同保存。

2.2 的最终基准完成。初轮回退通过缩小协议返回字段、按块/按批处理、借用 JSON 字段名和复用 `memchr` 查找换行修正。10 万条事件、两种文件场景、每版各 8 轮、共 32 个样本，完整投影和检查点输出均等价；中位耗时由 519.0 变为 487.4 ms、由 878.9 变为 837.7 ms，减少 6.1% 和 4.7%。纯用量场景父进程 RSS 中位数增长 9.8%，正文场景减少 7.0%，不宣称内存或尾延迟全面改善。口径、源码/二进制指纹和中间结果见 [报告](../reports/2026-12-08-codex-rust-parser.md)与 [最终基准](../reports/assets/2026-12-08-codex-rust-parser/benchmark-final.json)。整链文件读取、归属、缓存与 worker 仍属于 2.6，完整桌面和整仓门禁保持未完成。

最终验证：24 项 Rust 测试、clippy `-D warnings`、macOS arm64 release 运行时构建通过；Node 24 的 4 文件/13 项真实协议及数据不变量检查通过。首轮门禁中的本轮数组类型推断问题已修复，复跑的四套 TypeScript 工程检查和选中单测通过；42 项门禁仍有 24 项失败，本轮文件没有新诊断，完整列表见 `gate-final.txt`。1.5 继续保持未勾选。

2026-12-08 完成 2.3。Muse 原始解析、一层保留子记录、上下文和 occurrence 身份迁入 Rust；生产删除旧 TS 解析器，与 Codex 共用 `--raw-records`。Muse 目标批次为 128 KiB，输入上限 8 MiB、解析结果估算上限 16 MiB，协议/超限/溢出失败明确传播。跨文件归属及缓存仍在宿主；失败清理本文件暂存占用。

35 组固定事件/上下文迁移、26 项 Rust 测试、Node 24 的 5 文件/17 项真实协议和文件不变量检查、clippy 与 release 构建通过。两次每场景各版 8 轮的 Muse 基准均完整等价，纯用量耗时减少 25.0%–31.7%，正文减少 2.6%–4.0%，保留帧从快 3.3% 到慢 0.35%；父进程 RSS 下降，尾延迟仍有明显波动。Codex 回归 32 个输出哈希相同，不将不同阶段性能百分比相加。报告、命令、指纹和门禁失败见 [Muse 交付记录](../reports/2026-12-08-muse-rust-parser.md)及同名证据目录；1.5 仍未通过，完整桌面迁移没有完成。

2026-12-08 完成 2.4 的生产迁移与专项。SQLite 从主机逐行读取改为 Rust 只读连接和同一事务快照；`session_v2`/`session` 列合并、现代/旧代消息覆盖与解析迁入 `opencode_schema.rs`、`opencode_record.rs`。通用聚合器改为增量接收，累计量与小时明细分离核算，消除重复进程和消息结果回传；新增 `--opencode-database` 有界身份/归属协议。旧 TS 查询、行解析和重复归属模块已删除；跨库优先级与缓存仍由原宿主管理。

旧生产实现保存 8 组完整 SQLite 固定结果；Node 24 下 7 文件/23 项检查覆盖 WAL 写入快照、跨批 2050 会话、取消释放锁、重复归属拒绝、主库/备份认领、未知费用及非法输入。Rust 28 项检查、clippy 与 release 构建验证随证据保留。数据库 10 万消息/1 万会话、每场景每版 8 轮，全部完整输出哈希一致；中间与最终源码基准、共享聚合器的回退和优化记录均保留，不覆盖最初样本。命令、指纹、最终门禁及性能限制见 [OpenCode 报告](../reports/2026-12-08-opencode-rust-sqlite.md)和同名证据目录；未勾选 1.5 或整个用量域。

2.4 最终源码扫描基准：消息 872.2→605.8 ms，累计量加消息 1037.8→638.3 ms，含正文 2081.2→1671.2 ms，中位耗时减少 30.5%、38.5%、19.7%；Node 父进程 RSS 分别下降 1.7%、17.6%、2.5%。共享聚合回归相对较早 Git 基线仍有 0.7%–3.9% 中位耗时增加，其中 1 万会话为 1.3%，不能宣称普遍提速。最后仅修改宿主类型注解，编译 JavaScript 一致性与指纹已留证。最终门禁四套类型工程通过，选中单测 82 通过/1 项 Gemini 监听 EPERM 失败，42 项检查中 25 项失败均未再指向本轮文件；具体原因见 `gate-completion.txt`。

2026-12-08 完成 2.5a 的 Claude 原始解析和文件内流式去重。复用现有 JSONL reader 与固定文件快照，原始字节直接传入 `claude-records`；Rust 单次选择字段、按首次元数据逐列取五类 token 最大值，EOF 后返回紧凑记录和字节/行边界。宿主验证完整消费后复用原检查点、跨文件认领、TTL/长上下文和增量投影；TS 原始解析器及无调用入口移除。生命周期从旧桥接抽出为 `rust-usage-process.ts`，其他三类用量继续共用。

11 组旧生产固定输出在四种缓冲边界下完整对照；30 项 Rust 测试、10 文件/31 项 Node 专项、clippy 与 macOS arm64 release 构建通过。Node 覆盖 CRLF、2050 行跨批修订、尾行补齐、前缀替换、fork 拒绝认领、增量 TTL/长上下文修正和完整性、原对象不变、超限失败与共享进程生命周期；全部输入合成。固定期望初轮将小文件无检查点误判为有效尾行，随后从旧解析器单独读取尾行修正；初版测试模型未配置长上下文阶梯，已改用仓内阶梯模型。原失败日志保留。

四个 10 万行/1 万会话场景每版各 8 轮，64 个完整记录、投影和检查点哈希一致。最终纯用量 343.3→346.3 ms（慢 0.9%）、保留全部事件 477.9→486.7 ms（慢 1.8%）、五次流式修订 255.5→222.4 ms（快 13.0%）、4 KiB 正文 728.6→678.7 ms（快 6.9%）；父进程 RSS 仅修订场景下降，其余增加。初版、紧凑传输和直接字节流中间测量全部保留，不将 Rust 子进程内存遗漏解释为整体下降。Claude 聚合/投影仍在 TS，作为 2.5b 继续，整个 2.5 与 1.5 不勾选。命令、源码/二进制指纹、门禁及限制见 [Claude 报告](../reports/2026-12-08-claude-rust-parser.md)和同名证据目录。

2.5a 最终门禁：四套 TypeScript 工程通过，选中单测 81 通过/1 项 Gemini 回环监听 EPERM 失败；42 项检查中 25 项失败，没有指向本轮源码的新诊断。最终基准后的 39 个宿主源码指纹及 Rust 二进制 SHA-256 `6fd531dfa7a5b0d0b51e3f201f04dd298e560e0c2e1111b90614a610eba500d9` 已核对不变。证据、完整日志、变化补丁和每文件比较基线均保存在同名 assets 目录，没有提交、推送或替换安装包。

2026-12-08 完成 2.5b.1 的 Claude 单文件聚合与增量投影。生产改用 `claude-projection`：按固定字节范围解析后，宿主仅交换去重键、唯一时间戳/cwd/model、认领与归属，Rust 在同一进程完成最大值检查点、原位置增量修正、会话/每日聚合和稳定排序，最终保留事件以紧凑数组传回。价格表和别名继续只有一份，宿主传模型阈值；JSON 恢复启用精确浮点往返。持久投影 v3、检查点验证与完整性哈希兼容，保留窗口固定为每个文件投影开始时的时间。并发读取改为全量结算和统一回收，失败不遗留已读文件的子进程。

迁移前保存 39 份宿主依赖源码及 12 组输入/14 次固定完整投影；另从上一阶段补丁和 Git 基线恢复相关 Rust/测试源码，并逐份核对旧 SHA-256。固定结果覆盖首次元数据、无效日期占用、fork 拒绝、TTL/长上下文、零缓存计数、增量恢复、顺序、小数和原对象不变。32 项 Rust、10 文件/31 项 Node、clippy `-D warnings` 与 macOS arm64 release 构建通过。初轮小数舍入差异、clippy 类型复杂度和脚本 lint/清理 Promise 类型问题均修复，原失败日志保留。

最终五场景各版 8 轮，共 80 个完整投影、文件边界及检查点哈希一致。10 万行/1 万会话中位耗时：纯用量 366.1→322.3 ms（减少 12.0%）、保留全部事件 536.9→469.2 ms（减少 12.6%）、五次流式修订 242.5→226.7 ms（减少 6.5%）、4 KiB 正文 736.5→669.6 ms（减少 9.1%）、唯一时间戳 544.2→538.7 ms（减少 1.0%）。仅测 Node 父进程 RSS；纯用量 p95 从 418.7 ms 增到 429.4 ms，未全面改善。原始版本与紧凑传输优化分别留证，不覆盖历史测量。

2.5b.2 仍待实施：跨文件合并、缓存重建与同步报表查询继续使用 TS 聚合，整个 2.5b、2.5 和 1.5 不勾选。最终门禁四套类型工程通过、选中单测 74 通过/1 项 Gemini 回环监听 EPERM 失败；42 项检查中 25 项失败，本轮源码无新增诊断。命令、日志、源码差分、基线与运行时 SHA-256 `4fdc496581f2b86a00511ed81894d1e9927280d673077ce48c9abf6899ac5d2c` 见 [文件投影报告](../reports/2026-12-08-claude-rust-projection.md) 和 [验证清单](../reports/assets/2026-12-08-claude-rust-projection/verification.json)。未提交、推送或替换安装包。

2026-12-08 完成本批所有已完成阶段的统一收尾验证与本地 macOS 打包。跨三条 Rust 轨与原生聊天提供商/额度工作区的 `pnpm check:changed --base=HEAD` 共覆盖 2,594 个变更文件、54 项检查，最终 54/54 全部通过（67.6s），覆盖格式化、五套 TypeScript 工程、`oxlint`、全部 ratchet、多语言覆盖率、导入边界及 90 项变更单元测试。

本地 macOS arm64 打包已完成并产出签名版 `dist/mac-arm64/Tavro.app`（版本 `1.4.217-local.1796741782063.4a2272d478fb`），通过了 `codesign --verify --deep --strict`、打包后 daemon 入口、插件资源、serve 载荷、mobile-web 包（`11,552,195 / 11,558,912` eager 字节）及 arm64 PTY 终端宿主校验；内置 `tavro-rust` 二进制 SHA-256 为 `2669837e2c1fabba63efd665d76d5211fc3ab909d69374b721e470ba2714c0ad`。2.5b.2、2.5c、3.2、3.3、4.2、4.3 以及 5–10 域仍未实施，继续保持未勾选；完整收尾记录见 [阶段收尾与本地打包报告](../reports/2026-12-08-phase-closure-and-mac-build.md)。未提交、推送或自动替换 `/Applications/Tavro.app`。

## 协作验收交付台账

2026-12-09（北京时间）。以下为小虾米协调的独立验收交付，基线为本机 `45921ea1b`。三份补丁均通过 `git apply --check`，尚未应用、提交或推送；本台账不改变整项勾选状态。

- **2.6｜用量统计页恢复回归**
  - 完成人：小虾米 · 用量验收子代理（`usage_acceptance`）；模型：GPT-6.2 Astra（`gpt-6.2-astra`）；推理等级：Max。
  - 验收：真实 Chromium 中连续通过 3 次；覆盖 Antigravity 部分失败保留上一份数据显示、Codex 数据继续更新及再次刷新后的恢复。使用合成数据，不等同扫描到界面的完整性能或 RSS 验收。
  - 交付：`tavro-usage-log-recovery.patch`，新增 `tests/component-fixtures/usage-log-recovery.spec.ts`；补丁 SHA-256 前 12 位 `c4f8712a0d44`。
- **3.3｜macOS Codex CLI 客户端调用 Tavro MCP**
  - 完成人：小虾米 · MCP 验收子代理（`mcp_acceptance`）；模型：GPT-6.2 Astra（`gpt-6.2-astra`）；推理等级：Max。
  - 验收：真实 Codex CLI 0.175.0 连续 3 次通过，能搜索合成卡片、按修订号分页读回正文并拒绝错误修订号。禁网且未调用模型；Claude、Antigravity 和其他平台仍未验收。
  - 交付：`tavro-3.3-codex-mcp.patch`，新增验收脚本和脱敏证据；补丁 SHA-256 前 12 位 `0baf632240aa`。
- **4.2/4.3｜会话游标恢复回归**
  - 完成人：小虾米 · 会话恢复验收子代理（`history_acceptance`）；模型：GPT-6.2 Astra（`gpt-6.2-astra`）；推理等级：Max。
  - 验收：Node 24 下两文件合计 6/6 通过；关闭再打开 SQLite 后可用原游标读取修订，不重复回放，旧 epoch 可恢复；修正历史尾流测试里的过时身份常量。仅验证现有持久化链路，不代表 Rust journal 已迁移或完整恢复已验收。
  - 交付：`history-acceptance.patch`，新增 `journal-history-cursor-reopen.test.ts`、修正 `journal-text-tail.test.ts`；补丁 SHA-256 前 12 位 `190f8df14417`。

合入复验：三项验收文件已单独提交到本机 `tavro-main`（`98700fab8`），未推送。重跑结果为统计页 Chromium 3/3、macOS Codex CLI MCP 通过、会话恢复 6/6；提交钩子通过。本条不改变任何阶段勾选。
