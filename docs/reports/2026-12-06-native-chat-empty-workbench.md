# 新对话空白背景与引导式起始工作台优化报告

## 一句话结论

已完成实现并可直接验证。新对话空白背景已按方案 B 升级为带光学氛围底景、按智能体切换的原创像素伙伴形象、每日使用热力图、工作区上下文胶囊与 2x2 快捷起始卡片的引导式工作台。

## 做完了什么

此前新对话空白态只有一个通用聊天气泡和两行小字，大屏下空旷且缺乏个人使用反馈与 Agent 识别度。本次在保留 Tavro 克制单色设计语言的前提下，完全原创实现了视觉与交互组件，未拷贝外部 GPL 代码或素材。

- **对话框右上角可互动像素伙伴**：新增 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerMascot.tsx`、`native-chat-composer-mascot.css` 与 `src/renderer/src/components/native-chat/host-access/NativeChatAgentPixelMascot.tsx`，并挂载到 `NativeChatComposerField.tsx` 输入框右上沿。伙伴按当前 Agent 家族切换 16x16 原创像素形象（Codex 白龙、Claude 赤狐、Gemini/Antigravity 星灵、DeepSeek 蓝鲸、Copilot 领航员，其余默认棱镜伙伴），支持悬停歪头提示、点击弹跳与像素星花特效、循环播放专属互动台词、输入时侧耳倾听以及运行中节律弹跳；点击气泡可直接聚焦输入框。空态主视觉保留清爽的 `AgentIcon` 毛玻璃徽章。
- **每日使用热力图与交互动效**：新增 `src/renderer/src/components/native-chat/host-access/NativeChatDailyHeatmap.tsx`，直接复用 store 中已有的多提供方每日用量序列（Claude、Codex、OpenCode、Muse、Antigravity），以 36 周 11x11 像素方格展示活跃天数、今日 token 与 5 档热度。支持按列错峰波浪入场、鼠标跟随光学聚光灯、悬停/点击单格放大发光并实时切换顶部日期用量胶囊、今日活跃呼吸脉冲，以及悬停/点击右侧「少…多」图例按热度档位高亮筛选整张热力图；高度不足时自动收起，并完整支持 `prefers-reduced-motion`。
- **光学底景与 2x2 快捷起始卡片**：在 `src/renderer/src/components/native-chat/host-access/native-chat-empty-state.css`、`NativeChatEmptyState.tsx`、`NativeChatEmptyPane.tsx`、`NativeChatStructuredSession.tsx` 与 `NativeChatResolvedView.tsx` 中，加入柔和点阵底纹、居中光晕、工作区/分支胶囊以及 4 个毛玻璃快捷卡片；点击卡片会将提示词填入下方输入框并高亮聚焦。
- **中英文文案与回归夹具**：在 `src/renderer/src/i18n/locales/zh.json` 与 `src/renderer/src/i18n/locales/en.json` 中补齐快捷卡片与热力图文案，并在 `src/renderer/src/components/native-chat/host-access/NativeChatEmptyState.fixture.tsx` 中新增 `agentWorkbench`、`agentWorkbenchNarrow` 与 `agentMascotGallery` 夹具。

## 没做完什么

- **本地桌面端未重新打包替换**：本次仅更新前端源码、样式、文案与组件夹具，未覆盖正在运行的 `/Applications/Tavro.app`。如需在本地安装包中生效，确认视觉效果后执行打包安装即可。

## 证据

以下截图由 Chrome 组件夹具实时渲染，直接验证深色/浅色主题下的像素伙伴、36 周每日热力图与 2x2 快捷卡片布局；`agentWorkbench` 夹具同步验证了像素伙伴、热力图节点存在及点击卡片触发回填。组件夹具仅验证渲染布局与回调，不代替完整桌面端打包验证。

![新对话起始工作台深色宽屏](./assets/2026-12-06-native-chat-empty-workbench/native-chat__host-access__NativeChatEmptyState--agentWorkbench.dark.png)

![新对话起始工作台浅色宽屏](./assets/2026-12-06-native-chat-empty-workbench/native-chat__host-access__NativeChatEmptyState--agentWorkbench.light.png)

![各家智能体像素伙伴合集深色](./assets/2026-12-06-native-chat-empty-workbench/native-chat__host-access__NativeChatEmptyState--agentMascotGallery.dark.png)

![各家智能体像素伙伴合集浅色](./assets/2026-12-06-native-chat-empty-workbench/native-chat__host-access__NativeChatEmptyState--agentMascotGallery.light.png)

静态与类型检查结果如下：

- **格式检查**：所有新增与修改的前端文件通过 `oxfmt`，0 处格式差异。
- **静态检查**：5 个 TSX 组件与夹具文件通过 `oxlint`，0 警告 0 错误。
- **前端类型检查**：全量 `pnpm tc:web` 通过，0 错误。

## 用户怎么自己复核

在仓库根目录执行以下命令，可重新渲染深浅双主题夹具截图并校验静态规则与类型检查。

```bash
node config/scripts/component-fixtures/fixtures-shot.mjs \
  native-chat/host-access/NativeChatEmptyState:agentWorkbench \
  native-chat/host-access/NativeChatEmptyState:agentMascotGallery \
  native-chat/host-access/NativeChatEmptyState:agentWorkbenchNarrow \
  --theme both

npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 参考

- 核心组件与样式：`src/renderer/src/components/native-chat/host-access/NativeChatAgentPixelMascot.tsx`、`src/renderer/src/components/native-chat/host-access/NativeChatDailyHeatmap.tsx`、`src/renderer/src/components/native-chat/host-access/NativeChatEmptyState.tsx`、`src/renderer/src/components/native-chat/host-access/NativeChatEmptyPane.tsx`、`src/renderer/src/components/native-chat/host-access/native-chat-empty-state.css`
- 会话接入：`src/renderer/src/components/native-chat/NativeChatStructuredSession.tsx`、`src/renderer/src/components/native-chat/NativeChatResolvedView.tsx`
- 国际化与夹具：`src/renderer/src/i18n/locales/zh.json`、`src/renderer/src/i18n/locales/en.json`、`src/renderer/src/components/native-chat/host-access/NativeChatEmptyState.fixture.tsx`
