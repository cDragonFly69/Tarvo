# Claude 节点变动提醒与加密域名解析

设置和手动切回已通过隔离桌面验收，仓库综合检查仍有未通过项。

## 做完了什么

联网体检会提示自动切换风险。手动选择固定节点后可以锁定，保存后在体检时比对。只有点击切回才会修改本机代理。控制密钥仅在设置页使用。

加密解析默认开启。连接优先保留域名分流，遇到指定代理解析错误后，通过原代理链查询 IPv4 并重试。体检也通过代理查询，按代理链和域名缓存，最多 256 条、最长 60 秒。

## 没做完什么

综合检查 42 项中有 15 项失败，涉及同步调用、链接、定时器、状态订阅、校验、翻译、测试收集、导入边界及编译规则等。改动代码质量检查通过。未改动其他模块或放宽检查。

关联测试 143 项中 142 项通过。连接池测试第 258 行预期复用一次连接，实际建立两次。单独运行也出现过第 276 行响应为空，换用基线 9b526d740 的托管网络目录后同样能复现后者。该波动仍未解决，无需用户操作。

## 证据

在 1280 × 1150 隐藏窗口中检查了[浅色设置](assets/2026-12-29-claude-network-protection/light.png)和[深色设置](assets/2026-12-29-claude-network-protection/dark.png)。本机模拟控制器返回自动切换策略，体检显示八项。切换解析开关后保存并读回成功，锁定后模拟节点变化，点击前无写请求，点击后一次切回。页面异常、错误边界和 React #185 均为零。

Node 和 Web 类型检查、20 个 TS/TSX 文件格式和严格 lint、桌面构建通过。控制器、解析和体检定向测试 18 项通过，工作台渲染 4 项通过。扫描构建后 daemon-entry 的 113 个静态关联脚本，未发现 Electron 导入。模拟响应验证了代理隧道和备选源，未逐一安装各品牌客户端。

## 怎么复核

使用 Node 24 和 pnpm 12.18.0 安装工作区依赖后，在根目录执行以下命令。桌面验收使用独立临时用户目录、基础密码存储和模拟钥匙串，未替换 HOME。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm tc:node && timeout 900 pnpm tc:web
timeout 60 pnpm exec vitest run --config config/vitest.config.ts src/main/network/managed/claude-stability-p2.test.ts src/main/network/managed/claude-leak-health.test.ts src/main/security/network-monitor/__tests__/proxy-controller-client.test.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
timeout 900 pnpm check:changed --base=9b526d740
```

## 参考

本次沿用 [R97 桌面基线](../milestones/OT-desktop.md)，登记在 [BUG-132](../bug-checklist.md)。实现见[控制器检查](../../src/main/network/managed/claude-controller.ts)和[加密解析](../../src/main/network/managed/claude-doh-resolver.ts)。
