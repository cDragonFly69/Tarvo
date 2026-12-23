# 右侧「网络」面板：最新连接点击展开详情 + 地区大白话报告

日期：2026-12-24
范围：右侧「网络」面板「最新连接」列表的点击展开/收起详情、行尾两位国家码改成中文地区名、单条连接真实字节数补齐，以及真实 Electron + CDP 点击与截图核验。
结论：点击任意连接行可原地展开详情面板、再次点击收起、点击另一行切换；详情内完整域名不截断且有「复制域名」按钮和「已复制」提示，归属智能体、路由方式、出口地区（中文名 + 代码）、请求次数、真实采集的流量与最近连接时间全部大白话展示；行尾只显示中文地区名并带 tooltip。`tc:node`、`tc:web` 退出 0，8 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过，相关 3 个测试文件 56/56 全绿（含 `workbench-render-smoke` 4/4），真实构建后 Electron 实机点击断言全部通过并产出两张截图。

## 1. 改了什么

**点击展开详情。** `NetworkRecentConnectionList.tsx` 现在每一行是一个 `button`（`aria-expanded` 随展开状态切换），点击后在该行下方原地展开 `NetworkConnectionDetail.tsx`；再次点击同一行收起，点击另一行时自动切到新行。展开/收起用 `grid-template-rows` 的 150ms 过渡配 `motion-reduce:transition-none`，行首箭头随展开旋转 90°。

**详情里全是真实字段。** 面板展示六行大白话信息：归属智能体（Claude / Codex / Antigravity / Grok / Cursor / DeepSeek / 其他服务）、路由方式（经代理转发（安全）/ 直连 / 已拦截）、出口地区（`西班牙 (ES)` 形式）、请求次数（`×N`）、流量（有真实字节时按 B/KB/MB 格式化，没采到就写「还没有采到流量」）、最近连接（相对时间 + `HH:mm:ss`）。完整域名用 `break-all` 允许折行，不再被省略号截断；旁边「复制域名」按钮复制完整域名，成功后按钮文字切到「已复制」约 1.6 秒。

**行尾地区不再是生涩的两位码。** 行尾改为中文地区名（如 `西班牙`），`title` tooltip 写「出口地区：西班牙 (ES)」，`aria-label` 读作「api.github.com，其他服务，经代理转发（安全），西班牙，共 5 次」。名字解析在 `network-monitor-format.ts` 的 `regionNameFromCode`：先查内置中文表（覆盖 US/JP/SG/ES/GB/FR/DE/HK 等常用出口地区），再尝试 `Intl.DisplayNames(['zh-CN'], { type: 'region' })`，未知代码兜底返回原代码，空码/`--` 返回「未知地区」。

**单条连接补上真实字节数。** 原先 `NetworkRecentConnection` 只有 `count` 和 `lastSeenAt`，没有单条连接的流量。现在类型新增可选 `bytesTotal`，`network-telemetry.ts` 在记录连接（`recordConnection`）和实时字节增量（`recordLiveBytes`）时把真实观测到的字节累加到对应连接行，`setEgress` 回填国家码时把合并两行的字节数相加。为守住 `.ts` 单文件 300 行上限，把这套连接账本从 `network-telemetry.ts` 抽到新文件 `network-connection-ledger.ts`（`RecentConnectionLedger`），逻辑保持原样。

**没有假数据，也没有 selector 违例。** `bytesTotal` 只来自 `recordTraffic` / `recordLiveTrafficBytes` 传入的真实字节；实机里 `api.github.com` 显示 `×5` 与 `32.0 KB`，都是主进程实测。网络面板这几个组件全部用本地 `useState`，没有引入任何 Zustand / `useSyncExternalStore` selector，因此不存在每次返回新建引用的问题。

## 2. 改动文件清单

- `src/shared/security/network-monitor-types.ts`：`NetworkRecentConnection` 新增可选 `bytesTotal`。
- `src/main/security/network-monitor/network-telemetry.ts`：改用 `RecentConnectionLedger`，记录/累加真实字节。
- `src/main/security/network-monitor/network-connection-ledger.ts`（新增）：连接账本，含字节累加、国家码回填合并与 50 条上限。
- `src/renderer/src/components/right-sidebar/network/monitor/network-monitor-format.ts`：中文地区名解析、`西班牙 (ES)` 格式、相对时间/时钟格式化、稳定行 key。
- `src/renderer/src/components/right-sidebar/network/monitor/NetworkConnectionDetail.tsx`（新增）：详情面板 + 复制域名。
- `src/renderer/src/components/right-sidebar/network/monitor/NetworkRecentConnectionList.tsx`：手风琴行、行尾中文地区名、`aria-expanded` 与过渡。
- `src/main/security/network-monitor/__tests__/network-monitor.test.ts`：补真实字节累加与合并两条回归用例。
- `src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx`：补展开/收起/切换行、完整域名与复制按钮、国家码转中文与未知兜底、snapshot 引用稳定等用例。
- `docs/reports/2026-12-24-network-connection-detail-and-region.md` 与 `docs/reports/assets/network-connection-detail/`：本报告、两张实机截图、实机断言 JSON 与可复跑 harness 脚本。

## 3. 门禁与测试

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0；8 个改动与新增文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过。

相关 Vitest 三个文件 56/56 全绿：`network-monitor.test.ts` 40/40（新增真实字节累加、合并字节两条），`NetworkMonitorPanel.test.tsx` 12/12（新增 5 条：展开/收起/切换行；行尾中文地区名与复制域名；snapshot 引用稳定；快照刷新不打断展开态；以及原有的 7 条），`workbench-render-smoke.test.tsx` 4/4。

## 4. 真实 Electron + CDP 实机核验

用 `--mode e2e` 构建产物（`out/main/index.js` 等）以隔离 home/profile 后台启动真实 Electron，经 Playwright CDP 打开右侧「网络」面板，由应用自己的托管代理捕获到真实 `api.github.com` 流量后，对渲染出的连接行做真实点击。

- 列表态：行尾显示 `西班牙`（`badgeClipped=false`，宽 30px，未挤压 `×5` 胶囊），tooltip 为「出口地区：西班牙 (ES)」；收起时整行高 28px、详情区高度 0、opacity 0。
- 展开态：`aria-expanded=true`，详情六行标签与值齐全——归属智能体「其他服务」、路由方式「经代理转发（安全）」、出口地区「西班牙 (ES)」、请求次数「×5」、流量「32.0 KB」、最近连接「刚刚 · 00:07:56」；完整域名 `api.github.com` 不截断；详情区 `overflowX=0` 无横向溢出；「复制域名」按钮可见。
- 复制：点击后按钮文字变「已复制」、`aria-label` 变「已复制域名」。
- 再点一次收起：`aria-expanded=false`，网格行回到 `0px`、整行回到 28px；页面 `pageErrors=[]`、`consoleErrors=[]`。

截图文件（绝对路径）：

- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-connection-detail-and-region/docs/reports/assets/network-connection-detail/01-connection-list.png`
- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-connection-detail-and-region/docs/reports/assets/network-connection-detail/02-connection-detail-expanded.png`

断言与脚本：

- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-connection-detail-and-region/docs/reports/assets/network-connection-detail/harness-report.json`
- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-connection-detail-and-region/docs/reports/assets/network-connection-detail/harness-run.mjs`

## 5. 复核命令

```sh
pnpm exec vitest run --config config/vitest.config.ts src/main/security/network-monitor/__tests__/network-monitor.test.ts src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
pnpm run tc:node && pnpm run tc:web
```

复跑实机：先 `VITE_EXPOSE_STORE=true npx electron-vite build --mode e2e`，再 `TAVRO_HARNESS_ROOT=$PWD node docs/reports/assets/network-connection-detail/harness-run.mjs`（需本机 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 可用）。

本次提交保留在本地分支 `cDragonFly69/feat-network-connection-detail-and-region`，未执行 `git push`。
