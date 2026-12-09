# 跨厂商订阅账号模型调用：本地 CLIProxyAPI 托管网关接入

本次改动打通了订阅账号内跨厂商模型的调用能力。此前 `Gemini · Antigravity` 订阅账号虽然携带 `Claude Opus / Sonnet` 等其他厂商模型，但只能在 `agy` 会话中调用，无法在 `Claude Code`（`claude`）或 `Codex`（`codex`）会话中直接使用。现在 Tavro 会按需托管本机 `CLIProxyAPI` 网关，将 Antigravity OAuth 订阅账号以本地受保护的 Anthropic / OpenAI Responses 端点暴露给 `claude` 与 `codex` 执行器，同时保持 `agy` 原生调用互不冲突。

## 架构与实现

整个链路分为共享路由标识、主进程网关托管与执行器接线、渲染层跨厂商选择三个部分。

- **统一路由标识与 OAuth 凭据读取**：在 `src/shared/cc-switch/cc-switch-subscriptions.ts` 新增 `antigravityGatewayAccountId`，并在 `src/shared/cc-switch/cc-switch-types.ts` 中放行 `antigravity-account:*` 作为合法的 `CcSwitchRoute.providerId`。在 `src/main/antigravity/native-account-gateway-credentials.ts` 与 `native-account-service.ts` 提供仅限主进程使用的 `readGatewayOAuthCredentials()`，安全读取已保存账号和当前登录的 OAuth token，不向渲染层暴露任何凭据。
- **托管本地 CLIProxyAPI 网关**：新增 `src/main/cc-switch/cc-switch-cliproxy-auth-sync.ts` 与 `src/main/cc-switch/cc-switch-cliproxy-gateway.ts`。网关自动发现本机 `~/codeproject/CLIProxyAPI/cli-proxy-api`（亦支持 `TAVRO_CLIPROXY_API_BIN` 与 `PATH`），在 `userData/cliproxy-gateway/` 生成仅监听 `127.0.0.1` 随机端口和随机本地 API Key 的 `config.yaml`（自动继承当前代理配置），为每个 Antigravity 账号同步带确定性 `prefix` 的 `antigravity-agy-*.json` 凭据文件（保留已缓存的 `project_id` 并清理失效文件），后台启动后轮询 `/healthz` 就绪并在应用退出时清理子进程。
- **Claude Code 与 Codex 执行器接线**：在 `src/main/cc-switch/cc-switch-route-worker-client.ts` 中拦截 `antigravity-account:*` 路由绑定，分别在 `src/main/cc-switch/cc-switch-claude-launch.ts`（注入 `ANTHROPIC_BASE_URL`、`ANTHROPIC_API_KEY` 与 `${prefix}/${model}`）和 `src/main/cc-switch/cc-switch-codex-launch.ts`（配置 `wire_api="responses"` 指向 `http://127.0.0.1:<port>/v1` 与 `${prefix}/${model}`）完成启动环境注入，同时自动补充 `NO_PROXY=127.0.0.1,localhost` 防止系统代理拦截本机回环流量。
- **模型与提供商选择器跨厂商体验**：更新 `native-chat-session-option-set.ts`、`native-chat-model-brand.ts`、`native-chat-brand-browse.ts`、`use-native-chat-model-browser.ts`、`NativeChatModelRoutePicker.tsx`、`NativeChatSessionOptionPopover.tsx` 与 `NativeChatModelSources.tsx`。在 `claude` 或 `codex` 会话中选择 Antigravity 订阅账号时不再强制新开 `agy` 会话，而是直接在当前会话浏览并选用其携带的模型；同时模型选择器侧栏的 `Claude` 等厂商图标会自动识别 Antigravity 订阅携带的跨厂商模型。

## 验证结果

所有静态检查、类型检查、单元测试、真实 `CLIProxyAPI` 进程启动验证及无头浏览器组件渲染截图均已通过。

- **格式化与静态检查**：`pnpm exec oxfmt --write` 与 `pnpm exec oxlint` 覆盖全部 17 个新增及修改文件，结果为 0 警告、0 错误。
- **类型检查**：`pnpm tc:web` 与 `pnpm tc:node` 全部通过。
- **单元测试**：`pnpm test src/main/cc-switch/cc-switch-cliproxy-gateway.test.ts src/main/cc-switch/cc-switch-provider.test.ts src/main/cc-switch/cc-switch-subscription.test.ts src/main/cc-switch/cc-switch-route-worker-client.test.ts src/main/antigravity/native-account-store.test.ts --maxWorkers=2` 全部通过（5 个测试文件，19 条用例）。
- **本地 CLIProxyAPI 实机健康检查**：使用生成的 `config.yaml` 启动 `/Users/dragonfly/codeproject/CLIProxyAPI/cli-proxy-api`，766ms 内响应 `GET /healthz` 返回 `200 {"status":"ok"}`，并在 `SIGTERM` 后正常回收。
- **渲染截图证据**：使用 `pnpm fixtures:shot native-chat/session/options/controls/AntigravityModelCatalog --theme=both` 生成深浅双主题截图，验证菜单打开与模型列表呈现正常。

### 深色主题预览

![Antigravity 模型菜单深色主题](assets/2026-12-09-cross-vendor-subscription-cliproxy-gateway/native-chat__session__options__controls__AntigravityModelCatalog--openMenu.dark.png)

### 浅色主题预览

![Antigravity 模型菜单浅色主题](assets/2026-12-09-cross-vendor-subscription-cliproxy-gateway/native-chat__session__options__controls__AntigravityModelCatalog--openMenu.light.png)
