# Tavro 性能实测与 Rust、Grok Build 方案评估

日期：2026-12-04。范围：R97 性能诊断、语言边界与技术复用评估。

## 1. 一句话结论

现有证据支持先优化数据处理和传输边界，暂不支持把 Tavro 整体改写为 Rust。真实缓存下的用量查询已经较快，大数据压力下仍能看到重复聚合和对象复制成本；这些成本不会因换语言自动消失。完整桌面的启动、长期内存与输入延迟尚未测成，不能宣称已经找到所有卡顿根因。

## 2. 做完了什么

### 本机实测

本轮使用 Apple M4 Max、36 GiB 内存、Node 24.22.3。源码基准调用生产模块；压力数据为合成数据，真实历史只读，证据不保存聊天内容、账号、文件清单或用户数据。不同场景的时间不能相加当作整机耗时。

真实历史测量覆盖已有来源缓存列出的固定文件集，排除目录发现、写盘与界面 IPC。冷扫指应用来源缓存为空，操作系统文件缓存未清除。扫描每种场景一轮，快照为三轮中位数。

| 实际数据场景                                            | 本轮结果 | 说明                        |
| ------------------------------------------------------- | -------: | --------------------------- |
| Codex 789 个文件、约 1.69 GB，空来源缓存扫描            | 3,536 ms | 扫描期间两个文件增长        |
| 同一文件集，使用已有来源缓存                            |   116 ms | 复用 784 个文件             |
| 同一文件集，复用刚完成的扫描结果                        |    16 ms | 复用全部 789 个文件         |
| Claude 194 个文件、约 590 MB，空来源缓存扫描            |   712 ms | 输入稳定                    |
| 同一 Claude 文件集，已有来源缓存                        |  2.97 ms | 聚合校验一致                |
| 实际 Codex 缓存，6,895 个用量事件，生成 24 小时图表快照 |  5.38 ms | 仅查询函数；输出约 14.5 KiB |

Codex 来源缓存读取另耗时 135 ms，Claude 为 28 ms，未计入扫描计时。两类用户缓存均未被修改；Codex 输入有增长，因此不以跨阶段哈希证明全部数值等价。当前真实查询未复现用户描述的数秒停顿。

合成压力测试补充了规模扩大的情况。下表均为三次中位数；用量日志对照运行保存的旧实现与当前实现，280 组输入输出完全相同。这些是模块数据，不是全 App RSS、界面帧时间或实际模型响应时间。

| 压力场景                                                        |                                     本轮结果 | 含义                                              |
| --------------------------------------------------------------- | -------------------------------------------: | ------------------------------------------------- |
| 10 万条乱序记录，取最近 200 条，旧 JS／当前 JS                  |                             385.85／11.62 ms | 既有算法优化约快 33 倍                            |
| 上述场景采样临时堆增量，旧／当前                                |                              49.27／3.33 MiB | 不是进程峰值或常驻内存                            |
| 10 万条 JSONL 用量记录，当前完整解析                            |                                    309.29 ms | 输入 19.26 MiB；保留堆增量约 42.06 MiB            |
| 解析结果中的 sessions 与 dailyAggregates 做一次 structuredClone |                                     87.01 ms | 对应 JSON 41.96 MiB；复制后保留堆增量约 34.30 MiB |
| 10 万条事件生成完整 24 小时图表快照                             |                                    335.17 ms | 函数末堆增量约 103.84 MiB；输出仅约 12.9 KiB      |
| 8,192 组工具调用的会话投影及全部工具配对                        | 首次 12.71–20.88 ms；同输入重复 2.57–3.05 ms | 三种形态；不含 React、DOM、Markdown 绘制          |

对象复制是同进程 structuredClone 实验，用来估计数据形态的复制成本，未测真实 Electron IPC。解析在 Node 中持续让出事件循环，本轮最大定时器漂移的中位数约 2.65 ms；同步复制为 87.26 ms。Tavro 的生产扫描已经放在 worker 中，不能把实验漂移当作桌面主线程实际卡顿。

10 万条是压力数据，比当前实际缓存大得多。新日志算法仍受输入顺序影响：一个会话内按时间递增的 10 万条真实解析结果，选最近 200 条约 28.72 ms；其采样临时堆增量约 55.27 MiB，但返回结果的保留堆增量约 0.08 MiB。因此不能只挑乱序样本就宣称分配问题全部解决。

### Grok Build 的提升来自哪里

用户提到的名称应为 Grok Build。其 [2026-11-30 官方公告](https://grok.com/news/cursor-is-now-grok-build)明确说重写了 Agents Window，重点是把重计算放到独立 worker、让渲染线程优先响应输入，并解除 Agent 界面对 IDE 的 VS Code 内部结构的依赖。公告称响应性提升 3 倍、加载更快且内存更少；这是厂商声明，本轮没有复现其基准，也没有取得测试方法。

[公开仓库 README](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/README.md)说明开源的是 Rust CLI/TUI 和 Agent runtime。实际读取的公开提交为 `2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8`，提交日期 2026-09-29，早于桌面重写公告。它不能充当新版桌面 Agents Window 的源码，也不能证明桌面 3 倍收益来自 Rust。

已核对可研究的源码：`xai-fuzzy-file-search` 用后台线程维护目录扫描与 nucleo 匹配，返回 top-K；`xai-grok-session-search` 用可重建 FTS5 索引、增量 upsert 和统一的 SessionSource／ContentExtractor 接口。源码位置、版本和 blob 哈希见[外部来源记录](assets/2026-12-04-performance-language-audit/external-sources.json)。未把这些模块导入 Tavro。

### Tavro 可以借用的方案

Tavro 已有独立用量 backend、扫描 worker、会话增量投影、虚拟列表以及 FTS5／BM25 搜索。应在这些实现上优化，不能把 Grok 已有的概念当作 Tavro 完全缺失的功能，再建立一套重复服务。

| 优先级 | 建议                                                                                 | 当前证据与验证目标                                                                                  |
| ------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| 优先   | 在现有用量服务中按数据版本、主机、筛选范围和时间窗口缓存图表投影；明细按页查询       | 压力样本每次聚合 335 ms，结果只有约 13 KiB；要求同版本查询复用、变化后正确失效                      |
| 优先   | 收紧扫描 worker 与用量服务的返回数据，把大明细保留在唯一数据所有者，传摘要或按页数据 | 现协议返回完整 sessions，包含事件数组；用真实数据测发送量、复制时间及两端内存，保留远程协议能力协商 |
| 次优先 | 先补长会话下输入、切换、流式更新的完整 CPU／帧分析，再移动剩余同步投影               | 已有投影缓存和虚拟列表有效；本轮纯投影未复现数秒卡顿，不能先猜一个新渲染架构                        |
| 次优先 | 给 Code 模式区分“快速保留”与“安全休眠”，评估隐藏后的编辑器及扩展宿主内存             | 当前隐藏通过 visibility 保留 iframe；只在无脏文件、无终端／调试工作且状态可恢复时释放，先测后改     |
| 有条件 | 针对仍占主要 CPU 的 JSONL 解析、文件匹配或索引内核做 Rust 小范围对照                 | 必须比较相同语义、同一数据与完整调用成本；不改 UI 和 Agent 调度权威                                 |

第一、二项不要求 Rust。Node 官方将 worker 用于 CPU 密集工作，并明确 I/O 密集任务不一定因此受益；Electron 官方也建议避免阻塞主线程和渲染线程。参见 [Node 24 worker 文档](https://nodejs.org/download/release/v24.22.2/docs/api/worker_threads.html)和 [Electron 性能指南](https://www.electronjs.org/docs/latest/tutorial/performance)。

第三、四项是待验证的优化方向，没有声称已经测出 Code 模式实际占用多少内存。Grok 公告描述的 UI 与 IDE 解耦方向适合作为参考，但 Tavro 已把原生会话与 Code 工作台分开，现阶段更需要检查加载和释放边界。

### Rust 是否值得引入

Rust 值得用于经剖析证实的计算热点，但目前没有同语义 Rust 原型，因此本轮不提供“换 Rust 后能快几倍”的数字。即使解析更快，若完整结果仍变成数十 MiB 的 JS 对象，数据复制、对象保留及后续聚合仍要付费；后台语言替换也不等于移除了 Chromium、编辑器或扩展进程。

建议先在原 worker 接口后方做一个独立解析内核试验，保留窗口、去重、续读、账号及工作区归属语义。Node-API 模块和独立 helper 都应计入调用、编解码、进程基线与回收成本；不能只比较一段 JSON.parse 与一个简化 Rust 循环。复用既有进程所有权、取消、超时和错误路径，不新增调度器。

建议的试验准入线是：完整冷扫至少快 2 倍或峰值内存下降至少 30%，同时热缓存刷新、首次启动与输入响应无退化。这是本轮提出的验收目标，不是已实现的收益。跨平台打包、远程部署、许可证与维护成本也需计入；保持已有的单一数据权威。

Grok 仓库第一方代码为 Apache-2.0，仍须检查具体文件和第三方声明。其文件搜索在线程无法创建时有返回空结果的降级策略，与本仓“错误必须显式”的规则不同，不能整段照搬。现有 Tavro 会话索引已有 FTS5 和增量写入，应先借鉴边界与生命周期，避免再建索引。

## 3. 没做完什么

本轮未取得完整 App 的启动、全进程 RSS、长期泄漏、Code 模式开关内存或真实长会话输入延迟。隐藏隔离启动连续两次被自动权限审核以超时返回拒绝，命令没有执行；沙箱内 ps 也报 operation not permitted。用户已有授权，本轮没有要求再次输入命令或重复授权；需要系统执行通道恢复后才能补测。[阻塞记录](assets/2026-12-04-performance-language-audit/desktop-blocker.json)

对应的隔离启动脚本已备好，但没有成功运行记录，不作为桌面验收。没有调用付费模型、恢复真实任务、修改真实缓存或安装应用；前一轮安装状态不因本轮研究而改变。本轮只增加诊断程序、原始结果与报告，不将上述建议冒充已实施的性能修复。

## 4. 证据

证据均保存在仓内。模块测量记录生产依赖图的源码哈希，脚本可重复运行；输出只包括统计、大小、时延和摘要。

三份诊断脚本的格式与语法检查通过；最终门禁没有报告本轮脚本的 lint 或类型风格错误。门禁覆盖当时全工作区的 562 个改动文件，耗时 52.906 秒，46 项中 26 项失败，不能视为全仓通过。桌面 Node／Web／CLI／Bot 类型检查通过，关联测试 112 过、1 个既有 Bot 提示句末句号断言失败；其余失败涉及其他改动和现有全仓基线，本轮没有扩大范围修复。

- [诊断脚本检查](assets/2026-12-04-performance-language-audit/script-checks.json)、[最终门禁日志](assets/2026-12-04-performance-language-audit/gate-final.txt)与[退出状态](assets/2026-12-04-performance-language-audit/gate-final-result.json)。
- [证据完整性与生产源码哈希核对](assets/2026-12-04-performance-language-audit/validation.json)。该核对只证明证据和受测源码对应，不代表桌面性能或全仓门禁通过。
- [日志旧／新对照与 280 组等价校验](assets/2026-12-04-performance-language-audit/usage-event-log-benchmark.json)。
- [解析、对象复制与会话投影的 15 组原始样本](assets/2026-12-04-performance-language-audit/module-profile.json)及[程序](assets/2026-12-04-performance-language-audit/profile-modules.mjs)。
- [快照生成的 12 组样本](assets/2026-12-04-performance-language-audit/snapshot-profile.json)及[程序](assets/2026-12-04-performance-language-audit/profile-snapshots.mjs)。为避免启动持久化生命周期，程序用 Babel AST 原样提取生产 getSnapshot 方法及依赖，未重写查询算法。
- [Codex 只读扫描](assets/2026-12-04-performance-language-audit/codex-scan.jsonl)与[Claude 只读扫描](assets/2026-12-04-performance-language-audit/claude-scan.jsonl)。
- [尚未执行成功的隔离桌面采样脚本](assets/2026-12-04-performance-language-audit/profile-app.mts)与[外部资料版本](assets/2026-12-04-performance-language-audit/external-sources.json)。

## 6. 怎么自己复核

前置条件为本仓依赖、Node 24 与 pnpm 12.18.0。下面是复核入口，不要求用户替 Agent 操作。第一条使用合成数据；第二条还只读本机既有 Codex 用量缓存。每个后端测量进程设置 60 秒硬超时。

```sh
cd /Users/dragonfly/codeproject/Dravion
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
evidence=docs/reports/assets/2026-12-04-performance-language-audit
timeout 60 node --expose-gc "$evidence/profile-modules.mjs"
timeout 60 node --expose-gc "$evidence/profile-snapshots.mjs"
timeout 60 node --expose-gc docs/reports/assets/2026-12-04-quota-continuation-performance/usage-event-log-benchmark.mjs > /private/tmp/tavro-usage-log-recheck.json
node docs/reports/assets/2026-12-03-usage-refresh-performance/build-benchmark.mjs docs/reports/assets/2026-12-03-usage-refresh-performance/benchmark.mts /private/tmp/tavro-usage-readonly-recheck.cjs
TZ=Asia/Shanghai timeout 60 node /private/tmp/tavro-usage-readonly-recheck.cjs codex
TZ=Asia/Shanghai timeout 60 node /private/tmp/tavro-usage-readonly-recheck.cjs claude
```

隐藏桌面采样需可执行系统应用的环境，使用独立 home 和 profile、1440 × 960 视口，无可见窗口，finally 关闭测试应用与其 daemon。其默认结束点是页面非空且 preload API 可用，不能等同于已有工作区完全就绪；脚本头部及输出明确其测量口径。

## 7. 参考

本轮只评估 R97 的性能与复用边界，没有新增架构决策，也没有复制 Grok 私有或公开源码进产品。已有规则与来源继续有效。

- [R97 本轮需求](../requirements.md#r97-performance-language-audit-20261204)、[OT 完成记录](../milestones/OT-desktop.md#performance-language-audit-20261204)及[来源登记](../source-provenance.md#performance-language-audit-20261204)。
- [扫描 worker 协议](../../src/main/usage/scan-worker/usage-scan-worker-protocol.ts)、[用量 backend](../../src/main/backend/backend-entry.ts)、[快照查询](../../src/main/codex-usage/store.ts)。
- [会话增量投影](../../src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-projection.ts)、[虚拟列表](../../src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-transcript-window.ts)、[Code 模式生命周期](../../src/renderer/src/components/code-mode/code-project-session.ts)。

工作保留在 tavro-main，未提交、推送或安装。其他会话已有改动均保留。
