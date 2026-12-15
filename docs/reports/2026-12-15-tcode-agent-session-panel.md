# TCode 智能体会话面板窄宽与可读性优化报告

日期：2026-12-15
范围：新版 OpenIDEA（TCode 模式）右侧智能体会话面板的头部、壳层、派发列表与主题适配
结论：窄宽布局和列表可读性问题已修复，已在无头浏览器中完成明暗主题与宽度的实测断言，本地提交完成。

## 1. 一句话结论

新版 OpenIDEA TCode 模式右侧的智能体会话面板在 300px 到 560px 宽度下不再出现 Bot 头部与操作按钮重叠，也没有横向溢出；派发列表现在优先展示可读的任务标题和摘要，并带有工作者身份微标。明暗主题均已完成截图与布局断言，未启动完整 Electron 应用做真实会话验收。

## 2. 做完了什么

**窄宽头部不再重叠。** 在 265px 到 560px 的容器里，Bot 身份胶囊不再是绝对定位的居中浮层，而是和右侧操作区共处一条可收缩的 flex 行，名称过长时用省略号截断。派发会话按钮在窄宽下只保留闪电图标和数量，工作者状态聚合点在 380px 以下隐藏，环境检查按钮在 330px 以下隐藏，操作按钮缩到 28px，避免挤压 Bot 名称。改动主要在 `src/renderer/src/components/bots/home-chat/bot-home-banner.css`、`src/renderer/src/components/bots/dispatches/BotDispatchesDrawer.tsx` 和 `src/renderer/src/components/agent-environment/AgentEnvironmentButton.tsx`。

**顶部壳层更紧凑并与编辑器统一。** 会话面板改成和 OpenIDEA 编辑区一致的 `rounded-lg` 卡片，头部从 40px 收窄到 32px；会话标签条从 44px 收窄到 36px，去掉了内部拖拽条和多余边框，固定 Home 标签保留 128px 以便窄宽下仍显示文字，520px 以下隐藏快捷命令按钮。聊天窗格头部在停靠面板中固定为 40px，并使用 `--editor-surface` 作为会话画布背景，明暗主题和编辑器自然衔接。相关改动在 `src/renderer/src/components/code-mode/CodeConversationPanel.tsx`、`src/renderer/src/components/tab-group/TabGroupPanel.tsx` 和 `src/renderer/src/assets/main.css`。

**派发列表可读性提升。** 列表标题现在通过 `getAgentRowPrimaryText` 从派发提示词中提取真正的任务行，不再把 `You are working inside Tavro, a ...` 当作标题；摘要优先用助手最新回复，其次用工具名与输入，最后才回退到状态文案。展开列表限制为 `min(30vh, 13rem)` 并内部滚动，整行可点击进入子会话，右侧改为 hover 才出现的箭头，去掉了每行的“查看子会话”文字和重复的 `Tavro` 项目徽标。每一行整合了已有的工作者身份微标，展示提供商、模型和思考等级；抽屉里的项目徽标也会在所有子会话属于同一项目时省略。改动在 `src/renderer/src/components/bots/dispatches/BotInlineDispatchesBar.tsx`、`bot-dispatches-model.ts`、`bot-dispatch-copy.ts`、`bot-dispatch-attribution.ts` 和 `BotDispatchesDrawer.tsx`，并复用了已有的 `worker-identity` 共享组件和测试。

**增加可复核的组件夹具。** 新增 `CodeConversationPanel` 组件夹具，使用真实的 `TabBar`、`NativeChatPaneHeader`、`BotInlineDispatchesBar` 和主题样式，构造 24 个子会话、4 个进行中、1 个待确认的场景；夹具在 300、340、420、520、560px 宽度和明暗主题下自动执行重叠、溢出、标题和列表高度断言。夹具与断言脚本位于 `src/renderer/src/components/code-mode/CodeConversationPanel.fixture.tsx`、`src/renderer/src/component-fixtures/code-conversation-panel-fixture-data.ts`、`code-conversation-panel-fixture-scene.tsx` 和 `config/scripts/component-fixtures/verify-code-conversation-panel.mjs`。

**审查后加固。** 历史或已完成派发行即使缺少 `agentType` 或 `model`，也会按会话查询 `ccSwitch.selection` 以补全身份微标（已补单测）；`bots.activity.provider/model/effort` 已补齐到中英文语言包；只有真正运行中的行才启用 1 秒计时刷新，派发模型也只订阅目标子会话的标签结果，避免无关标签变化触发重渲染；验证脚本分别准确测量 32px 面板头和 40px 窗格标题栏。

## 3. 没做完什么

**完整 Electron 应用里的真实会话截图没有拍。** 当前隔离工作区没有完整的 Electron 构建产物和真实的 Bot 派发会话数据，本次用组件夹具加无头 Chromium 验证了真实组件与样式。需要用户在应用内打开 TCode 模式右侧面板做一次目视复核，确认实际主题与数据下的观感。

## 4. 证据

### 测试与静态检查

9 个 Vitest 测试文件共 29 个用例全部通过，覆盖派发模型、派发交互、会话归属、OpenIDEA 文档与布局持久化、工作者身份格式化与微标。Web 与 Node 类型检查均退出码 0，oxfmt 和 oxlint 对全部改动和新增文件通过。完整命令输出和逐宽度测量数据见 `docs/reports/assets/2026-12-15-tcode-agent-session-panel/verification.txt`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/bots/dispatches src/renderer/src/components/code-mode \
  src/renderer/src/components/bots/WorkerActivityRow.details.test.tsx \
  src/renderer/src/components/native-chat/tools/tasks/dock/WorkerDockRow.identity.test.tsx \
  src/shared/workers/worker-identity.test.ts --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json --checkers=4
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --checkers=4
```

### 无头浏览器布局断言

`fixtures-shot` 生成 300、340、420、520、560px 五档宽度的深色和浅色截图共 10 张，夹具内的断言全部通过。独立脚本用 Playwright 无头 Chrome 读取实际 DOM 矩形，分别测量并确认面板头 32px 与窗格标题栏 40px，确认头部 Bot 身份区域与操作区 0 重叠、操作按钮两两 0 重叠、身份区和操作区不越出头部、各容器 `scrollWidth <= clientWidth`、展开列表限高可滚动且聊天区高度不少于 160px。340px 下的实测值为：面板头 32px、标签条 36px、窗格标题栏 40px、列表可视高度 207px（可滚动高度 1126px）、聊天区 233px、面板宽度 338/338；首行标题为“修复窄侧栏头部文字重叠”，身份微标为 `xsj-1000 · gpt-6.3-astra · max`。

这些截图来自组件夹具的无头 Chromium 渲染，证明窄宽布局、主题和重叠约束，不替代 Electron 完整应用验收。

### 截图

深色主题 340px：

![深色主题 340px 面板](assets/2026-12-15-tcode-agent-session-panel/tcode-panel-340-dark.png)

浅色主题 340px：

![浅色主题 340px 面板](assets/2026-12-15-tcode-agent-session-panel/tcode-panel-340-light.png)

深色主题 420px：

![深色主题 420px 面板](assets/2026-12-15-tcode-agent-session-panel/tcode-panel-420-dark.png)

浅色主题 520px：

![浅色主题 520px 面板](assets/2026-12-15-tcode-agent-session-panel/tcode-panel-520-light.png)

其余两张为 `docs/reports/assets/2026-12-15-tcode-agent-session-panel/tcode-panel-420-light.png` 和 `tcode-panel-520-dark.png`。

## 6. 怎么自己复核

先确保使用仓库工具链的 Node 24，并在仓库根目录执行：

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/component-fixtures/fixtures-shot.mjs 'code-mode/CodeConversationPanel:panel*' --theme both --out .cache/fixtures/final-shots
node config/scripts/component-fixtures/verify-code-conversation-panel.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/bots/dispatches src/renderer/src/components/code-mode src/renderer/src/components/bots/WorkerActivityRow.details.test.tsx src/renderer/src/components/native-chat/tools/tasks/dock/WorkerDockRow.identity.test.tsx src/shared/workers/worker-identity.test.ts --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json --checkers=4
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --checkers=4
```

## 7. 参考

- OpenIDEA 集成报告：`docs/reports/2026-12-15-tcode-openidea-integration.md`
- 工作者身份微标报告：`docs/reports/2026-12-15-bot-worker-identity-labels.md`
- 源码来源登记：`docs/source-provenance.md`
- 呈现规范：`docs/reporting.md`

本次改动已在分支 `cDragonFly69/ui-tcode-agent-session-panel` 本地提交，未推送、未打包，也未触碰 `/Applications/Tavro.app`。
