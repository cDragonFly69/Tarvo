# 网络面板捕获补齐报告

日期：2026-12-15
范围：Tavro 网络面板捕获链路（主进程、Electron 窗口、CC Switch 模型桥接与受管 Agent 子进程）
结论：代码与单元/集成测试已完成，尚未打包或替换本机运行中的应用。

## 1. 一句话结论

Tavro 现在把主进程、Electron 窗口、CC Switch 桥接和受管 Agent 的请求统一经过带每通道随机凭据的常驻本地捕获代理，默认关闭严格代理时也会记录域名、来源、路线和上下行字节，同时把代理策略与展示标签分开、保留显式代理覆盖，并在回退到系统代理时保持 `webRequest` 观察。已通过 72 项相关单元与集成测试、真实 Node 主进程 `fetch` 测试、主项目与 Web 类型检查、格式和 lint 检查；本轮没有打包，也没有修改本机正在运行的 Tavro 应用，因此真实窗口的端到端呈现和代理 407 登录流程还需要在打包后复核。

## 2. 做完了什么

**对照 Muyu 的捕获机制。** 只读检查 `/Applications/Muyu.app` 的 `app.asar` 后确认，Muyu 使用一个常驻本地 HTTP 代理承接窗口和受管进程流量：Electron 会话通过固定代理指向本地监控端口，子进程继承该端口的代理环境变量，主进程也会启用全局环境代理。监控代理为每个 CONNECT/HTTP 请求建立连接记录，在上游代理与直连之间分流并计数字节，用有界表只保留最近连接，再通过 `lsof`/`netstat` 与 `ps`/`tasklist` 把代理客户端端口归属到具体进程，界面据此显示 `Muyu (窗口)`、`agy`、`DeepSeek` 等来源。

**常驻捕获代理与上游分流。** `src/main/network/managed/network-service.ts` 现在在启动时开放全部捕获通道，覆盖 `app`、`browser`、`claude`、`executor` 以及按厂商/Agent 细分的 `agy`、`codex`、`deepseek`、`gemini`、`opencode`、`zhipu`、`openai` 端口。普通模式下按应用代理设置、系统代理、环境变量、直连的优先级解析上游，支持绕过规则与阻断规则；连接和字节统计沿用现有转发器与 `NetworkMonitor` 的 500 条上限。新增解析与通道定义位于 `src/main/network/managed/capture-route.ts`、`capture-channels.ts`、`network-capture-controller.ts`。

**Tavro 主进程与 Electron 会话。** `src/main/network/proxy-session-application.ts` 在非严格模式下把默认、浏览器和更新器会话的固定代理指向对应捕获端口，严格保护模式仍使用原有受管端点与 `<-loopback>` 规则。`src/main/network/managed/network-desktop.ts` 通过 Node 的 `http.setGlobalProxyFromEnv` 把主进程直接发出的 `fetch`/`http` 请求也接到捕获代理，并在退出时恢复全局状态。`Tavro 应用` 的来源标签改为 `Tavro (窗口)` / `Tavro (window)`，对应修改在 `src/renderer/src/i18n/locales/zh.json` 与 `en.json`。

**CC Switch 模型桥接。** `src/main/cc-switch/cc-switch-bridge-network.ts` 在原有决策可原生执行时，把上游代理地址改为对应提供商通道的捕获端口，包含 Google/Antigravity、DeepSeek、Claude、OpenAI、Zhipu 等域名映射；需要委托 Electron 会话的转换路径随默认会话一起进入捕获代理。主进程 HTTP 客户端的路由查询也会返回真实直连或上游代理，而不是捕获端口本身。

**受管 Agent 与子进程。** PTY 启动环境、受管 Provider 进程、结构化 Agent 启动环境、Claude/执行器启动环境和 Go CLI 环境会注入带通道归属的本地捕获代理变量，并清理大小写变体别名。通道映射覆盖 `agy`、`Claude`、`Codex`、`DeepSeek`、`Gemini`、`OpenCode`、`Zhipu`、`OpenAI`；未指定通道的终端进程通过 `lsof`/`netstat` 与 `ps`/`tasklist` 做进程名兜底识别，相关实现位于 `src/main/network/managed/connection-process-owner.ts`。WSL 与远程启动保持原有环境策略，不注入不可达的本机回环地址。

**安全与防重复。** 连接表只保存域名、端口、协议、时间、字节、路由、状态和来源名，不保存完整 URL、查询参数、请求头、Cookie、Authorization 或正文；代理地址展示前已去除账号密码。代理层已经覆盖的 Electron 会话不再重复写入 `webRequest` 观察条目，避免同一请求出现双份记录。

**独立审查后的加固。** 11 个以上本地捕获端口现在每次启动为每个通道生成高熵随机 Basic 凭据，HTTP、CONNECT 和 WebSocket 升级都必须校验 `Proxy-Authorization`，缺失或跨通道使用直接返回 407 且不会接触上游代理；Electron 会话通过现有登录凭据映射接收本地凭据，子进程与 Rust 桥接通过代理 URL 携带凭据，连接快照与日志不记录本地 token。CC Switch 桥接改为按 `provider.app` 与现有 managed／`claudeProxy` 规则选择路由源，主机名只决定展示标签，Claude 搭配第三方域名与非 Claude 提供商搭配 Anthropic 域名互不串用严格路由。`webRequest` 观察器改为检查会话实际应用的代理规则后才关闭，系统 PAC／SOCKS 等回退路径仍保留观察。路由与 `NO_PROXY` 对回环、`0.0.0.0`／`::`、私有 LAN 网段和 `.local` 自动直连，并拒绝指向自身捕获端口的自连；进程归属探测增加按代理端口的单飞去重和冷却，启动环境里显式提供的账号或启动代理变量不再被清空。CLIProxyAPI 网关在捕获可用时把代理配置指向 Antigravity 捕获通道，凭据仍按既有权限写入 0600 配置文件。

**Electron `net.fetch`／`net.request` 的 407 回归修复。** 复核发现 Electron 默认会话在未预热时直接调用 `net.fetch` 收到本地捕获代理 407 不会触发 `app.on('login')`，只有 `net.request` 的 `login` 事件会被消费。现在 `src/main/host/electron-proxy-login-fetch.ts` 提供 `createProxyLoginRequest` 与 `fetchWithSessionProxyLogin`，统一为请求挂接 `login` 回调并按会话读取本地或配置代理凭据；`electron-manual-redirect-fetch.ts`、`electron-speech-services.ts`、主进程 HTTP 客户端以及 updater、nudge、扩展商店、反馈等全部 `net.fetch`／`net.request` 调用点已迁移，没有散落的裸调用。默认会话未配置凭据时仍回退到普通 `net.fetch`，不影响无代理场景。

## 3. 没做完什么

**系统 PAC、受限作用域和 SOCKS 上游模式暂不经过捕获代理。** 捕获代理只能转发 HTTP/HTTPS 上游；当应用设置或环境变量使用 SOCKS，或 macOS 系统代理为 PAC、受限作用域时，Electron 会话保留原有代理路径，并通过保留的 `webRequest` 观察器记录域名和会话代理解析，但没有代理层字节与真实连接证据。需要后续补齐 SOCKS 转发或 PAC 决策后才可完整覆盖。

**没有做真实打包应用验收。** 本轮按要求只提交当前隔离分支，没有打包、没有替换 `/Applications/Tavro.app`，也没有在真实 Electron 窗口中截图核对；验证来自单元测试、真实本地 HTTP 与上游 CONNECT 代理集成测试，以及 Node 主进程全局代理下的真实 `fetch` 测试。Electron 收到本地 407 后的登录凭据回填已用真实本地 407 服务与模拟 Electron `net.request` 的 `login` 事件验证，但未在打包后的真实窗口中走完整挑战流程；CLIProxyAPI 网关的凭据代理配置同样未启动真实二进制验证。

**`npm run tc:web` 未按原脚本执行。** 本工作树通过共享目录提供 `node_modules` 依赖，类型检查脚本因该目录是符号链接以 `ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH` 拒绝运行。已改用本地 `tsc` 直接检查 `config/tsconfig.tc.web.json` 和 `config/tsconfig.node.json`，两者均以退出码 0 通过。

## 4. 证据

### 测试

72 项相关 Vitest 测试全部通过，覆盖多通道捕获、直连与上游代理路由标记、阻断、字节统计、请求秘密和本地 token 不进入快照、未授权与跨通道 407 拒绝、上游代理不被未授权请求接触、Electron 默认会话未预热 407 通过 `login` 回调恢复、全仓裸 `net.fetch`／`net.request` 静态检查、主进程全局 `fetch` 捕获、子进程环境与显式代理保留、进程归属与单飞/冷却、Claude 与非 Claude 双向路由分离、会话代理严格/非严格与回退观察路径、私有 LAN 直连和自环拒绝。另有 7 项捕获测试在真实 Node 运行时下复跑通过，其中包含主进程全局 `fetch` 携带本地代理凭据穿过认证。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/network/managed/capture-route.test.ts src/main/network/managed/network-capture.test.ts src/main/network/managed/capture-proxy-environment.test.ts src/main/network/managed/connection-process-owner.test.ts src/main/network/managed/capture-proxy-auth.test.ts src/main/network/proxy-session-application.test.ts src/main/network/configured-proxy-child-env.test.ts src/main/network/configured-proxy-child-env-capture.test.ts src/main/network/managed/network-protection.test.ts src/main/network/managed/network-request-observer.test.ts src/main/network/managed/network-policy-lan-proxy.test.ts src/main/cc-switch/cc-switch-bridge-network.test.ts src/main/cc-switch/cc-switch-bridge-capture.test.ts src/main/cc-switch/cc-switch-cliproxy-gateway.test.ts src/main/provider-process/provider-process-launch.test.ts src/main/provider-process/worker-provider-owner-launch.test.ts src/main/antigravity/antigravity-chat-route.test.ts src/main/agent-environment/agent-environment-network.test.ts src/main/host/electron-proxy-login-fetch.test.ts --maxWorkers=2
```

[测试输出](assets/2026-12-15-network-monitor-capture/vitest.txt)

### 类型检查、格式与 Lint

主进程和 Web 类型检查退出码均为 0；改动 TypeScript 文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均通过。`npm run tc:web` 仍受工作树 `node_modules` 符号链接限制以 `ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH` 拒绝启动，失败输出与直接 `tsc` 的回执一并保存在类型检查记录中。

[类型检查输出](assets/2026-12-15-network-monitor-capture/typecheck.txt) · [格式与 Lint 输出](assets/2026-12-15-network-monitor-capture/lint-format.txt)

## 5. 怎么自己复核

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/network/managed/capture-route.test.ts src/main/network/managed/network-capture.test.ts src/main/network/managed/capture-proxy-environment.test.ts src/main/network/managed/connection-process-owner.test.ts src/main/network/managed/capture-proxy-auth.test.ts src/main/network/proxy-session-application.test.ts src/main/network/configured-proxy-child-env-capture.test.ts src/main/cc-switch/cc-switch-bridge-capture.test.ts src/main/host/electron-proxy-login-fetch.test.ts --maxWorkers=2
node_modules/.bin/tsc -p config/tsconfig.node.json --noEmit
node_modules/.bin/tsc -p config/tsconfig.tc.web.json --noEmit
git status --porcelain | awk '{print $2}' | grep -E '^src/.*\.(ts|tsx)$' | xargs node_modules/.bin/oxlint --deny-warnings
```

## 6. 参考

- 参考实现：`/Applications/Muyu.app/Contents/Resources/app.asar`（只读对照 `shared/muyu/muyu-direct-hosts.js`、`out/main/chunks/browser-identity-mode-store-D_PZPPz5.js` 中的本地代理、路由与进程归属逻辑）
- 现有网络面板与路由设计：`docs/reports/2026-11-29-network-muyu-design.md`、`docs/reports/2026-12-01-network-muyu-routing.md`
- 缺陷登记：`docs/bug-checklist.md` 的 BUG-025、BUG-026、BUG-027
- 呈现规范：`docs/reporting.md`
- 需求来源：任务单「参考 Muyu.app 网络面板，补齐 Tavro 网络面板对 Google / DeepSeek / 各 Agent 及主进程出站请求的捕获展示」
