# 子工作者路由显示与 Bot 提及复用审查加固

2026-12-15 修复独立只读代码审查针对提交 `aba69e028` 提出的 2 项 P1 与 4 项 P2。所有改动在当前工作区完成，未推送、未打包，也未改动左栏或 `/Applications/Tavro.app`。

## 修复内容

P1-1 在 `src/main/cc-switch/native-cli-route.ts` 统一用 trim 后非空归一化读取凭据、端点与模型映射。空白字符串不再被当成已配置 API，Claude 的 `ANTHROPIC_*` 字段与 Codex 的 `OPENAI_BASE_URL` 均按未配置处理，符合 BUG-023 的账号登录态判定要求。

P1-2 让配置读取在权限、读取或解析失败时降级返回 `undefined`。`readNativeCliRoute` 对损坏的 `settings.json`、`config.toml` 与不可读文件不再抛错，`cc-switch-effective-route.ts` 额外兜底捕获，`bot-worker-routes.ts` 对每个 worker 以及 Antigravity `listAccounts` 单独隔离异常。普通会话的 `ccSwitch:selection` 与 `@` 工作者菜单不再因单点配置损坏而整体失败。

P2-1 将 `docs/bug-checklist.md` 的 BUG-025 条目补齐为现行格式，包含全角冒号标题、状态提交哈希与分类，并把重构注意事项拆成短列表。

P2-2 让 `nativeChatMentionTitle` 接受多组 mention 列表，并在 `NativeChatAutocompleteMenus.tsx` 传入 `mentions`、`workers` 与 `agents`。worker 标题为空时悬浮提示显示短编号，不再露出原始 token。

P2-3 为 `worker:` token 增加编辑输入框内的紧凑 pill。`shared/bots/bot-worker-mention.ts` 新增 token 解析与拆分函数，`native-chat-prompt-document-text.ts` 新增 `nativeChatWorkerMention` 节点并复用 Bot token 的恢复流程，新增 `NativeChatWorkerMentionPill.tsx` 组件与 TipTap 节点；输入框显示 `Worker <短编号>` 胶囊，序列化文本仍保持原始 `[Worker: ...](worker:ctx_...)` token。

P2-4 补充安全边界与降级回归单测。`native-cli-route.test.ts` 覆盖空白凭据、空白 Codex 端点回退、损坏与不可读配置；新增 `bot-worker-routes.test.ts` 覆盖账号目录核对、损坏配置与单 worker 异常隔离、Antigravity 账号读取失败隔离；新增 `bots-worker-route.test.ts` 覆盖 `checkedWorkerRoute` 跨 Bot 归属拒绝、绑定与来源重校验、订阅账号绑定核对及原生路由保留账号目录；新增 `native-chat-prompt-document-text.test.ts` 覆盖 worker token 的 pill 往返；`bot-worker-mention.test.ts` 补充 token 解析回归。

## 验证

本机 pnpm 自动切换版本失败，测试改用仓库提供的 `run-vitest.mjs` 等价执行。10 个相关与新增测试文件共 44 项测试全部通过，Web 与 Node 类型检查通过，14 个改动源码文件与 BUG 清单的格式检查通过，oxlint 为 0 warning、0 error。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 400 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/cc-switch/native-cli-route.test.ts \
  src/main/bots/bot-worker-routes.test.ts \
  src/main/bots/bot-worker-mention.test.ts \
  src/main/runtime/rpc/methods/bots-worker-route.test.ts \
  src/renderer/src/components/native-chat/composer/editor/native-chat-prompt-document-text.test.ts \
  src/renderer/src/components/bots/use-bot-worker-mentions.test.ts \
  src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts \
  src/main/cc-switch/cc-switch-provider.test.ts \
  src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts \
  src/renderer/src/components/native-chat/composer/editor/native-chat-side-chat-node.test.tsx \
  --maxWorkers=2
# Test Files 10 passed (10), Tests 44 passed (44)

timeout 600 npm run tc:web
# exit 0

timeout 600 node_modules/.bin/tsc -p config/tsconfig.node.json --noEmit
# exit 0

npx oxlint <14 changed source files>
# exit 0, 0 warning, 0 error

npx oxfmt --check <14 changed source files> docs/bug-checklist.md
# exit 0
```

## 边界说明

本次未启动 Electron 或生成界面截图，P2-3 的 pill 通过文档节点与序列化往返单测验证。未运行完整仓库门禁，未执行真实模型调用、打包或安装包验收。

## 复审补充

复审后补充两项收尾改动。`NativeChatWorkerMentionPill` 的两条文案键已写入 `en.json` 与 `zh.json`，中文分别显示为「工作者 {{name}}」与「提及的工作者：{{name}}」。`native-cli-route.ts` 先对模型映射值执行 `isCcSwitchModelId` 校验，非法值不再作为已配置路由触发 `native_api`，并补充了一条无效映射回归单测；对应 2 个测试文件共 10 项通过，oxfmt 与 oxlint 通过。
