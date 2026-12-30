# Tavro 右侧网络监测侧栏重构交付报告

本次重构在分支 `cDragonFly69/feat-network-sidebar-redesign` 上完成，按 Linear × macOS 单底面工具面板规范重写了右侧网络监测侧栏。原有代理路由、锁定、Claude 自动拦截与明细、泄漏检测、网络详情和高级路由全部保留并兼容，同时新增基于 Natural Earth 1:110m 简化陆地数据的正射投影点阵地球、30 秒真实速率流量曲线、应用与域名父子折叠，以及深浅双主题变量。

## 改动文件与用途

以下清单涵盖本次新增与修改的全部源码、样式、多语言文案与测试文件。

- `src/shared/security/network-monitor-types.ts`：为 `NetworkEgress` 增加向后兼容的可选 `latitude` / `longitude` 字段。
- `src/main/security/network-monitor/network-egress-coords.ts`：统一校验出口经纬度并过滤无效坐标与 `(0, 0)` 空值。
- `src/main/security/network-monitor/network-egress-grade.ts`、`network-egress-source-parsers.ts`、`network-egress-payload-parser.ts`、`network-egress-multi-source.ts`：从既有出口探测响应中解析并按权威顺序合并经纬度，不引入新的外部探测服务。
- `src/renderer/src/assets/main.css`：写入浅色与深色两套 `--network-*` 主题变量、响应式列宽（320 / 360 / 420 px）以及一次性恢复光圈动画（遵循 `prefers-reduced-motion`）。
- `src/renderer/src/i18n/locales/zh.json`、`en.json`：同步补齐中英文大白话文案，无内部工程术语。
- `src/renderer/src/components/right-sidebar/network/monitor/network-monitor-state.ts`：将全局连通性、代理锁定、单应用受限、出口新鲜度（含断开后「上次出口 IP」保留）、拦截历史与用户偏好独立建模，并实现无重复计数的应用-域名归属分组及排序筛选。
- `src/renderer/src/components/right-sidebar/network/monitor/network-world-land.ts`、`network-world-centroids.ts`、`network-dot-globe-math.ts`、`NetworkDotGlobe.tsx`：基于 Natural Earth 1:110m Land（Public Domain / CC0）预采样陆地格点，运行时正射投影与背面剔除，点阵与出口定位点共用同一投影与缩放；支持高分屏、首次淡入、跨日界线最短路径旋转、一次性脉冲与隐藏 IP 隐私脱敏，静止时不空转。
- `src/renderer/src/components/right-sidebar/network/monitor/network-traffic-series.ts`、`NetworkLiveSparkline.tsx`：为每个稳定 ID 维护 30 秒有界时间序列，支持累计字节差分求真实速率、首样本基线、乱序与重复时间戳过滤、计数归零/休眠断采断点、3 秒真实零流量平滑淡为细灰线、自适应纵轴与统一帧调度。
- `src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.tsx`、`NetworkEgressCard.tsx`、`NetworkEgressSeenCard.tsx`、`NetworkMetricsStrip.tsx`、`NetworkClaudeGuardBanner.tsx`、`NetworkEgressSettingsDrawer.tsx`、`NetworkLeakCheck.tsx`、`NetworkActivitySection.tsx`、`NetworkActivityDomainRow.tsx`、`NetworkActivityFilterMenu.tsx`：重构单底面视觉层级、紧凑告警条、无竖线三列指标、单行泄漏检测、设置抽屉新增「显示完整 IP」与「显示实时流量曲线」开关，以及父子折叠应用活动列表。
- 新增单测：`network-dot-globe-math.test.ts`、`network-traffic-series.test.ts`、`network-monitor-state.test.ts`；同步更新既有单测 `NetworkLeakCheck.test.tsx`、`NetworkMonitorPanel.muyu-parity.test.tsx`、`NetworkMonitorPanel.test.tsx`、`NetworkPanel.test.tsx`。

## 原功能保留对照表

所有改造前功能及隐藏入口均已逐项核对并在新界面保持可操作。

| 原功能                                      | 原入口 / 处理函数                                                                  | 新入口                                                                                                     | 验证方式                                                                       |
| ------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 导航壳层与底部工具                          | `RightSidebar`、`NetworkPanel` `footer`                                            | 原样保留，未改动壳层与高级路由折叠区                                                                       | `NetworkPanel.test.tsx`、Electron 实测                                         |
| 代理状态与刷新                              | `NetworkEgressCard` 状态按钮 `onRefresh`                                           | 顶部状态点（含光圈与恢复脉冲）+ 标题整行可点刷新                                                           | `NetworkMonitorPanel.test.tsx`                                                 |
| 代理锁定与固定地址                          | `NetworkStrictProxyControl`、`useNetworkStrictProxy`                               | 顶部「已锁定代理」徽标 + 设置抽屉内保留完整开关与地址保存                                                  | `NetworkMonitorPanel.strict-proxy.test.tsx`                                    |
| 代理软件图标与信号条                        | `ProxyClientGlyph`、`SignalBars`                                                   | 状态行右侧保留真实图标/安全回退与信号条                                                                    | `NetworkEgressCard.test.tsx`                                                   |
| 节点锁定与切换                              | `NetworkProxyNodePinBar`、`useProxyNodePin`                                        | 设置抽屉内保留锁定当前节点、切换节点与恢复原设置                                                           | 单测 + 代码路径复用                                                            |
| Claude 拦截提示、明细与恢复                 | `NetworkClaudeGuardBanner`、`ClaudeProxyBlockedDetailsDialog`                      | 稳定时 0 占位；异常时 34px 浅琥珀紧凑条 + 明细弹窗 + 重新检测 + 关闭；恢复后保留历史入口                   | `NetworkMonitorPanel.claude-guard.test.tsx`、Electron 截图                     |
| 出口 IP、复制与隐藏                         | `NetworkEgressSeenCard` 复制与眼睛按钮                                             | 26px/响应式大号 IP + 复制（1.2s 对勾反馈）+ 眼睛显隐，与设置中「显示完整 IP」同步并联动隐藏地球精确定位点  | `NetworkMonitorPanel.muyu-parity.test.tsx`、Electron 实测                      |
| 网络详情（注册地/跨国广播/运营商/ASN/网段） | `NetworkEgressDetailsList`                                                         | 点击地理摘要平滑展开完整详情；跨国广播提示折叠态仍保持可见                                                 | `NetworkMonitorPanel.muyu-parity.test.tsx`、Electron 截图                      |
| 三项核心指标（响应/下载/IP 保持）           | `NetworkEgressCard` 指标条                                                         | 无竖线三列对齐，断线失效时统一显示 `—`                                                                     | `NetworkMonitorPanel.muyu-parity.test.tsx`、Electron 截图                      |
| DNS / IPv6 泄漏检测与独立刷新               | `NetworkLeakCheck`                                                                 | 48px 单行盾牌 + 结论 + 独立刷新（不触发展开）+ 展开箭头（不触发新探测）                                    | `NetworkLeakCheck.test.tsx`、Electron 实测                                     |
| 应用与域名活动、详情、排序筛选              | `NetworkAgentHealthList`、`NetworkRecentConnectionList`、`NetworkConnectionDetail` | `NetworkActivitySection`：父子折叠（不重复计数）+ 未知归属独立展示 + 排序/筛选浮层 + 显示/隐藏实时曲线开关 | `network-monitor-state.test.ts`、`NetworkMonitorPanel.test.tsx`、Electron 实测 |

## 实际执行命令与结果

所有自动化门禁与真实 Electron 渲染检查均在当前工作树执行并通过。

1. `pnpm tc:node`：通过（0 错误）。
2. `pnpm tc:web`：通过（0 错误）。
3. `pnpm verify:localization-coverage`：通过（0 未本地化新增文案）。
4. `pnpm exec oxfmt --check <30 个改动文件>`：通过（30/30 文件格式一致）。
5. `pnpm exec oxlint --deny-warnings <30 个改动文件>`：通过（0 warnings, 0 errors）。
6. `pnpm test src/renderer/src/components/right-sidebar/network src/main/security/network-monitor src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2`：通过（19/19 测试文件，137/137 用例全绿，含 `workbench-render-smoke.test.tsx` 4/4）。
7. `pnpm run build:electron-vite`（经 `pnpm run build:desktop` 触发）：TypeScript 5,305 文件 0 错误，Electron main/preload/renderer 打包成功，preload 沙箱检查与 skills-cli 检查通过。注：`build:desktop` 末尾的 `build:mobile-web` 因本工作树未安装 `mobile/` 依赖而跳过，不影响桌面端构建。
8. 真实 Electron + Playwright（保留真实 `HOME`，通过 `--user-data-dir` + `--use-mock-keychain` + `TAVRO_BACKGROUND_LAUNCH=1` 后台隔离启动）：8 张多状态/多宽度/深浅主题截图全部生成，断言 0 `pageerror`、0 `React #185`、0 横向溢出、0 IP 与复制按钮重叠；交互验证了详情展开、泄漏展开、应用子域名展开、隐私隐藏联动中性地球、关闭实时曲线开关与 Esc 关闭设置面板。

## 脱敏截图证据索引

以下截图均使用 RFC 5737 文档测试地址（`198.51.100.42`）与隔离测试样本生成，不含参考图地址或真实用户数据。

- 正常连接（浅色，360×786）：[01-connected-light-360.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/01-connected-light-360.png)
- 部分应用受限 / Claude 拦截（浅色，360×786）：[02-partial-restricted-light-360.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/02-partial-restricted-light-360.png)
- 代理不可用 / 上次出口 IP 与失效指标（浅色，360×786）：[03-offline-last-ip-light-360.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/03-offline-last-ip-light-360.png)
- 网络详情、泄漏检测与子域名展开（浅色，360×786）：[04-expanded-details-leak-domains-light-360.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/04-expanded-details-leak-domains-light-360.png)
- 正常连接（深色，360×786）：[05-connected-dark-360.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/05-connected-dark-360.png)
- 部分应用受限（深色，360×786）：[06-partial-restricted-dark-360.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/06-partial-restricted-dark-360.png)
- 窄屏适配（浅色，320×786）：[07-narrow-320-light.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/07-narrow-320-light.png)
- 宽屏适配（浅色，420×786）：[08-wide-420-light.png](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-network-sidebar-redesign/docs/reports/assets/2026-12-29-network-sidebar-redesign/08-wide-420-light.png)

## 已验证与未验证限制说明

单测与真实 Electron 渲染已覆盖状态机、点阵地球投影与隐私脱敏、30 秒真实速率与边界、父子域名折叠、排序筛选、双主题和 320/360/420 px 宽度。以下两项受限于隔离环境未做端到端真机外网实测：

- 真实公网多源出口经纬度探测（如真实跨国切节点后的实时地球旋转）通过单测解析与隔离样本验证，未在当前任务中改动用户本机代理配置或发起外网切换。
- 真实系统休眠唤醒后的长断采恢复由 `network-traffic-series.test.ts` 的时间跳变用例覆盖，未在本机执行物理休眠。

## 独立代码审查加固记录

针对只读代码审查发现的 3 项 P1 与 3 项 P2 边界问题，已完成以下修复并补充回归单测：

- **P1 泄漏结果保留与防误触发探测**（`NetworkLeakCheck.tsx`）：代理状态切换不再将已确认的泄漏或失败结果重置为待检测；自动探测仅在未探测过且代理可用时执行一次，手动刷新后状态切换不触发未请求的重复探测。
- **P1 减少动态效果下的实时曲线即时更新**（`network-traffic-series.ts`、`NetworkLiveSparkline.tsx`、`NetworkMonitorPanel.tsx`）：新增 `store.subscribe/notify` 与 `scheduler.invalidate()`，在 `prefers-reduced-motion: reduce` 下不启动动画帧循环，但每次快照更新仍按需重绘最新采样曲线。
- **P1 浮层 Esc 不误关活跃告警条**（`NetworkEgressSettingsDrawer.tsx`、`NetworkActivityFilterMenu.tsx`）：设置抽屉与排序筛选浮层在捕获阶段拦截 `Escape` 并调用 `preventDefault()` 与 `stopImmediatePropagation()`，仅关闭当前浮层，不穿透关闭底层活跃 Claude 拦截告警。
- **P2 采样缺口阈值调优**（`network-traffic-series.ts`）：将 `TRAFFIC_GAP_MS` 从 `6_000` ms 调宽至 `12_000` ms，避免正常 5 秒静息探测加代理响应延迟被误判为断采。
- **P2 隐藏 IP 瞬切防方向泄露**（`NetworkDotGlobe.tsx`）：`ipMasked` 变为 `true` 时直接瞬切回默认中性视角，不播放 600 ms 旋转过渡。
- **P2 关闭告警横幅与保护状态解耦**（`use-claude-guard-watchdog.ts`、`NetworkMonitorPanel.tsx`）：`deriveNetworkSidebarState` 消费未隐藏的原始活跃告警 `activeAlerts`，关闭横幅仅影响提示展示，不解除受限或保护状态。
