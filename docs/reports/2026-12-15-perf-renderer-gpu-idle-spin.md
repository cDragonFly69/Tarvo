# 渲染进程与 GPU 空转定位与修复报告

日期：2026-12-15
分支：`cDragonFly69/perf-renderer-gpu-idle-spin`（本地提交，未推送）
范围：受控四组 CPU/FPS 基线、独立 Electron/CDP Trace、最小渲染修复、3 轮复测、恢复窗口与交互回归

## 1. 一句话结论

受控基线确认静止聊天页存在真实空转。改前 GPU 进程中位占用 19.6% 到 21.9%，四组都在持续产生约 30 帧/秒的绘制，即使窗口隐藏或不可见也一样。Trace 把这部分绘制定位到聊天输入区像素伙伴的待机装饰动画：栖息光效 `ag-prism-hab-breath` 的平滑透明度动画让合成器每帧提交，位移动画又在 100ms 节拍上持续触发 CSS 补间。把光效改为 `steps(8,end)` 并去掉像素伙伴的 CSS transform 补间后，四组 GPU 中位降到 2.7% 到 3.2%，渲染进程 CPU 中位下降 45% 到 59%，绘制帧数降到 4 到 7.8 帧/秒，恢复窗口、打字与滚动回归全部通过。

## 2. 做完了什么

**四组受控基准脚本可重复运行。** 新增 `config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-benchmark.mjs` 及同目录夹具、页面探针、汇总和运行时模块。脚本在隔离 profile 与临时仓库上打开同一个静态聊天页（12 轮已完成对话，最后一条为 `IDLE-READY-MARKER`），分别构造前者可见、后者隐藏或不可见的两种窗口状态，以及无工具事件、固定每 250ms 追加一个工具事件（实测 3.97 到 3.99 事件/秒）两种输入；每组先稳定 15 秒，再用 Electron `app.getAppMetrics()` 的累计 CPU 每秒采样 60 秒，四组按轮次轮换顺序交错跑 3 轮。CPU 采样结束后单独做一次 5 秒帧探针，探针开销不计入 CPU 采样。窗口可见组使用 `showInactive()`、1% 不透明度、不可聚焦且不接收鼠标事件，避免抢占桌面或影响日常使用的 Tavro。

**独立 Trace 和交互回归检查脚本落盘。** 新增 `config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-trace.mjs`，在唯一一轮 `visible-idle` 状态下用浏览器级 CDP `Tracing` 与渲染进程 `Profiler` 采集 8 秒全进程 Trace 与函数级 CPU Profile；原始 Trace 47 MB 未入仓库，摘要与关键统计保存在证据目录，脚本保留 `--keep-raw` 选项可重建原始文件。新增 `config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-interaction-check.mjs` 做窗口恢复、消息、未读、权限请求、错误文本、后台事件、打字和滚动验证。

**最小改动消除了像素伙伴的待机合成动画。** 在 `src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js` 生成的栖息光效样式中，把 `ag-prism-hab-breath` 的 `ease-in-out infinite` 改为 `steps(8,end) infinite`，保留光晕呼吸效果，但把每秒刷新次数从显示刷新率降到约 3.3 次。在 `src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.css` 中去掉 `.ag-v2-mascot-actor` 与 `.ag-v2-mini-crab-canvas` 的 `transition: transform`，让像素伙伴按 100ms 的游戏节拍瞬移，避免走位期间每 100ms 重启一次 0.22 秒 CSS 补间并连续驱动合成器。

**补充了针对性回归测试。** 新增 `src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts`，直接加载真实 `dual-mascot-rig.js` 的 `HABITAT_LIGHT_CSS` 并读取真实样式文件，断言栖息光效使用 `steps(8,end)` 且不再使用 `ease-in-out`，以及像素伙伴两个位移元素没有任何 transform 补间。2 项测试全部通过。

## 3. 没做完什么

**没有验证真实模型和真实打包应用。** 基准和交互检查都用隔离 profile、合成聊天记录和本地文件追加重放工具事件，没有启动真实 Claude/Codex 进程、网络请求或 `/Applications/Tavro.app`，也没有重新打包安装包。需要发布包验收时，应在获准的隔离环境重新打包后复测同一脚本。

**最小化状态用隐藏窗口代表。** 脚本使用 `hide()` 表示不可见/最小化态，没有对可见窗口执行真实 OS 最小化，以避免抢占桌面焦点。窗口可见组同样保持未聚焦（安全约束要求不抢用户焦点），因此本报告不覆盖“聚焦与失焦”差异，只覆盖窗口显示与隐藏的差异。

**主进程 P95 仍有环境噪声。** 主进程 CPU 中位在改前后都约为 1.8% 到 2.0%，变化很小；改后可见静止组和部分组的主进程 P95 出现 6% 到 12% 的单秒毛刺，与测量期间本机负载波动一致。Trace 显示问题在合成器和渲染/GPU 侧，本轮没有继续改主进程定时器和后台任务。

**没有覆盖所有像素伙伴配置和所有会话形态。** 基准使用默认 1 个像素伙伴和已完成聊天页；5 个迷你蟹配置、正在流式输出的长输出、真实权限往返、多窗口和其他主题没有纳入四组 CPU 数据，只通过交互检查覆盖了一条合成消息、权限卡片和错误文本路径。

## 4. 证据

### 4.1 四组改前/改后对照

口径说明：CPU 每秒采样一次，中位数 / P95 基于实际采集到的逐秒样本计算。基线四组均为 180 个样本（每轮 60）；候选 visible-events 与 hidden-events 为 180 个，visible-idle 为 173 个（59+54+60），hidden-idle 为 177 个（57+60+60）。候选最长采样缺口约 3.54 秒（visible-idle 第 2 轮最长间隔 3541ms，另有 3321ms 与 1826ms 两处缺口；hidden-idle 第 1 轮最长间隔 2241ms），缺口来自主机高负载下主进程事件循环延迟，缺口两侧的累计 CPU 时间差仍按实际经过时间折算为 CPU 百分比。表中顺序为“中位数 / P95”，单位是单核百分比。FPS 分两种口径：轮均中位是 3 轮 `frames / elapsed` 平均 FPS 的中位数，完整秒桶中位（P95）是每轮只保留完整 1 秒桶、排除尾部不足 1 秒的部分桶后合并求出的中位数与 P95（每轮 5 个完整桶，3 轮合计 15 个）；帧探针在 CPU 采样结束后单独执行，不计入 CPU。窗口可见组改前为 `visible-idle` 与 `visible-events`，隐藏组为 `hidden-idle` 与 `hidden-events`。

| 组             | 指标                                |             改前 |          改后 |                             变化 |
| -------------- | ----------------------------------- | ---------------: | ------------: | -------------------------------: |
| visible-idle   | Main CPU %                          |      1.78 / 5.43 |  2.05 / 12.34 |      中位 +15.2%，P95 受噪声影响 |
| visible-idle   | Renderer CPU %                      |      5.87 / 9.71 |   2.60 / 6.52 |          中位 -55.7%，P95 -32.9% |
| visible-idle   | GPU CPU %                           |    21.40 / 25.62 |   3.16 / 5.98 |          中位 -85.2%，P95 -76.7% |
| visible-idle   | FPS（轮均中位 / 完整秒桶中位，P95） | 30.19 / 30（32） | 7.20 / 7（8） | 轮均中位 -76.2%，秒桶中位 -76.7% |
| visible-events | Main CPU %                          |      2.04 / 5.71 |   1.87 / 6.34 |                       中位 -8.3% |
| visible-events | Renderer CPU %                      |     5.81 / 18.01 |  3.21 / 15.64 |          中位 -44.8%，P95 -13.2% |
| visible-events | GPU CPU %                           |    19.60 / 24.35 |   2.85 / 5.07 |          中位 -85.5%，P95 -79.2% |
| visible-events | FPS（轮均中位 / 完整秒桶中位，P95） | 30.14 / 30（31） | 7.00 / 7（9） | 轮均中位 -76.8%，秒桶中位 -76.7% |
| hidden-idle    | Main CPU %                          |      1.72 / 6.23 |   1.77 / 6.79 |                       中位 +2.9% |
| hidden-idle    | Renderer CPU %                      |      5.10 / 9.11 |   2.07 / 9.79 |                      中位 -59.4% |
| hidden-idle    | GPU CPU %                           |    19.94 / 23.95 |   2.73 / 5.10 |          中位 -86.3%，P95 -78.7% |
| hidden-idle    | FPS（轮均中位 / 完整秒桶中位，P95） | 30.18 / 30（31） | 6.80 / 7（9） | 轮均中位 -77.5%，秒桶中位 -76.7% |
| hidden-events  | Main CPU %                          |      2.17 / 5.86 |   1.85 / 6.75 |                      中位 -14.7% |
| hidden-events  | Renderer CPU %                      |     6.97 / 18.59 |  3.31 / 15.50 |          中位 -52.5%，P95 -16.6% |
| hidden-events  | GPU CPU %                           |    21.92 / 28.02 |   3.11 / 4.90 |          中位 -85.8%，P95 -82.5% |
| hidden-events  | FPS（轮均中位 / 完整秒桶中位，P95） | 30.18 / 30（31） | 7.00 / 7（9） | 轮均中位 -76.8%，秒桶中位 -76.7% |

事件组与同窗口状态无事件组相比，渲染进程 CPU 与 React 提交在多数情况下上升，但基线可见窗口两组的渲染进程中位几乎相同：改前 visible-events 5.81% 对 visible-idle 5.87%（低 0.06 个百分点），hidden-events 6.97% 对 hidden-idle 5.10%（高 1.87 个百分点）；改后 visible-events 3.21% 对 visible-idle 2.60%（高 0.61 个百分点），hidden-events 3.31% 对 hidden-idle 2.07%（高 1.24 个百分点）。每 60 秒写入约 239 到 240 个事件时，无事件组 React 提交为 8 到 42 次（基线 9 到 42，候选 8 到 19），事件组升到 191 到 215 次（基线 193 到 215，候选 191 到 207）。无事件组的 GPU 占用在改前已经高于改后的事件组，说明空闲空转的主要来源不是工具事件，而是待机装饰动画持续绘制；工具事件主要增加渲染进程提交开销。

### 4.2 每轮原始明细

下表列出每组 3 轮的 GPU 中位、渲染进程中位、帧探针轮均 FPS 和页面结束时仍在运行的动画。栖息光效是否出现取决于像素伙伴按本地时间与随机种子选择的栖息道具；没有光效道具的轮次改前本来就只有约 3% GPU，这反而印证了光效动画与 GPU 开销的对应关系。改前有 2 个组轮没有光效，改后有 2 个组轮没有光效。表中 FPS 列为该轮 `frames / elapsed` 的轮均；汇总表的完整秒桶口径只保留每轮 5 个完整 1 秒桶（3 轮合计 15 个），旧脚本因 `ceil` 生成的尾部空桶 0 不再计入中位数。归档的 `baseline.json` 与 `candidate.json` 的 `summary` 已按修正后的口径从原始 `rounds` 重算，原始 `rounds` 与 JSONL 保留逐轮记录。

| 版本 | 组             | 轮次 | Renderer 中位/P95 |  GPU 中位/P95 |   FPS | 结束运行动画        |
| ---- | -------------- | ---: | ----------------: | ------------: | ----: | ------------------- |
| 改前 | visible-idle   |    1 |       5.52 / 8.03 | 20.34 / 24.65 | 30.19 | hab-breath×2, caret |
| 改前 | visible-idle   |    2 |      6.47 / 10.03 | 22.99 / 25.31 | 25.29 | hab-breath×2, caret |
| 改前 | visible-idle   |    3 |       5.56 / 8.03 | 19.74 / 26.97 | 30.59 | hab-breath×2, caret |
| 改前 | visible-events |    1 |      6.38 / 18.01 | 20.88 / 23.71 | 30.14 | hab-breath×2, caret |
| 改前 | visible-events |    2 |      6.36 / 20.39 | 21.28 / 25.17 | 30.19 | hab-breath×2, caret |
| 改前 | visible-events |    3 |      3.93 / 14.54 |   3.10 / 4.44 |   4.4 | caret               |
| 改前 | hidden-idle    |    1 |      3.15 / 10.31 |  3.22 / 21.78 |   4.0 | caret               |
| 改前 | hidden-idle    |    2 |       5.24 / 6.92 | 20.34 / 25.11 | 30.19 | hab-breath×2, caret |
| 改前 | hidden-idle    |    3 |       5.28 / 6.92 | 21.45 / 23.64 | 30.18 | hab-breath×2, caret |
| 改前 | hidden-events  |    1 |      7.01 / 16.21 | 22.55 / 28.02 | 30.20 | hab-breath×2, caret |
| 改前 | hidden-events  |    2 |      6.81 / 19.96 | 21.30 / 28.28 | 29.76 | hab-breath×2, caret |
| 改前 | hidden-events  |    3 |      6.98 / 17.52 | 22.27 / 25.06 | 30.18 | hab-breath×2, caret |
| 改后 | visible-idle   |    1 |       3.10 / 9.48 |   3.42 / 6.03 |   7.2 | hab-breath×2, caret |
| 改后 | visible-idle   |    2 |       2.80 / 7.61 |   3.30 / 6.31 |   7.8 | hab-breath×2, caret |
| 改后 | visible-idle   |    3 |       2.17 / 4.42 |   2.83 / 5.81 |   4.0 | caret               |
| 改后 | visible-events |    1 |      3.54 / 16.52 |   3.09 / 6.35 |   7.0 | hab-breath×2, caret |
| 改后 | visible-events |    2 |      2.47 / 15.64 |   2.49 / 4.13 |   7.8 | hab-breath×2, caret |
| 改后 | visible-events |    3 |      3.47 / 14.43 |   2.87 / 5.07 |  6.99 | hab-breath×2, caret |
| 改后 | hidden-idle    |    1 |      3.31 / 14.78 |   4.04 / 6.09 |   7.8 | hab-breath×2, caret |
| 改后 | hidden-idle    |    2 |       1.96 / 3.20 |   2.66 / 3.45 |   6.8 | hab-breath×2, caret |
| 改后 | hidden-idle    |    3 |       1.53 / 3.44 |   2.05 / 4.45 |   4.0 | caret               |
| 改后 | hidden-events  |    1 |      3.92 / 15.50 |   3.59 / 5.14 |   6.6 | hab-breath×2, caret |
| 改后 | hidden-events  |    2 |      2.73 / 13.59 |   2.77 / 4.30 |   7.8 | hab-breath×2, caret |
| 改后 | hidden-events  |    3 |      2.99 / 16.02 |   2.85 / 4.66 |   7.0 | hab-breath×2, caret |

完整逐秒样本、事件速率、提交数、DOM 变更与窗口状态保存在 [baseline.json](assets/2026-12-15-perf-renderer-gpu-idle-spin/baseline.json)、[baseline-rounds.jsonl](assets/2026-12-15-perf-renderer-gpu-idle-spin/baseline-rounds.jsonl)、[candidate.json](assets/2026-12-15-perf-renderer-gpu-idle-spin/candidate.json)、[candidate-rounds.jsonl](assets/2026-12-15-perf-renderer-gpu-idle-spin/candidate-rounds.jsonl)。

### 4.3 Trace 定位证据

独立 Trace 采集于改前源码，场景是 `visible-idle`，时长 8 秒。页面快照同时列出 3 个运行中的 CSS 动画：两个 `ag-prism-hab-breath`（位于 `.ag-v2-habitat-prop::before` 与 `::after`，样式由 `dual-mascot-rig.js` 的 `HABITAT_LIGHT_CSS` 生成）和一个 `ag-cs-caret-blink`。

按时间桶统计，8 个连续一秒桶的 `DrawFrame` 分别为 171、170、170、170、170、170、170、170 次，总计 1361 次，约 170.19 次/秒；`BeginFrame` 同样为 1361 次。浏览器级 Trace 中带 `frame_reporter` 负载的 `PipelineReporter` 帧报告为 1362 条（`frame_sequence` 3185 到 4545），全部带有 `has_compositor_animation=true`，其中 1359 个为 `STATE_PRESENTED_ALL`；`AnimationHost::TickAnimations` 记录 1500 次，`AnimationHost::UpdateAnimationState` 记录 1467 次，`LayerTreeHostImpl::CalculateRenderPasses`、`DrawLayers.FrameViewerTracing`、`ImageAnimationController::UpdateState`、`CommitPresentedFrameToCA` 各 1361 次。主线程 `Paint` 只有 4 次，`Commit` 只有 172 次，说明持续帧不是主线程 React 或脚本重绘造成的。渲染进程 CPU Profile 中主线程 89% 样本处于 idle，主要函数耗时只有一次 170ms 的 `window-visibility-interval` 定时器回调；没有持续 rAF 脚本循环。`trace-summary.json` 的 `topByName` 把 `PipelineReporter` 记成 2724 条原始事件（成对的开始/结束记录），其中带 `frame_reporter` 负载的帧完成报告为 1362 条；`trace-signals.json` 是从原始 47 MB `trace-events.json`（未提交，可用 `--keep-raw` 重建）按该负载过滤生成，按 `frame_sequence` 3185 到 4545 去重后计 1362 帧，因此正文采用 1362 而不是 2724。

同一像素伙伴的 `.ag-v2-mascot-actor` 与 `.ag-v2-mini-crab-canvas` 样式原本还带 `transition: transform` 补间；伙伴走位按 100ms 节拍更新 transform，会让补间在走位期间连续重启并继续驱动合成器，因此本次一并去掉了这两处 transition，让位置变化按游戏节拍瞬移。该子项没有单独的 Trace 归档，判断依据是样式机制和正式三轮复测中的 GPU P95（4.90% 到 6.52%）。

Trace 摘要与关键统计见 [trace-summary.json](assets/2026-12-15-perf-renderer-gpu-idle-spin/trace/trace-summary.json)、[trace-signals.json](assets/2026-12-15-perf-renderer-gpu-idle-spin/trace/trace-signals.json) 和 [renderer-cpu-profile.cpuprofile](assets/2026-12-15-perf-renderer-gpu-idle-spin/trace/renderer-cpu-profile.cpuprofile)。原始 47 MB Trace 文件保存在本机临时目录，未提交仓库，可用第 6 节命令加 `--keep-raw` 重建。

### 4.4 恢复窗口与交互回归

交互检查在隔离 profile 中运行改后构建，所有操作均在合成聊天夹具上完成，不访问真实模型。窗口隐藏期间向聊天记录追加一条 755ms 后出现在 DOM 的消息文本，再追加 12 个工具事件（约每 40ms 一个），994ms 后页面出现 `Ran N commands` 汇总；追加错误文本消息 954ms 后到达页面。未读标记通过真实 store 动作设置后 12ms 生效，完成标记为 `agent-completion`。权限请求通过真实 `setAgentStatus` 写入 approval envelope，33ms 后 `[data-native-chat-approval-card="true"]` 出现且可见。恢复窗口后 114ms 内聊天根节点可见，隐藏期间的消息与权限卡片都还在；把状态切回 `done` 后权限卡片 27ms 内消失。打字验证通过 `document.execCommand('insertText')` 一次写入 240 个字符并等待一帧，耗时 14ms，编辑器内容长度 240/240；它衡量编辑器插入与一次重排提交，不是逐键真实键盘事件的输入延迟。滚动容器从顶部滚到底部耗时 28.6ms，最大滚动距离 2345px，顶部与底部均到达。脚本对权限卡片可见性、恢复后消息与权限卡片保留、打字字符数、滚动上下端点都加了显式失败断言，任一项不满足会非零退出。

完整结果见 [interaction-check.json](assets/2026-12-15-perf-renderer-gpu-idle-spin/interaction-check.json)。说明：文件监听路径的消息、工具事件和错误文本到达延迟约 0.25 到 1.0 秒，来自聊天转录文件监听与合并节拍；未读与权限状态走 store/IPC，延迟在 30ms 内。这里的“错误”是聊天记录中的错误文本行，不是真实 provider 进程的失败卡片。

### 4.5 门禁结果

改后源码在 `npm run tc:web`、改动文件 `oxfmt --check`、`oxlint` 与新增 Vitest 回归测试上全部通过。完整输出见 [gate-results.txt](assets/2026-12-15-perf-renderer-gpu-idle-spin/gate-results.txt)。

| 检查                                         | 结果                      |
| -------------------------------------------- | ------------------------- |
| `npm run tc:web`                             | 通过，0 个类型错误        |
| `oxfmt --check`（12 个改动/新增文件）        | 通过                      |
| `oxlint`（改动/新增 JS/TS/MJS 文件）         | 通过，0 warning / 0 error |
| Vitest `native-chat-composer-mascot.test.ts` | 1 个文件、2 项测试通过    |

### 4.6 提交与环境

基线测量源码与基准脚本提交为 `37415890a9ff157695a1a0e60a4ebab583f3f0a5`，应用代码等同 `e992b8b50`。修复提交为 `7bf824d70eab58080dc2095031c1a9bc0eaa9baf`，只改了 `dual-mascot-rig.js`、`native-chat-composer-mascot.css` 与新增回归测试。候选测量所在提交为 `a982be4b3953c2d676dd39a8a68ffe4bea4aa69d`，在修复提交之上只增加 Trace 脚本与基线证据。基线和候选记录中的 `dirty=true` 都来自未跟踪的脚本或证据文件，不来自应用源码改动；两次测量前后应用源码分别对应上述基线提交与修复提交。

环境为 macOS arm64、Apple M4 Max 14 核、Node v26.12.1、Electron 45.4.1，显示刷新率约 170Hz。测量期间本机负载较高，基线和候选全部轮次合并实测 `loadavg` 为 21.37 到 103.02（基线 21.37–57.24，候选 38.71–103.02），原始值逐轮记录在 JSON 的 `host` 字段中。两组都使用 `--skip-build` 复用已构建的 Electron e2e 输出，基线与候选使用相同脚本、参数、夹具与交错顺序。

## 5. 需要你决定的问题

暂无需要额外决定的分叉。像素伙伴的呼吸光效保留了约 3.3 次/秒的步进脉冲，位移动画改为按 100ms 游戏节拍瞬移；如果更希望低耗电优先，可以把光效改为完全静态，但当前数据已经说明持续每帧合成来自平滑动画而不是静态光斑。

## 6. 怎么自己复核

前置条件为 Node 24/26、pnpm 依赖已安装，并已准备 Electron 原生运行时；下面的命令在仓库根执行，首次需要重新构建 e2e 输出。

```sh
node config/scripts/native-build/node-addons/ensure-native-runtime.mjs --runtime=electron
VITE_EXPOSE_STORE=true node config/scripts/desktop-build/execution/run-electron-vite-build.mjs --mode e2e

node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-benchmark.mjs \
  --rounds 3 --warmup-ms 15000 --sample-ms 60000 --interval-ms 1000 \
  --fps-probe-ms 5000 --event-interval-ms 250 \
  --output /tmp/renderer-gpu-idle-rerun.json

node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-trace.mjs \
  --group visible-idle --warmup-ms 15000 --trace-ms 8000 --profile-ms 8000 \
  --skip-build --output-dir /tmp/renderer-gpu-idle-trace

node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-interaction-check.mjs \
  --skip-build --output /tmp/renderer-gpu-idle-interaction.json

node_modules/.bin/oxfmt --check \
  src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js \
  src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.css \
  src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts \
  config/scripts/performance/renderer-gpu-idle/*.mjs
node_modules/.bin/oxlint \
  src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js \
  src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts \
  config/scripts/performance/renderer-gpu-idle/*.mjs
npm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts --maxWorkers=2
```

要复现改前对照，先在基线提交 `37415890a` 构建并跑同一基准，再切到修复提交 `7bf824d70` 构建并重跑。

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 基准脚本：`config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-benchmark.mjs`
- Trace 脚本：`config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-trace.mjs`
- 交互回归脚本：`config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-interaction-check.mjs`
- 修复源码：`src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js`、`src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.css`
- 回归测试：`src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts`
- 证据目录：`docs/reports/assets/2026-12-15-perf-renderer-gpu-idle-spin/`

本次改动只提交在当前本地分支，未 push，未替换 `/Applications/Tavro.app`，未改动 Rust 源码。
