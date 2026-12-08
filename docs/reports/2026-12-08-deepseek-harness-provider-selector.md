# DeepSeek Harness 同步补齐提供商选择与跨客户端切换

## 一句话结论

已完成 DeepSeek Harness（`dsh`）会话内提供商选择器的全链路补齐，体验与 Codex 和 Gemini（Antigravity）保持一致，并通过静态检查、全量 Web 类型检查、单元测试及浅色/深色组件渲染验收。

## 问题原因与改动内容

此前 `NativeChatSessionOptionPopover` 虽在 `canBrowseSources` 中放行了 `dsh`，但 `ModelRouteClientApp` 与 `useNativeChatCcSwitch` 只识别 `codex`、`claude` 与 `antigravity`，导致 `dsh` 会话下的 `currentClientApp` 为 `undefined`，底部提供商字段与跨客户端来源面板被整体跳过。

- **将 `dsh` 纳入一等模型路由客户端**：扩展 `use-antigravity-provider-sources.ts` 中的 `ModelRouteClientApp` 为 `CcSwitchApp | 'antigravity' | 'dsh'`，同步更新 `use-native-chat-cc-switch.ts`（暴露 `currentClientApp: 'dsh'`、`available: true` 及 `startChat` 对 `dsh` 的直连启动）与 `open-model-route-chat.ts` 的跨会话路由校验。
- **补齐提供商列表、分类筛选与品牌图标**：在 `NativeChatModelSources.tsx`、`NativeChatModelSourceNav.tsx` 与 `provider-source-categories.ts` 中纳入 `DeepSeek Harness` 客户端分组与分类标签，并将 CC Switch 中配置的 DeepSeek API 供应商同步聚合进 `dsh` 分类；在 `native-chat-model-brand.ts` 中为 `dsh` 映射 `deepseek` 品牌图标。
- **对齐模型浏览器、刷新与额度分支**：在 `use-native-chat-model-browser.ts`、`NativeChatModelRoutePicker.tsx`、`NativeChatSessionOptionPopover.tsx`、`NativeChatProviderField.tsx` 与 `provider-source-account-quota.ts` 中补齐 `dsh` 分支，保证在 DeepSeek Harness 会话中既可选择本客户端模型，也可展开提供商面板自由浏览并切换到 Codex、Claude、Gemini 及任意 CC Switch 供应商新建会话。

## 没做完什么

以下两项留待后续统一操作，不阻塞本次验证。

- 本次改动留在当前工作区未提交或推送，未触碰工作区中其他会话的无关修改。
- 未重新打包桌面安装包，重启本地构建或重新打包后即可在桌面端生效。

## 验证与证据

14 个相关文件的静态检查、全量 Web 类型检查、3 组共 15 项单元测试以及浅色/深色离屏组件渲染截图全部通过。单元测试覆盖 `dsh` 分类计数与去重聚合，组件截图证明在 `dsh` 会话中可正常展开模型菜单与底部提供商选择器，不替代真实应用内新建标签页的端到端测试。

- 静态与格式检查：14 个文件通过 `oxfmt` 与 `oxlint`（0 warnings, 0 errors）。
- 类型检查：`pnpm tc:web` 零错误通过。
- 单元测试：`provider-source-categories.test.ts`、`provider-source-account-quota.test.ts` 与 `provider-field-quota-summary.test.ts` 共 3 个文件 15 项用例全部通过。

![DeepSeek Harness 展开提供商选择器（浅色）](assets/2026-12-08-deepseek-harness-provider-selector/native-chat__session__options__controls__DeepSeekHarnessProviderPicker--dshProviderSourcesOpen.light.png)

![DeepSeek Harness 展开提供商选择器（深色）](assets/2026-12-08-deepseek-harness-provider-selector/native-chat__session__options__controls__DeepSeekHarnessProviderPicker--dshProviderSourcesOpen.dark.png)

## 怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令，可复现单元测试、类型检查与组件截图渲染。

```sh
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm test \
  src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts --maxWorkers=2

NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:web

NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm fixtures:shot \
  native-chat/session/options/controls/DeepSeekHarnessProviderPicker:dshProviderSourcesOpen --theme=both
```

## 参考

核心改动位于 `src/renderer/src/components/native-chat/session/options/controls/use-native-chat-cc-switch.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx`、`src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.ts` 与 `src/renderer/src/lib/agent-session/launch/open-model-route-chat.ts`。
