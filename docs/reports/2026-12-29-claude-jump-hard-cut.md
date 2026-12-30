# Claude 出口跳变与稳定恢复

受管 Claude 连接在检测到跨国换 IP、10 分钟内换 IP 两次或 24 小时内换 IP 三次时立即切断。新请求被拒绝并写入明细。严格 IP 锁仍会在首次换 IP 时拦截。

## 恢复条件

代理恢复响应后仍要复测。出口连续稳定 30 分钟，地区和 DNS 校验通过后自动恢复。再次换 IP、代理不可达、休眠或无法验证出口会中断观察。跳变窗口仅保存在进程内，重启后重新累计。

固定节点后可以手动复测，通过后更新基准并清空体检历史。体检卡片的重置按钮只清除默认体检记录并刷新，不解除 Claude 拦截。轨迹展示近七天最多八段 IP 变化。

## 验证结果

Node 24 与 pnpm 12.18.0 下两端类型检查、改动文件的 oxlint 和 oxfmt 通过。10 个定向测试文件共 109 项通过，包括代理断连与出口异常之间切换时的复测间隔。工作台渲染单独复跑 4 项通过。esbuild 遍历 daemon-entry 的 877 个本地模块，未发现 electron 导入。

本地 TCP 代理测试验证隧道关闭、后续 503 与明细。时钟和出口样本可控，未连接真实 Claude 账号。隐藏 Electron 使用临时用户目录、基础密码存储和模拟钥匙串，保留 HOME。Playwright CDP 在 1080 × 760 下以固定桥接数据渲染实际组件，验证重置触发刷新和 Esc 关闭。页面异常、ErrorBoundary 和 React #185 均为零。

逐张检查了[浅色体检与提醒](assets/2026-12-29-claude-jump-hard-cut/light.png)、[深色体检与提醒](assets/2026-12-29-claude-jump-hard-cut/dark.png)、[浅色明细](assets/2026-12-29-claude-jump-hard-cut/light-details.png)和[深色明细](assets/2026-12-29-claude-jump-hard-cut/dark-details.png)。截图示例已稳定 12 分钟，还需 18 分钟。

截图拍摄后，轨迹时间已改为跟随界面语言，列表按时间和 IP 标识记录。上述定向测试和类型检查已在调整后复跑。

额外执行的 `pnpm check:changed --base=f935b8c48` 有 15/42 项未通过。单元测试、类型、格式、改动代码质量及渲染语言检查通过。剩余问题涉及既有测试轮询与等待、同步调用、定时器、链接、选择器、Zod、国际化、测试收集、导入边界及 React 编译兼容性。未放宽检查基线。

## 复核

在仓库根目录安装锁定依赖后执行以下命令。状态机在 claude-egress-guard.ts，切断和恢复由 claude-proxy-stall-guard.ts 调度。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm tc:node && timeout 900 pnpm tc:web
timeout 60 pnpm test src/main/network/managed/claude-{stability-p0,stability-p1,proxy-stall-guard}.test.ts src/main/muyu/environment-check/ip-stability.test.ts src/main/security/network-monitor/__tests__/network-{egress-multi-source,monitor}.test.ts src/renderer/src/components/{notifications/ClaudeProxyBlockNoticeCard,muyu-environment-check/MuyuEnvironmentCheckPanel,right-sidebar/network/monitor/NetworkMonitorPanel.claude-guard}.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

需求归属见 [OT 完成记录](../milestones/OT-desktop.md)与 [BUG-131](../bug-checklist.md)。
