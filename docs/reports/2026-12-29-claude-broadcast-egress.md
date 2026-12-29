# Claude 跨国广播出口误拦修复

同一出口的美国和西班牙标注可以共存，受限地区和无关 DNS 国家仍会触发保护。

## 做完了什么

守卫保留现有探测器提供的注册国，首次探测和缓存命中采用同一套规则。同一非空 IP 的国家标注变化不改写信任基线。更换 IP 时仍检查跨国跳变及严格 IP 锁。

## 验证范围

本次用固定信号重放案例，未连接用户住宅代理，也未打包或替换桌面应用。Cloudflare Trace 仍沿用原有请求方式，测试不能证明实际 DNS 解析器的位置。

## 证据

修复前，[策略测试](../../src/main/network/managed/claude-stability-p0.test.ts)复现四项失败，涉及两种国家标注方向、同 IP 地区跳变和主国家缺失时的受限 DNS。修复后 18 项通过，包含出口情报为空但 DNS 返回 MO 的情况。

[代理探测](../../src/main/security/network-monitor/__tests__/network-monitor-egress-probe.test.ts)通过 11 项，[网络监控](../../src/main/security/network-monitor/__tests__/network-monitor.test.ts)通过 49 项，[工作台渲染](../../src/renderer/src/app-shell/workbench-render-smoke.test.tsx)通过 4 项。Node 和 Web 类型检查、改动文件的 Oxlint 和格式检查均通过。

仓库额外门禁 `pnpm check:changed --base=HEAD` 首轮有 11 项失败。稳定性测试原有的遥测样本使用系统时间，已换用固定时间。其余问题涉及阻塞调用、直接打开链接、定时器、Zod、测试收集、进程导入边界和翻译目录，未修改无关模块或放宽基线。

## 复核

在已安装依赖的仓库根目录使用 Node 24 和 pnpm 12.18.0 执行以下命令。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm tc:node && timeout 900 pnpm tc:web
timeout 900 pnpm exec oxlint --deny-warnings src/main/network/managed/{claude-egress-policy,claude-egress-guard,claude-stability-p0.test}.ts
timeout 900 pnpm exec oxfmt --check src/main/network/managed/{claude-egress-policy,claude-egress-guard,claude-stability-p0.test}.ts
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 src/main/network/managed/claude-stability-p0.test.ts src/main/security/network-monitor/__tests__/network-monitor{,-egress-probe}.test.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx
```

## 参考

[OT 记录](../milestones/OT-desktop.md)对应 BUG-131。[策略](../../src/main/network/managed/claude-egress-policy.ts)和[缓存](../../src/main/network/managed/claude-egress-guard.ts)使用进程内信任基线。[网络监控历史](../../src/main/security/network-monitor/network-egress-stability.ts)单独维护，无需迁移存储。
