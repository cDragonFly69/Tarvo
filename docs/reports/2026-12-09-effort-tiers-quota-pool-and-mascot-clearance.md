# 思考档位补齐、多厂商额度池联动与小宠物底部留白修复报告

本次交付覆盖三项交互与配置修复：更新官方思考档位表并补齐中转网关缺失的更高档位、为多厂商订阅账号实现随当前模型自动匹配的额度池展示与切号保活，以及为对话区底部补足小宠物高度留白，避免遮挡已发消息的复制按钮。

## 变更范围

- **官方思考档位与中转合并**
  - `src/shared/cc-switch/official-model-reasoning-levels.ts`：更新 Gemini 4 旗舰（`gemini-4-neon`、`gemini-4-hydrogen`）为 `low / medium / high / xhigh`（其余 Gemini 4 为 `low / medium / high`）、Claude Opus/Sonnet 5+ 为 `low / medium / high / xhigh / max`、GLM 5+ 为 `low / high / max`。
  - `src/shared/agent-session/options/view/effort-level-order.ts`：导出 `effortLevelRank` 供档位比较与降档复用。
  - `src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.ts`：中转网关只声明低档时合并补齐官方更高档并标注 `description`（提供商明确声明不支持时仍隐藏）。
- **多厂商订阅额度池随模型自动匹配 & 用量抽屉联动**
  - `src/renderer/src/components/native-chat/session/options/controls/provider-source-quota-views.ts`：新增 `resolveAntigravityQuotaFamily` 与 `hasMultipleAntigravityQuotaPools`，支持按 `gemini` / `claude` 池生成双环。
  - `src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.ts` 与 `NativeChatProviderQuotaFooter.tsx`：按 `currentModel` 匹配对应额度池，在底栏轻标当前池名（`Gemini` / `Claude`），悬停提示继续保留双池完整数字。
  - `src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.tsx`、`NativeChatModelSources.tsx`、`NativeChatModelSourceList.tsx`：将 `currentModel` 传入选号列表，多池 Antigravity 分组默认跟随当前模型池，并将右上角切换改为直观的 `Gemini | Claude` 分段开关。
  - `src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`、`ProviderQuotaMetricRows.tsx`、`ProviderQuotaAccountControls.tsx`：提升用量抽屉 `selectedGroup` 状态，使底部「已登录账号」列表与上方 `总览 / Gemini / Claude / GPT` Tab 联动，并在表头标出当前池名。
- **切账号自动沿用已选模型与思考等级**
  - `src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`：在 Claude / Codex 会话中切换 Antigravity 订阅账号时，若已选模型且允许切换，直接沿用当前模型与思考等级应用新账号，无需再次点击同一模型。
  - `src/renderer/src/components/native-chat/session/options/controls/native-chat-route-model-choices.ts`：若目标账号支持的档位不含原高档（例如 `xhigh`），按档位顺序自动降档至最接近的可用档位而非清空。
- **小宠物遮挡已发消息复制按钮**
  - `src/renderer/src/components/native-chat/appearance/native-chat-appearance-style.ts`：将主对话区底部留白由 `pb-5`（20px）调整为 `pb-18`（72px），清出输入框顶部小宠物约 75px 的向上占位高度。

## 验证证据

全部改动完成后执行了类型检查、格式检查、Lint 与单元测试，结果均通过：

- `pnpm tc:web`：通过（0 errors）。
- `pnpm exec oxfmt --check`（18 个本次修改文件）：全部通过。
- `pnpm exec oxlint`（18 个本次修改文件）：0 warnings，0 errors。
- `pnpm test --maxWorkers=2 src/shared/cc-switch/official-model-reasoning-levels.test.ts src/renderer/src/components/native-chat/session/options/controls/ src/renderer/src/components/status-bar/usage/`：16 个测试文件、69 个测试用例全部通过（含新增及更新的官方档位、中转高档补齐、Antigravity 按模型切换额度池用例）。

## 交付状态

本次 18 个源码/测试文件与本报告均保留在本地工作区（尚未提交或重新打包），可按需独立提交并触发 `pnpm run build:mac`。
