# 提供商选择弹窗顶部图标二级导航栏（账号优先 + CCS 分类）

## 背景与目标

聊天底部栏点开「提供商」弹窗时，原本将 Codex、Claude Code、Gemini · Antigravity 以及 CC Switch（CCS）中的全部来源平铺在同一列滚动；同时弹窗后方可能已展开带左侧栏的模型选择器，再加左侧竖栏会造成布局重复。本次改动在「选择提供商」标题栏正下方新增一条横向图标二级导航栏，默认以账号优先展示，并按客户端与 CCS 识别出的提供商分类快速筛选。

## 改动摘要

本次新增了分类与排序纯逻辑模块、顶部横向图标导航组件，并在提供商弹窗中接入。

- [provider-source-categories.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.ts)：实现账号优先排序（`sortProvidersAccountsFirst`）、CCS 提供商品牌识别（`detectCcsProviderBrand`）、分类生成（`buildProviderSourceCategories`）与按分类过滤（`filterClientGroupsForCategory`）。
- [NativeChatModelSourceNav.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceNav.tsx)：在标题栏下方渲染横向圆角胶囊图标栏，依次显示账号、核心客户端（Codex / Claude / Gemini）、CCS 识别出的品牌提供商（如 DeepSeek、智谱、Qwen、Kimi、MiniMax、xAI、Mistral）、其余自定义 CCS API 与全部，悬停显示完整名称与数量提示，支持左右方向键切换。
- [NativeChatModelSources.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx)：接入顶部二级导航栏，默认选中「账号」分类（账号优先），并在客户端与全部分类中将订阅/官方账号排在 CCS API 提供商之前。
- [zh.json](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/i18n/locales/zh.json) 与 [en.json](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/i18n/locales/en.json)：补充二级导航分类文案。
- [provider-source-categories.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts) 与 [NativeChatModelSources.fixture.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.fixture.tsx)：补充单元测试与组件截图用例。

## 验证证据

单元测试、代码规范、类型检查与组件渲染截图均已验证通过。

- 单元测试：`./node_modules/.bin/vitest run src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts --maxWorkers=2`（3/3 通过）。
- 代码规范：`oxlint` 0 错误 0 警告，`oxfmt --check` 全部通过；`tsconfig.tc.web.json` 对本次改动文件 0 报错（仓库内其他既有未提交文件 `dravion-tools/*`、`worktree-card-compact-agent-row.tsx` 存在既有报错）。
- 组件截图验证：`node config/scripts/component-fixtures/fixtures-shot.mjs` 生成并核查默认「账号优先」视图与点击 CCS 分类（DeepSeek）筛选视图。
- 桌面端打包与安装：完成 `out/` 全量桌面资源构建、Electron 运行时准备与 macOS ARM64 本地签名打包（`Apple Development: 8615085084938 (AMS33SRKPH)`），通过 `codesign --verify --deep --strict /Applications/Tavro.app` 深度签名校验并替换安装至 `/Applications/Tavro.app`（版本 `1.4.215-local.1796632074270.972794430564`，`app.asar` SHA-256 `48d0f333f54a2901b760aa2b6bd770711fba2c7d5e76c9190441246fdc0d6caa`）。

默认打开进入「账号」分类（账号优先，顶部横向图标栏高亮账号图标）：

![提供商弹窗默认账号优先视图](./assets/2026-12-07-provider-secondary-nav-accounts.png)

点击顶部图标栏中的 DeepSeek 图标后，右侧直接筛选到对应的 CCS 提供商：

![提供商弹窗切换至 CCS DeepSeek 分类](./assets/2026-12-07-provider-secondary-nav-ccs.png)
