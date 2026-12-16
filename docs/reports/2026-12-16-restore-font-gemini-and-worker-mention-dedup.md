# 恢复全局字号、Gemini 原始思考/工具链样式与 `@` 工作者去重报告

日期：2026-12-16
范围：全局文字大小恢复、Gemini / Antigravity 思考与工具链经典样式恢复、Bot 输入框 `@` 历史工作者去重命名与彩色状态
结论：代码改动已补齐并通过针对性测试、类型检查、格式与 lint 检查，报告与截图证据齐全；改动仅保留在当前隔离分支的本地工作区，未推送、未打包。

## 1. 一句话结论

本次把时间轴改版和 T3 Code 排版调整中导致页面文字变小的字号全部还原到基线 `e992b8b50` 的舒适尺寸，让 Gemini / Antigravity 的思考与工具链重新使用原始经典结构（无时间轴竖线、小圆点与“正在思考并执行”新壳层），同时把 `@` 历史工作者列表按执行路由去重、改为可读名称，并补上配置、额度与彩色状态徽标。Claude、GPT、DeepSeek 和其他提供商继续保留新版时间轴样式。

## 2. 做完了什么

**全局文字大小恢复。** 对照 `e992b8b50` 与当前工作区，移除了本次分支新增的 `--text-4xs`、`--text-5xs` 极小字号令牌及 `class-names.ts` 中的注册，恢复了 Toast 标题与描述、已排队消息卡片、代码面板会话标题、助手消息中间过程、思考行、工具运行头、工具行、Diff 卡片、步骤/分类/计数标签与工具运行成员列表的字号到 `text-sm` / `text-xs` 阶梯。保留 1200×800 默认窗口配置与 lucide 1.75 默认描边，不再让页面文字变小。

**Gemini / Antigravity 恢复原始经典样式。** 思考行、思考正文、活动行、工具运行头、工具行、Diff 卡片都按 `gemini` 思考风格切换回 `e992b8b50` 的结构与字号。工具运行头拆出为 `NativeChatClassicToolRunHeader`，恢复经典摘要句、折叠箭头、成功勾与运行圆点，不显示时间轴竖线、小圆点、分类芯片或“第 N 步”标签；工具行恢复命令卡片、文件标签与 `text-sm` 行高；Diff 卡片恢复经典箭头与文件标签。Claude、GPT、DeepSeek 与其他提供商仍走原有的时间轴分支。

**`@` 历史工作者列表体验。** `bot-worker-mention.ts` 增加按 `agent + 提供商/账号 + 模型 + 思考等级` 去重并保留最新一条的逻辑，主标题改为“提供商/账号 · 模型（思考等级）”的可读名称，例如 `Kernex · deepseek-flash (high)` 与 `dragonfly04512 · gemini-4-neon`，输入框 pill 显示为 `@名称`，底层 token 仍携带 `dispatchId` 与 `--reuse-route` 所需数据。宿主在 `bots.chatTree` 返回工作者时附带工作状态，渲染层新增 `WorkerMentionStatusBadge`，以绿色表示工作中、琥珀色表示空闲、灰色表示已关闭，并和配置、已测额度、任务名同排展示。`/` 菜单的底部「技能」分组未改动，始终保持原有渲染顺序。

**门禁修复。** 补齐了 `NativeChatMentionOption` 的徽标接入与 `NativeChatToolRun` 的类型约束，把工具运行头拆分为独立组件以满足 max-lines 规则，并补上状态映射与额度/状态展示的单元测试。顺手更新了 `NativeChatMentionAgents.fixture.tsx`，让夹具包含三条去重后的不同状态与一条已测额度，便于截图复核。

## 3. 没做完什么

没有启动真实 Electron 窗口，也没有修改 `/Applications/Tavro.app`、推送远端或重新打包。截图证据来自组件夹具的离屏渲染，只证明组件样式与布局，不证明真实账号会话中的状态数据或宿主进程读取。`@` 列表中的额度仍沿用既有规则，仅在已测到额度时显示（包括 0%），未测到额度的账号只显示配置、任务名与状态徽标。

## 4. 证据

### 测试与检查

以下命令均在当前工作区 `/Users/dragonfly/tavro/workspaces/Tavro/fix-font-gemini-and-worker-mentions` 执行，`pnpm` 因本机 12.18.0 可执行文件缺失返回 `ENOEXEC`，测试改用仓库自带的 `node config/scripts/test-runtime/execution-policy/run-vitest.mjs`。

- 针对性 Vitest：`bot-worker-mention.test.ts`、`bot-worker-routes.test.ts`、`app-font-family.test.ts`、`use-bot-worker-mentions.test.ts`、`native-chat-thinking-style.test.tsx`、`NativeChatToolRun.test.tsx`、`use-native-chat-tool-run-disclosure.test.tsx`，共 7 个测试文件、45 个测试全部通过。
- `npm run tc:web` 退出码 0；`npx tsc -p config/tsconfig.node.json --noEmit` 退出码 0。
- 对全部改动源码执行 `npx oxfmt --check` 通过；执行 `npx oxlint --deny-warnings` 退出码 0，无告警。
- 全局字号回归测试检查 `main.css` 不再包含 `--text-4xs` / `--text-5xs`，并保留 lucide 1.75 描边与 Toast 标题 `text-sm`；思考样式测试覆盖 Antigravity / Gemini 无时间轴与 Claude / GPT / DeepSeek / 默认样式保留时间轴。

### 截图

截图由 `node config/scripts/component-fixtures/fixtures-shot.mjs` 在浅色和深色主题下各生成一组，随后执行 `--stop` 关闭夹具服务；截图文件位于 `docs/reports/assets/2026-12-16-restore-font-gemini-and-worker-mention-dedup/`。

![提供方思考与工具链浅色](assets/2026-12-16-restore-font-gemini-and-worker-mention-dedup/native-chat__messages__rows__NativeChatProcessTimeline--providerTimelines.light.png)

![提供方思考与工具链深色](assets/2026-12-16-restore-font-gemini-and-worker-mention-dedup/native-chat__messages__rows__NativeChatProcessTimeline--providerTimelines.dark.png)

![@ 工作者列表浅色](assets/2026-12-16-restore-font-gemini-and-worker-mention-dedup/native-chat__composer__pickers__NativeChatMentionAgents--workerRoutes.light.png)

![@ 工作者列表深色](assets/2026-12-16-restore-font-gemini-and-worker-mention-dedup/native-chat__composer__pickers__NativeChatMentionAgents--workerRoutes.dark.png)

截图中 Gemini / Antigravity 展示的是经典摘要行、文件标签和命令卡片，没有时间轴竖线、小圆点或步骤标签；Claude、GPT、DeepSeek 保留各自的时间轴与分类芯片；`@` 列表只出现三条去重后的路由，分别展示“工作中”“空闲”“已关闭”彩色徽标、配置名称、已测额度与任务标题。

### 复核命令

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/bots/bot-worker-mention.test.ts src/main/bots/bot-worker-routes.test.ts \
  src/renderer/src/app-shell/appearance/app-font-family.test.ts \
  src/renderer/src/components/bots/use-bot-worker-mentions.test.ts \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx --maxWorkers=2
npm run tc:web
npx tsc -p config/tsconfig.node.json --noEmit
npx oxlint --deny-warnings <changed-source-files>
node config/scripts/component-fixtures/fixtures-shot.mjs \
  native-chat/messages/rows/NativeChatProcessTimeline:providerTimelines \
  native-chat/composer/pickers/NativeChatMentionAgents:workerRoutes --theme both --scale 2 \
  --out docs/reports/assets/2026-12-16-restore-font-gemini-and-worker-mention-dedup
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```
