# 第二波性能优化 P1：从启动到能打字（time-to-type）指标与首轮长尾治理

日期：2026-12-15
分支：`cDragonFly69/rust-perf2-p1-time-to-type`（从 `cDragonFly69/rust-all-fixes-and-perf-integration` 的 `d3a1ea926` 切出，本地提交，未推送）
范围：启动三段指标打点、渲染层首屏输入优先编排、主进程非关键初始化延后调度、基准脚本与实测报告。

## 1. 一句话结论

启动指标现在统一采集“窗口可显示、首屏主输入可聚焦、活动会话恢复完成”三段相位，并附带关键子阶段耗时与主线程停顿 CPU 归因。同一份单工作区八终端恢复配置的中位对比显示，`composer_time_to_type` 距 `window_ready_to_show` 的延迟由 935 ms 降到 630 ms（下降 32.6%），首屏输入时已挂载终端实例数由 8 个降到 1 个；首轮长尾的主要可控来源是串行等待工作区 Git 刷新、在输入就绪前一次性挂载全部隐藏终端，以及把同步磁盘预热和磁盘维护任务排在首屏输入之前。高负载主机（loadavg 约 37–66、14 核）导致窗口绝对时间波动较大，本报告保留各轮原始数据，没有抹平波动。

## 2. 指标定义与打点方式

三段核心指标全部采用主进程 `performance.now()` 时钟统一落盘，渲染层事件经既有 `app:startupDiagnostic` 通道上报，因此窗口、输入和会话恢复可以按同一条时间线直接比较。启动诊断仅在 `TAVRO_STARTUP_DIAGNOSTICS=1` 时输出，并新增 `startup-time-to-type` 汇总事件，只有当三段都到达时输出一次，字段包含 `window_ready_to_show_ms`、`session_restored_ms`、`composer_time_to_type_ms` 及其差值。

窗口相位在 `ready-to-show` 回调中记录 `window_ready_to_show`。输入相位由渲染层 `useStartupTimeToTypeMetrics` 观察首屏真实可输入元素，只有节点已连接、非 `inert`/`aria-hidden`、具备可见矩形、可编辑且可聚焦时才记录 `composer_time_to_type`；优先级依次是已聚焦输入、当前活动页的聊天 composer 或终端 xterm 辅助输入框，并附带 `surface`、`activeElementMatched`、`mountedXtermCount` 等字段。会话恢复相位在同一观察器中等待 `workspaceSessionReady`、`hydrationSucceeded`、`terminalStartupRestorationReady` 全部成立，且当前活动终端或原生聊天表面已有可见内容、没有恢复占位符后记录 `session_restored`。

关键子阶段分解保留原有里程碑，并补充了守护进程初始化的分项耗时、恢复状态扫描与 PTY 注册表水合耗时、首个输入优先释放的终端数量，以及主线程停顿的 CPU 占用字段 `maxGapCpuMs`，用来区分主线程真实工作与高负载调度延迟。

## 3. 复测配置与波动根因

复测使用同一份确定性配置：1 个本地 Git 工作区、8 个恢复的终端标签，全部通过 `tests/tools/benchmarks/startup-time-to-type-bench.mjs` 的 `restored-local-tabs` 夹具生成。每轮使用全新的隔离 `HOME`、`userData`、`TMPDIR` 和 `XDG` 目录，保证工作区与会话规模完全一致；第 1 轮记为冷态，后续轮次记为温态。优化前后各跑 6 轮并交替执行以减小主机负载漂移，环境为主机 14 核 Apple M4 Max、Electron 45.4.1、macOS arm64，测量前后 loadavg 分别为 36.83/59.28/65.80 和 60.71/59.95/64.87，宿主本身存在大量并发负载。

基线逐轮拆解确认了四类可控阻塞源。第一，渲染层启动链在会话水合前串行等待 `fetch-hydration-worktrees`，该步骤要拉起 Git 工作树枚举，基线 6 轮耗时 85、109、148、185、305、543 ms，在长尾轮次直接顺延了会话恢复和输入就绪。第二，恢复的 8 个终端在输入就绪前一次性创建 xterm 实例，基线每轮 `composer_time_to_type` 时 `mountedXtermCount` 均为 8，水合完成到输入就绪相差 181–467 ms（中位 388 ms）。第三，主进程的 agent launch 记录预热在 `did-finish-load` 后固定 1500 ms 触发，源码注释记录的同步磁盘工作为高负载下 95–280 ms，在长轮次里恰好落在首屏输入前；首屏后的磁盘维护、Provider 维护、Codex 状态库回填和 MCP 文件同步也在 `ready-to-show` 就启动，早于或紧邻输入就绪。第四，主线程停顿在长尾轮次达到 505 ms，但同窗口 CPU 占用仅 85 ms，说明它混合了主线程工作与宿主调度饥饿；优化后停顿时长 p95 与最大值均下降，但没有为零。

## 4. 优化改动与延后清单

工作区 Git 刷新改为安全条件下的非阻塞并行。启动水合先判断持久化工作区是否仍能被当前目录状态完整接受；满足条件时立即继续会话水合与终端恢复，同时把 Git 定时刷新留在后台运行并保留错误日志，否则保持原有串行等待。这样不会在活动工作区缺失或目录权威扫描可能拒绝持久化工作区时抢先水合，同时把实测 85–543 ms 的等待移出输入关键路径。

隐藏终端面板延后到首屏输入就绪之后挂载。渲染层新增 `useStartupInputPriorityHold`，在启动门禁打开后只立即挂载活动终端，其余隐藏终端继续受既有挂载限制管理，直到主输入可聚焦或 2 秒兜底定时器触发才放行；释放后原有冷激活与 parked watcher 逻辑接管。实测表明优化前输入就绪时 8 个 xterm 已全部挂载，优化后 6 轮输入就绪时均为 1 个，输入后 1 秒复查为 8 个实例且 7 个隐藏实例处于 `inert`，活动输入框保持聚焦。

主进程延后任务新增“首个输入就绪”触发源。`composer-time-to-type` 信号由渲染层主输入聚焦或诊断观察器首次确认可输入时发出，经 `app:rendererInputReady` 通知主进程；`deferred-startup-task` 增加 `composer` 触发类型与 `deferUntilComposerTimeToType`，同一任务名重复注册会先取消旧任务，退出时继续由既有 `cancelAllDeferredStartupTasks()` 统一取消包括已排队任务在内的全部任务。agent launch 记录预热由 `did-finish-load + 1500 ms` 改为输入就绪后执行，桌面兜底 5 秒、无窗口 serve 兜底 1.5 秒。原先在 `ready-to-show` 立即执行的 6 项磁盘维护任务整体迁到输入就绪后执行，兜底 15 秒，同时把 Provider 维护放行时机移到输入就绪之后，使 Codex 状态库回填与 MCP 文件同步不再与首屏输入竞争。插件市场抓取并发、多会话恢复同步分页、`foldToolMessages`、侧边栏界面与 `/Applications/Tavro.app` 均未改动。

## 5. 优化前后同配置对比

每个二进制各 6 轮使用完全相同的夹具与隔离方式，以下表格单位为毫秒；“输入前挂载终端”为 `composer_time_to_type` 事件记录的 `mountedXtermCount`。优化后第 2–6 轮中主输入先于最后的会话恢复收尾完成，差值在 1–155 ms 之间，因为活动终端在重连发布工作区会话后即可挂载并聚焦，而 `session_restored` 仍等待重连后的恢复收尾与状态发布完成。

优化前（基线 `d3a1ea926` 加同一套指标打点）：

| 轮次 | 冷/温 | window_ready_to_show | hydration_done | session_restored | composer_time_to_type | 窗口到输入 | 输入前挂载终端 | 工作树刷新 | 最大主线程停顿 |
| ---- | ----- | -------------------: | -------------: | ---------------: | --------------------: | ---------: | -------------: | ---------: | -------------: |
| 1    | 冷    |                 2685 |           3428 |             3867 |                  3867 |       1182 |              8 |        305 |            157 |
| 2    | 温    |                 2364 |           3043 |             3224 |                  3224 |        860 |              8 |        148 |            155 |
| 3    | 温    |                 1736 |           2283 |             2671 |                  2671 |        935 |              8 |         85 |            172 |
| 4    | 温    |                 5189 |           6330 |             6796 |                  6797 |       1608 |              8 |        543 |            505 |
| 5    | 温    |                 1822 |           2452 |             2644 |                  2645 |        823 |              8 |        185 |            127 |
| 6    | 温    |                 1795 |           2540 |             2948 |                  2948 |       1153 |              8 |        109 |            162 |

优化后：

| 轮次 | 冷/温 | window_ready_to_show | hydration_done | session_restored | composer_time_to_type | 窗口到输入 | 输入前挂载终端 | 工作树刷新 | 最大主线程停顿 |
| ---- | ----- | -------------------: | -------------: | ---------------: | --------------------: | ---------: | -------------: | ---------: | -------------: |
| 1    | 冷    |                 2153 |           3017 |             3355 |                  3356 |       1203 |              1 |         78 |            130 |
| 2    | 温    |                 1793 |           2517 |             2516 |                  2402 |        609 |              1 |        109 |            127 |
| 3    | 温    |                 2956 |           3650 |             3649 |                  3529 |        573 |              1 |        128 |            222 |
| 4    | 温    |                 3277 |           4042 |             4042 |                  3907 |        630 |              1 |        139 |            234 |
| 5    | 温    |                 2202 |           3116 |             3115 |                  2994 |        792 |              1 |        285 |            160 |
| 6    | 温    |                 1878 |           2959 |             2959 |                  2808 |        930 |              1 |        359 |            191 |

按同一统计口径汇总（单位毫秒，最小/中位/p95/最大）：

| 指标                               | 优化前                    | 优化后                    | 变化说明                                           |
| ---------------------------------- | ------------------------- | ------------------------- | -------------------------------------------------- |
| window_ready_to_show               | 1736 / 1822 / 5189 / 5189 | 1793 / 2153 / 3277 / 3277 | 中位受高负载轮次分布影响上升，p95 与最大下降 36.9% |
| session_restored                   | 2644 / 2948 / 6796 / 6796 | 2516 / 3115 / 4042 / 4042 | 中位受负载影响略升，p95 与最大下降 40.5%           |
| composer_time_to_type              | 2645 / 2948 / 6797 / 6797 | 2402 / 2994 / 3907 / 3907 | p95 与最大下降 42.6%，配对轮次中位差为 -326 ms     |
| 窗口到输入（ready-to-composer）    | 823 / 935 / 1608 / 1608   | 573 / 630 / 1203 / 1203   | 中位下降 32.6%，p95 下降 25.2%                     |
| hydration_done 到 session_restored | 181 / 388 / 466 / 466     | -1 / -1 / 338 / 338       | 活动输入不再等待全部恢复收尾，中位差值为 -1 ms     |
| 主线程最大停顿                     | 127 / 157 / 505 / 505     | 127 / 160 / 234 / 234     | p95 下降 53.7%，最大下降 53.7%；同为高负载噪声指标 |
| 输入就绪时已挂载终端               | 8 / 8 / 8 / 8             | 1 / 1 / 1 / 1             | 隐藏终端延后到输入就绪之后挂载                     |

配对轮次（同一轮次编号前后交替执行）的差值中位数同样支持这一结论：`window_ready_to_show` 差值中位为 -225 ms，`session_restored` 为 -251 ms，`composer_time_to_type` 为 -326 ms，窗口到输入为 -237 ms。配对内仍存在个别轮次反向波动，例如优化后第 3 轮窗口 2956 ms 高于同对基线 1736 ms，这来自宿主 14 核上其他会话的瞬时抢占，报告保留了这些样本而没有剔除。

## 6. 门禁与测试

以下门禁在最终代码上本地执行并通过，均无错误或警告输出：

- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：0 报错。
- `npm run tc:web`：0 报错。
- 全部修改与新增的代码文件执行 `oxfmt --check` 与 `oxlint`：全部通过，0 warning、0 error，新增文件均在 300 行预算内（测试文件沿用 800 行预算）。
- Vitest 9 个相关文件 29 项测试全部通过：`startup-time-to-type-metrics.test.ts` 覆盖三段指标首值语义、差值汇总与事件名前缀归一；`startup-time-to-type-recorder.test.ts` 覆盖主进程记录器首值去重与忽略无关渲染步骤；`startup-time-to-type-readiness.test.ts` 覆盖可输入元素判定、活动终端/聊天 composer 选择、隐藏/禁用/占位符忽略与会话恢复条件；`startup-worktree-refresh-deferral.test.ts` 覆盖安全前置条件与权威扫描等待分支；`hydration-worktree-refresh.test.ts` 覆盖外壳屏障后取消时不再派发 Git 工作树请求；`use-startup-time-to-type-metrics.test.ts` 覆盖指标钩子完成后移除 `focusin` 捕获监听器；`use-startup-input-priority-hold.test.ts` 覆盖切换标签不重置兜底截止时间；`deferred-startup-task.test.ts` 覆盖 composer 触发、不响应水合信号、兜底定时器、重复通知忽略、同名任务替换取消、退出批量清理与排队任务取消；既有 `plugin-marketplace-startup.test.ts` 回归通过。

## 7. 边界、未完成与风险说明

本轮未修改插件市场抓取并发逻辑、多会话恢复同步分页路径、`foldToolMessages`、侧边栏 UI 与 `/Applications/Tavro.app`，也未推送分支。活动终端现在可能在最后的重连后恢复收尾完成前就可输入，这是输入优先编排的结果，`session_restored` 指标仍按完整恢复收尾记录；如果后续产品要求必须等全部结构化会话投影完成后才允许输入，需要再收紧该门禁。窗口与首屏绝对耗时仍高度受宿主负载与 Electron 包体加载影响，本轮只改善了应用可控的串行等待与首屏竞争，没有改变 Electron/Chromium 冷启动成本。未执行整应用安装包重建与真机交互打字验收，基准使用 Electron 开发运行时加生产 `out/` 构建，所有隔离运行均在后台无焦点模式完成。

## 8. 证据与复现

结构化证据位于 [assets/2026-12-15-perf2-p1-time-to-type-startup](assets/2026-12-15-perf2-p1-time-to-type-startup/)：`before.json` 与 `after.json` 保存全部 12 轮的原始诊断事件、三段指标、子阶段耗时、长任务样本、主线程停顿 CPU 归因与聚合统计。

复测脚本位于 [startup-time-to-type-bench.mjs](../../tests/tools/benchmarks/startup-time-to-type-bench.mjs)。在完成 Electron 构建后，可用以下命令复跑同一配置：

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node tests/tools/benchmarks/startup-time-to-type-bench.mjs --label after --rounds 5 --tabs 8 --profile fresh --out /tmp/time-to-type.json
```

单测复核命令：

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/shared/startup/startup-time-to-type-metrics.test.ts \
  src/main/startup/diagnostics/startup-time-to-type-recorder.test.ts \
  src/renderer/src/startup/startup-time-to-type-readiness.test.ts \
  src/renderer/src/startup/startup-worktree-refresh-deferral.test.ts \
  src/main/startup/deferred-startup-task.test.ts
```
