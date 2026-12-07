# 对话面板顶部操作栏与滚动内容重叠修复报告

## 一句话结论

已完成修复并可直接验证。协作模式下的对话面板顶部操作栏已从悬浮覆盖改为独立文档流顶栏，滚动到顶部的文件变更卡片与右侧操作图标不再重叠。

## 做完了什么

在协作模式下，对话内容滚动到顶部时，右侧浮动的操作图标会直接盖在文件变更卡片的路径和行号统计上。本次调整让顶栏占据独立高度，滚动区域严格位于顶栏下方。

- **独立顶栏布局**：在 `src/renderer/src/components/native-chat/appearance/native-chat-appearance.css` 中，将 `.native-chat-appearance .pane-title-bar[data-chromeless]` 改为 `position: relative` 与 `flex-shrink: 0`，并添加与 Code 模式一致的细底线，避免滚动内容穿过图标下方；同时将正文顶部内边距收紧为 `0.75rem`，并在存在历史加载行时保留 `calc(var(--spacing) * 10)` 的空间。
- **查找条与机器人首页胶囊适配**：在 `src/renderer/src/components/native-chat/viewport/find/native-chat-find.css` 中移除无边框顶栏的重复顶部偏移，避免查找条被推得过低；在 `src/renderer/src/components/bots/home-chat/bot-home-banner.css` 中在宽面板下为带胶囊的顶栏保留 `max(48px, var(--tavro-pane-title-height))` 高度，使居中胶囊完整落在顶栏内。
- **滚动重叠回归夹具**：在 `src/renderer/src/components/native-chat/pane/actions/NativeChatPaneHeader.fixture.tsx` 中新增 `workspaceScrolledDiffCard` 夹具，模拟文件变更卡片滚动到视口顶部并断言滚动容器顶部不高于顶栏底边。

## 没做完什么

- **Electron 桌面安装包未重新打包替换**：本次仅修改前端样式与组件夹具，未重新构建或覆盖 `/Applications/Tavro.app`。如需在已安装的本地应用中立即生效，执行打包安装脚本即可。
- **Electron 渲染控制回归脚本的第二项断言**：运行 `tests/tools/native-chat-controls-rendered/run.mjs` 时，第一项几何断言（查找条位于顶栏下方且按钮可点）通过，第二项因该脚本仍查找旧按钮名 `Split Chat Right`（当前组件已改为 `Split Right`）而超时。该脚本未在本次改动范围内，未顺带修改无关测试文件。

## 证据

以下截图由 Chrome 组件夹具实时渲染生成，直接证明在浅色与深色主题下，滚动到顶部的文件变更卡片以及机器人首页胶囊均与顶部操作栏完全分离。组件夹具仅覆盖渲染几何与样式，不代替完整桌面端打包验证。

![协作模式滚动文件变更卡片浅色](./assets/2026-12-06-native-chat-header-overlap/native-chat__pane__actions__NativeChatPaneHeader--workspaceScrolledDiffCard.light.png)

![协作模式滚动文件变更卡片深色](./assets/2026-12-06-native-chat-header-overlap/native-chat__pane__actions__NativeChatPaneHeader--workspaceScrolledDiffCard.dark.png)

![机器人首页胶囊顶栏浅色](./assets/2026-12-06-native-chat-header-overlap/native-chat__pane__actions__NativeChatPaneHeader--localHomeShortName.light.png)

静态与类型检查结果如下：

- **格式检查**：4 个修改文件通过 `oxfmt --check`，0 处格式差异。
- **静态检查**：`NativeChatPaneHeader.fixture.tsx` 通过 `oxlint`，0 警告 0 错误。
- **前端类型检查**：全量 `pnpm tc:web` 通过，0 错误。

## 用户怎么自己复核

在仓库根目录执行以下命令，可重新渲染明暗双主题夹具截图并校验格式、静态规则与前端类型检查。

```bash
node config/scripts/component-fixtures/fixtures-shot.mjs \
  native-chat/pane/actions/NativeChatPaneHeader:workspaceScrolledDiffCard \
  native-chat/pane/actions/NativeChatPaneHeader:localHomeShortName \
  native-chat/pane/actions/NativeChatPaneHeader:codeModeDocked \
  --theme both

npm_config_manage_package_manager_versions=false pnpm exec oxfmt --check \
  src/renderer/src/components/native-chat/appearance/native-chat-appearance.css \
  src/renderer/src/components/native-chat/viewport/find/native-chat-find.css \
  src/renderer/src/components/bots/home-chat/bot-home-banner.css \
  src/renderer/src/components/native-chat/pane/actions/NativeChatPaneHeader.fixture.tsx

npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 参考

- 样式改动：`src/renderer/src/components/native-chat/appearance/native-chat-appearance.css`、`src/renderer/src/components/native-chat/viewport/find/native-chat-find.css`、`src/renderer/src/components/bots/home-chat/bot-home-banner.css`
- 回归夹具：`src/renderer/src/components/native-chat/pane/actions/NativeChatPaneHeader.fixture.tsx`
- 同类先例：`docs/reports/2026-12-03-code-mode-chat-ui-and-perf.md`
