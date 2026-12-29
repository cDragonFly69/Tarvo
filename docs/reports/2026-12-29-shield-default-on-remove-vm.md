# 简化 Tavro Shield：移除虚拟机隔离并默认开启轻量本机防护

本次改造移除了 Tavro Shield 的虚拟机与容器隔离链路（OrbStack / Docker / Lima / TUN Sidecar / VM 内存回收），并将默认防护状态升级为开箱即用的轻量本机防护。新装或未手动关闭防护的用户无需配置代理节点即可正常发送消息，同时享受本机文件隐私沙箱、敏感环境变量清洗与按账号隔离目录保护。

## 关键变更

- **共享契约、IPC 与配置迁移**：将 `ShieldIsolationTier` 收敛为 `'off' | 'seatbelt-standard'`，`SHIELD_ISOLATION_DEFAULT_VERSION` 升级至 `2`，默认配置改为 `enabled: true, isolationTier: 'seatbelt-standard', killSwitchEnabled: true, blockOnExitDrift: true`。旧版包含 `vm-isolation`、`autoStopVmOnClose` 或 v1 默认关闭的配置会自动迁移至 v2 并完整保留 `nodes` 与 `bindings`，同时严格尊重 v2 下的用户手动关闭选择。
- **主进程去 VM 与无代理兜底**：抽离非 VM 宿主侧 Grok 凭据同步到 `src/main/security/shield/shield-account-credentials.ts`，彻底删除 `src/main/security/shield/vm/`、`shield-bot-host.ts` 及全部 VM 专属测试与退出钩子。未配置代理节点时，`prepareShieldLaunch` 放行启动且不再抛出 `SHIELD_PROXY_NOT_CONFIGURED`，同时继续执行 Seatbelt 隐私目录隔离与环境变量清洗；配置或绑定代理节点后，断网熔断与出口漂移拦截照常生效。
- **前端简化与网络面板清理**：输入框左下角盾牌在默认健康状态下统一显示绿色「已防护」；快捷浮层移除「透明观测 / 完全隔离」三档模式卡片，保留大白话说明、全局开关、右上角关闭按钮与实时流量入口；右侧网络监控面板移除「完全隔离（独立虚拟环境）」开关及 VM 安装引导，保留出口体检、节点固定、严格代理、Claude 防泄漏卫士与残留清理。

## 验证结果

- 类型与规范：`pnpm tc:node`、`pnpm tc:web`、`pnpm verify:localization-coverage`、`oxlint --deny-warnings`、`oxfmt --check` 全部通过。
- 单元测试：17 个测试文件共 110 条测试全部通过；四视图渲染冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。
- 实机 Electron + Playwright 验证：使用 `--user-data-dir` 与 `--use-mock-keychain` 在后台启动实机验证，确认默认绿色「已防护」、快捷浮层无模式卡片且开关/关闭按钮/`Esc` 均正常、右侧网络监控设置抽屉无「完全隔离」与 VM 引导，全程 0 `pageerror`、0 `ErrorBoundary`、0 `React #185`。

## 实机证据

![默认状态底部已防护盾牌](assets/2026-12-29-shield-default-on-remove-vm/01-shield-chip-default-protected.png)

![快捷浮层已简化为单一开关与右上角关闭按钮](assets/2026-12-29-shield-default-on-remove-vm/02-shield-guide-open.png)

![右侧网络监控面板设置抽屉已移除完全隔离与 VM 引导](assets/2026-12-29-shield-default-on-remove-vm/03-network-monitor-settings.png)
