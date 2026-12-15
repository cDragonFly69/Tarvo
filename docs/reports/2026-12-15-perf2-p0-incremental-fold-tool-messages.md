# P0 长会话工具消息增量折叠与短窗口合批 报告

日期：2026-12-15
范围：第二波性能优化 P0（`foldToolMessages` 与末组追加逻辑）
结论：已完成并通过类型检查、格式与 lint、目标 Vitest 回归和 1,000 次工具调用基准，改动仅在本地提交，未推送。

## 1. 一句话结论

长会话的连续工具调用现在按增量状态折叠，追加和单条工具状态更新只处理新增或受影响的块，不再重扫末组旧消息；高频普通工具更新按 16 毫秒短窗合批，确认、权限、取消和错误事件绕过窗口立即上屏。相关代码、基准脚本、测试与证据已经在本分支准备完毕，可以按第六节命令复核；本轮未启动真实桌面窗口做端到端采样。

## 2. 做完了什么

**工具消息改为真正的增量折叠。** 每个折叠单元维护持久化状态：块内容放在可持久化分块树上，配对状态带可回滚日志，追加新工具消息只解析新块，更新单条工具状态只替换对应块并按需重放受影响的后续配对。折叠单元的新增与修订路径都改走增量状态，不再把整个末组旧消息重新交给全量折叠。实现位于 `src/shared/native-chat/tools/native-chat-tool-fold-incremental.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-row-ops.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-pairing.ts`、`src/shared/native-chat/tools/native-chat-tool-fold-projection.ts`、`src/shared/native-chat/tools/native-chat-block-chunk-tree.ts`，以及 `src/shared/native-chat/tools/native-chat-tool-fold.ts` 与 `src/shared/native-chat/transcript/folding/native-chat-fold-units.ts`。

**高频工具更新按短窗合批，关键事件零延迟直通。** 新增通用短窗批处理调度器，以及转录投影输入批处理 Hook；普通工具更新在 16 毫秒窗口内合并为一次提交，确认、权限、取消、错误和会话级异常状态会立即提交并取消待处理定时器。切换会话会清掉旧会话的待处理数据，窗口失焦会立即冲刷当前会话待处理项并清理定时器，组件卸载会取消定时器和未决批处理。实现位于 `src/shared/native-chat/transcript/streaming/native-chat-update-batcher.ts`、`src/shared/native-chat/transcript/streaming/native-chat-critical-update.ts` 与 `src/renderer/src/components/native-chat/conversation/projection/native-chat-projection-input-batch.ts`，接入点在 `src/renderer/src/components/native-chat/conversation/projection/use-native-chat-transcript-projection.ts`。

**补齐了 1,000 次工具调用的 parity 与压测脚本。** 基准脚本冻结了优化前的全量折叠实现作为对照，覆盖连续追加与状态更新、边跑边打字、快速切会话、四类关键事件立即显示四个场景，并保存原始 JSON 结果。脚本位于 `config/scripts/performance/native-chat/tool-fold-benchmark.ts` 及同目录下的 `tool-fold-benchmark-scenarios.ts`、`tool-fold-benchmark-typing.ts`、`tool-fold-benchmark-fixture.ts`、`tool-fold-legacy-baseline.ts`。

## 3. 没做完什么

**未启动真实 Electron 窗口采集渲染帧与输入延迟。** 本轮压测在 Node 进程内运行真实折叠、配对和短窗批处理代码，输入循环延迟来自按真实回调耗时推进的虚拟事件循环，不包含浏览器绘制、React DOM 提交和字体排版成本；需要桌面环境时可以在隔离显示器上另跑一次实机采样。

**没有把仓库全量历史测试纳入本轮修复范围。** 本轮定向执行的 11 个相关测试文件共 43 项全部通过；但 `src/shared/native-chat` 目录全量运行中 `native-chat-paused-turn.test.ts` 有 1 项与本任务无关的既有失败，`src/renderer/src/components/native-chat` 全目录也还有与本任务无关的既有失败（例如 WorkerDockGlyph 的 CSS 规则检查）。这些文件本次未修改，是否另开任务处理需要用户决定。

## 4. 证据

### 基准测试

基准测试先做 50 次调用预热，再执行 3 轮测量取中位数。1,000 次工具调用对应 1,000 次追加和 1,000 次状态修订，共 2,000 次操作，历史前缀为 100 条消息；优化前对照既测全量折叠，也测只重扫末组。原始数据在 `docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/benchmark-results.json`。

| 方案           | 2,000 次操作总耗时 |  追加 P50 |  追加 P95 |  更新 P50 |  更新 P95 |
| -------------- | -----------------: | --------: | --------: | --------: | --------: |
| 优化前全量折叠 |           60.40 ms | 0.0277 ms | 0.0490 ms | 0.0276 ms | 0.0522 ms |
| 优化前末组重扫 |           47.28 ms | 0.0192 ms | 0.0462 ms | 0.0196 ms | 0.0473 ms |
| 优化后增量折叠 |           10.03 ms | 0.0030 ms | 0.0056 ms | 0.0039 ms | 0.0100 ms |

总耗时相对优化前全量折叠降低约 83.4%（约 6.0 倍），相对末组重扫降低约 78.8%（约 4.7 倍）；单次追加 P95 从 0.0490 ms 降到 0.0056 ms。边跑边打字的输入循环延迟中，优化前全量折叠 P95 为 0.0641 ms、末组重扫 P95 为 0.0469 ms，优化后增量折叠加短窗合批 P95 为 0.0042 ms；2,000 次工具操作在 2,000 ms 虚拟时间内只触发了 118 次合批提交。

parity 方面，3 轮每轮 2,000 步逐条与冻结的优化前全量 `foldToolMessages` 做深度比较，共 6,000 次比较全部一致，包含边追加边修订、sidecar、未配对结果和孤儿 ID 分配。快速切会话场景在 4 个会话间来回切换 222 次、执行 33 次一致性核对，未出现串话或状态错乱；确认、权限、取消、错误四类事件均在合批窗口内同步冲刷，冲刷后没有残留未清理的定时器。

### 门禁与测试

`npm run tc:web` 退出码 0，类型检查无报错，输出保存在 `docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/tc-web.txt`。本机 pnpm 包装器切换 12.18.0 时损坏，运行时用本地临时 `pnpm` shim 让工作区包构建步骤可执行，类型检查命令本身未改动。

新增与直接相关的 Vitest 定向集合共 11 个文件、43 项通过，用时 7.80 秒，输出保存在 `docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/vitest-targeted.txt`。覆盖增量折叠 1,000 次 parity、sidecar 与孤儿、单元追加修订、块读取计数性能契约、短窗合批与四类关键事件立即提交、快速切换会话、失焦与卸载清理、投影复用一致性。

所有修改与新增文件通过 `oxfmt --check` 和 `oxlint`，0 警告 0 错误，并遵守 `max-lines <= 300` 规则（测试文件按仓库配置放宽到 800）。

## 5. 怎么自己复核

以下命令在仓库根目录执行，需要已安装依赖和 Node 24（本机实测为 Node 26.12.1 与仓库符号链接依赖）。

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

- 增量折叠核心：`src/shared/native-chat/tools/native-chat-tool-fold-incremental.ts`
- 短窗批处理与关键事件判定：`src/shared/native-chat/transcript/streaming/native-chat-update-batcher.ts`、`src/shared/native-chat/transcript/streaming/native-chat-critical-update.ts`
- 投影接入与缓存失效：`src/renderer/src/components/native-chat/conversation/projection/native-chat-projection-input-batch.ts`、`src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-reuse.ts`、`src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-append.ts`
- 压测与证据：`docs/reports/assets/2026-12-15-perf2-p0-incremental-fold-tool-messages/benchmark-results.json`、`vitest-targeted.txt`、`tc-web.txt`
- 相关历史性能报告：`docs/reports/2026-12-04-performance-optimization.md`

本轮改动已在本地分支 `cDragonFly69/rust-perf2-p0-fold-tools` 提交，未推送远端，也未触碰侧边栏 UI、插件市场、主进程启动打点、多会话恢复同步路径、`native/tavro-rust/` 或 `/Applications/Tavro.app`。
