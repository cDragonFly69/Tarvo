# 内网 HTTP CCS 放行、核心厂商常驻与 ECONNRESET 防崩溃修复

本次修复集中解决了内网环境使用 Tavro 时的四个关联问题：CC Switch 配置因使用内网 HTTP 地址（如 `http://10.200.1.26:3000`）被误判不可用、模型选择器左侧栏默认只显示 OpenAI 与 Claude、纯内网无代理时 Claude 防泄漏状态提示“代理离线”且无法保留直连模式，以及上游网关异常重置连接时未捕获的 `read ECONNRESET` 导致主进程退出。

## 根因与修复详情

四处问题分别对应不同的网络策略、界面过滤和异常边界，现已逐一闭环修复。

- **内网 HTTP CCS 供应商放行**：`src/main/cc-switch/cc-switch-settings.ts` 此前仅允许 `https:` 或本机回环 `http://127.0.0.1` / `localhost`，导致公司内网 `http://10.200.1.26:3000` 等地址全部报 `This provider needs an HTTPS API address...` 并误触发红色操作按钮。现已在 `src/main/network/managed/network-policy.ts` 扩展 `privateLanHost` 支持私网网段（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`100.64.0.0/10`、`169.254.0.0/16`、私网 IPv6）及 `.local` / `.internal` / `.lan` / 无点号内网主机名，并在 `cc-switch-settings.ts` 放行本地与私网 HTTP 地址，同时继续拒绝公网明文 HTTP。
- **核心厂商栏常驻显示 DeepSeek 与 GLM**：`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx` 在紧凑模式下此前仅展示已成功解析出模型的厂商；当内网 CCS 供应商因 HTTP 校验失败而模型列表为空时，左侧栏就只剩 OpenAI 和 Claude。现已改为始终展示 `CORE_MODEL_BRANDS`（OpenAI、Claude、Google、DeepSeek、Zhipu/GLM），官方模型目录与恢复后的内网供应商都可直接触达。
- **“代理离线”原因与内网直连模式保留**：“代理离线”来自输入框旁的 Claude 防泄漏状态胶囊（`ClaudeLeakProtectionChip.tsx`），在 `claudeProxy.mode === 'auto'` 时会检测系统是否运行了 Clash/FlClash 等上游代理，纯内网直连环境未开启代理便会显示“代理离线”。此外旧迁移逻辑会把用户手动选定的 `direct` 模式强行改回 `auto`。现已仅迁移历史 `inherit` 状态、尊重用户显式设置的 `direct` 模式，并在 `direct` 模式下以中性文案显示“直连模式”。
- **ECONNRESET 不再导致主进程或守护进程崩溃**：`src/main/network/managed/network-forwarding.ts` 的 `forwardManagedHttp` 此前缺少 `wire`、`request`、`response` 的 `error` 事件监听，`tunnelManagedConnection` 与 `upgradeManagedWebSocket` 在 `owner.connect` 之前也未挂载 `client` 错误监听；`src/main/cc-switch/cc-switch-protocol-bridge.ts` 也缺少 `clientError` 与请求/响应流错误监听；同时 `main-process-error-guards.ts` 与 `tavrod-process-error-guards.ts` 仅忽略 `EIO` / `EPIPE`，未拦截 `ECONNRESET`。现已补齐转发层与协议桥接层的 socket 错误处理，并在进程级未捕获异常守卫中将 `ECONNRESET`、`ECONNABORTED`、`ERR_STREAM_PREMATURE_CLOSE` 降级为非致命日志记录，不再退出主进程。

## 验证结果

所有静态检查、类型检查与单元测试均已通过。

- **格式化与静态检查**：`pnpm exec oxfmt --write` 与 `pnpm exec oxlint` 检查全部 10 个改动及测试文件，结果为 0 警告、0 错误。
- **类型检查**：`pnpm tc:web` 与 `pnpm tc:node` 全部通过。
- **单元测试**：`pnpm test src/main/cc-switch/cc-switch-settings.test.ts src/main/cc-switch/cc-switch-provider.test.ts src/main/cc-switch/cc-switch-protocol-bridge.test.ts src/main/network/managed/network-policy-lan-proxy.test.ts src/main/startup/process-failure/main-process-error-guards.test.ts --maxWorkers=2` 全部通过（5 个测试文件，15 条用例），覆盖了内网 HTTP 地址放行、公网 HTTP 拦截，以及 `ECONNRESET` 触发 `uncaughtException` 时不退出主进程。

## 补充修复（内网 CLI 客户端内安装与代理探测超时）

- **未安装 CLI 改为客户端内直接安装**：更新 `src/renderer/src/components/agent/AgentLaunchInstallPrompt.tsx`，当目标宿主支持 Tavro 托管安装（覆盖 `claude`、`codex`、`antigravity`、`opencode`、`cursor`、`copilot`、`grok`、`kimi`、`omp` 等）时，直接内嵌 `ManagedRuntimeInstallRow` 在客户端内通过已配置代理下载并安装 CLI，不再跳转到外部网页；仅在无托管安装器的 Agent 上保留外链兜底。
- **内网代理探测超时放宽**：在 `src/main/network/managed/proxy-probe-service.ts` 中将 `DEFAULT_PROBE_TIMEOUT_MS` 从 `2000ms` 提高到 `5000ms`，降低跨网段或 VPN 代理握手时的误超时；同时已通过 `oxfmt` / `oxlint` 与 `pnpm tc:web && pnpm tc:node` 验证。
- **扩展思考等级补齐标准档位**：针对 `xsj-1000` 等 CC Switch 供应商仅在 `modelCatalog` 中声明 `xhigh` / `max` / `ultra` 高档位导致无法选择 `low` / `medium` / `high` 的问题，更新 `src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.ts` 的 `routedReasoningChoices`：当供应商声明的档位不含任何标准中低档位且模型存在官方思考档位定义时，自动合并官方标准档位与供应商扩展档位（如 `gpt-6.2-astra` 恢复为 `none / low / medium / high / xhigh / max`），同时保留 `reasoningUnavailable` 模型的禁用逻辑；已新增单元测试并通过 `native-chat-model-settings.test.ts`（10/10 通过）与 `pnpm tc:web`。
