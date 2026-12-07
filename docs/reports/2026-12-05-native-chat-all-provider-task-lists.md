# 原生聊天执行待办卡片全提供方接入

## 1. 一句话结论

已完成。所有原生聊天提供方的待办工具调用与标准 ACP 计划更新现已统一映射到 Tavro 的执行待办卡片与输入框上方进度条，不会消耗任何额外 token，新构建的应用已完成签名、覆盖安装并启动运行。

## 2. 做完了什么

本次改动仅在本地解析与渲染层做协议适配，不向模型注入额外系统提示词或新增工具定义，因此零额外 token 消耗。

- 扩展待办工具名与数据结构识别：在 `src/shared/native-chat/input/task-lists/native-chat-task-list.ts` 中，在原有 `TodoWrite`（Claude）和 `update_plan`（Codex）之外，新增接入 `todo_write`（Grok/Cursor 等）、`write_todos`（Gemini CLI 等）与 `update_steps`（Antigravity），兼容 `todos`/`plan`/`steps`/`entries` 字段以及 `done`/`inProgress`/`running`/`skipped` 等状态值。
- 补齐工具图标映射：在 `src/shared/native-chat/tools/native-chat-tool-icon.ts` 中将 `todo_write`、`write_todos`、`update_steps` 映射到待办清单图标。
- 接入标准 ACP 计划事件：在 `src/main/acp/timeline/acp-session-update.ts` 中，将标准 ACP `sessionUpdate: 'plan'` 由纯文本 Markdown 列表改为 `update_plan` 工具事件，使 Antigravity、Cursor、OpenCode、Gemini CLI、Grok 等所有发送 ACP `plan` 更新的智能体都能直接显示行内待办卡片和输入框上方固定进度条。

## 3. 没做完什么

- 各远程或第三方智能体（Antigravity、Grok、Gemini CLI、Cursor 等）在真实线上会话中的待办卡片弹出需在对应账号登录后实测，本机已通过单元测试覆盖协议映射与状态转换逻辑。

## 4. 证据

以下单元测试、静态检查、打包校验与组件截图验证了多提供方待办结构解析、类型安全、安装签名完整性与卡片渲染。单元测试覆盖各提供方工具名与状态映射，离屏截图展示既有待办卡片样式。

- 单元测试：`src/shared/native-chat/input/task-lists/native-chat-task-list.test.ts` 共 3 项测试全部通过（耗时 6 ms），覆盖 `TodoWrite`、`todo_write`、`write_todos`、`update_plan`、`update_steps` 的工具识别与字段归一化。
- 静态与类型检查：`oxlint` 检查 4 个文件报 0 个警告、0 个错误；`pnpm tc:node` 与 `pnpm tc:web` 均以退出码 0 通过。
- 安装包签名校验：使用 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名并安装至 `/Applications/Tavro.app`，`codesign --verify --deep --strict /Applications/Tavro.app` 退出码 0，应用已正常启动。
- 待办卡片渲染效果：

![原生聊天执行待办卡片](assets/2026-12-05-native-chat-all-provider-task-lists/task-list-dark.png)

## 5. 用户怎么自己复核

在仓库根目录执行以下命令，可复现单元测试、规范检查与类型检查。

```bash
npm_config_manage_package_manager_versions=false pnpm test src/shared/native-chat/input/task-lists/native-chat-task-list.test.ts --maxWorkers=2
npm_config_manage_package_manager_versions=false pnpm tc:node
npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 6. 参考

- 待办解析与单测：`src/shared/native-chat/input/task-lists/native-chat-task-list.ts`、`src/shared/native-chat/input/task-lists/native-chat-task-list.test.ts`
- 工具图标映射：`src/shared/native-chat/tools/native-chat-tool-icon.ts`
- ACP 计划事件接入：`src/main/acp/timeline/acp-session-update.ts`
