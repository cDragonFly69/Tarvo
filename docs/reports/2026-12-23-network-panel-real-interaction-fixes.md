# 第四十批 右侧「网络」面板四项实机修复与真实交互验证报告

日期：2026-12-23
范围：右侧「网络」面板的完全隔离开关无效、顶部标签被挤成省略号、Antigravity 域名误归类、最新连接国家码显示 `--` 四项实机问题，以及 `TavroShieldVmSetupRecovery` 旧单测同步与 Electron 实机交互截图验证。
结论：先以快进合并同步集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（HEAD `5fd5b0b1d`），四类问题均已在源码层修复并通过单测、类型检查、lint、格式检查与主进程/渲染进程渲染冒烟；真实 Electron 启动后用 Playwright 点击「网络」标签并操作完全隔离开关，开关选中态、提示文案与持久化设置读回全部符合预期，截图保存在 `docs/reports/assets/network-panel-verify/`。

## 1. 四个问题的根因与修复

**完全隔离开关点了没反应。** 网络面板调用的桥对象方法名写成了 `getSnapshot` / `updateSettings`，而 preload 暴露的真实接口是 `getShieldSnapshot` / `updateShieldSettings`，所以 `resolveBridge()` 永远返回 `undefined`，点击直接静默返回。现在新增 `NetworkIsolationBridge.ts` 直接对接共享 `window.api.shield`，点击先立即翻转选中态、写入 `{ enabled: true, isolationTier: 'vm-isolation' }` 或 `{ enabled: false, isolationTier: 'off' }`，写入完成后再以 store 返回的真实快照定夺；失败时回滚并给出「设置没有保存成功，请重试」。打开态显示大白话提示「已开启，下次对话生效」。

**切到「网络」后顶部所有标签都带文字被挤成省略号。** `ActivityBarButton` 在顶栏只对 `labeledTab` 的标签显示文字，普通图标标签一律纯图标，导致选中「网络」时其他标签仍保留文字、选中的网络反而没有文字。现在改为顶栏所有标签统一规则：只有当前选中的标签展开为「图标 + 完整文字」，其余保持纯图标并在 hover 时显示 tooltip；`activity-bar-overflow.ts` 同步为选中标签预留标题宽度并按边界宽度重算溢出，相关溢出边界测试同步更新。

**Antigravity 流量被归到「其他服务」。** `normalizeMonitorAgent` 只认会话标签，`other` 通道的 Google 端点没有域名兜底，全落进 `other`。现在 `provider-domain.ts` 新增按后缀归属的 `providerForHost`，把 `daily-cloudcode-pa.googleapis.com`、`cloudcode-pa.googleapis.com`、`aicode.googleapis.com`、`generativelanguage.googleapis.com`、`*.sandbox.googleapis.com`、`play.googleapis.com`、`www.googleapis.com`、`lh3.googleusercontent.com` 归到 `antigravity`，同时补全 Claude、Codex、Grok、Cursor、DeepSeek 的域名覆盖；`NetworkTelemetry` 对判定为 `other` 的事件按域名兜底，带有效会话标签的事件保持原归属。

**最新连接右侧国家码大片 `--`。** 走代理的连接没有独立国家码时直接落空；出口探测异步完成前记录的连接也不会被回填。现在记录时就把当前已探测到的出口 `countryCode` 写进代理（以及非拦截）连接，并在 `setEgress` 首次拿到出口国家后回填内存中 `countryCode` 为空或 `--` 的近期连接，显式国家码仍然优先。

**`TavroShieldVmSetupRecovery` 旧单测滞后。** 芯片点击已改为打开右侧网络面板，旧测试仍模拟点击芯片弹窗。现改为直接渲染 `TavroShieldPopover` 面板 harness 验证同一套恢复逻辑；同时修掉两处导致用例偶发失败的真实时序问题：隐藏文档时 `refreshVmRuntime` 仍会探测运行态，以及恢复进行中的配置进度后复渲染会立刻再拉一次进度把 `2/3` 盖成完成帧。两处分别加文档可见性守卫与恢复后延迟一拍启动轮询。

## 2. 真实 Electron 交互验证

用构建后的 `out/main/index.js` 以独立临时 profile 启动 Electron（`--no-sandbox --disable-gpu` 与隔离 HOME），经 Playwright CDP 操作隐藏渲染窗口并截图。

- 切换到「网络」标签后，顶部只显示 `🌐 网络` 为「图标 + 文字」，其余标签均为纯图标且无 `...` 截断（`clipped` 全部为 `false`），面板正常渲染出口卡「80.174.61.71 · 西班牙 · 原生住宅 · 评分 A」、六个智能体健康条与最新连接 `api.github.com ×5 ES`。
- 展开「高级隔离设置」点击开关：点击前 `checked=false`；点击后 `checked=true`、提示为「已开启，下次对话生效」、主进程 `api.shield.getShieldSnapshot()` 读回 `{ enabled: true, isolationTier: 'vm-isolation' }`；再点一次 `checked=false`、读回 `{ enabled: false, isolationTier: 'off' }`。

截图文件（绝对路径）：

- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-monitor-panel/docs/reports/assets/network-panel-verify/01-network-tab.png`
- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-monitor-panel/docs/reports/assets/network-panel-verify/02-isolation-before.png`
- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-monitor-panel/docs/reports/assets/network-panel-verify/02-isolation-on.png`
- `/Users/dragonfly/tavro/workspaces/Tavro/feat-network-monitor-panel/docs/reports/assets/network-panel-verify/03-isolation-off.png`

## 3. 门禁与测试

- `pnpm run tc:node`、`pnpm run tc:web` 退出 0。
- 改动 15 个文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过。
- `network-monitor` 主进程、网络管理、网络面板、活动栏 6 个文件、盾牌恢复、盾牌弹窗、`workbench-render-smoke` 共 13 个测试文件 116 项全部通过；网络监视与托管网络 5 个文件 44 项全部通过。
- 新增针对完全隔离开关点击生效且按 store 结果落态的用例、仅激活标签显示文字的用例、Antigravity 等域名归属与国家码继承回填的用例。

## 4. 复核与回滚

复核命令：

```sh
pnpm exec vitest run --config config/vitest.config.ts src/main/security/network-monitor/__tests__/network-monitor.test.ts src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx src/renderer/src/components/right-sidebar/activity-bar/activity-bar-label.test.tsx src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx
pnpm run tc:node && pnpm run tc:web
```

本次提交保留在本地分支 `cDragonFly69/feat-network-monitor-panel`，未执行 `git push`。
