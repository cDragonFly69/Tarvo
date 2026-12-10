# 修复 Claude 模型列表仅显示泛化名称、不显示具体型号

本次修复解决 Claude 提供商/官方账号在模型选择器中仅显示 `Fable`、`Opus`、`Sonnet`、`Haiku` 等无版本号别名、隐藏具体模型 ID 的问题。

## 根因与修改

- **停止向 Claude CC Switch 提供商预置无版本号 CLI 别名**：[cc-switch-settings.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-settings.ts#L87-L98) 的 `modelsFrom` 原本会把 `CLAUDE_SESSION_OPTION_CATALOG` 里的 4 个无版本号别名（`fable`、`opus`、`sonnet`、`haiku`）写入所有 Claude 提供商的 `models`，导致 `providerSuppliesOwnModels` 恒为 `true`，阻断了回落到官方带版本号模型目录（如 `claude-opus-4-6`、`claude-sonnet-4-6` 等）。改为与 `gemini` 一致，仅收录提供商实际配置的具体模型；未配置自定义模型时自然回落到官方目录。
- **在品牌模型列表中保留具体模型 ID 展示**：[NativeChatModelCombobox.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCombobox.tsx#L193-L198) 在 `brandBrowser` 模式下，当 `label` 与 `choice.value` 不同且无自定义描述时，用 `choice.value` 作为副描述展示具体型号 ID；[model-picker.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/model-picker.tsx#L157-L162) 仅在存在右侧 `description` 时限制左侧名称列宽（`sm:max-w-44`），无描述时允许完整型号 ID 展开显示，避免被截断。
- **移除账号菜单里的更新入口**：[AppRailAccountMenu.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/app-rail/AppRailAccountMenu.tsx) 移除「检查更新」与「CLI 版本与更新」两项低频菜单及对应状态与导入（-65/+2 行）。
- **统一输入框提示条按钮尺寸**：[NativeChatActionButton.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/composer/controls/NativeChatActionButton.tsx) 新增 `compact` 选项，并在 [NativeChatComposerNotices.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/composer/controls/NativeChatComposerNotices.tsx) 传入 `compact`，使「重置后不继续」与「继续」均使用 `size="xs"`（保留主按钮 `default` 与次按钮 `outline` 的层级区分，不再出现 40px 大按钮与小按钮并排），同时不影响独立的 `NativeChatSetupButton`。
- **回归测试更新**：更新 [cc-switch-settings.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-settings.test.ts#L54-L60) 与 [cc-switch-provider.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-provider.test.ts#L247-L253)，验证 Claude 提供商与官方登录不再注入无版本号别名，同时自定义 Claude 模型名称保持不变。

## 验证证据

- `pnpm tc:node`、`pnpm tc:web`：通过。
- `pnpm exec oxlint`（本次修改文件）：0 warnings，0 errors。
- `pnpm test --maxWorkers=2 src/main/cc-switch/cc-switch-settings.test.ts src/main/cc-switch/cc-switch-provider.test.ts src/renderer/src/components/native-chat/session/options/controls/`：10 个测试文件、47 个用例全部通过。
- `pnpm test --maxWorkers=2 src/renderer/src/components/app-rail/`：2 个测试文件、6 个用例全部通过。
