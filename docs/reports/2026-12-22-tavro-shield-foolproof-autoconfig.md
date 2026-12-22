# Tavro Shield「傻白甜」一键自动配置与直白熔断引导交付报告

## 摘要

本次迭代在 `cDragonFly69/feat-tavro-shield-foolproof-autoconfig` 分支落地了 Tavro Shield 零人工配置能力：用户无需查询 Clash/Surge/Mihomo 端口或手动填写节点表单，切换标准防护或点击引导按钮即可自动探测本机代理并完成绑定体检；当发生熔断时，弹窗会用大白话直接说明具体原因并提供一键修复按钮。

## 核心改动

### 1. 主进程异步自动探测与本机虚拟环境拉起

- [shield-auto-detect.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/main/security/shield/shield-auto-detect.ts)：新增全异步本机代理探测与自动配置逻辑，并发读取 macOS `scutil --proxy`、受管进程环境变量（`ALL_PROXY` / `HTTPS_PROXY` / `HTTP_PROXY`）与常见本地代理端口（`7897`、`7890`、`7891`、`6153`、`6152`、`10808`、`10809`、`1080`、`2080`、`8889`、`1087`，250ms 短超时 TCP 探活），去重后优先选用已开启的 SOCKS5 / HTTP 混合端口。`autoConfigureShieldProxy` 会复用已存在的相同 `host:port` 节点（不重复创建）、自动绑定当前账号并立即刷新一次出口体检；未检测到运行中的代理时返回清晰的大白话提示。
- [shield-vm-app-launch.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/main/security/shield/vm/shield-vm-app-launch.ts)：通过异步 `fs.promises.access` 检查 `/Applications/OrbStack.app` 与 `/Applications/Docker.app`，并使用参数化 `execFile('/usr/bin/open', ['-a', appPath])` 一键拉起应用，随后短暂轮询 `probeShieldVmRuntime()` 状态。
- [shield-vm-runtime-probe.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/main/security/shield/vm/shield-vm-runtime-probe.ts)：在 `ShieldVmRuntimeStatus` 中透出 `installedAppName`（`OrbStack` / `Docker`），便于前端直接展示对应启动按钮。
- [shield.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/main/ipc/shield.ts)、[shield-bridge.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/preload/api/security/shield-bridge.ts)、[web-shield-api.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/web/preload-api/security/web-shield-api.ts)、[shield-types.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/shared/security/shield-types.ts)：暴露 `autoConfigureShieldProxy` 与 `launchShieldVmApp` IPC 通道及前后端类型契约。

### 2. 前端直白熔断原因卡与零配置交互

- [TavroShieldBlockedCard.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/components/native-chat/composer/shield/TavroShieldBlockedCard.tsx)：在体检卡正下方新增按优先级展示的直白熔断原因与一键解决动作条：
  1. 缺少代理线路：「尚未配置代理线路，已暂停防泄漏直连」＋「一键自动识别本机代理」＋「手动添加」；
  2. 完全隔离下虚拟环境未启动：「本机虚拟环境未启动，完全隔离暂不可用」＋「启动 OrbStack / 启动 Docker」＋「先用标准防护」；
  3. 代理连接断开：「代理连接已断开，已自动停发防止泄露真实 IP」＋「重新检测」＋「重新识别本机代理」；
  4. 出口 IP 变化：「网络出口已变化，已暂停发送」＋「信任当前出口」。
- [use-tavro-shield-panel.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/components/native-chat/composer/shield/use-tavro-shield-panel.ts) 与 [use-shield-auto-actions.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/components/native-chat/composer/shield/use-shield-auto-actions.ts)：从「关闭」切到「标准防护」且当前无代理节点时自动触发 `autoConfigureShieldProxy()`；点击「启动 Docker / OrbStack」后自动拉起并在 3.5 秒后重检状态；点击「先用标准防护」立即切回标准防护并自动配置代理。
- [TavroShieldPopover.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.tsx) 与 [TavroShieldNodeManager.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/components/native-chat/composer/shield/TavroShieldNodeManager.tsx)：集成熔断原因卡，并在代理线路管理顶部增加「一键自动识别本机代理」快捷按钮。
- [zh.json](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/i18n/locales/zh.json) 与 [en.json](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-foolproof-autoconfig/src/renderer/src/i18n/locales/en.json)：补齐消费级大白话中英文文案。

## 验证结果

- 定向 Vitest（4 个测试文件，共 31 条用例全部通过）：
  - `src/main/security/shield/__tests__/shield-auto-detect.test.ts`：8/8 通过
  - `src/main/security/shield/__tests__/shield-vm-runtime-probe.test.ts`：5/5 通过
  - `src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx`：14/14 通过
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`：4/4 通过
- 类型检查：`config/tsconfig.node.json` 与 `config/tsconfig.tc.web.json` 均退出 0。
- 代码规范：`oxlint --deny-warnings`（0 警告 0 错误）与 `oxfmt --check` 均退出 0。
