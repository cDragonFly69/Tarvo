# 空载内存深度瘦身二期：GPU、Node Utility、主进程与资源管理器拆解

日期：2026-12-17
分支：`cDragonFly69/perf-idle-memory-phase2-gpu-main-utility`（本地提交，未推送、未打包）
范围：启动参数、终端 WebGL 与光标闪烁、2D 像素宠物、全局合成层、Utility 进程 V8 堆与空闲 GC、渲染器堆上限、主进程 transcript 缓存、资源管理器分组与 11 语种文案

## 1. 一句话结论

实测确认空载 GPU 的 465 MB 主要来自失焦/隐藏窗口中仍在运行的 xterm WebGL 光标闪烁，以及每约 5 秒触发一次的 2D 宠物分镜重绘；把两者在窗口不活跃时真正停住后，隔离 Electron 夹具的 GPU `phys_footprint` 中位数从 **462 MB 降到 59 MB（-87.2%）**，同一夹具的 Renderer 从 **263 MB 降到 246 MB（末次采样 219 MB）**。Node Utility 的 `Tavro chat reader` 入口是 `utility-worker-host-entry.js`，原先继承约 4 GB 的默认 V8 堆上限；本轮为 worker-hosting utility 进程设置 512 MB old-space、8 MB semi-space 和 10 秒空闲 GC，受控 utility 基准的堆上限从 **4192 MB 降到 536 MB**，空闲后 V8 已用堆从 **157 MB 降到 2 MB**，进程 footprint 从 **228 MB 降到 191 MB**。主进程在隔离夹具中受 Electron/V8 基线主导，前后差异落在 249–313 MB 的测量波动内；本轮将主进程 transcript 缓存从 48 MiB 收紧到 24 MiB 并加入 5 分钟空闲淘汰，资源管理器把“其他”拆成 GPU、后台服务、Rust 引擎三行，全部改动已通过类型检查、定向测试、格式与 lint 门禁。

## 2. 定位过程与根因

### 2.1 GPU 进程的 380 MB 图形内存来自持续重绘

在 Wave 10 隔离夹具里，仅创建一个终端时 GPU footprint 就从 56 MB 跳到 467 MB；关闭终端 WebGL 后降到 65 MB，而关闭光标闪烁（`terminal.options.cursorBlink = false` 或 `terminal.blur()`）也能把 GPU 从 450 MB 降到 68 MB。进一步用空白 Electron 窗口复现发现，任何持续的 2D Canvas 或 WebGL 主线程帧提交都会让当前 Electron 45 的 GPU 进程分配约 190–380 MB 的 graphics 区域，停止持续提交后才会释放。xterm 的光标闪烁由 JS 定时器驱动，不读取 `document.visibilityState` 也不读取 Phase 1 的 `data-window-inactive`，所以窗口失焦或隐藏后它仍按周期重绘整行。

关闭光标闪烁后 GPU 仍会在 57 MB 与 388 MB 之间周期振荡。跟踪 DOM 和终端状态后确认 `cursorBlink` 已是 `false`、CSS 运行中动画为 0，但聊天输入框的 Obsidian Prism 像素宠物仍通过 `data-ag-cs-win-blur` 判断窗口是否失焦；Tavro 从未设置这个根属性，因此它的分镜定时器每约 5 秒继续绘制一次 2D Canvas，每次都会重新触发 graphics 区域分配。把该属性与窗口参与度绑定后，GPU 稳定在 57–62 MB，不再回弹到 390 MB。

### 2.2 Node Utility 的 154 MB 来自常驻的 reader worker host

现场 PID 79395 的命令行是 `--utility-sub-type=node.mojom.NodeService`，`app.getAppMetrics()` 中的 `name` 为 `Tavro chat reader`，对应 `installElectronJournalReaderHost()` 启动的 `UtilityWorkerHost`，入口脚本为 `out/main/utility-worker-host-entry.js`。该进程默认没有 `execArgv`，V8 `heap_size_limit` 为 4192 MB；它在主进程外承载 journal SQL reader worker 线程并保持至少一个 warm reader，空闲时仍保留已提交的 V8/PartitionAlloc 页面。受控基准中同样的临时 journal 页负载下，默认配置的进程在负载释放 14 秒后仍保持 228 MB footprint 与 157 MB 已用堆；加入堆限制和空闲 GC 后，已用堆降到 2 MB，总堆降到 18 MB，footprint 降到 191 MB。

### 2.3 主进程、渲染器与资源管理器

主进程在空白 Electron 窗口约 45 MB，在隔离夹具中约 249–313 MB。V8 堆快照显示 67.7 MB 自持对象中 27.9 MB 是模块源码字符串、19.6 MB 是 JIT 代码，主要来自 8 MB 的 `main-runtime.js` 与 3.7 MB 的 `tavrod-retained-source` 等启动 chunk；Active 会话的已解析 transcript 缓存叠加在这之上。审计发现现有日志写入器已有 10 MB×10 文件上限、模型目录 store 上限 256 条、GitHub 缓存走按行 SQLite、用量快照缓存上限 4 条×512 KB、PTY 最近输出每 PTY 上限 64 KB，真正还能收紧的是 transcript 解析缓存的 48 MiB 磁盘字节预算（解析对象图通常大于磁盘字节）与“只按条数/字节淘汰、没有空闲过期”的策略，本轮将其改为 24 MiB、24 条并增加 5 分钟空闲清理，同时保留“单条最新的超大 transcript 不驱逐”的活跃会话保护。

渲染器启动参数此前为所有 ≥7.5 GiB 内存机器设置 `--max-old-space-size=4096`，几乎总是顶到指针压缩笼上限，年轻代也保持默认；本轮将上限改为 3072 MB、下限 2560 MB、按内存 30% 计算，并追加 8 MB semi-space。本地图片缓存本身已有 128 MiB 与 pin 机制，未改动预算以免长聊天图片被拒绝加载。

资源管理器的“其他（677 MB）”是 collector 把 `getAppMetrics()` 中除 Browser/Renderer 以外的所有 Electron helper 与 detached daemon 混在一个桶里的结果。本轮把它拆为 GPU、Utility/Network 后台服务、主进程直接孵化的 `tavro-rust` 引擎三组；`other` 仍保留为三者之和，旧客户端与旧远程主机均可继续显示原来的“其他”行。

## 3. 改了什么

### 3.1 GPU 与合成层

`src/main/startup/configure-process.ts` 将 `--max-active-webgl-contexts` 从 128 收紧到 16。`terminal-webgl-hidden-retention.ts` 将隐藏工作区保留的 WebGL context 上限从 6 降到 2，并新增 `releaseRetainedHiddenWebgl()`；`window-idle-memory-release.ts` 在窗口失焦/隐藏持续 30 秒后释放所有隐藏工作区的保留 context，重新显示时由现有 `resumePaneRendering()` 重建，可见终端不释放。

`pane-cursor-blink-suspension.ts` 把原来的“隐藏面板暂停光标闪烁”扩展为“隐藏面板或窗口不活跃任一原因暂停”，并在窗口恢复时只恢复原本配置为闪烁的终端。`window-engagement.ts` 在维护 `data-window-inactive` 的同时维护 `data-ag-cs-win-blur`，让 Obsidian Prism 宠物 rig 在窗口失焦/隐藏时停止心跳和分镜并回收 VRAM。`main.css` 只在窗口活跃时保留常驻 `backdrop-filter`，并将 marquee、smooth caret、feature-wall bubble 的 `will-change` 移到真正运动/可见的状态上；`ProviderQuotaRing.tsx` 只在动画或拉取中写 `translateZ(0)`。

### 3.2 Node Utility 与 Utility 进程堆策略

新增 `src/main/utility-worker-host/utility-worker-host-v8-flags.ts`，统一导出 `--js-flags=--max-old-space-size=512 --max-semi-space-size=8 --expose_gc` 与 10 秒空闲延迟。`UtilityWorkerHost` 启动 `utility-worker-host-entry.js` 时传入该 `execArgv`；host 自身与其承载的 worker 线程在收到消息或发出回复后重置 10 秒空闲定时器，到期调用 `gc()` 回收瞬态页数据。OOM 报告、relay 预算、崩溃暂停/恢复与 OOM 后转主进程线程的路径保持不变；512 MB old-space 仍能容纳单个 64 MB 回复以及当前 reader/heavy worker 的解析余量。

### 3.3 渲染器堆与主进程缓存

`renderer-heap-headroom.ts` 将上限调整为 3072 MB、下限 2560 MB、RAM 比例 0.3，并补上 `--max-semi-space-size=8`；`TAVRO_RENDERER_HEAP_MB` 覆盖与环境变量关闭语义保持不变，3072 MB 仍足够重会话使用且远离 4 GB 指针压缩硬顶。`transcript-read-cache.ts` 的 `MAX_CACHE_ENTRIES` 从 50 降到 24、`MAX_CACHE_BYTES` 从 48 MiB 降到 24 MiB，并新增 `TRANSCRIPT_CACHE_IDLE_TTL_MS = 5 分钟` 的空闲清理定时器；每次命中会重置定时器，正在进行的读取通过 epoch 机制不会在清理后回填旧结果。

### 3.4 资源管理器与多语言

共享类型 `AppMemory` 新增可选的 `gpu`、`backgroundServices`、`rustEngines` 字段。`app-process-groups.ts` 负责分组：Electron `GPU` 指标归 GPU，`Utility` 与其他 helper 归后台服务；主进程直接子进程中可执行名为 `tavro-rust` 且未被 PTY/agent 树认领的进程归 Rust 引擎；detached daemon 若名为 `tavro-rust` 也归 Rust 引擎，否则保留在后台服务。`other` 等于三组之和，`main`/`renderer`/`total` 口径不变。

资源管理器在收到新字段时展示 “GPU process / Background services / Rust engines”，旧远程主机缺少字段时退回原有 “Other” 行。新增 11 个 locale（en、zh、zh-Hant、ja、ko、de、es、fr、pt、ru、tr）的对应文案，并同步写入 `en-runtime-required.json`；没有新增 Zustand 或 `useSyncExternalStore` selector，相关渲染路径不返回新派生引用。

## 4. 量化前后对比

### 4.1 现场基线（任务给出，Wave 10 PID 79196）

| 进程         | 基线内存 |
| ------------ | -------: |
| GPU 进程     |   465 MB |
| 主进程       |   365 MB |
| 渲染器       |   365 MB |
| Node Utility |   154 MB |
| tavro-rust×5 |    34 MB |
| Network      |   8.9 MB |

资源管理器中 “其他 677 MB” 与 GPU、Node Utility、Rust 引擎、Network 之和基本吻合，本轮拆分后这些归属会分别显示。

### 4.2 隔离 Electron 夹具前后对比

新增 `config/scripts/performance/renderer-gpu-idle/run-idle-memory-benchmark.mjs`，在隔离 profile 与临时仓库上启动真实 Electron 构建，进入一个终端加一个已完成聊天页，窗口用 `showInactive()`、1% 不透明度、不可聚焦，预热 16 秒后每 2 秒采样一次 `phys_footprint`，共 5 次取中位数。基线为改动前同 commit 构建的副本，候选为本次改动构建。

| 角色                         | 基线中位 | 候选中位 |          变化 |
| ---------------------------- | -------: | -------: | ------------: |
| GPU                          |   462 MB |    59 MB |        -87.2% |
| Renderer                     |   263 MB |   246 MB |         -6.5% |
| 主进程                       |   280 MB |   312 MB |      测量波动 |
| 后台服务（Network + reader） |    62 MB |    62 MB |          持平 |
| Rust 引擎                    |    15 MB |    18 MB | 数量/采样差异 |

原始结果见 [idle-memory-baseline.json](assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/idle-memory-baseline.json) 与 [idle-memory-candidate.json](assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/idle-memory-candidate.json)。Renderer 中位下降来自光标闪烁停止后的重绘垃圾减少，末次采样为 219 MB；主进程在同一夹具的重复运行中本身出现 249–313 MB 的区间（包括 16 MB `CG Image` 与 PartitionAlloc 保留页的差异），用基线 main 构建替换候选 main 构建后仍读到 313 MB，因此该差值不归因于本次主进程改动，也不作为主进程内存改善的证据。

### 4.3 Utility 进程堆策略受控基准

新增 `config/scripts/performance/utility-heap-policy/run-utility-heap-policy-benchmark.mjs`，以真实 Electron `utilityProcess.fork` 启动相同脚本，构造约 16 组、约 160 MB 的临时 journal 页对象，释放后在 10 秒后执行空闲 GC。结果见 [utility-heap-policy-baseline-vs-candidate.json](assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/utility-heap-policy-baseline-vs-candidate.json)。

| 指标                      |    基线 |   候选 |
| ------------------------- | ------: | -----: |
| V8 heap limit             | 4192 MB | 536 MB |
| 负载后已用堆              |  157 MB | 157 MB |
| 空闲 GC 后已用堆          |  未回收 |   2 MB |
| 空闲 GC 后总堆            |  207 MB |  18 MB |
| 负载后 footprint          |  228 MB | 201 MB |
| 空闲后 footprint（14 秒） |  228 MB | 191 MB |

macOS 对已释放的 PartitionAlloc 脏页回收较慢，所以 footprint 的降幅小于已用堆降幅；该基准证明的是堆上限和空闲 GC 确实作用于 Utility 进程，并未在真实安装包上重新测量 PID 79395 的 154 MB 进程。

### 4.4 测试与门禁断言

新增或更新的测试覆盖了以下行为：窗口不活跃时暂停终端闪烁并在聚焦后按原设置恢复、隐藏与失焦两种原因叠加时只在两者都清除后恢复、释放隐藏 WebGL context 上限为 2、窗口空闲 30 秒后才释放保留 context、渲染器堆上限与 js-flags 去重、transcript 缓存按 24 MiB 淘汰并在空闲 TTL 后清空、GPU/后台服务/Rust 引擎分组与 `other` 求和、以及 CSS 不活跃规则和 `will-change` 作用域。相关 Vitest 测试共 15 个文件 52 项全部通过，结果见 [vitest-results.txt](assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/vitest-results.txt)；原有隐藏窗口交互回归脚本也通过，隐藏消息、工具事件、审批卡片、恢复显示、输入和滚动均正常，见 [interaction-check.json](assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/interaction-check.json)。

Node 与 Web 类型检查均为 0 错误；全部改动文件（含 locale、报告资产 JSON 与新增脚本）通过 `oxfmt --check` 与 `oxlint --deny-warnings`；`en-runtime-required.json` 校验通过。完整门禁输出见 [gate-results.txt](assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/gate-results.txt)。

## 5. 受保护边界

终端的输入输出、PTY 缓冲、scrollback 与 WebGL 可见 pane 均未改变；窗口失焦只关闭光标闪烁定时器，不丢终端缓冲区，恢复焦点后按终端原本的 `cursorBlink` 配置恢复，用户在设置里关闭闪烁的终端不会被错误打开。CSS 只让 `backdrop-filter` 在窗口不活跃时停止重绘，活跃窗口的视觉样式不变；`will-change` 与 `translateZ(0)` 仅移到真实运动或可见状态。Bot 数据库写入仍走原有 `bots-db-worker`，不经过被修改的 UtilityWorkerHost；TCode 编辑器、文件预览与流式聊天代码未改动，受影响的共享 CSS 与窗口参与度行为已由回归测试覆盖。WebSocket 心跳逻辑未改动，`window-visibility-interval` 的可见但失焦心跳测试通过。远程与配对客户端收到的是新增可选字段，缺失时资源管理器自动回退“Other”，`other` 语义仍是全部非主进程/渲染器应用内存之和。没有重新打包，也没有修改 `/Applications/Tavro.app`。

## 6. 没做完什么与边界

本轮没有打包安装包，也没有在重新安装后的真实空载应用上复测 1.36 GB 的整体数值；隔离夹具测到的 GPU 462 MB 降到 59 MB 与现场 465 MB 的基线同量级，但真实应用还包含现场 profile 的多会话、多终端和主进程缓存，整体降幅要在打包安装后确认。主进程 365 MB 中 Electron/V8 基线（空白窗口 45 MB、8 MB 主 bundle 与 3.7 MB retained-source chunk 的源码与 JIT 代码）占大头，本轮通过 transcript 缓存预算与空闲 TTL 收紧可回收部分，但没有在主进程隔离夹具中测到稳定的进程 footprint 降幅；真实 profile 的 734 MB journal 数据库也没有复制到隔离环境做端到端对照，避免干扰正在运行的 Tavro。Utility 的 512 MB 堆上限与空闲 GC 通过受控 utility 基准验证，真实 PID 79395 的 154 MB 进程需安装新构建后复测。

## 7. 怎么自己复核

在仓库根执行（依赖已链接，e2e 构建已生成 `out/`）：

```sh
# 1. 定向与回归测试（15 个文件 52 项）
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/lib/pane-manager/pane-focus/pane-cursor-blink-suspension.test.ts \
  src/renderer/src/lib/pane-manager/terminal-rendering/terminal-webgl-hidden-retention.test.ts \
  src/renderer/src/lib/window-activity/window-idle-memory-release.test.ts \
  src/renderer/src/lib/window-activity/window-engagement.test.ts \
  src/main/startup/chromium-policy/renderer-heap-headroom.test.ts \
  src/main/native-chat/transcript-read-cache.test.ts \
  src/main/memory/collector-process-groups.test.ts \
  src/renderer/src/assets/idle-animation-budget.test.ts \
  src/renderer/src/web/runtime/client/web-runtime-connection-heartbeat.test.ts \
  src/main/memory/memory-snapshot-paired-reply.test.ts \
  src/main/memory/workspace-memory-series.test.ts \
  src/main/bots/bot-work-store.test.ts \
  src/main/code-workbench/database-query.test.ts \
  src/main/native-chat/transcript-streaming/transcript-stream-lines.test.ts \
  src/renderer/src/components/terminal-pane/snapshots/terminal-replay-application-continuity.test.ts --maxWorkers=2

# 2. 类型、格式、lint 与文案门禁
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check <changed files>
npx oxlint --deny-warnings <changed ts/tsx/mjs files>
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs

# 3. 隔离构建与空载内存基准（基线构建可用同 commit 的 out/ 副本作为 --root）
VITE_EXPOSE_STORE=true node config/scripts/desktop-build/execution/run-electron-vite-build.mjs --mode e2e
node config/scripts/performance/renderer-gpu-idle/run-idle-memory-benchmark.mjs \
  --root "$PWD" --warmup-ms 16000 --samples 5 --sample-interval-ms 2000 --output /tmp/idle-candidate.json

# 4. Utility 进程堆策略受控基准
node config/scripts/performance/utility-heap-policy/run-utility-heap-policy-benchmark.mjs --output /tmp/utility-heap.json
```

## 8. 参考

- 现有思考动画基准：`config/scripts/performance/renderer-gpu-idle/run-thinking-motion-benchmark.mjs`
- 新增空载内存基准：`config/scripts/performance/renderer-gpu-idle/run-idle-memory-benchmark.mjs`
- 新增 Utility 堆策略基准：`config/scripts/performance/utility-heap-policy/run-utility-heap-policy-benchmark.mjs`
- GPU/WebGL 与光标闪烁：`src/main/startup/configure-process.ts`、`src/renderer/src/lib/pane-manager/pane-focus/pane-cursor-blink-suspension.ts`、`src/renderer/src/lib/pane-manager/terminal-rendering/terminal-webgl-hidden-retention.ts`、`src/renderer/src/lib/window-activity/window-idle-memory-release.ts`
- 宠物与窗口参与度：`src/renderer/src/lib/window-activity/window-engagement.ts`
- Utility 堆策略：`src/main/utility-worker-host/utility-worker-host-v8-flags.ts`、`src/main/utility-worker-host/utility-worker-host.ts`、`src/main/utility-worker-host/utility-worker-host-entry.ts`
- 渲染器堆与主进程缓存：`src/main/startup/chromium-policy/renderer-heap-headroom.ts`、`src/main/native-chat/transcript-read-cache.ts`
- 资源管理器分组：`src/main/memory/app-process-groups.ts`、`src/main/memory/collector.ts`、`src/renderer/src/components/status-bar/resources/popover/resource-usage-metrics.tsx`
- 证据目录：`docs/reports/assets/2026-12-17-perf-idle-memory-phase2-gpu-main-utility/`
