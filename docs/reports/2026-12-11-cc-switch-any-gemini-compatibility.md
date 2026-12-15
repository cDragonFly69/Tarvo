# CC-Switch `gemini / any` 探测、配置与 Tavro 兼容报告

## 问题背景

用户反馈 CC-Switch 中的 `any` 提供商在 Gemini 侧实际可用，但在 Tavro 中无法调用。排查 `~/.cc-switch/cc-switch.db` 与 Tavro 源码后确认存在三处叠加问题：

- `gemini / any`（`fcf1256e-fa0b-4cbd-afeb-7cf314b6b864`）原配置中的 `GOOGLE_GEMINI_BASE_URL` 带有 `/v1` 后缀（`https://anyrouter.top/v1`），且未配置 `GEMINI_MODEL` 或 `config.model.name`。
- 实测 `anyrouter.top` 的 Gemini 原生通道：`POST https://anyrouter.top/v1/models/gemini-4-neon:generateContent` 返回 HTTP `503`（`No available channel`），而去掉 `/v1` 后走 `POST https://anyrouter.top/v1beta/models/gemini-4-neon:generateContent` 与 `streamGenerateContent?alt=sse` 均返回 HTTP `200`。
- Tavro 前端 [use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts#L91-L150) 在 `selectedClient === 'antigravity'` 时将 `catalogApp` 强行置为 `undefined`，导致无默认模型的 CC-Switch Gemini API 提供商无法加载官方 Google 模型目录兜底，且切源时会错误沿用旧会话的模型 ID。

## 改动内容

本次同时完成了接口探测验证、CC-Switch 配置修正与 Tavro 前端目录兼容修复：

- **接口实测**：使用 `gemini / any` 已有密钥探测 `anyrouter.top`，确认 `GET /v1beta/models`（`x-goog-api-key`）返回 19 个模型（含 `gemini-4-neon`、`gemini-4-carbon`、`gemini-2.5-pro`），其中 `gemini-4-neon` 在 `/v1beta/models/gemini-4-neon:generateContent` 与 `:streamGenerateContent?alt=sse` 下可用（HTTP `200`）；`gemini-4-carbon` 与 `gemini-2.5-pro` 当前上游无可用通道（HTTP `503`）。
- **CC-Switch 配置更新**：更新本机 `~/.cc-switch/cc-switch.db` 中 `gemini / any` 的 `settings_config`，将 `GOOGLE_GEMINI_BASE_URL` 修正为 `https://anyrouter.top`（去掉 `/v1` 以匹配 `/v1beta` 原生路径），并补充 `GEMINI_MODEL: "gemini-4-neon"` 与 `config.model.name: "gemini-4-neon"`，原密钥保持不变。
- **Tavro 兼容修复**：更新 [use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts#L90-L155)，当 `selectedClient === 'antigravity'` 且选中 CC-Switch API 提供商时，启用 `useOfficialModelCatalog('antigravity', 'google')` 作为模型目录兜底；当该提供商未配置任何模型时，不再直接沿用原会话模型，而是停留在 Google 模型列表供用户选择。

## 验证结果

格式化、行数棘轮、Web 类型检查与模型控件单元测试均已通过。

- `./node_modules/.bin/oxfmt --write src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`：通过。
- `node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs`：通过（`max-lines ratchet OK`）。
- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`：通过（0 errors）。
- `./node_modules/.bin/vitest run --config config/vitest.config.ts src/renderer/src/components/native-chat/session/options/controls/ --maxWorkers=2`：通过（8 test files, 41 tests passed）。
