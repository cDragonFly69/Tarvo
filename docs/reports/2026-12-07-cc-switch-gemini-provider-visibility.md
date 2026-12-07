# 修复 CC Switch Gemini 提供商（gemini-4-neon）在提供商列表中缺失

本次排查并修复了 CC Switch 中已配置 `Gemini CLI -> gemini-4-neon` 但在 Tavro 聊天提供商面板中不可见的双层原因：一方面当前运行的 `/Applications/Tavro.app` 尚未包含本地未打包的 Gemini 支持代码；另一方面源码中的提供商分类和模型过滤逻辑也会隐藏或错放 CC Switch 的 Gemini API 提供商。

## 原因分析

结合 `~/.cc-switch/cc-switch.db` 实际数据、`/Applications/Tavro.app` 包体检查与前端提供商选择器源码，确认以下问题。

- **已安装包未包含 Gemini 读取逻辑**：本地 `~/.cc-switch/cc-switch.db` 中存在 `id=cc-gemini-neon`、`app_type=gemini`、`name=gemini-4-neon` 的配置，但当前 `/Applications/Tavro.app/Contents/Resources/app.asar`（`1.4.215-local.1796640589113.972794430564`，18:49 构建）不含 `GOOGLE_GEMINI_BASE_URL` 与新版分类代码，旧包 SQL 只读取 `claude` 与 `codex`。
- **Gemini 分类与共享去重缺失**：在 [provider-source-categories.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.ts) 中，`google` 位于 `CORE_CLIENT_BRANDS` 内不会生成独立品牌标签，而点击 `Gemini · Antigravity` 标签只过滤 `app === 'antigravity'`，导致 CC Switch 的 Gemini API 提供商在 `accounts`、`antigravity`、`ccs-brand:*` 与 `ccs-other` 四个视图下全部缺失，只在 `codex` 与 `claude` 中重复出现。
- **切换提供商后模型过滤与默认模型联动缺失**：在 [NativeChatModelSources.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx) 点击非 Antigravity 提供商时未按提供商品牌更新 `brand`，[NativeChatModelRoutePicker.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx) 在非 Antigravity 场景未对自带模型清单开启 `showAllChoices`，且 [use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts) 在当前对话切换提供商时仍沿用旧模型名，导致从 Codex 切到 `gemini-4-neon` 时无法直接选中其配置的模型。

## 代码改动

本次改动覆盖 CC Switch 配置解析、提供商分类去重、模型面板过滤与会话切换联动。

- **补齐 Gemini 模型配置兜底并拆分请求头解析**（[cc-switch-settings.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-settings.ts#L204-L234)、[cc-switch-custom-headers.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-custom-headers.ts)）：除 `env.GEMINI_MODEL` 与顶层 `model` 外，同步读取 `config.model.name`，并将自定义请求头解析拆入独立模块以满足 300 行 lint 上限。
- **在 Gemini 分类下展示去重后的 CC Switch Gemini 提供商**（[provider-source-categories.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.ts#L77-L242)、[NativeChatModelSources.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx#L140-L185)、[NativeChatModelSourceList.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx#L58-L67)）：`antigravity` 分类计入并展示去重后的 CC Switch Google/Gemini API 提供商（分区标题 `CC Switch · Gemini`），同时保留底层 `codex`/`claude` 桥接路由；`all`、`ccs-brand:*` 与 `ccs-other` 统一按 `provider.id` 去重，图标改用 `detectCcsProviderBrand` 识别。
- **修复选中提供商后的模型可见性与切换模型选择**（[NativeChatModelRoutePicker.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx#L278)、[use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts#L191-L256)、[NativeChatSessionOptionPopover.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx#L290)）：点击提供商同步更新品牌、自带模型清单的提供商开启 `showAllChoices`、在当前会话切换到不含旧模型的提供商时自动落到该提供商配置的模型，并修正 Antigravity 会话下 `selectedSource` 读取 `codexCatalog` 的问题。

## 验证结果

所有静态检查与单元测试均在最后一次编辑后执行并通过。

- **格式化与静态检查**：`oxfmt` 与 `oxlint` 对全部 10 个改动及新增文件返回 0 警告、0 错误；`config/tsconfig.node.json` 全部通过；`tsc -p config/tsconfig.web.json --noEmit` 过滤本次改动文件无类型错误。
- **单元测试**：`run-vitest.mjs` 运行 5 个测试文件共 21 条用例全部通过，涵盖 [cc-switch-settings.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-settings.test.ts)（含 `config.model.name` 兜底）、[cc-switch-provider.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/cc-switch-provider.test.ts)、[model-gemini-protocol.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/protocol/model-gemini-protocol.test.ts)、[provider-source-categories.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts)（含 `gemini-4-neon` 归类与去重）以及 [native-chat-model-settings.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.test.ts)。
- **待办提示**：当前本机 `/Applications/Tavro.app` 尚未用包含这批改动的最新源码重新打包覆盖，需要重新打包并重启应用后才能在桌面端直接看到 `gemini-4-neon`。
