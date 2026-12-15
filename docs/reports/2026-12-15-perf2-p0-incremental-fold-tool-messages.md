# P0 长会话工具消息增量折叠与短窗口合批 报告

日期：2026-12-15
范围：第二波性能优化 P0（`foldToolMessages` 与末组追加逻辑）
结论：已完成加固并通过类型检查、格式与 lint、目标 Vitest 回归和同源四组 1,000 次工具调用基准，改动仅在本地提交，未推送。

## 1. 一句话结论

长会话的连续工具调用现在按增量状态折叠，追加和单条工具状态更新只处理新增或受影响的块，旧折叠单元句柄不再被原地改写；高频普通工具更新按 16 毫秒短窗合批，确认、权限、取消、错误以及跨页长 turn 的取消/失败信号都会绕过窗口立即上屏。定时器取消与调度已经收口到 effect 阶段，相关代码、四组同源基准确认与回归测试均已完成；本轮未启动真实 Electron 窗口做端到端采样。

## 2. 做完了什么

**工具消息改为真正的增量折叠，并隔离旧单元句柄。** 每个折叠单元维护持久化状态：块内容放在可持久化分块树上，配对状态带可回滚日志，源消息列表按版本保存不可变快照，因此外部持有旧单元时读取 `sources`、折叠行和孤儿列表不会随新操作被改写。折叠单元的新增与修订路径都改走增量状态，不再把整个末组旧消息重新交给全量折叠。实现位于 `src/shared/native-chat/tools/native-chat-tool-fold-incremental.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-sources.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-row-ops.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-pairing.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-projection.ts`、`src/shared/native-chat/tools/native-chat-block-chunk-tree.ts`，以及 `src/shared/native-chat/tools/native-chat-tool-fold.ts` 与 `src/shared/native-chat/transcript/folding/native-chat-fold-units.ts`。

**高频工具更新按短窗合批，关键事件零延迟直通。** 普通工具更新在 16 毫秒窗口内合并为一次提交；确认、权限、取消、错误、会话级异常状态之外，现在还把 `latestTurn` 携带的 `interrupted`、`unverifiable`、`failure`、`cancellation` 以及 `session.transcriptLifecycle?.state === 'interrupted'` 纳入立即提交判定。切换会话、窗口失焦和组件卸载都会清理定时器与未决批处理；批处理器的取消与调度只在 effect 阶段执行，避免并发渲染被丢弃时误取消已提交定时器。实现位于 `src/shared/native-chat/transcript/streaming/native-chat-update-batcher.ts`、`src/shared/native-chat/transcript/streaming/native-chat-critical-update.ts`、`src/renderer/src/components/native-chat/conversation/projection/native-chat-projection-input-batch.ts`，接入点在 `src/renderer/src/components/native-chat/conversation/projection/use-native-chat-transcript-projection.ts`。

**补齐同源 1,000 次工具调用的四组对照与渲染读取口径。** 基准脚本使用同一份 1,000 次工具调用数据（1,000 次追加与 1,000 次状态修订，历史前缀 100 条消息），完整产出“现状”“只做增量”“只做合批”“两者结合”四组对照；所有折叠组和打字组都在模拟渲染提交或 flush 点读取 `row.blocks.length`，让增量路径的懒 `blocks` 物化与旧全量基线保持同一口径。脚本位于 `config/scripts/performance/native-chat/tool-fold-benchmark.ts` 及同目录下的 `tool-fold-benchmark-fold.ts`、`tool-fold-benchmark-scenarios.ts`、`tool-fold-benchmark-typing.ts`、`tool-fold-benchmark-virtual-loop.ts`、`tool-fold-benchmark-fixture.ts`、`tool-fold-legacy-baseline.ts`。

## 3. 没做完什么

**未启动真实 Electron 窗口采集渲染帧与输入延迟。** 本轮压测在 Node 进程内运行真实折叠、配对、投影读取和短窗批处理代码，输入循环延迟来自按真实回调耗时推进的虚拟事件循环，不包含浏览器绘制、React DOM 提交和字体排版成本；需要桌面环境时可以在隔离显示器上另跑一次实机采样。

**没有把仓库全量历史测试纳入本轮修复范围。** 本轮定向执行的 12 个相关测试文件共 50 项全部通过；但 `src/shared/native-chat` 目录全量运行中 `native-chat-paused-turn.test.ts` 有 1 项与本任务无关的既有失败，`src/renderer/src/components/native-chat` 全目录也还有与本任务无关的既有失败（例如 WorkerDockGlyph 的 CSS 规则检查）。这些文件本次未修改，是否另开任务处理需要用户决定。

## 4. 证据

### 基准测试

基准先做 50 次调用预热，再执行 3 轮测量取中位数。四组使用完全相同的数据：1,000 次工具调用对应 1,000 次追加和 1,000 次状态修订，共 2,000 次操作，历史前缀为 100 条消息。折叠同步组按每次操作同步折叠，合批组模拟操作每 1 毫秒到达并用 16 毫秒短窗合并；打字组所有方案都运行在同一个虚拟事件循环中，操作每 1 毫秒到达（2,000 次操作覆盖 2,000 毫秒虚拟时间），输入事件每 8 毫秒到达。原始数据在 `docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/benchmark-results.json`。

| 组别     | 方案                        | 2,000 次操作总耗时 |    追加 P50 |    追加 P95 |    更新 P50 |    更新 P95 | 合批 flush 次数 |
| -------- | --------------------------- | -----------------: | ----------: | ----------: | ----------: | ----------: | --------------: |
| 现状     | legacy 全量折叠，无合批     |           52.73 ms |   0.0256 ms |   0.0406 ms |   0.0257 ms |   0.0407 ms |               0 |
| 现状     | legacy 末组重扫，无合批     |           35.35 ms |   0.0164 ms |   0.0329 ms |   0.0168 ms |   0.0328 ms |               0 |
| 只做增量 | incremental，无合批         |           31.11 ms |   0.0126 ms |   0.0260 ms |   0.0133 ms |   0.0276 ms |               0 |
| 只做合批 | legacy 全量 + 16ms 合批     |            5.08 ms | 0.000042 ms | 0.000125 ms | 0.000042 ms | 0.000084 ms |             118 |
| 只做合批 | legacy 末组重扫 + 16ms 合批 |            2.81 ms | 0.000042 ms | 0.000084 ms | 0.000042 ms | 0.000083 ms |             118 |
| 两者结合 | incremental + 16ms 合批     |            5.38 ms | 0.001167 ms | 0.002583 ms | 0.002333 ms | 0.003291 ms |             118 |

合批组的总耗时包含 118 次周期性 flush 的真实折叠与渲染读取，单次追加和更新的 P50/P95 只统计每个操作事件内的直接处理耗时，不含异步 flush。仅看这组浅历史合成数据，只做合批的 legacy 配置总工作量低于两者结合，因为 legacy 合批每个操作只做数组入队、在 flush 时才折叠，而两者结合每个操作还要付出增量记账成本；两者结合的收益是 flush 时不再全量重折，随历史前缀和工具调用数量增长而放大，表中只呈现本夹具的实测口径。

边跑边打字的四组对照结果如下，输入延迟单位为毫秒，`renderedBlocks` 是模拟最后一次渲染读取到的块数量：

| 组别     | 方案                        |    输入 P50 |    输入 P95 |    输入最大 | 总工作耗时 | flush 次数 | renderedBlocks |
| -------- | --------------------------- | ----------: | ----------: | ----------: | ---------: | ---------: | -------------: |
| 现状     | legacy 全量折叠，无合批     |   0.0253 ms |   0.0395 ms |   0.0466 ms |   52.40 ms |          0 |           2101 |
| 现状     | legacy 末组重扫，无合批     |   0.0165 ms |   0.0310 ms |   0.1320 ms |   34.57 ms |          0 |           2001 |
| 只做增量 | incremental，无合批         |   0.0132 ms |   0.0222 ms |   0.0384 ms |   27.48 ms |          0 |           2101 |
| 只做合批 | legacy 全量 + 16ms 合批     | 0.000042 ms | 0.000084 ms | 0.000250 ms |    4.03 ms |        118 |           2101 |
| 只做合批 | legacy 末组重扫 + 16ms 合批 | 0.000042 ms | 0.000084 ms | 0.000167 ms |    2.94 ms |        118 |           2001 |
| 两者结合 | incremental + 16ms 合批     | 0.002125 ms | 0.002958 ms | 0.019458 ms |    4.64 ms |        118 |           2101 |

在虚拟事件循环里，只做合批的输入阻塞接近入队成本，两者结合比无合批方案低一个数量级，但比只做合批多出增量更新本身的每步记账耗时；这些数字只说明局部折叠和投影口径，不代表整包启动、绘制或桌面体感提升。

parity 方面，3 轮每轮 2,000 步逐条与冻结的优化前全量 `foldToolMessages` 做深度比较，并在比较前读取渲染块数，共 6,000 次比较全部一致，包含边追加边修订、sidecar、未配对结果和孤儿 ID 分配。快速切会话场景在 4 个会话间来回切换 222 次、执行 33 次一致性核对，未出现串话或状态错乱；确认、权限、取消、错误四类事件均在合批窗口内同步冲刷且无残留定时器；`latestTurn` 的 `interrupted`、`unverifiable`、`failure`、`cancellation` 四类状态也全部判定为立即提交。

### 门禁与测试

`npm run tc:web` 退出码 0，类型检查无报错，输出保存在 `docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/tc-web.txt`。本机 pnpm 包装器切换 12.18.0 时损坏，运行时用本地临时 `pnpm` shim 让工作区包构建步骤可执行，类型检查命令本身未改动。

新增与直接相关的 Vitest 定向集合共 12 个文件、50 项通过，用时 7.81 秒，输出保存在 `docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/vitest-targeted.txt`。覆盖增量折叠 1,000 次 parity、sidecar 与孤儿、单元追加修订与旧句柄隔离、块读取计数性能契约、短窗合批与四类关键事件立即提交、`latestTurn` 与 `transcriptLifecycle` 立即提交、快速切换会话、失焦与卸载清理、投影复用一致性。

所有修改与新增文件通过 `oxfmt --check` 和 `oxlint`，0 警告 0 错误，并遵守 `max-lines <= 300` 规则（测试文件按仓库配置放宽到 800）。

## 5. 怎么自己复核

以下命令在仓库根目录执行，需要已安装依赖和 Node 24（本机实测为 Node 26.12.1 与仓库符号链接依赖）。`npm run tc:web` 在本机需要先让工作区包构建能调用可用的 pnpm，其余命令不依赖该步骤。

```sh
timeout 240 ./node_modules/.bin/tsx config/scripts/performance/native-chat/tool-fold-benchmark.ts /tmp/tool-fold-benchmark.json
timeout 240 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/shared/native-chat/tools/native-chat-tool-fold.test.ts \
  src/shared/native-chat/tools/native-chat-tool-fold.performance.test.ts \
  src/shared/native-chat/transcript/folding/native-chat-fold-units.test.ts \
  src/shared/native-chat/transcript/streaming/native-chat-update-batcher.test.ts \
  src/renderer/src/components/native-chat/conversation/projection \
  src/renderer/src/components/native-chat/viewport/rail/NativeChatMessageRail.test.tsx \
  src/renderer/src/components/native-chat/conversation/slots --maxWorkers=2
npm run tc:web
git diff --name-only HEAD^ -- '*.ts' '*.tsx' | xargs ./node_modules/.bin/oxfmt --check
git diff --name-only HEAD^ -- '*.ts' '*.tsx' | xargs ./node_modules/.bin/oxlint
```

## 6. 参考

- 增量折叠核心：`src/shared/native-chat/tools/native-chat-tool-fold-incremental.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-sources.ts`
- 短窗批处理与关键事件判定：`src/shared/native-chat/transcript/streaming/native-chat-update-batcher.ts`、`src/shared/native-chat/transcript/streaming/native-chat-critical-update.ts`
- 投影接入与缓存失效：`src/renderer/src/components/native-chat/conversation/projection/native-chat-projection-input-batch.ts`、`src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-reuse.ts`、`src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-append.ts`
- 四组同源压测：`config/scripts/performance/native-chat/tool-fold-benchmark.ts`、`tool-fold-benchmark-fold.ts`、`tool-fold-benchmark-typing.ts`、`tool-fold-benchmark-virtual-loop.ts`
- 基准与门禁证据：`docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/benchmark-results.json`、`vitest-targeted.txt`、`tc-web.txt`
- 相关历史性能报告：`docs/reports/2026-12-04-performance-optimization.md`

本轮改动已在本地分支 `cDragonFly69/rust-perf2-p0-fold-tools` 提交，未推送远端，也未触碰侧边栏 UI、插件市场、主进程启动打点、多会话恢复同步路径、`native/tavro-rust/` 或 `/Applications/Tavro.app`。
