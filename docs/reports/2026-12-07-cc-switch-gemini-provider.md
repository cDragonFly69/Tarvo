# CC Switch Gemini 提供商读取、协议桥接与 Google 品牌选择修复

本次改动打通了本地 `~/.cc-switch/cc-switch.db` 中 `app_type = 'gemini'` 提供商的读取与调用链路，并修复了模型选择器里 Google 品牌强制绑死 Antigravity 账号以及 Antigravity 会话下漏拉 Codex 提供商列表的问题。

## 根因摘要

在改动前，模型面板里无法看到或调用 CC Switch 配置的 Gemini 提供商由三处限制叠加引起：

- 数据库读取与配置解析只接受 `claude` 和 `codex`，`app_type = 'gemini'` 的配置行被 SQL 查询直接过滤，也没有 `GEMINI_API_KEY`、`GOOGLE_GEMINI_BASE_URL`、`GEMINI_CLI_CUSTOM_HEADERS` 与 Gemini 协议的转换实现。
- 左侧点击 Google 品牌时，只要本机存在 Antigravity 账号，逻辑会无条件切到 `antigravity`，忽略已选中或已配置的 CC Switch 提供商。
- 当前会话为 Antigravity 时，`control.available` 为 `true` 但 `control.app` 为空，导致 `codexCatalog` 跳过拉取，Codex 下的 CC Switch 提供商在面板里缺失。

## 代码改动

### 1. CC Switch `gemini` 提供商解析与协议桥接

将 `gemini` 纳入 CC Switch 的共享来源与协议桥接层，使 Claude Code 与 Codex 会话均可通过本地协议桥接调用 Gemini 提供商：

- `src/main/cc-switch/cc-switch-settings.ts`：新增 `gemini` 协议与 `CcSwitchSourceApp`，解析 `GOOGLE_GEMINI_BASE_URL`、`GEMINI_API_KEY`、`GEMINI_MODEL` 及 `GEMINI_CLI_CUSTOM_HEADERS`（兼容 JSON 与 `Key: Value` 格式，自动过滤敏感或跳点请求头）。
- `src/main/cc-switch/cc-switch-provider.ts`：`listCcSwitchProviders` 与 `resolveCcSwitchCliProvider` 查询范围扩展为 `('claude', 'codex', 'gemini')`，仅保留具备 API 凭据的 Gemini 提供商并忽略无密钥的 `official` 项。
- `src/main/cc-switch/protocol/model-gemini-request.ts`、`src/main/cc-switch/protocol/model-gemini-stream.ts`、`src/main/cc-switch/protocol/model-request-write.ts`、`src/main/cc-switch/protocol/model-stream-read.ts`、`src/main/cc-switch/protocol/model-response-read.ts`、`src/main/cc-switch/protocol/model-stream-write.ts`：实现规范请求到 Gemini `generateContent` 的转换（含 `systemInstruction`、工具 Schema 清理、连续同角色消息合并、思维配置）及 Gemini SSE/JSON 响应到 `ModelDelta` 的解析（含思考流、文本、函数调用、用量统计与无 `[DONE]` 哨兵的 EOF 收尾）。
- `src/main/cc-switch/cc-switch-protocol-bridge.ts`、`src/main/cc-switch/cc-switch-model-catalog.ts`、`src/main/cc-switch/cc-switch-route-worker-client.ts`、`src/main/foreign-sqlite-readers/foreign-sqlite-reader-dispatch.ts`：接入 Gemini 上游地址拼装（`/v1beta/models/<model>:streamGenerateContent?alt=sse`）、`x-goog-api-key` 与自定义请求头透传，以及 `/v1beta/models` 模型目录拉取。

### 2. Google 品牌切换与 Antigravity 会话提供商加载

修复了模型选择器在 Google 品牌与 Antigravity 会话下的来源切换逻辑：

- `src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`：将 `codexCatalog` 的拉取条件从 `!control.available` 改为 `!control.app`，确保 Antigravity 会话打开面板时同样加载 Codex/共享 CC Switch 提供商；优化 `browseBrand('google')`，保留当前已选且匹配 Google 的 CC Switch 提供商，非 Antigravity 会话优先匹配已配置的 CC Switch Google 提供商。
- `src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.tsx`：当当前客户端为 `antigravity` 且尚未设置 `sourceBrowse` 时，向提供商下拉列表透传 `brand="google"`，切换至 CC Switch 提供商时保持 Google 品牌视图。

## 验证证据

所有变更均已完成格式化、静态检查、Node 侧类型检查、单元测试以及本机真实数据库只读验证：

- `oxfmt --write` 与 `oxlint`（全部 16 个改动/新增文件）：`0 warnings, 0 errors`。
- Node 类型检查（`config/tsconfig.node.json`）：通过，0 errors。（注：`config/tsconfig.tc.web.json` 仅报仓库既有未改动文件 `src/renderer/src/components/dravion-tools/*` 的历史错误，本次改动的渲染层文件 0 错误。）
- Vitest 单元测试（`src/main/cc-switch/` 全部测试 + `use-antigravity-provider-sources.test.ts`，含新增 `src/main/cc-switch/protocol/model-gemini-protocol.test.ts` 与 `cc-switch-settings.test.ts` 用例）：20 个测试文件、73 条用例全部通过。
- 本机 `~/.cc-switch/cc-switch.db` 只读实测（`listCcSwitchProviders('claude')` / `listCcSwitchProviders('codex')`）：两端均返回 17 个共享提供商，均包含 `gemini-4-neon`（`authentication: "api"`，模型 `gemini-4-neon`）。

## 后续提示

如需在桌面端 `/Applications/Tavro.app` 中立即体验此次修复，需要重新打包并重启桌面应用。
