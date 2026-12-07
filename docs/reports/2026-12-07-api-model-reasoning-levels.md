# API 登录与多模型思考等级补齐优化

修复了使用 API Key / 客户端当前配置（如 Antigravity 的 `Gemini 4 Neon`）以及第三方 API 中转模型时，底部误显示「此来源未提供可调的推理等级」的问题。

## 改动内容

- `src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.ts`：
  - 非路由会话（`!route`，如 Antigravity API 登录或客户端当前配置）在宿主未返回推理等级选项（或少于 2 档）时，自动按当前模型 ID 查询 `resolveOfficialModelReasoningLevels` 补齐官方思考等级滑块（如 `Gemini 4 Neon` 的 `Low / Medium / High`），不再空白或提示无推理等级。
- `src/shared/cc-switch/official-model-reasoning-levels.ts`：
  - 增强模型 ID 归一化，支持去除第三方中转 `[tag]` 前缀与 Bedrock 区域前缀（`us.anthropic.` / `eu.anthropic.` 等）。
  - 补全常见推理模型与中转命名变体：Claude 版本前置命名（如 `claude-4.5-sonnet`、`claude-4.6-opus`）、`codex-mini`、`qwen-3`、`kimi-k2*`、`minimax-m2*`、`doubao-seed*` / `seed-1.6*`。
- 单测补齐：
  - `src/shared/cc-switch/official-model-reasoning-levels.test.ts`
  - `src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.test.ts`

## 验证证据

- `oxfmt --write` 与 `oxlint`（4 个改动文件）：`0 warnings, 0 errors`。
- Vitest：`official-model-reasoning-levels.test.ts` 与 `native-chat-model-settings.test.ts` 全部通过。
