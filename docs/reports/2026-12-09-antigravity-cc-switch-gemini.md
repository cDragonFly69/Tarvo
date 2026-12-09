# Antigravity 原生接入 CC Switch Gemini 渠道

将 CC Switch 中的 Gemini API 供应商接入 Antigravity（`agy acp`）原生链路，替代跨客户端走 Codex 协议转换的旧路径，消除 Codex 元数据字段落库和协议转译损耗。

## 转发机制

本地转发由主进程内的 `CcSwitchProtocolBridge` 承担，仅监听 `127.0.0.1` 随机端口，真实 API Key 与自定义请求头不暴露给子进程或渲染层。

1. 启动 ACP 进程时，Tavro 调用 `buildCcSwitchAntigravityLaunch` 解析绑定的 CC Switch Gemini 供应商，在桥接器中注册路由 `/bridge/<route-id>` 并签发随机临时令牌。
2. `acp-structured-launch-resolution.ts` 将 Antigravity 会话固定在独立的 Tavro `agy` 目录，认证方式设为 `gemini-api-key`，并把 `GOOGLE_GEMINI_BASE_URL` 与 `GEMINI_API_KEY` 指向本地桥接地址和临时令牌。
3. `agy acp` 发出原生 Gemini 请求（如 `/v1beta/models/<model>:streamGenerateContent?alt=sse`）时，桥接器先校验回环 `Host`、拒绝浏览器 `Origin`，并用常量时间比对校验 `x-goog-api-key`。
4. 校验通过后，`forwardGeminiNativeRequest` 按原请求方法、路径、查询串与原始请求体直通转发至上游 `baseURL`，自动补入 CC Switch 中配置的 `GEMINI_CLI_CUSTOM_HEADERS` 和真实 `x-goog-api-key`，并流式回传 SSE 响应；若上游报错，响应正文中的真实 Key 与临时令牌会被脱敏为 `[redacted]`。

## 核心改动

- 共享与主进程类型：`src/shared/cc-switch/cc-switch-types.ts`、`src/main/cc-switch/cc-switch-reader-result.ts`、`src/main/cc-switch/cc-switch-route-worker-client.ts`、`src/main/cc-switch/cc-switch-session-policy.ts`、`src/main/cc-switch/cc-switch-ipc.ts`、`src/main/cc-switch/cc-switch-official-catalog-cache.ts` 扩展 `CcSwitchApp` 支持 `'antigravity'`，同时保持 Antigravity OAuth 账号仍走原生账号链路。
- 供应商解析与原生透传：`src/main/cc-switch/cc-switch-provider.ts`、`src/main/cc-switch/cc-switch-provider-types.ts` 仅向 Antigravity 暴露 Gemini API 供应商；`src/main/cc-switch/cc-switch-protocol-bridge.ts` 与 `src/main/cc-switch/cc-switch-gemini-passthrough.ts` 新增原生 Gemini 透传通道。
- ACP 启动接线：`src/main/cc-switch/cc-switch-antigravity-launch.ts`、`src/main/acp/launch/acp-structured-launch-resolution.ts`、`src/main/acp/launch/acp-structured-launch-types.ts`、`src/main/acp/launch/acp-launch-home-before-first-turn.ts` 在 Antigravity 绑定 CC Switch 路由时注入本地桥接环境变量与 `gemini-api-key` 认证。
- 模型与来源选择器：`src/renderer/src/lib/agent-session/launch/open-model-route-chat.ts` 与 `src/renderer/src/components/native-chat/session/options/controls/` 下相关组件合并展示 Antigravity 原生 OAuth 账号与 CC Switch Gemini API 供应商，并支持在当前会话内切换或发起新会话。

## 验证证据

- 单元测试：`./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/cc-switch/cc-switch-provider.test.ts src/main/antigravity/antigravity-agy-tavro-home-launch-env.test.ts src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts src/renderer/src/lib/agent-session/launch/open-model-route-chat.test.ts src/main/cc-switch/cc-switch-session-change.test.ts` 通过（5 个文件，27/27 用例通过）；`cc-switch-protocol-bridge.test.ts -t "Antigravity"` 通过（1/1）。注：`cc-switch-protocol-bridge.test.ts` 中原有 forged-host 用例在本机 Node v26.12.1 下因 Undici `fetch` 忽略受限 `Host` 请求头返回 400（与本次改动无关）。
- 静态检查：改动与新增的 24 个源码文件通过 `./node_modules/.bin/oxlint`（0 error）；`tsc -p config/tsconfig.node.json --noEmit` 通过；`tsc -p config/tsconfig.web.json --noEmit` 无非 `TS6307` 类型错误。
- 真实端到端转发：通过 `tsx` 加载本机 `~/.cc-switch/cc-switch.db` 中的 `gemini-4-neon`（`https://ps.air-outer.com`，自定义头 `originator: codex_cli_rs`），启动本地 `CcSwitchProtocolBridge` 并拉起真实 `agy acp --gemini-dir <tmp> --app-data-dir antigravity-cli`，依次完成 `initialize`、`authenticate(gemini-api-key)`、`session/new`、`session/set_model(gemini-4-neon)` 与 `session/prompt`，上游返回 `stopReason: "end_turn"`，回复内容为 `BRIDGE_OK`。
