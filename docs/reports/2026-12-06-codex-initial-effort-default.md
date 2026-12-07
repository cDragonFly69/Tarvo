# Codex 首次打开思考等级显示为 Medium、发送后跳变为 Max 的修复报告

## 问题现象与根因

首次打开 Codex 智能体对话时，底部模型选择器和思考等级滑块会先显示 `Medium`；在未手动调整等级的情况下发送第一条消息后，界面会突然跳变为 `Max`（与本机 `~/.codex/config.toml` 中配置的 `model_reasoning_effort = "max"` 一致）。

排查后确认问题来自渲染层默认思考等级的回退逻辑与后端实际启动配置不一致，具体由以下三处共同导致：

- `use-native-chat-model-effort.ts` 在会话尚未拿到明确思考等级（`effort.kind.currentValue` 为空）时，调用了 `defaultRoutedEffort(orderedEffortChoices)`，直接编造并展示 `Medium`。
- `native-chat-model-settings.ts` 在路由模式下且未手动指定 `route.effort` 时，同样通过 `defaultRoutedEffort(levels, nativeEffortValue)` 在 `nativeEffortValue` 尚未就绪时回退为 `Medium`；而发送消息时，未手动选择的 `effort` 不会覆写 Codex 配置，Codex 按 `config.toml` 的 `model_reasoning_effort` 运行并在 `thread/start` 后回报 `max`，导致界面跳变。
- `ccSwitch:selection` 之前未返回 Codex `config.toml` 中配置的默认思考等级，API 路由在首条消息发送前也不读取原生模型目录，因此首帧无法提前展示本机 Codex 实际会使用的思考等级。

## 修复内容

本次修改确保首帧展示与 Codex 实际启动配置保持一致，并在配置未知时诚实展示默认态而不再伪造 `Medium`：

- 在 `src/shared/cc-switch/cc-switch-types.ts` 中为 `CcSwitchSelection` 增加可选字段 `defaultEffort`。
- 在 `src/main/cc-switch/cc-switch-codex-config.ts` 中新增 `readCodexConfiguredEffort`，复用现有的 `readPromotedSettingValues` 与 `parseTomlSingleLineStringValue` 从对应 `codexHome/config.toml` 读取 `model_reasoning_effort`。
- 在 `src/main/cc-switch/cc-switch-ipc.ts` 的 `ccSwitch:selection` 处理器中，为本地 Codex 会话（包括原生会话、官方订阅和 API 路由）附带 `defaultEffort`。
- 在 `src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.ts` 中移除会硬编码回退为 `medium` 的 `defaultRoutedEffort`：当路由或原生会话未手选思考等级时，优先采用 `nativeEffortValue` 或 `selection.defaultEffort`（若当前模型列表未列出该等级则补入可选项）；若两者均未知，则保持未设定（`valueSource: 'unknown'`）。
- 在 `src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-effort.ts` 中，当 `explicitEffortValue` 为空时不再回退为 `medium`，而是保持中性指示条并展示多语言文案 `Default`（中文为“默认”）；无思考等级选项的模型继续展示 `Standard`。

## 验证结果

所有相关类型检查、代码规范检查与单元测试均已通过：

- 单元测试：`./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/cc-switch/cc-switch-settings.test.ts src/main/cc-switch/cc-switch-session-change.test.ts src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.test.ts --maxWorkers=2`，3 个测试文件共 23 条用例全部通过（包含新增的 3 条针对 Codex `defaultEffort` 与未知等级回退的回归用例）。
- 类型检查：`npm run tc:node && npm run tc:web` 通过，退出码 0。
- 代码规范与格式：`./node_modules/.bin/oxlint` 报告 0 errors、0 warnings；`./node_modules/.bin/oxfmt --check` 全部通过。
