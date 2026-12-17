# 空载高 CPU 与高内存深度剖析与优化报告

日期：2026-12-17
分支：`cDragonFly69/perf-idle-memory-and-cpu-optimization`（本地提交，未推送）
范围：Renderer/GPU 空载 CPU、窗口失焦/最小化暂停、Renderer 旧会话 DOM 与主进程 transcript 缓存内存、已完成 worker 子进程回收、防回归测试与量化复测

## 1. 一句话结论

实测和代码审计确认，空载时 Renderer 与 GPU 持续消耗帧的主要来源有两个：一是 Antigravity/Gemini 会话的“思考中”状态条使用 `background-position` 平滑微光（主线程逐帧重绘）和 `animate-pulse` 平滑透明度（合成器逐帧提交），再加上 worker 圆点波纹、live activity 扫光、模型名跑马灯、effort 呼吸光等平滑无限动画；二是窗口失焦但未隐藏时 `document.visibilityState` 仍为 `visible`，所有 CSS 动画和轮询继续满速运行。本次把窗口失焦/最小化/隐藏统一识别为 `data-window-inactive` 并全局暂停 CSS 动画，同时把仍需要的无限动画改为低帧率 `steps()`；内存方面把已展示聊天面板从“一旦打开就常驻”改为 2 个非活跃面板的 LRU 保留，主进程 transcript 读取缓存从 128 MiB 降到 48 MiB；worker 完成后自动回收宽限期从 2 分钟降到 20 秒。受控 Electron 基准中，合成思考条在窗口失焦状态下 Renderer CPU 从 18.31% 降到 0.28%，GPU 从 26.35% 降到 0.66%；原有空闲聊天夹具 Renderer CPU 从 2.78% 降到 0.42%，GPU 从 3.44% 降到 0.75%。

## 2. 定位过程与根因

### 2.1 现场进程与代码互相印证

任务给出的 14:36 基线为 Renderer 449–497 MB / CPU 51%–57%、GPU 72–82 MB / CPU 24%–26%、Main CPU 17.7%。自查时（14:39–14:40）本机 Tavro 仍在运行，活跃标签是 Antigravity 会话，Renderer 约为 18%–29%、GPU 约 24%，渲染器 RSS 在 15 分钟内从 394 MB 涨到 557 MB。活跃会话的工作区状态与当前代码对应：`NativeChatTurnActivityLine` 在 `thinkingStyle === 'gemini'` 时渲染：

- `<Sparkles className="animate-pulse">`（2 秒平滑透明度无限动画，驱动合成器每帧提交）；
- `<span data-task-working-shimmer>`（2 秒 `linear` 无限改变 `background-position`，文字渐变裁剪在主线程逐帧重绘）；
- 其他常驻无限动画还包括 `.live-activity-focus` / `.live-activity-focus-counter`（30 步/2.2 秒）、`.worker-dock-dot-grid > *` 与 `.native-chat-activity-dots > *`（24 个平滑透明度圆点）、`[data-model-trigger-marquee]`（模型名溢出时平滑平移）、`[data-model-trigger-meter][data-effort-tier='max']`（`filter: drop-shadow` 平滑呼吸）、像素宠物 `pet-bob`（平滑 transform）以及侧栏 stale-review shimmer。

另一个关键原因是暂停条件不完整。现有 `window-park-visibility` 只看 `document.visibilityState`，而 macOS 桌面窗口失焦但仍可见时该值保持 `visible`；`window-visibility-interval` 只在隐藏时停止；主进程虽然已经通过 `window:active-changed` 下发“真正 focused+visible+未最小化”状态，但渲染端只有主题背景视频使用它。于是应用在后台/失焦时仍以满帧率跑动画，轮询也继续按原周期执行。

### 2.2 内存与 worker 观察

Renderer 侧边栏与聊天面板的挂载策略由 `StructuredAgentSessionPaneOverlayLayer` 管理。原实现用一个只增不减的 `shownTabIds` 记录所有曾经显示过的聊天标签，切换标签后仅靠 React `Activity mode="hidden"` 隐藏 DOM，所有访问过的聊天 DOM 节点、图片元素和挂载包装器一直留在页面中；长时间切换多个会话后 DOM 与缓存只增不减。主进程 `transcript-read-cache` 以 128 MiB 磁盘字节预算缓存完整 transcript 解析结果，解析后的对象图通常比磁盘字节更大。worker 侧 `WORKER_AUTO_CLOSE_GRACE_MS` 为 2 分钟，非 keep-open 的已完成 worker 在宽限期内继续占用完整进程树（Claude/Codex/Agy 单进程常达数百 MB）；其释放路径已经包含归档、退出证明与进程树清理，但等待窗口过长。

## 3. 改了什么

### 3.1 窗口参与度信号与全局动画暂停

新增 `src/renderer/src/lib/window-activity/window-engagement.ts`。它订阅主进程的 `window:active-changed` 与 `window:isWindowActive`，同时监听 `visibilitychange`、焦点变化和旧版 stale-visibility 恢复，把“失焦、隐藏、最小化”统一为 `engaged = active && visible`，并在 `documentElement` 上维护 `data-window-inactive` 属性。`main.tsx` 在启动时安装该信号。`main.css` 增加 `html[data-window-inactive] *`、`::before`、`::after` 全局 `animation-play-state: paused !important` 规则。这样无论窗口失焦还是最小化，所有 CSS 无限动画和有限过渡立即停在当前帧，重新聚焦后从原相位继续。

窗口参与度同时接入轮询：`installWindowVisibilityInterval` 与 `installWindowVisibilityTimeoutPoller` 在窗口不再 engaged 时停止定时器，重新 engaged 时立即补跑一次再恢复周期。`useNow` 共享时钟、`useWindowStreamVisible`、资源管理器内存轮询、远端主机资源轮询、Bot Tidy-up 轮询、空闲提示缓存倒计时、worker 自动关闭轮询与倒计时都已改为跟随这个信号；因此窗口失焦后这些非必要 IPC 与 React 提交也停止。

### 3.2 动画帧率预算

保留原有视觉语义，但把会持续驱动合成器/主线程重绘的无限动画改为低频步进或移除：

- `[data-task-working-shimmer]`：`linear` 改为 `steps(12, end)`，主线程重绘从约 60 次/秒降到 6 次/秒。
- Gemini 思考图标：替换 `animate-pulse` 为 `.native-chat-thinking-pulse`，`steps(8, end)` 约 3.6 次/秒，并保留 reduced-motion 关闭。
- `[data-task-step-dots]`：`steps(8, end)`；`worker-dock-dot-wave` 与聊天活跃圆点：`steps(8, end)`。
- `.live-activity-focus` 与 counter：`steps(30)` 改为 `steps(12)`。
- 模型名 marquee：`steps(48, end)`；effort max 呼吸：`steps(8, end)`；像素宠物 `pet-bob` 改为 `steps(8, end)`，并把 `useWindowEngaged` 纳入 `motionAllowed`，失焦时同时停止自定义 canvas 逐帧循环。
- stale-review shimmer 从 `steps(30)` 降到 `steps(12)`；翻译提示 shimmer 也使用 `steps(12)`。
- 离屏虚拟列表行新增 `[data-task-working-shimmer]` 与 `.native-chat-thinking-pulse` 的暂停规则。

### 3.3 旧会话 DOM 与内存预算

新增 `agent-session-pane-retention.ts`，实现纯函数 LRU 选择：当前活跃聊天始终挂载，非活跃聊天只保留最近 2 个（`MAX_RETAINED_INACTIVE_AGENT_SESSION_PANES = 2`），超过窗口的旧聊天面板整棵卸载，标签关闭时也会清理。`StructuredAgentSessionPaneOverlayLayer` 改为按此结果渲染，并在持久化最近活跃列表时避免重复渲染。历史记录仍从宿主与磁盘 transcript 读取，重新打开会恢复内容；代价是超出 LRU 窗口的旧聊天重新打开时会丢失仅存在于组件内的临时状态（例如展开/折叠与阅读位置），这是有意的内存换取舍。主进程 `transcript-read-cache` 的缓存预算从 128 MiB 降到 48 MiB，保留“单个最新条目可超预算”以避免活跃会话反复重解析。

### 3.4 已完成 worker 快速回收

`WORKER_AUTO_CLOSE_GRACE_MS` 从 2 分钟改为 20 秒，覆盖自动释放、用户点 Allow Auto-Close 重新计时以及远端 home auto-release 等所有共用该常量的路径；`TEMPORARY_POLL_MS` 从 15 秒降到 5 秒，让横幅倒计时能及时跟上更短宽限期。`workerAutoClose` 的“完成后 N 秒关闭”文案改为秒（英文及 10 个现有语言包同步更新），避免 `Math.round(20000/60000)` 显示为 0 分钟。keep-open、用户保留、显式释放、归档与进程树释放路径未改动；已有释放流程会在关闭前捕获输出归档、证明退出并回收进程树（含派生子进程），本次只缩短了等待窗口。新增 `worker-terminal-auto-release.test.ts` 验证 20 秒到期、提前 1 毫秒不触发、到期认领为 `requested`，以及工作恢复时挂起、休息时重新计时。

## 4. 量化前后对比

### 4.1 思考状态条：Electron 帧与 CPU 实测

新增 `config/scripts/performance/renderer-gpu-idle/run-thinking-motion-benchmark.mjs`。它在隔离 profile 和临时仓库上启动真实 Electron 构建，进入正常聊天页面后注入与真实组件同结构、同类名的思考状态条元素（微光文字、Gemini 星标、live-activity 遮罩、活跃圆点、worker dock 圆点），使用 `app.getAppMetrics()` 每秒采样累计 CPU，并单独用 `beginFrameSubscription` 统计帧率。窗口采用 `showInactive()`、1% 不透明度、不可聚焦、不接收鼠标事件，不抢占桌面焦点。`background` 模式保持真实窗口失焦状态；`forced` 模式临时覆盖暂停规则让所有动画运行，用于比较动画步进本身的效果（等价于窗口聚焦时的动画预算）。基线为同一 commit 的干净构建（临时目录 `git archive` 后构建，`main.css` 中无新规则；星标使用旧 `animate-pulse`），候选为本次改动构建；每项单轮，预热 3 秒、采样 6 秒、帧探针 3 秒。

| 模式                | 指标（中位数） |                                                    基线 |                     候选 |                     变化 |
| ------------------- | -------------- | ------------------------------------------------------: | -----------------------: | -----------------------: |
| 失焦后台 background | Renderer CPU % |                                                   18.31 |                     0.28 |                   -98.5% |
| 失焦后台 background | GPU CPU %      |                                                   26.35 |                     0.66 |                   -97.5% |
| 失焦后台 background | 帧探针 FPS     |                                                   38.67 |                     2.67 |                   -93.1% |
| 失焦后台 background | 运行中动画数   |                                                 16 / 16 |                   0 / 16 |                 全部暂停 |
| 强制动画 forced     | Renderer CPU % |                                                   17.82 |                    10.22 |                   -42.6% |
| 强制动画 forced     | GPU CPU %      |                                                   26.87 |                     7.58 |                   -71.8% |
| 强制动画 forced     | 帧探针 FPS     |                                                   23.99 |                    24.33 | 持平（探针上限附近波动） |
| 强制动画 forced     | CSS 时间函数   | `linear` / `cubic-bezier` / `ease-in-out` / `steps(30)` | `steps(12)` / `steps(8)` |               帧预算下调 |

原始结果见 [thinking-baseline-background.json](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/thinking-baseline-background.json)、[thinking-candidate-background.json](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/thinking-candidate-background.json)、[thinking-baseline-forced.json](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/thinking-baseline-forced.json)、[thinking-candidate-forced.json](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/thinking-candidate-forced.json)。其中 background 候选记录显示 `data-window-inactive=true`、16 个动画全部 `playState: paused`；forced 候选记录确认动画时间函数实际生效为 `steps(12)`/`steps(8)`。基线失焦后台的 18.31% Renderer / 26.35% GPU 与现场观察到的渲染端/GPU 持续帧占用同量级；本机采样期间负载有波动，数据按单轮样本如实列出。P95 区间（基线 background Renderer 17–21.03%、GPU 21.61–30.01%；候选 Renderer 0.14–0.51%、GPU 0.63–1.04%）也完整保存在 JSON 中。

### 4.2 原有空载聊天夹具复测

使用仓库已有 `run-renderer-gpu-idle-benchmark.mjs`（已完成聊天夹具、1 轮、预热 5 秒、采样 6 秒、帧探针 3 秒），分别对基线构建与候选构建运行：

| 组                         | 指标                |  基线 | 候选 |   变化 |
| -------------------------- | ------------------- | ----: | ---: | -----: |
| visible-idle（可见但失焦） | Renderer CPU % 中位 |  2.78 | 0.42 | -84.9% |
| visible-idle               | GPU CPU % 中位      |  3.44 | 0.75 | -78.2% |
| visible-idle               | FPS                 | 14.33 | 2.33 | -83.7% |
| visible-idle               | 运行中动画数        |     3 |    0 |  -100% |
| hidden-idle（隐藏）        | Renderer CPU % 中位 |  3.46 | 0.27 | -92.2% |
| hidden-idle                | GPU CPU % 中位      |  3.33 | 0.68 | -79.6% |
| hidden-idle                | FPS                 | 14.33 | 2.33 | -83.7% |
| hidden-idle                | 运行中动画数        |     1 |    0 |  -100% |

原始结果见 [renderer-gpu-baseline.json](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/renderer-gpu-baseline.json) 与 [renderer-gpu-candidate.json](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/renderer-gpu-candidate.json)。候选两组 Renderer CPU 均低于 0.5%、GPU 低于 0.8%，满足空载 Renderer+GPU 接近 0% 的目标；主进程中位数两版都约 1.5%–2.3%，本次未重写主进程事件循环，现场主进程 17.7% 主要与当时活跃任务流量相关，不作为本轮改善项。

### 4.3 内存与 worker 回收断言

新增的 Vitest 断言而非估算：

- `agent-session-pane-retention.test.tsx` 用 12 个聊天标签模拟长会话切换，断言切换完成后仅保留最近活跃的 `j/k/l` 三个聊天 DOM 节点（1 个活跃 + 2 个非活跃），旧标签对应的 `NativeChatView` 全部卸载、Effect 清理执行，容器总 DOM 节点少于 40。这同时覆盖“关闭标签裁剪”和“活跃标签始终保留”的纯函数测试。
- `transcript-read-cache.test.ts` 用 30 MiB 的虚拟 transcript 元数据断言读取两个条目后旧条目被驱逐、再次读取会重新解析，而单个 60 MiB 最新条目仍被保留以避免活跃会话抖动。
- `worker-terminal-auto-release.test.ts` 用内存 SQLite 断言到期时间精确为 `now + WORKER_AUTO_CLOSE_GRACE_MS`（20 秒）、`now+20s-1ms` 不认领、`now+20s` 认领并置为 `requested`；工作恢复时挂起，休息后重新计时。原有 `worker-bound-terminals.test.ts` 与 `settled-run-retention.test.ts` 继续通过，确认 keep-open 默认、用户保留与历史归档路径不受影响。

## 5. 没做完什么与边界

- 没有重新打包桌面安装包，也没有修改 `/Applications/Tavro.app`；基准使用隔离 profile、临时仓库和 e2e 构建启动，未启动真实 Claude/Codex/Agy 付费模型进程，也未做真实长会话内容的内存堆快照；聊天保留改动通过组件挂载/卸载与 DOM 数量断言验证，而不是进程 RSS 降幅实测。
- “思考状态条”基准使用与真实组件同结构、同 CSS 类名的合成 DOM；它准确测到了样式表、合成器、重绘和窗口暂停行为，但没有覆盖真实长对话页面同时存在大量消息、图片、终端和多会话时的全部叠加负载。
- 动画帧探针在 forced 模式两版均约 24 FPS，受本机窗口与探针上限影响，主要看 CPU 与运行时间函数变化；失焦 background 模式候选仍有约 2.67 FPS 的残余帧（约 8 帧/3 秒，运行中 CSS 动画为 0），可能来自 Electron 自己在后台的少量提交。
- 没有系统重写主进程全部定时器；本次按“失焦/隐藏暂停”覆盖了渲染端通用轮询框架和主要长周期轮询，主进程速率限制、合成标题 spinner 等原本已有可见/聚焦门控的路径保持原样。
- 旧聊天超出 LRU 窗口后重新打开会重新拉取并挂载，可能丢失仅存在于组件内的临时 UI 状态；历史内容、消息与归档仍从宿主/磁盘 transcript 恢复，不依赖常驻 worker 进程。

## 6. 怎么自己复核

在仓库根执行（依赖已安装、e2e 构建已生成 `out/`）：

```sh
# 1. 定向单元与集成测试（本次 15 个文件 86 项全部通过）
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/native-chat/transcript-read-cache.test.ts \
  src/main/runtime/orchestration/db/worker-terminal/worker-terminal-auto-release.test.ts \
  src/renderer/src/lib/window-activity/window-engagement.test.ts \
  src/renderer/src/web/runtime/client/web-runtime-connection-heartbeat.test.ts \
  src/renderer/src/components/native-chat/pane/routing/agent-session-pane-retention.test.tsx \
  src/renderer/src/assets/idle-animation-budget.test.ts \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.test.tsx \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/native-chat/tools/tasks/dock/WorkerDockGlyph.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx \
  src/main/runtime/orchestration/db/worker-terminal/worker-bound-terminals.test.ts \
  src/main/runtime/orchestration/db/maintenance/settled-run-retention.test.ts --maxWorkers=2

# 2. 类型检查与格式/lint
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.node.json --composite false
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
oxfmt --check <changed files>
oxlint --deny-warnings <changed ts/tsx/mjs files>

# 3. 思考动画量化基准（需先构建候选 out/；基线可用 git archive 到临时目录并以同命令 --root 指定）
VITE_EXPOSE_STORE=true node config/scripts/desktop-build/execution/run-electron-vite-build.mjs --mode e2e
node config/scripts/performance/renderer-gpu-idle/run-thinking-motion-benchmark.mjs \
  --mode background --warmup-ms 3000 --sample-ms 6000 --fps-probe-ms 3000 \
  --output /tmp/thinking-candidate-background.json
node config/scripts/performance/renderer-gpu-idle/run-thinking-motion-benchmark.mjs \
  --mode forced --warmup-ms 3000 --sample-ms 6000 --fps-probe-ms 3000 \
  --output /tmp/thinking-candidate-forced.json

# 4. 原有空载夹具复测
node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-benchmark.mjs \
  --groups visible-idle,hidden-idle --rounds 1 --warmup-ms 5000 --sample-ms 6000 \
  --fps-probe-ms 3000 --skip-build --output /tmp/renderer-gpu-candidate.json
```

门禁记录见 [gate-results.txt](assets/2026-12-17-perf-idle-memory-and-cpu-optimization/gate-results.txt)。本机 pnpm 12.18.0 工具目录缺失导致 `packageManager` 自动切换失败，验证时直接调用同一 `node_modules` 下的 `vitest`、`tsc`、`oxfmt`、`oxlint` 可执行文件；工作区依赖通过指向同 commit 的已安装 `node_modules` 使用，未改锁文件。

## 7. 审查加固记录

针对审查提出的 3 项 P1 与 4 项 P2 已追加加固：6 个基准 JSON 资产已通过 `oxfmt` 格式化并纳入全量格式检查；`main.css` 的 reduced-motion 块移到相关动画规则之后并新增顺序守卫测试；`window-engagement` 在无主进程活动通道时先检查 `document.hasFocus()`（并延迟一拍判定 blur），聚焦嵌入式 iframe 不再误暂停，同时用 `authoritativeActivity` 防止迟到的 `isWindowActive` 异步结果覆盖较新事件；`window-visibility-interval` 新增 `pauseWhenUnfocused?: boolean`，WebSocket 心跳显式传 `false` 保持可见但失焦窗口的连接活性，并补齐 visible+unfocused 心跳回归测试；轮询安装器改为先订阅再启动并移除重复的 `visibilitychange` 监听；`transcript-read-cache` 的字节预算变量改为 `const`；报告与门禁记录移除未提交日志死链。复跑结果：15 个测试文件 86 项全部通过，Node/Web 类型检查、全部改动文件（含资产 JSON）`oxfmt --check` 与 `oxlint --deny-warnings` 均通过。

## 8. 参考

- 现有空载基准：`config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-benchmark.mjs`
- 新增思考动画基准：`config/scripts/performance/renderer-gpu-idle/run-thinking-motion-benchmark.mjs`
- 窗口参与度信号：`src/renderer/src/lib/window-activity/window-engagement.ts`
- 聊天面板 LRU：`src/renderer/src/components/native-chat/pane/routing/agent-session-pane-retention.ts`
- 主进程 transcript 缓存：`src/main/native-chat/transcript-read-cache.ts`
- worker 自动关闭宽限：`src/shared/orchestration/workers/worker-auto-close.ts`
- 证据目录：`docs/reports/assets/2026-12-17-perf-idle-memory-and-cpu-optimization/`
