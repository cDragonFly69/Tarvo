# 右侧网络面板深度网络体检与一键修复优化

本次在分支 `cDragonFly69/feat-network-deep-audit-optimize`（基于 `df02453e4`）为右侧「网络」面板新增按需触发的「深度网络体检」与「一键修复优化」闭环，覆盖 CleanIP 同级 7 大出口与协议栈维度，并在不引入 Electron 主进程顶层依赖的前提下将自动加固、本地代理控制器节点测速优选以及三层网络 / 系统级边界指引清晰分开。

## 改动摘要

在既有「泄漏检测」下方新增折叠卡片「深度网络体检」，首次展开即并发执行 7 项实测探针，并联动受管网络设置与本地代理控制器执行安全可逆的一键修复优化。

- **7 项深度出口与协议栈探针（纯 Node）**：新增 [network-deep-audit-types.ts](../../src/shared/security/network-deep-audit-types.ts)、[network-deep-audit-parsers.ts](../../src/main/security/network-monitor/network-deep-audit-parsers.ts)、[network-deep-audit-evaluator.ts](../../src/main/security/network-monitor/network-deep-audit-evaluator.ts)、[network-deep-audit-probes.ts](../../src/main/security/network-monitor/network-deep-audit-probes.ts)、[network-udp-stun-probe.ts](../../src/main/security/network-monitor/network-udp-stun-probe.ts) 与 [network-deep-audit.ts](../../src/main/security/network-monitor/network-deep-audit.ts)。并发采集多端点出口一致性（TCP/TLS 观测点、IPv4 回显、Cloudflare 边缘与机场码）、真实外网 IPv6 直连回显与网卡公网 IPv6、上游代理请求头（`Via` / `Forwarded` / `X-Forwarded-For`）、TCP 协议栈指纹（SYN 系统推断、TTL 初始值与跳数、MSS / MTU、标准 JA4T）、客户端与观测点 RTT 连接延迟差、4 大 AI 平台边缘出口（`claude.ai`、`api.anthropic.com`、`chatgpt.com`、`api.openai.com` 的无鉴权 `/cdn-cgi/trace`）以及 QUIC（HTTP/3）与 RFC 5389 STUN UDP 来源地址。
- **一键修复优化与代理节点测速优选**：新增 [network-deep-audit-settings-hardener.ts](../../src/main/security/network-monitor/network-deep-audit-settings-hardener.ts)、[network-deep-audit-optimizer.ts](../../src/main/security/network-monitor/network-deep-audit-optimizer.ts) 与 [proxy-controller-node-benchmark.ts](../../src/main/security/network-monitor/proxy-controller-node-benchmark.ts)。点击「一键修复优化」后，先做实时 TCP 可达性校验，自动开启并锁定可连通的本地代理严格模式、Claude 进程环境防护、24 域遥测拦截、代理内加密 DNS 与 IP 漂移锁定策略；若本地 Clash / Mihomo / FlClash 控制器可用，针对 Windows 挂机节点、低 MSS、高延迟差或受限地区自动过滤受限区候选节点并测速切换固定更低延迟节点，或在自动切换组场景固定当前节点；优化完成后立即重跑体检并展示回执。对于代理协议固有特征（如 L4/L7 代理节点 TCP OS 与本机 macOS 差异）或系统级公网 IPv6 绕行，诚实给出三层 VPN 建议或可一键复制的系统命令，不伪造修复状态。
- **IPC 桥接、极简低文字侧栏 UI 与双语覆盖**：在 [network-monitor.ts](../../src/main/ipc/network-monitor.ts) 与 [network-monitor-bridge.ts](../../src/preload/api/security/network-monitor-bridge.ts) 暴露 `runNetworkDeepAudit` 与 `optimizeNetworkDeepAudit`；新增 [NetworkDeepAuditCard.tsx](../../src/renderer/src/components/right-sidebar/network/monitor/NetworkDeepAuditCard.tsx)、[NetworkDeepAuditDetails.tsx](../../src/renderer/src/components/right-sidebar/network/monitor/NetworkDeepAuditDetails.tsx) 与 [network-deep-audit-copy.ts](../../src/renderer/src/components/right-sidebar/network/monitor/network-deep-audit-copy.ts)，默认全部 7 项收起为紧凑单行（状态点 + 短标题 + 等宽短值如 `3/3 一致`、`Linux · TTL 51`、`+306 ms`、`4/4 一致`、`同出口`），按需展开详情键值表与单行短提示，避免窄侧栏堆叠长段文字，并在 `en.json` / `zh.json` 补齐双语键。

## 自动化验证与 Electron 实机截图

全部静态门禁、单测、国际化校验以及隐藏窗口真实 Electron 实机链路验证均已通过，实机运行期间无页面异常且临时目录已自动回收。

- **静态质量与类型检查**：`oxfmt --check`、`oxlint --deny-warnings`（0 warning / 0 error）、`TAVRO_CODE_QUALITY_BASE=HEAD pnpm run check:code-quality:changed`（0 项问题）、`pnpm tc:node`、`pnpm tc:web` 与 `pnpm verify:localization-coverage` 全部通过；`src/main/security/network-monitor/` 新增模块保持零 `electron` 顶层导入。
- **单元与组件测试**：7 个 Vitest 套件共 24 项用例全部通过，含新增 [network-deep-audit.test.ts](../../src/main/security/network-monitor/__tests__/network-deep-audit.test.ts)（JA4T 算法、TCP OS 分类、延迟差、代理头、STUN RFC 5389 解码、4 AI 平台受限/分流检测、旧失效端口跳过防断网与节点测速过滤）与 [NetworkDeepAuditCard.test.tsx](../../src/renderer/src/components/right-sidebar/network/monitor/NetworkDeepAuditCard.test.tsx)，以及既有 `p1-hardening.test.ts`、`proxy-controller-client.test.ts`、`NetworkLeakCheck.test.tsx`、`NetworkPanel.test.tsx` 与 `workbench-render-smoke.test.tsx`。
- **Electron 隐藏窗口实机验证**：使用 `TAVRO_BACKGROUND_LAUNCH=1` 与独立 `build-scratch` 用户目录启动并打开右侧「网络」面板，点击「深度网络体检」实测返回 7 项真实数据（`80.174.61.71 · 美国 · LAX`、`AS6282 · Fiber Optical Network LLC`、`TTL 51 (64 − 13)`、`MSS/MTU 1460 / 1500`、`JA4T 42340_2-4-8-1-3_1460_12`、4/4 AI 平台一致、UDP 来源 `80.174.61.71` 与 TCP 一致）；点击「一键修复优化」自动锁定实测可达的 `http://127.0.0.1:1082` 且复检保持 3/3 端点与 4/4 AI 平台一致，断言 `pageErrors: []`、`hasErrorBoundary: false`；临时目录已由 `build-scratch.mjs clean --apply` 自动清理。

| 场景                                 | 证据截图                                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------------------------- |
| 深色主题：深度网络体检 7 项实测结果  | [01-dark-deep-audit.png](assets/2026-12-30-network-deep-audit/01-dark-deep-audit.png)         |
| 深色主题：一键修复优化回执与复检结果 | [02-dark-after-optimize.png](assets/2026-12-30-network-deep-audit/02-dark-after-optimize.png) |
| 浅色主题：深度网络体检与复检结果     | [03-light-deep-audit.png](assets/2026-12-30-network-deep-audit/03-light-deep-audit.png)       |

## 合并推送与签名热部署验收

功能分支已合入最新集成提交 `b4dbefc26`（合并提交 `d78d5435a`），并完成 `arm64` 桌面版构建、Apple Development 签名、打包产物隐藏窗口冒烟验证与 `/Applications/Tavro.app` 原子热部署。

- **分支与构建标识**：合并提交 `d78d5435a` 同步至 `cDragonFly69/rust-all-fixes-and-perf-integration` 并推送至 `tarvo/cDragonFly69/feat-network-deep-audit-optimize`；安装版本 `1.4.265-local.1798647671965.d78d5435a51b`，内置 `tavro --version` 输出一致。
- **代码签名与校验和**：`codesign --verify --deep --strict /Applications/Tavro.app` 通过（`Identifier=com.stablyai.tavro`、`Authority=Apple Development: 8615085084938 (AMS33SRKPH)`、`TeamIdentifier=GLW4LC32UW`）；`app.asar` SHA-256 为 `608604569cab1873b23e9cefd0a3f7f6d3d4a0be2465be0a788eba7f20a3bcbd`，`Contents/MacOS/Tavro` SHA-256 为 `fa87c92cadc8bc64bd4aa563d6d0e142ffbbe4d9c26b83626b460f4e944853b8`。
- **打包后隐藏窗口冒烟**：以打包产物直接启动隔离 `--user-data-dir` 实例并打开右侧「网络」面板触发「深度网络体检」，实测返回 `items: 7`、`collapsedCount: 7`、`pageErrors: []`、`hasErrorBoundary: false`。
- **回滚备份与临时清理**：原子替换已将旧版本备份至 `/Applications/.Tavro.app.old`；构建临时目录及工作树临时 `.dravion/`、`out/`、`dist/` 已在退出清理中回收。
