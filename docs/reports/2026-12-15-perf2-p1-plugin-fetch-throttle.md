# 性能优化 P1：插件市场源抓取限并发、TTL 与按需刷新

日期：2026-12-15  
分支：`cDragonFly69/rust-perf2-p1-plugin-throttle`（基于 `cDragonFly69/rust-all-fixes-and-perf-integration` 的 `d3a1ea926` 切出，本地提交，未推送）  
范围：插件市场源同步与抓取调度、并发限制、缓存 TTL、按需刷新去重、退出取消清理、相关 Vitest 单测、实测脚本与报告。

## 1. 一句话结论

本次把插件市场源抓取收敛到单任务有界队列（默认 `maxConcurrency = 1`，可配置），用已持久化的快照 `fetchedAt` 实现 6 小时缓存 TTL，并给每个源加上按源 single-flight 去重与 dispose 取消清理。真实 Git 子进程基准中，首启并发抓取峰值由 8 个进程、55.19 MB RSS 降到 4 个进程、30.38 MB RSS，TTL 命中时自动刷新路径由 2 次 clone、8 个进程降到 0 次、0 个进程；手动刷新 3 次并发由 6 次 clone 降到 2 次，dispose 时队列中 2 个源未再启动且运行中的 Git 子进程全部回收。

## 2. 抓取触发路径与基线表现

插件市场源抓取主要有三类入口。启动延后路径在首屏水合或 15 秒兜底后触发官方源与社区源加种，并执行一次自动刷新；自动刷新路径包括打包态自动更新器（首屏水合后 60 秒及之后每 6 小时）和团队策略对账；按需路径包括打开插件市场、手动刷新按钮、添加源、预览已安装插件更新以及 CLI 目录命令。

- 启动延后路径：`createPluginMarketplaceSeedRunner` 同时发起 `seedOfficialSource()` 与 `seedCommunitySource()`。首次安装时两者各自 `clone`，基线版本没有全局并发上限，两个 `git clone` 同时扇出，每个 clone 又拉起 `git-upload-pack` 和 `git index-pack` 等辅助进程，实测峰值 8 个 Git 及辅助进程。
- 自动刷新路径：自动更新器的 `refreshCatalogs` 原先直接调用 `refreshAll()`，不检查快照年龄，每次启动或 6 小时周期都会对所有源执行 `clone`；团队策略对账把 `MISSING_SNAPSHOT_RETRY_MS`（15 分钟）当成快照最大年龄传入，导致有快照的源也会被频繁判定为过期；启动加种只对缺失快照执行抓取，过期用户源要等其他入口才刷新。
- 按需路径：`refreshSource` 原先用 `refreshChains` 按源串行排队，同一源并发调用会依次再次执行抓取而不是合并请求；`refreshAll` 对全部源并行调用，并发请求数和源数量成正比；手动刷新与打开插件市场都属于即时触发，不能被延迟调度拖住。

基线状态下 `plugin-marketplace-fetch.ts` 已超过 300 行有效行上限（oxlint 报 303 行）；本次拆分 catalog blob 加载逻辑后一并满足 `max-lines <= 300`。

## 3. 临时开销不是内存泄漏

第 16 秒观察到的 8 个进程与约 43 MB 是 `git clone` 及其 `git-upload-pack`、`git index-pack` 等子进程在下载与解包期间的瞬时 RSS，不是主进程 JS 堆泄漏。每次抓取在 `readPluginGitCommit` 的 `finally` 中删除临时 clone 目录，子进程在 clone 与 blob 读取结束后退出；基线基准也确认抓取完成后没有残留进程。

本次优化没有增加持久化的常驻服务或进程，只降低了子进程的并发峰值与重复启动次数。优化后的基准在 dispose 场景记录到取消前有 1 个活动 Git 进程，取消后残留 Git 进程为 0，说明清理路径确实回收了运行中的子进程。

## 4. 实现细节

### 4.1 有界并发调度

新增 `plugin-marketplace-fetch-scheduler.ts`，提供先进先出队列和默认 `PLUGIN_MARKETPLACE_MAX_CONCURRENT_FETCHES = 1`，插件市场服务构造参数可用 `maxConcurrentFetches` 调整。官方源加种、社区源加种、`addSource`、手动刷新、自动刷新、团队策略刷新和更新预览的共同抓取路径都经过 `PluginMarketplaceSourceSync.scheduleFetch` 进入同一调度器。调度器串行执行的粒度为单个源的完整抓取任务（包含 clone/fetch 与后续 `ls-tree`、`cat-file`），因此任一时刻只会有一个源的 Git 进程树在运行。

### 4.2 TTL 与持久化同步时间

新增 `plugin-marketplace-refresh-policy.ts`，定义 `PLUGIN_MARKETPLACE_REFRESH_TTL_MS = 6 * 60 * 60 * 1000`，与自动更新器 6 小时周期对齐；`PLUGIN_MARKETPLACE_MISSING_RETRY_MS = 15 * 60 * 1000` 用于没有可用快照的失败重试窗口。每个源上次成功同步时间继续使用既有持久化的快照字段 `fetchedAt`，保存在 `marketplaces/snapshots/<sourceId>.v2.json` 中，没有改动快照结构，旧版本快照可直接兼容读取。成功写入快照时使用服务时钟写入 `fetchedAt`，因此跨进程重启后仍能判断 TTL。

自动刷新传入 `{ force: false }`：启动延后加种在官方源和社区源处理完之后执行一次自动刷新，自动更新器的 `refreshCatalogs` 也改为 `refreshAll({ force: false })`，插件市场打开时的 stale 刷新与团队策略对账统一使用 6 小时 TTL。快照仍在有效期内时直接返回缓存状态，不进入调度队列也不拉起 Git 进程；快照过期或首次缺失时才自动抓取。抓取失败后在内存中记录 `lastAttemptAt`，在对应的重试窗口内避免重复拉起请求。

### 4.3 按需刷新与 single-flight 去重

`refreshSource`、`refreshAll()` 默认保持强制刷新语义，手动刷新和 CLI 命令不需要改调用方式；`refreshSourceShared` 继续服务更新预览的短窗口共享。服务内新增按源 `refreshJobs` 映射，`refreshSource`、`refreshAll` 与 `addSource` 对同一源并发调用时共享同一个 Promise，重复点击或同时刷新多个入口只产生一次 Git 抓取；`force` 刷新会绕过 TTL，在缓存仍新鲜时立即拉取并更新 `fetchedAt`。打开插件市场时仍会取消延后任务并立即加种与刷新过期源，团队策略与自动更新只受 TTL 与并发上限约束。

### 4.4 退出与取消清理

`PluginMarketplaceFetchScheduler.dispose()` 会标记关闭、拒绝队列中所有尚未启动的任务，并通过 `AbortController` 向正在运行的任务发送取消信号；`PluginMarketplaceService.dispose()` 转发该操作并等待运行任务结束。取消信号经 `fetchPluginMarketplace` 传入 `readPluginGitCommit`、`runBoundedDownload` 和 `runPluginGit`，沿用 `terminationBarrier` 等待子进程树退出；catalog blob 的 `ls-tree`、`cat-file` 调用也传入该信号，并在 abort 时向上抛出而不是吞成读取失败。

退出流程在 `desktop-core-shutdown.ts` 的插件停止阶段调用服务 `dispose()`，并把名为 `plugin-marketplace-fetches` 的 Promise 加入退出收尾列表；原有 `abortPluginGitForShutdown()` 继续保持退出时全局中止插件 Git 的语义。取消导致的 `AbortError` 在服务层直接抛出，不写入源错误状态。

## 5. 实测对比

### 5.1 基准方法

基准脚本位于 `config/scripts/performance/skills-plugins/plugin-marketplace-throttle-benchmark.ts`，夹具与采样器位于同目录的 `plugin-marketplace-throttle-fixture.ts` 与 `plugin-marketplace-throttle-scenarios.ts`。夹具在临时目录创建一个含 `tavro-marketplace.json`、1 MB 随机填充文件与 300 个小文件的仓库并克隆出官方、社区和额外源的 bare 仓库；PATH 前置一个只做 URL 重写的 shell shim，把固定 HTTPS URL 重写到本地 `file://` 仓库并委派给系统真实 Git，因此测量的是真实 Git 及其辅助进程。探针脚本记录每次 Git 命令，采样器约每 2 ms 用 `/bin/ps` 统计当前测试进程的所有 Git 后代进程数量与 RSS 总和。

基线 JSON 由父提交 `d3a1ea926` 上的代码运行 `--mode before` 生成，优化后 JSON 由本次代码运行 `--mode after` 生成；两次运行主机 `loadavg` 均约 54 到 65，属于高负载环境，耗时仅作参考，进程数与瞬时 RSS 峰值用于对比。原始数据见 [benchmark-before.json](assets/2026-12-15-perf2-p1-plugin-fetch-throttle/benchmark-before.json) 与 [benchmark-after.json](assets/2026-12-15-perf2-p1-plugin-fetch-throttle/benchmark-after.json)。

### 5.2 优化前后对比

| 场景 | 优化前 Git 抓取次数 | 优化后 Git 抓取次数 | 优化前进程峰值 / 瞬时 RSS 峰值 | 优化后进程峰值 / 瞬时 RSS 峰值 | 结果说明 |
| ---- | ------------------: | ------------------: | -----------------------------: | -----------------------------: | -------- |
| 隔离首启（官方与社区源首次加种） | 2 | 2 | 8 / 55.19 MB | 4 / 30.38 MB | 并发 clone 变为串行，进程峰值下降 50%，RSS 峰值下降 45% |
| 首启命中 TTL（持久化快照仍新鲜） | 0 | 0 | 0 / 0 MB | 0 / 0 MB | 两次都不启动 Git；优化后自动刷新阶段也保持 0 |
| 自动刷新路径命中 TTL（自动更新器等价入口） | 2 | 0 | 8 / 55.78 MB | 0 / 0 MB | 缓存有效期内跳过全部自动 clone |
| 自动刷新路径快照过期 | 2 | 2 | 8 / 55.84 MB | 4 / 27.94 MB | 过期仍自动拉取，但单源串行 |
| 手动刷新 3 次并发 | 6 | 2 | 8 / 61.72 MB | 4 / 28.09 MB | 按源 single-flight 将 6 次抓取合并为每源 1 次 |
| TTL 内单源按需刷新 | 1 | 1 | 1 / 6.73 MB（采样受限） | 4 / 27.97 MB | 两次都立即执行 1 次 clone，`fetchedAt` 均推进，未发生功能退化 |
| 3 源刷新后取消 / dispose | 3 次启动，2 个队列任务无法跳过 | 1 次启动，2 个队列任务跳过 | 取消前活动 Git 进程未记录，取消后 0 | 取消前 1 个活动 Git 进程，取消后 0 | 优化前没有队列取消语义；优化后队列全部取消、运行进程回收、任务以可捕获的取消结束 |

首启耗时从优化前的 1333.81 ms 增加到优化后的 2296.48 ms，这是把两个 clone 从并行改为串行换取进程与内存峰值的代价；在高负载主机上耗时波动明显，后续如需要可在 `maxConcurrentFetches` 上做配置权衡。自动刷新命中 TTL 的场景从 592.53 ms 与 2 次 clone 变为约 1 ms 与 0 次 clone。

## 6. 测试与门禁

新增 `src/main/plugins/catalog/plugin-marketplace-source-sync.test.ts`（13 项）、`src/main/plugins/catalog/plugin-marketplace-refresh-policy.test.ts`（2 项）并扩充 `plugin-marketplace-startup.test.ts`（6 项），覆盖默认并发上限为 1、配置并发上限为 2、TTL 内跳过与过期后重新抓取、并发按需刷新 single-flight 与强制刷新绕过 TTL、非强制任务进行中时强制刷新等待后执行及失败或取消清理、时钟回拨后快照与重试窗口均判定过期、跨新 Store 实例的持久化快照 TTL、坏快照与缺失快照目录降级重抓、退出取消静默不告警、dispose 拒绝队列任务并中止运行中抓取的取消信号。所有用例调用真实 `PluginMarketplaceService` 与 `PluginMarketplaceStore` 并使用临时目录，仅注入可控 fetcher。

最终代码状态下已执行的门禁结果如下。

- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 报错。
- `oxlint` 覆盖全部修改与新增的 20 个源码、测试、脚本文件：通过，0 警告 0 报错，`plugin-marketplace-fetch.ts` 等文件满足 `max-lines <= 300`。
- `oxfmt --check` 覆盖同一组 20 个文件：通过，格式一致。
- `vitest run` 运行 `plugin-marketplace-source-sync.test.ts`（13 项）、`plugin-marketplace-refresh-policy.test.ts`（2 项）、`plugin-marketplace-startup.test.ts`（6 项）与 `plugin-git-shutdown.test.ts`（1 项）：4 个测试文件、22 项全部通过。
- 既有 `plugin-marketplace-team-policy.test.ts` 在父提交 `d3a1ea926` 上已存在同一项断言失败（第三段期望隐藏官方源但实际返回），本次未修改该无关测试；该失败不是本工单引入。

未修改 `foldToolMessages`、启动三段打点、多会话恢复同步分页、侧边栏 UI、`/Applications/Tavro.app`；未推送远端；本地提交前 `git status` 仅包含本工单文件。

## 7. 证据与边界

结构化基准数据与门禁命令原始输出位于 [assets/2026-12-15-perf2-p1-plugin-fetch-throttle](assets/2026-12-15-perf2-p1-plugin-fetch-throttle/)，其中包含前后两份 `benchmark-*.json` 与 `gates.txt`。基准脚本在临时目录运行，结束后清理夹具；报告中的数字来自上述 JSON 原始记录。真实 Electron 安装包的整应用启动复测不在本工单范围内，本报告结论基于组件级服务调用与真实 Git 子进程基准。

## 8. 复审加固

独立只读审查提出的 2 个 P1 与 2 个 P2 已逐项修复并补充回归测试。单飞任务记录改为 `{ promise, force }` 并拆到 `plugin-marketplace-refresh-jobs.ts`，当强制刷新遇到正在进行的非强制任务时会先等待其结算再执行真正抓取，多个强制调用者共享同一后续任务，前序任务成功、失败、取消或 dispose 后都能清理映射并正确传播取消。

时钟回拨处理新增 `isWithinFreshnessWindow`，所有 TTL 与重试窗口判断都要求年龄非负且小于窗口，快照或失败时间在未来的情况下安全降级为需要重新抓取；`plugin-marketplace-stale-refresh.ts` 的快照新鲜度与尝试重试窗口同步使用该判断。持久化 TTL 单测改为每次启动重新创建 `PluginMarketplaceStore` 从磁盘反序列化 `fetchedAt`，并补充快照损坏与快照目录被删除后的自动重抓测试。启动加种与刷新路径的 `catch` 对取消类 `AbortError` 静默返回，新增退出取消期间 `console.warn` 不被调用的回归测试，正常失败仍保持原有告警日志。加固后基准脚本关键场景复跑通过，限并发、TTL 与按需去重的实测行为保持一致。
