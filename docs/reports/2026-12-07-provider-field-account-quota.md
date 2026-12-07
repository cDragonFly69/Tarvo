# 模型选择器左下角提供商区域内嵌当前账号额度（方案 A）

按确认的方案 A，在聊天模型选择面板左下角的“提供商”区域内增加了当前账号/来源的实时额度摘要：标题行右侧显示剩余百分比徽章，切换按钮正下方增加细进度条与双窗口/双模型池余量信息，与右侧“思考”滑块的“更快 / 更深入”基线自然平齐，不增加弹窗高度也不压缩模型列表空间。

## 代码改动

本次新增纯逻辑摘要模块、更新提供商底栏字段组件，并补充中英文文案、单测与组件 Fixture。

- **额度摘要与倒计时计算**（[provider-field-quota-summary.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.ts)）：根据当前生效客户端与模型品牌自动匹配主额度池（如 Antigravity 下选 Gemini 模型优先展示 `Gemini 5小时` 并附带 `Claude` 余量，选 Claude 模型反之；Codex/Claude 展示 `5小时` 与 `每周`）；当主池余量 `<= 20%` 时自动切换为橙/红预警色调并在右侧优先展示重置倒计时（如 `1h40m重置`）；当选中 CC Switch API 密钥来源时展示中性 `API 直连 / 无窗口限额`。
- **提供商底栏渲染与自动刷新**（[NativeChatProviderField.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.tsx)）：在 `NativeChatProviderField` 标题行渲染状态胶囊、按钮下方渲染进度细条与左右余量文字，悬浮时通过 Tooltip 展示完整多行额度详情；`NativeChatOptionProviderControl` 打开弹窗时对过期（超过 60 秒）或未加载的额度快照自动触发一次后台刷新。
- **国际化与测试**（[zh.json](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/i18n/locales/zh.json#L614-L621)、[en.json](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/i18n/locales/en.json#L616-L623)、[provider-field-quota-summary.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.test.ts)、[NativeChatProviderField.fixture.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.fixture.tsx)）：补充中英文额度短文案、3 组核心状态单测及深色模式对比 Fixture。

## 验证结果

所有静态检查、单元测试与真实组件渲染截图均在最后一次源码改动后完成并通过。

- **静态检查**：`oxfmt` 与 `oxlint` 检查新增与修改的 4 个 TS/TSX 文件返回 0 警告、0 错误；`tsc -p config/tsconfig.web.json --noEmit` 过滤改动文件无类型错误。
- **单元测试**：`run-vitest.mjs` 运行 [provider-field-quota-summary.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.test.ts)、[provider-source-account-quota.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts) 与 [provider-source-categories.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts) 共 12 条用例全部通过。
- **组件渲染截图**：通过 `fixtures-shot.mjs` 在深色模式下导出真实组件渲染结果，确认左侧进度条与文字行同右侧“思考”滑块底边对齐。

## 实际组件渲染效果

以下截图来自本次新增的 `NativeChatProviderField` 真实 React 组件渲染（深色模式 2x）。

![Antigravity 双池余量正常状态](./assets/2026-12-07-provider-field-account-quota/native-chat__session__options__controls__NativeChatProviderField--antigravityDualPool.dark.png)

![低额度预警与重置倒计时状态](./assets/2026-12-07-provider-field-account-quota/native-chat__session__options__controls__NativeChatProviderField--lowQuotaWarning.dark.png)

![API 密钥直连无窗口限额状态](./assets/2026-12-07-provider-field-account-quota/native-chat__session__options__controls__NativeChatProviderField--apiDirectRoute.dark.png)
