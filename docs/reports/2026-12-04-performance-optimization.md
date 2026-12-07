# Tavro 性能优化与内存来源验证

日期：2026-12-04。范围：R97 性能实测后的实施，按图表、扫描传输、长会话、Code 闲置资源、Rust 评估的顺序推进。

## 1. 一句话结论

已减少图表重复计算、刷新时的大对象复制、长会话无效扫描，以及隐藏编辑器的观察回调；生产构建通过。完整应用的常驻内存采样仍受执行权限审核超时阻挡，所以这次不能给出整个 App 的内存降幅。编辑器自动销毁和 Rust 替换均未启用。

## 2. 做完了什么

**图表复用已有结果。** Codex、Claude、OpenCode、Muse 四类用量服务已接入实例内有界缓存。相同数据、时间窗口、归属范围和数量限制复用统计；扫描状态单独读取，数据数组改变后失效，24 小时窗口跨分钟、日期范围跨日也不会沿用旧结果。不同 provider／host 的 store 不共享缓存。

缓存复用已有 BoundedMap，每个 store 最多 4 份，单份不超过 512 Ki、合计不超过 2 Mi 个 JSON 字符。字符数是容量权重，不能当成实际 JavaScript 堆字节。仅用 WeakRef 跟踪旧输入身份，不让缓存持有上一代完整事件集。

**聚合不再制造不需要的对象。** 小时序列只生成每日统计，不再重建全部会话、模型分组和保留事件副本；小时归属通过读取函数计算，不再给每条事件克隆一个对象。会话摘要保留原口径，同时不复制事件明细。旧生产源码与依赖已按修改前 SHA256 固定，144 组前后结果对照通过。

以下是 10 万条合成事件、固定窗口的 3 次中位数。首次统计不含磁盘扫描，缓存命中不含 IPC 与页面渲染；它们不是用户点击后的端到端延迟。

| 用量服务 | 修改前首次统计 | 修改后首次统计 | 相同查询缓存命中 |
| -------- | -------------: | -------------: | ---------------: |
| Codex    |      270.34 ms |      102.25 ms |         0.024 ms |
| Claude   |      210.58 ms |       88.41 ms |         0.024 ms |
| OpenCode |      275.63 ms |      108.36 ms |         0.025 ms |
| Muse     |      241.00 ms |       97.78 ms |         0.024 ms |

**扫描只回传变化部分。** worker 为会话和每日统计生成内容摘要，后端发送上一轮摘要，接收变化的会话并复用未变对象。删除、重排、相同总量下的内容修正都按完整会话内容识别；worker 重启不依赖另一份常驻报告。公开的远程查询协议不变。

这一步实现了刷新增量传输，没有把全量明细迁入新常驻服务，也没有增加另一套分页协议。现有日志查询已有数量上限，本轮继续复用。后端仍持有当前完整报告，因此不能声称已经消除了历史明细的常驻内存。

真实 worker_threads 的 10 万事件、100 个会话实验如下，每种情况 5 次取中位数。时间包含摘要计算、线程传输和调度，不含磁盘扫描、持久化、worker 启动；负载大小是结果的 JSON 字节数，不是 Chromium IPC 的物理字节计数。

| 情况               |  结果负载 | 接收等待时间 | 主线程函数末堆增量 |
| ------------------ | --------: | -----------: | -----------------: |
| 原全量传输         |  39.70 MB |     87.84 ms |          43.73 MiB |
| 新协议首次传输     |  39.71 MB |    126.12 ms |          43.79 MiB |
| 新协议数据未变     |   8.36 KB |     45.25 ms |           0.08 MiB |
| 新协议单个会话修正 | 405.44 KB |     46.68 ms |           0.51 MiB |

首次传输增加约 47 ms 摘要计算，成本没有隐藏。重复刷新避免大量复制并保留对象身份，图表也能继续命中缓存。并发构建干扰过一次计时，原始样本单独保留，上表使用构建结束后重测的数据。堆增量是函数结束减开始，受 GC 影响，既不是峰值也不是 App RSS。

**长会话减少无效遍历。** 问答投影复用已有修订索引，单行更新读取由 16384 次降到 2 次；8192 行基准中位约 0.041 ms 降到 0.020 ms。没有已结算回合时，直接复用现有空折叠结果，避免为所有历史消息计算最终不会使用的折叠信息。

生产模式的真实组件验证中，8192 行只挂载 12–13 行；83 字符输入至下一帧 P95 为 14.3 ms，输入及 20 次流式更新都没有超过 50 ms 的长任务，切换后草稿保留。四次冷切换的脚本时间由 100.5／83.1／70.6／70.7 ms 降到 85.6／74.5／63.4／62.6 ms；仍有 61–84 ms 长任务。

上述切换是每版一次浏览器运行、连续四次加载新的合成会话，代表观察值，不能当作稳定保证。源码映射确认剩余工作涉及会话投影、列表构造、行度量和虚拟列表清理；合成数据生成单独测得约 1.4–2.1 ms，没有把 fixture 构造成本算成产品根因。

**Code 隐藏时停止无用观察。** 复用现有 source／origin／session 校验后的消息通道，隐藏时断开布局、主题观察器，取消动画帧并清空 DOM 引用；显示时重新连接，立即读取最新状态。30 次模拟变更由 60 次 MutationObserver、29 次 ResizeObserver、39 次布局读取、30 次样式读取降到 0，反复隐藏／显示与页面退出清理通过。

## 3. 内存为什么会大，还有什么未完成

**已证实的临时分配。** 原统计链路会反复创建事件副本、会话分组、小时分组，再按模型重复处理；跨 worker 全量传输又在接收方创建对象。10 万事件压力下，这些副本能产生几十 MiB 的临时堆。上轮的约 104 MiB 指的是这一类函数末堆增量，并不是 Tavro 整个 App 的常驻占用。

**常驻资源仍然存在。** 后端当前报告包含保留事件明细；Code iframe、编辑器状态、扩展以及相关进程在页面隐藏后继续存活。Electron 主进程、页面、GPU／工具进程也需要单独统计。现在可以从源码确认这些资源的生命周期，但没有有效的完整进程采样，不能给它们编造占比，也不能把各处堆增量直接相加。

**完整 App 的内存与启动验证未完成。** 后台隔离启动两次被自动权限审核以超时拒绝，沙箱内执行也报 `Process failed to launch`。先前只读进程枚举没有找到 Tavro.app，这表示当时没有匹配的运行进程，不能解读为 App 占用 0。失败尝试创建的本轮临时配置已删除；有效的完整 App RSS、长期运行曲线仍缺失。

用户此前已经授权后台构建安装，这里不要求再次提供同一授权，也不需要用户复制执行命令。要补齐这一项，需要执行环境能够放行已授权的后台进程；本轮没有替换、删除或打开日常使用的 App。

**没有自动销毁隐藏编辑器。** 对安装的 code-server 4.146.0／VS Code 1.146.0 固定包进行了源码检查：关闭涉及异步存储完成确认，现有 bridge 没有暴露可等待的关闭入口；扩展 API 的当前调试会话也不足以证明没有其他调试任务。当前自动杀进程会存在状态丢失风险，因此只停无用观察，没有启用自动卸载。

安全释放需要在受控 Code runtime 接入完整活动快照、关闭前持久化确认和可验证的恢复流程。此次没有通过修改压缩后的 workbench 包来冒充该能力，用户无需作出额外选择。具体缺口和固定包哈希见 runtime 审计。

**没有引入 Rust。** 本轮实测收益来自减少重复计算与复制，确认存在的交互长任务也仍在 React／会话投影链路。当前没有同语义 Rust 实现的测量证据，检查 PATH 与常见本机安装位置也未找到可用 rustc／cargo；没有为得出结论而安装工具链或拿简化 JSON 解析做替代比较。

因此当前选择是保留现有语言和 worker 边界。剩余 10 万事件冷统计、摘要序列化可以作为进一步原生实验的明确输入，但尚不能宣称 Rust 能降低整 App 内存或已完成语言替换。这一点不阻挡本轮已经验证的产品改动。

## 4. 证据

所有关键结果、脚本、截图与固定基线都保存在仓库报告目录；构建输出留在构建目录，可重新生成，不作为唯一证据。

最终 `check:changed --base=HEAD --timeout=1` 覆盖共享工作区 681 个改动文件，64.39 秒结束：46 项检查中 20 项通过、26 项失败，整体未通过。桌面各目标类型检查通过；关联单测 112 项通过、1 项失败，失败是 `bot-run-turn-watch.test.ts` 预期错误文本缺少实际返回的句末句号。

本轮首次门禁发现的诊断脚本类型写法和 fixture 状态更新副作用已修正，Code 无头浏览器复测通过。最终日志没有本轮 43 个源码／诊断文件的失败条目；这些文件的格式和常规 lint 单独通过。全文件强转检查仍报告生命周期类中一个 HEAD 已存在、未修改的强转，最终增量门禁的强转检查为 0 新问题。

剩余门禁失败还包括其他任务的图表／日志 UI、迁移与阻塞调用基线、国际化、测试收集和导入边界；没有修改这些路径来掩盖失败。首次与最终日志分别保留，不能将本轮定向验证或构建成功表述为全仓通过。

- [图表对照与原始计时](assets/2026-12-04-performance-optimization/snapshot-comparison.json)、[摘要](assets/2026-12-04-performance-optimization/snapshot-comparison-summary.json)、[基线源码清单](assets/2026-12-04-performance-optimization/baseline-source-manifest.json)。包括已知／未知模型、长上下文、多日、归属、修订、窗口移动和当前扫描状态。
- [真实 worker 传输](assets/2026-12-04-performance-optimization/worker-transfer-comparison.json)、[计时摘要](assets/2026-12-04-performance-optimization/worker-transfer-comparison-summary.json)、[缓存容量检查](assets/2026-12-04-performance-optimization/cache-bounds.json)。增量协议的删除／更正／重排／重启及错误 basis 有自动断言。
- [针对性测试](assets/2026-12-04-performance-optimization/targeted-tests.txt)：5 个文件、8 项通过，覆盖用量计费、窗口、缓存失效、协议与持久化边界；[NativeChat 校验](assets/2026-12-04-performance-optimization/native-chat/validation.json)记录性能契约、类型检查、浏览器生产模式和清理。
- [长会话生产前后与 CPU 归因](assets/2026-12-04-performance-optimization/native-chat/production-summary.json)。旧修订数组及对象各 200 个裁剪后全部 GC；四次切换后堆趋于稳定。这不等于对所有 App 使用场景作出无泄漏保证。
- [Code 观察器实测](assets/2026-12-04-performance-optimization/code-mode/observer-profile.json)、[验证记录](assets/2026-12-04-performance-optimization/code-mode/validation.json)、[自动释放的 runtime 缺口](assets/2026-12-04-performance-optimization/code-mode/runtime-audit.json)。该实验不证明编辑器本身已释放内存。
- [生产构建记录](assets/2026-12-04-performance-optimization/production-build.json)、[构建日志](assets/2026-12-04-performance-optimization/production-build.txt)。main／preload／renderer 编译成功，修改的生产文件构建期间哈希稳定，隔离 preload 执行校验通过；没有打包签名或安装。
- [完整应用采样阻塞回执](assets/2026-12-04-performance-optimization/desktop-blocker.json)、[全仓门禁](assets/2026-12-04-performance-optimization/gate.txt)、[门禁结果](assets/2026-12-04-performance-optimization/gate-result.json)。门禁覆盖整个共享工作区，包含其他任务的改动，不能把构建通过等同于全仓门禁通过。
- [最终局部检查](assets/2026-12-04-performance-optimization/final-local-checks.json)、[Code 复测](assets/2026-12-04-performance-optimization/code-mode/recheck/observer-profile.json)、[交付校验清单](assets/2026-12-04-performance-optimization/final-validation.json)。保留生产源码与证据哈希、基线完整性、报告链接和清理结果；诊断 fixture 最后只将修订标注移出 React 状态更新函数，没有再次更改生产逻辑。

下图来自 1280×900、生产 React、合成 8192 行会话的无头浏览器。它验证渲染与输入状态，不是已安装桌面应用截图；测试浏览器和服务器均已关闭。

![长会话生产组件验证](assets/2026-12-04-performance-optimization/native-chat/long-session-production.png)

## 5. 怎么复核

前置条件是仓库现有依赖、Node 24 和 pnpm 12.18.0。以下命令只运行合成数据与针对性验证，不需要模型账号或真实会话；不要与构建并行运行计时脚本。

```sh
cd /Users/dragonfly/codeproject/Dravion
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 node --expose-gc docs/reports/assets/2026-12-04-performance-optimization/snapshot-comparison.mjs --baseline
timeout 60 node --expose-gc docs/reports/assets/2026-12-04-performance-optimization/snapshot-comparison.mjs
timeout 60 node --expose-gc docs/reports/assets/2026-12-04-performance-optimization/worker-transfer-comparison.mjs
node --import tsx docs/reports/assets/2026-12-04-performance-optimization/verify-cache-bounds.mts
timeout 60 pnpm test src/main/usage/scan-worker/usage-scan-projection.test.ts src/main/usage/reporting/range-query/usage-snapshot-cache.test.ts src/main/usage/reporting/range-query/usage-window-accounting.test.ts --maxWorkers=2
```

## 6. 参考与范围

需求记录见 [R97 实施补充](../requirements.md#r97-performance-optimization-20261204)，阶段记录见 [OT 完成记录](../milestones/OT-desktop.md#performance-optimization-20261204)，复用来源见 [源码登记](../source-provenance.md#performance-optimization-20261204)。上一轮 [性能与语言研究](2026-12-04-performance-language-audit.md)保留实际日志只读扫描和外部一手资料，本轮没有重新归因厂商速度宣传。

主要源码位于 `src/main/usage/reporting/range-query/usage-snapshot-cache.ts`、`src/main/usage/scan-worker/usage-scan-projection.ts`、`src/main/usage/rollups/usage-event-aggregation.ts`、`src/shared/native-chat/transcript/messages/structured-agent-question-projection.ts`、`src/renderer/src/components/native-chat/conversation/slots/native-chat-transcript-slots.ts` 和 `src/main/code-workbench/code-workbench-observer-lifecycle.ts`。

改动留在已有 `tavro-main` 工作区，保留其他任务改动；本轮没有提交、推送或新建分支／worktree。
