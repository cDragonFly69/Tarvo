# Claude 联网体检、机房 IP 拦截与账号代理

本地桌面版已能按 Claude 账号选择代理，并在切换账号共用同一个出口时提醒。机房 IP 自动拦截默认关闭。

## 做完了什么

在设置的「网络与代理」中，可以为账号填写独立出口和可选前置代理。未绑定时沿用全局设置。切换账号会断开旧连接，重新确认出口。最近记录最多保留 32 个账号，使用 IP 摘要比对前一个账号在 24 小时内的出口，记录文件不含代理地址和密码。

联网体检新增官方客户端、终端配置、系统时间三项检查。配置只读，时间来自已有代理探测的 HTTPS 响应。开启机房 IP 拦截后，识别到机房节点会暂停新请求，并在明细中解释原因。

## 验证边界

没有切换真实订阅账号。测试使用合成账号和可控的出口信号，实机提醒通过主进程发送同 IP 事件触发。两跳测试使用本地 HTTP CONNECT 服务，未验证商业代理或线上平台的风控判断。实机没有收到可供校时的响应，时钟偏差由单元测试覆盖。

## 证据

Node 24.22.3 和 pnpm 12.18.0 下，Node、Web 类型检查与 36 个 TypeScript 文件的严格 lint 和格式检查通过。Electron Vite 构建成功。递归检查构建后的 daemon 入口和本地依赖共 113 个 JavaScript 文件，没有发现 Electron 导入。

[专项用例](../../src/main/network/managed/claude-stability-p1.test.ts)通过 9 项，[工作台渲染](../../src/renderer/src/app-shell/workbench-render-smoke.test.tsx)通过 4 项，合计 29 个相关测试文件的 199 项均通过。网络抓取测试改为由本地服务明确关闭长连接，并等待实际结束状态。

隔离 Electron 使用 1440 × 980 视口。点击开关、添加账号、开关绑定、填写两跳地址并保存，回读设置成功。重新体检列出 7 项。提醒可跳转至绑定区，也能用右上角关闭、Esc、点击外部或本次忽略关闭。未观察到页面异常、错误边界或 React #185。

已逐张核对[浅色设置](assets/2026-12-29-claude-stability-p1/01-light-settings-network.png)、[深色设置](assets/2026-12-29-claude-stability-p1/02-dark-settings-network.png)、[浅色提醒](assets/2026-12-29-claude-stability-p1/03-light-same-ip-notice.png)和[深色提醒](assets/2026-12-29-claude-stability-p1/04-dark-same-ip-notice.png)。新增控件和提醒完整可见，代理输入框遮盖内容。

## 仓库增量检查

`timeout 900 pnpm check:changed --base=HEAD` 在提交前通过 28 项，另有 14 项失败。格式、lint、类型、变更代码质量和单元测试通过。一次并发构建期间 Bun 连接池测试未收到第二个代理的响应，最终复跑和 Node 专项测试均通过。

失败项涉及守护进程阻塞、主进程同步读写及进程启动、阻塞调用链、直接打开链接、重复定时器、状态订阅、Zod 延迟加载、React 编译兼容、翻译覆盖与目录和提取、测试收集、导入边界。报错中直接指向本次源文件的是[拦截记录](../../src/main/network/managed/claude-proxy-blocked-log.ts)的两个定时器。对照基线，两处调用都已存在且未修改。未调整全仓基线或豁免规则。

## 如何复核

在基线 `4a217f050` 的本次变更上安装仓库依赖后，从仓库根目录执行以下命令。Vitest 需加载项目配置才能解析渲染端路径。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm tc:node && timeout 900 pnpm tc:web
git diff --name-only 4a217f050 HEAD -- src | grep -E '\.tsx?$' | xargs timeout 900 pnpm exec oxlint --deny-warnings
git diff --name-only 4a217f050 HEAD -- src | grep -E '\.tsx?$' | xargs timeout 900 pnpm exec oxfmt --check
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --reporter=default --maxWorkers=2 src/main/network/managed/ src/main/network/node-{socks5-proxy,proxy-fetch} src/main/security/network-monitor/ src/main/ipc/accounts/claude-accounts src/renderer/src/components/notifications/ClaudeProxy src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.strict-proxy.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx
timeout 900 pnpm run build:electron-vite
```

实机复核使用独立临时目录启动构建后的 Electron，添加 `--user-data-dir=<临时目录> --password-store=basic --use-mock-keychain`，保留 HOME。通过 Playwright 在隐藏窗口操作设置，发送 `settings:managed-network:claude-same-ip-switch` 合成事件复核提醒。退出后清除临时目录。

## 参考

本次工作对应 [R97](../requirements.md)、[桌面阶段记录](../milestones/OT-desktop.md) 和 [BUG-130](../bug-checklist.md)。代理选择见[网络路由](../../src/main/network/managed/managed-network-routing.ts)，放行判断见[出口策略](../../src/main/network/managed/claude-egress-policy.ts)。
