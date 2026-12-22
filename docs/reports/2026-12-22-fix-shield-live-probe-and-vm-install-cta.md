# Tavro Shield 标准防护探活误判离线/熔断与未安装 VM 下载引导修复报告

本次修复解决了 Tavro Shield 在标准防护模式下把本机存活代理 `127.0.0.1:7890` 误判离线、出口空白与红灯熔断的问题，同时补齐了未安装 OrbStack / Docker 时的官网下载引导与未探测态中性灰展示。

## 问题与根因

真机实测暴露出三处耦合问题，导致用户在开启系统代理后无法进入「防护中」状态，且在未安装虚拟环境时缺乏明确操作反馈。

1. **出口探针单点脆弱**：`src/main/security/shield/shield-exit-probe.ts` 仅请求 `https://ipapi.co/json/` 且单次超时仅 `1500ms`。`ipapi.co` 触发 `429` 限流或代理冷握手超过 `1.5s` 时即整体抛出异常，导致节点测速显示「离线」、顶部显示「尚未检测网络出口」。
2. **标准防护误将系统级 `warn` 当作红灯熔断**：`src/main/security/shield/shield-health-probe.ts` 将 `dns.status !== 'ok'` 和 `ipv6.status !== 'ok'` 一律记为 `dnsLeak: true` / `ipv6Leak: true`。在 macOS 仅开启系统代理（未开 TUN）的常态下，`checkSystemDns()` 与 `checkGlobalIpv6()` 返回 `warn`，经 `shield-panel-backend-adapter.ts` 映射为 `error` 红灯后触发 `deriveShieldChipState()` 判定「已熔断」。
3. **未安装 VM 仍显示启动按钮，且未探测态亮红/绿灯**：`shield-vm-runtime-probe.ts` 与 `shield-vm-app-launch.ts` 仅检查 `/Applications` 未检查 `~/Applications`；`TavroShieldBlockedCard.tsx` 在 `installedAppName` 为空时仍渲染「启动 Docker / OrbStack」；`health.probedAt` 为空时 4 盏体检灯未统一收敛为中性灰。

## 修复内容

- **多源出口探针与容错解析**：在 [shield-exit-probe.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/main/security/shield/shield-exit-probe.ts) 中将超时调整为 `4000ms`，按 `https://ipinfo.io/json` → `http://ip-api.com/json` → `https://ipapi.co/json/` 顺序降级，任一源成功即返回完整出口 IP、国家/地区、ISP、时区与机房/代理标记。
- **标准防护健康灯判定修正**：在 [shield-health-probe.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/main/security/shield/shield-health-probe.ts) 中，仅当 `status === 'error'` 或 `status === 'warn' && !killSwitchReady` 时才标记 `dnsLeak` / `ipv6Leak`，代理可达且 Seatbelt 就绪时 4 盏灯全绿并进入「防护中」。
- **未探测态中性灰修正**：在 [shield-panel-backend-adapter.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/renderer/src/components/native-chat/composer/shield/shield-panel-backend-adapter.ts) 与 [shield-panel-view-model.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/renderer/src/components/native-chat/composer/shield/shield-panel-view-model.ts) 中，未完成首次体检（`probedAt` / `managedHealth` 为空）时将 4 盏灯置为 `off`（中性灰）。
- **未装 OrbStack/Docker 下载引导**：在 [shield-vm-runtime-probe.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/main/security/shield/vm/shield-vm-runtime-probe.ts) 与 [shield-vm-app-launch.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/main/security/shield/vm/shield-vm-app-launch.ts) 异步探测 `/Applications` 与 `~/Applications`；新增 `shield:openVmInstallPage` IPC（[shield.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/main/ipc/shield.ts)），在 [TavroShieldBlockedCard.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/src/renderer/src/components/native-chat/composer/shield/TavroShieldBlockedCard.tsx) 中根据 `installedAppName` 动态显示「启动 OrbStack / 启动 Docker」或「下载 OrbStack（轻量推荐）」。
- **问题登记**：在 [bug-checklist.md](file:///Users/dragonfly/tavro/workspaces/Tavro/fix-shield-live-probe-and-vm-install-cta/docs/bug-checklist.md) 追加 `BUG-071`。

## 真机实测验证（`127.0.0.1:7890`）

在宿主机 `FlClashCore` 监听 `127.0.0.1:7890`、且本机未安装 `OrbStack.app` / `Docker.app` 的真实环境下，直接调用 `testShieldProxyNode`、`runShieldHealthProbe` 与 `detectInstalledVmAppName`：

```text
LIVE_NODE_TEST={"ok":true,"nodeId":"live-7890","latencyMs":1,"exitIp":"40.233.7.32","country":"MX","timezone":"America/Monterrey"}
LIVE_HEALTH_PROBE={"vmRuntime":{"networkMode":"transparent-tun","available":false,"backend":"container","vmName":"desktop-linux","version":"29.10.2","state":"running","installHint":"点击初始化，构建 Tavro Shield Linux 镜像"},"probedAt":1797928384859,"staleAfterMs":1800000,"exitIp":"40.233.7.32","country":"MX","city":"Ciudad Apodaca","isp":"Oracle Corporation","timezone":"America/Monterrey","dnsLeak":false,"ipv6Leak":false,"seatbeltAvailable":true,"killSwitchReady":true,"driftDetected":false}
LIVE_VM_APP=undefined
```

## 自动化门禁结果

- 定向 Vitest（5 个测试文件）：`shield-exit.test.ts`（9/9）、`shield-auto-detect.test.ts`（8/8）、`shield-vm-runtime-probe.test.ts`（6/6）、`TavroShieldPopover.test.tsx`（16/16）、`workbench-render-smoke.test.tsx`（4/4）全部通过。
- TypeScript 检查：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 与 `./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.web.json` 均退出 0。
- 代码规范与格式：改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0。
