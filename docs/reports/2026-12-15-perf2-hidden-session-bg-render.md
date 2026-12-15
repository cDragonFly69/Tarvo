# 性能优化 #2b：折叠项目卡片后隐藏会话行的后台渲染

日期：2026-12-15
分支：`cDragonFly69/rust-perf2-hidden-session-render`（本地提交，未推送）
范围：`WorktreeCardAgents.tsx`、`worktree-card-compact-agents.tsx`、A/B 采样脚本、回归测试与本报告。

## 1. 一句话结论

实测确认基线存在问题：项目卡片折叠后，50 个隐藏会话行仍留在 DOM 中，保留 50 个 row、100 个 children、150 个 status 投影订阅，并随每 30 秒时钟刷新重新渲染，空闲渲染进程 CPU 平均值约 12.48%，而从未展开的 A 组约 2.80%。修复后折叠动画结束约 220ms 卸载隐藏行，B 组隐藏行和额外订阅归零，渲染进程空闲 CPU 回到 3.66%（同机同期 A 组 3.48%），事件重放与 CPU 均回到 A 组水平，功能与回归测试全部通过。

## 2. 做完了什么

**先测后改，确认了问题不是猜测。** 在真实 Electron 隐藏窗口中构造 1 个仓库、5 个工作区卡片（项目卡片）、每卡 10 个合成会话，共 50 个会话，不请求真实模型。A 组从未展开，B 组让每张卡片依次展开一次（确认 10 行已挂载）再折叠，回归到全部折叠状态。基线 B 组 5 轮每轮折叠后仍挂载 50 个 `[data-workspace-agent-row]` 隐藏行，A 组为 0。采样脚本在 `config/scripts/performance/sidebar-render/`。

**折叠后释放隐藏行的订阅和渲染。** `CompactAgentExpansion` 在折叠时保留内容完成 180ms 网格收起动画，动画结束后约 220ms 卸载子节点，因此隐藏会话行释放投影订阅、Zustand 订阅、30 秒时钟订阅以及隐藏节点上的 CSS 动画。快速重新展开会取消卸载计时器，后续折叠仍保留动画。改动在 `src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx`。

**折叠态项目卡片不再订阅 30 秒时钟。** 紧凑列表只显示项目级汇总时，`WorktreeCardAgentsBody` 不再启用 `useNow(30_000)`；展开后恢复时钟，汇总胶囊与标题状态继续由各自的项目级投影订阅更新。改动在 `src/renderer/src/components/sidebar/workspace-card/activity/WorktreeCardAgents.tsx`。未修改任何后台会话状态写入、发送、激活或取消逻辑，卸载的只是前端明细行的订阅。

**补充了回归测试。** 新增 `worktree-card-compact-agents.test.tsx` 覆盖折叠释放订阅、折叠期间后台会话运行/完成/失败/待确认状态更新、项目汇总及时更新、未读计数、重新展开状态不丢失、快速重新展开等路径。

## 3. 没做完什么

**本轮未覆盖真实模型和多轮长时运行。** 采样只通过 `setAgentStatus` 重放合成的会话状态事件，没有启动真实 Claude/Codex 等 provider 进程、网络请求或远程主机流；需要真实端到端长稳数据时，应另在获准的真实账号/隔离环境运行。

**本轮未覆盖其他渲染路径。** 非紧凑模式（`full`）、`groupBy=repo` 的 `ProjectFlatSessionList`、子代理/空闲子代理折叠行、移动端与 Web 渲染器、不同缩放/主题以及低端配置机器均未纳入 A/B 数据；`CompactAgentExpansion` 的通用卸载逻辑对子代理/空闲组同样生效，也有既有相关单测覆盖，但本轮基准数据没有子代理行。

**本轮未测量安装包。** 测量在本地构建的 Electron e2e 模式隐藏窗口中进行，没有改装 `/Applications/Tavro.app`，也没有验证打包后的 macOS 安装包；需要发布包验收时应另做打包验证。

**本轮未量化长期内存与磁盘。** 没有测 RSS 长时间增长，也没有混入另开的两张单：0/50 标签首个字符输入耗时，以及一小时日志/库/索引写入量审计。这两项保持未动。

## 4. 证据

### 4.1 提交与环境

- 基线提交：`bc4973fb24c78227b30ce44cda0fae9d9dd32885`。该提交在 `d3a1ea926` 应用源码之上仅增加基准脚本，基线 10 轮记录 `dirty=false`。
- 候选提交：`100cee7d27d18cb1c988cb0f716439cd9a9a1d3a`。包含组件修复、回归测试及基准脚本仓库水合重试加固；应用测量逻辑与基线脚本一致。
- 环境：macOS arm64，Node `v26.12.1`，Electron `45.4.1`，React `19.2.9`。
- 窗口与数据：隐藏 Electron 窗口，窗口 CSS 视口 `1920×977`、`devicePixelRatio=1`；每轮独立隔离 `userData`/`HOME`；1 个临时 Git 仓库加 4 个 worktree 共 5 张项目卡片，每卡 10 条合成会话，共 50 条；紧凑显示模式、分组 `none`、默认卡片样式。每轮每臂包含 3 秒预热，随后空闲 70 秒（实测 70.0–71.0 秒）和事件重放 50 秒（实测 50.0–50.9 秒），单臂实际采样 120.0–121.5 秒；每轮每臂覆盖至少 3 次 30 秒时钟刷新（空闲阶段观测到约 31 秒与约 61 秒两个时钟提交簇，间隔约 29–30 秒；事件阶段再覆盖 50 秒），不是虚报的整段 2 分钟单阶段。事件阶段按固定间隔重放同一批 30 条 `setAgentStatus` 事件，覆盖 50 个会话中的 30 个不同会话，循环 `done`、`failed`、`waiting`、`working` 状态。主机当时负载较高（逐轮 `loadavg` 约 36–112，原始值在证据 JSON 的 `host.loadavg` 中），因此 CPU 绝对值有噪声，订阅数、提交数、渲染 fiber 数和 DOM 变更数作为确定性主证据。

### 4.2 测量口径

- 渲染进程 CPU：每秒调用 `ps` 采集 Electron renderer 进程 CPU 时间差，计算该阶段平均值与 p95；统计整个渲染进程而非单个函数。
- React 提交：包装 `__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot` 统计每个阶段的提交次数；遍历提交树统计 `PerformedWork` fiber 数，并在读取后清除该 DevTools 专用标志位，避免旧 fiber 标志重复计数。
- 投影订阅：包装 `AgentStatusProjection.subscribe`/`notify`，记录各频道类别活跃监听数与监听调用次数；`row`、`children`、`status` 均为隐藏会话行持有的订阅，`groups`/`roots`/`list` 为项目级汇总订阅。
- Zustand 订阅：包装 `store.subscribe` 统计活跃订阅数。
- DOM 变更：在侧边栏挂载 `MutationObserver`，将落在 `[data-workspace-agent-row]` 内且位于 `[aria-hidden="true"]` 折叠容器中的变更计为隐藏行变更。

### 4.3 汇总对比（5 轮均值，括号为范围）

| 指标                             | 基线 A（从未展开） | 基线 B（展开再折叠） |            候选 A |            候选 B | 结论                             |
| -------------------------------- | -----------------: | -------------------: | ----------------: | ----------------: | -------------------------------- |
| 隐藏行挂载数                     |                  0 |                   50 |                 0 |                 0 | B 由 50 降到 0，与 A 一致        |
| row / children / status 活跃监听 |          0 / 0 / 0 |       50 / 100 / 150 |         0 / 0 / 0 |         0 / 0 / 0 | B 额外 300 个投影监听全部释放    |
| 投影监听总数                     |                 25 |                  325 |                25 |                25 | B 回到 A 水平                    |
| Zustand 活跃订阅                 |      31.2（30–32） |     180.8（180–182） |     31.6（30–32） |     31.6（30–32） | B 额外约 149 个订阅全部释放      |
| 空闲渲染进程 CPU%（均值）        |  2.80（2.57–3.07） | 12.48（11.22–13.92） | 3.48（2.74–3.69） | 3.66（3.56–3.82） | B 降低约 70.7%，与 A 同噪声水平  |
| 空闲 React 提交数                |         5.6（5–6） |             6.0（6） |        5.6（5–6） |        5.8（5–6） | 每轮 30 秒时钟刷新仅剩项目级提交 |
| 空闲渲染 fiber 数                |     153（132–167） |         1377（1377） |    123（102–137） |    130（102–137） | B 降低约 90.6%，与 A 一致        |
| 空闲隐藏行 DOM 变更              |                  0 |                   50 |                 0 |                 0 | 时钟刷新不再改隐藏行 DOM         |
| 事件阶段渲染进程 CPU%（均值）    |  3.38（2.81–4.14） | 16.50（15.89–17.71） | 4.05（3.35–4.26） | 4.22（3.85–4.49） | B 降低约 74.4%，与 A 一致        |
| 事件阶段 React 提交数            |      58.4（58–59） |        72.2（72–73） |     58.2（58–59） |     58.4（58–59） | B 重启多出的提交消失             |
| 事件阶段渲染 fiber 数            |  3669（3655–3690） |    5638（5631–5666） | 3632（3625–3660） | 3639（3625–3660） | B 降低约 35.5%，与 A 一致        |
| 事件阶段 row 监听调用            |                  0 |                   30 |                 0 |                 0 | 隐藏行不再接收会话行更新         |
| 事件阶段隐藏行 DOM 变更          |                  0 |                  281 |                 0 |                 0 | 隐藏行不再更新 DOM               |

候选 B 相对候选 A 的空闲 CPU 差值从基线 +9.68 个百分点收敛到 +0.18 个百分点，事件 CPU 差值从 +13.12 个百分点收敛到 +0.17 个百分点；两项差值都在主机噪声范围内。

### 4.4 A/B 每轮原始数据明细（基线，提交 `bc4973fb`）

| 组  | 轮次 | 隐藏行 | row/children/status | 投影总数 | Zustand | 空闲 CPU% | 空闲提交 | 空闲 fiber | 空闲隐藏 DOM | 事件 CPU% | 事件提交 | 事件 fiber | 事件 row 调用 | 事件隐藏 DOM |
| --- | ---: | -----: | ------------------- | -------: | ------: | --------: | -------: | ---------: | -----------: | --------: | -------: | ---------: | ------------: | -----------: |
| A   |    1 |      0 | 0/0/0               |       25 |      32 |      3.07 |        5 |        132 |            0 |      4.14 |       59 |       3690 |             0 |            0 |
| A   |    2 |      0 | 0/0/0               |       25 |      32 |      2.61 |        6 |        167 |            0 |      3.26 |       58 |       3655 |             0 |            0 |
| A   |    3 |      0 | 0/0/0               |       25 |      30 |      2.91 |        5 |        132 |            0 |      3.32 |       59 |       3690 |             0 |            0 |
| A   |    4 |      0 | 0/0/0               |       25 |      30 |      2.85 |        6 |        167 |            0 |      2.81 |       58 |       3655 |             0 |            0 |
| A   |    5 |      0 | 0/0/0               |       25 |      32 |      2.57 |        6 |        167 |            0 |      3.37 |       58 |       3655 |             0 |            0 |
| B   |    1 |     50 | 50/100/150          |      325 |     180 |     13.92 |        6 |       1377 |           50 |     16.04 |       73 |       5666 |            30 |          281 |
| B   |    2 |     50 | 50/100/150          |      325 |     182 |     11.89 |        6 |       1377 |           50 |     17.71 |       72 |       5631 |            30 |          281 |
| B   |    3 |     50 | 50/100/150          |      325 |     180 |     11.22 |        6 |       1377 |           50 |     16.06 |       72 |       5631 |            30 |          281 |
| B   |    4 |     50 | 50/100/150          |      325 |     182 |     12.21 |        6 |       1377 |           50 |     15.89 |       72 |       5631 |            30 |          281 |
| B   |    5 |     50 | 50/100/150          |      325 |     180 |     13.16 |        6 |       1377 |           50 |     16.80 |       72 |       5631 |            30 |          281 |

### 4.5 A/B 每轮原始数据明细（候选，提交 `100cee7d`）

| 组  | 轮次 | 隐藏行 | row/children/status | 投影总数 | Zustand | 空闲 CPU% | 空闲提交 | 空闲 fiber | 空闲隐藏 DOM | 事件 CPU% | 事件提交 | 事件 fiber | 事件 row 调用 | 事件隐藏 DOM |
| --- | ---: | -----: | ------------------- | -------: | ------: | --------: | -------: | ---------: | -----------: | --------: | -------: | ---------: | ------------: | -----------: |
| A   |    1 |      0 | 0/0/0               |       25 |      32 |      2.74 |        6 |        137 |            0 |      3.35 |       58 |       3625 |             0 |            0 |
| A   |    2 |      0 | 0/0/0               |       25 |      32 |      3.65 |        5 |        102 |            0 |      4.26 |       58 |       3625 |             0 |            0 |
| A   |    3 |      0 | 0/0/0               |       25 |      32 |      3.68 |        6 |        137 |            0 |      4.25 |       58 |       3625 |             0 |            0 |
| A   |    4 |      0 | 0/0/0               |       25 |      32 |      3.63 |        6 |        137 |            0 |      4.26 |       58 |       3625 |             0 |            0 |
| A   |    5 |      0 | 0/0/0               |       25 |      30 |      3.69 |        5 |        102 |            0 |      4.15 |       59 |       3660 |             0 |            0 |
| B   |    1 |      0 | 0/0/0               |       25 |      32 |      3.72 |        6 |        137 |            0 |      3.85 |       58 |       3625 |             0 |            0 |
| B   |    2 |      0 | 0/0/0               |       25 |      30 |      3.56 |        6 |        137 |            0 |      4.17 |       59 |       3660 |             0 |            0 |
| B   |    3 |      0 | 0/0/0               |       25 |      32 |      3.60 |        6 |        137 |            0 |      4.26 |       58 |       3625 |             0 |            0 |
| B   |    4 |      0 | 0/0/0               |       25 |      32 |      3.82 |        5 |        102 |            0 |      4.49 |       58 |       3625 |             0 |            0 |
| B   |    5 |      0 | 0/0/0               |       25 |      32 |      3.58 |        6 |        137 |            0 |      4.32 |       59 |       3660 |             0 |            0 |

每轮逐秒 CPU 样本、提交簇时间、监听分类与事件应用计数保存在完整证据文件 [baseline-ab.json](assets/2026-12-15-perf2-hidden-session-bg-render/baseline-ab.json) 与 [candidate-ab.json](assets/2026-12-15-perf2-hidden-session-bg-render/candidate-ab.json)。基线 B 组展开步骤每张卡在展开时确认 10 行挂载，折叠后仍为 10 行（共 50 行）；候选 B 组折叠后每张卡隐藏行回到 0，展开动作与数据完全相同。基线脚本对每次展开确认有 10 行，记录在 `setup.expansion.expandedStates`。

### 4.6 功能与回归测试结果

新增测试文件 `src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx` 共 2 项测试，全部通过。

1. 折叠时行内容先保留到动画结束再卸载，随后 row/children/status 投影订阅归零，项目级 groups/roots 订阅保留；折叠期间通过真实 store `setAgentStatus` 依次模拟完成（未读计数加 1）、失败（带 `mainAgent.outcome=failure` 判定）、待确认（`waiting`）和继续运行，汇总按钮 `aria-label` 的计数和未读文案逐步同步且准确，投影行状态与后台 `agentStatusByPaneKey` 条目持续更新，没有被卸载影响；重新展开当次提交即渲染 4 行且各行状态为当前最新值，没有旧状态闪现。
2. 折叠后 80ms 内重新展开，等待超过卸载延迟再折叠，行在重新展开期间保持挂载，第二次折叠仍先保留动画内容再卸载，避免旧计时器导致提前消失。

相关侧边栏既有测试回归：`worktree-card-compact-agents.test.tsx`、`legacy-status-title-row-key.test.ts`、`compact-agent-status-presentation.test.ts`、`worktree-card-agent-row-menu.test.tsx`、`ProjectFlatSessionList.selection.test.tsx` 共 5 个文件、14 项测试全部通过。

### 4.7 门禁结果

最终代码状态下本地执行结果全部通过，完整输出见 [gate-results.txt](assets/2026-12-15-perf2-hidden-session-bg-render/gate-results.txt)。

- `npm run tc:web`：通过，0 个类型错误。
- `oxfmt --check`：7 个修改/新增文件全部通过。
- `oxlint`：7 个修改/新增文件 0 warning、0 error。
- Vitest 相关回归：5 个文件、14 项测试通过。

## 5. 需要你决定的问题

暂无需要额外决定的分叉。折叠后立即卸载隐藏会话行的策略以实测订阅和 CPU 收益为依据，若未来希望保留隐藏行做别的用途（例如折叠态搜索命中预览），需要在折叠态另行建立独立数据源，而不是保留整棵会话行组件。

## 6. 怎么自己复核

前置条件为 Node 24/26 与 pnpm 环境，依赖已安装；运行基准前需要在当前工作区准备 Electron 运行所需的本地 Rust 与 macOS 原生附件（脚本会自动构建 Electron e2e 输出）。

```sh
node config/scripts/native-build/node-addons/ensure-native-runtime.mjs --runtime=electron

node config/scripts/performance/sidebar-render/run-hidden-session-render-benchmark.mjs \
  --arms A,B --rounds 5 --idle-ms 70000 --event-phase-ms 50000 --settle-ms 6000 --event-count 30 \
  --output /tmp/hidden-session-ab-rerun.json
```

若要复现基线对比，先切到基线提交 `bc4973fb24c78227b30ce44cda0fae9d9dd32885` 运行上述命令，再切到候选提交 `100cee7d27d18cb1c988cb0f716439cd9a9a1d3a` 运行同一命令；脚本会为每轮重新构建 Electron e2e 输出并启动隔离隐藏窗口。回放原始数据可直接读取两个证据 JSON 的 `rounds[].phases.*.processCpu.rendererCpuSamples` 与 `metrics` 字段。功能测试与门禁复核命令：

```sh
npm run tc:web
node_modules/.bin/oxfmt --check src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/WorktreeCardAgents.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx \
  config/scripts/performance/sidebar-render/*.mjs
node_modules/.bin/oxlint src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/WorktreeCardAgents.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx \
  config/scripts/performance/sidebar-render/*.mjs
node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/workspace-card/activity/ \
  src/renderer/src/components/sidebar/workspace-card/surface/worktree-card-agent-row-menu.test.tsx \
  src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.selection.test.tsx \
  --maxWorkers=2
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 源码位置：`src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx`、`src/renderer/src/components/sidebar/workspace-card/activity/WorktreeCardAgents.tsx`
- 回归测试：`src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx`
- 基准脚本：`config/scripts/performance/sidebar-render/run-hidden-session-render-benchmark.mjs` 及同目录 `hidden-session-render-*.mjs`
- 证据文件：`docs/reports/assets/2026-12-15-perf2-hidden-session-bg-render/`

本次改动仅为本地提交，未推送，未触碰 `foldToolMessages`、启动三段打点、插件市场抓取并发、多会话恢复同步分页、侧边栏底栏 UI 与 `/Applications/Tavro.app`。
