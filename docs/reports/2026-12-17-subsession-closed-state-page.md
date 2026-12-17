# 子会话关闭提示页交付报告

Bot 派发的子会话在自动归档、手动停止或异常结束后，原本会留下空白的标签页内容区。本次新增了明暗自适应的关闭提示页，保留 40px 统一子会话顶栏和状态微点，在内容区居中展示任务摘要、执行信息与 Token 用量缓存统计，并提供返回 Bot、重新打开会话与关闭标签页三个操作。

## 实现内容

关闭提示页由 `src/renderer/src/components/bots/dispatches/BotSubsessionClosedPage.tsx` 负责展示，通过 `BotSubsessionClosedOverlay.tsx` 挂载到工作区面板的覆盖层中，只在该工作区属于已关闭子会话且当前面板为空或停留在已休眠聊天标签时出现，因此不会再渲染白屏。覆盖层复用现有的 `RetainedPaneHost` 锚定到当前标签组内容区，不遮挡标签栏，也不改变其他标签页的渲染。

三种关闭状态由 `subsession-closed-model.ts` 中的 worker 状态映射：`completed` 对应“子会话已完成并自动归档”，`stopped` 对应“子会话已停止并关闭”，`failed` 对应“子会话因异常结束并已关闭”。顶栏的 `SubsessionClosedPill` 复用统一顶栏的胶囊样式，分别用成功、中性、危险语义色显示 6px 状态微点，关闭页顶栏不再显示“保持打开”或生命周期倒计时。每个状态都有对应的标题、原因说明和状态文案，英文与简体中文完全对称。

元信息摘要框展示任务标题、执行器、工作区、状态与用量。任务、执行器和等宽工作区名称都保持单行截断并通过 `title` 提供完整内容；状态行展示完成状态、耗时与提交短 SHA。执行器文案复用 `useWorkerIdentityView` 与 `workerIdentityParts` 的规范化结果，显示为 `Codex · gpt-6.3-astra (medium)` 这类形式。用量数据来自 `subsession-closed-usage.ts` 对会话历史中根 turn 用量记录的聚合，复用 `totalUsageTokens`、`contextTokensFromUsage` 和 `formatContextTokenCount`；主行显示“总用量 1.2M tok · 缓存命中 91%”，第二行按非零字段显示输入、缓存读取、缓存写入和输出明细。没有已采集用量或读取失败时整行隐藏，不输出 `0` 或 `NaN`。

三个操作分别绑定到已有入口：主按钮带左箭头返回对应 Bot 的主页，次按钮调用 `openOrchestrationWorker` 重新打开或唤醒子会话历史，轻链接关闭当前聊天标签页并在空面板时返回 Bot 主页。用户点击重新打开后会在当前会话内记住已恢复状态，避免睡眠标记尚未刷新时提示页再次覆盖聊天记录。

防回归方面，新增的 Zustand selector 只返回 store 原始切片或模块级冻结空常量，所有派生对象和数组都在 `useMemo` 或纯函数中计算，`useSyncExternalStore` 快照只返回布尔值。所有文案键已加入 `en.json`、`zh.json` 以及其余九个语种目录，并重新生成 `src/renderer/src/i18n/en-runtime-required.json`；新增文案的键集合和插值变量在全部语种中一致。

## 截图

明暗主题对比下面统一使用中文界面和相同固定时间；用量示例为总用量 1.2M tok、缓存命中 91%。

| 场景                                  | 浅色                                                                                                                                      | 深色                                                                                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 已完成并自动归档（含 Token/缓存统计） | ![浅色已完成](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--completedWithUsage.light.png)     | ![深色已完成](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--completedWithUsage.dark.png)     |
| 已停止并关闭                          | ![浅色已停止](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--stopped.light.png)                | ![深色已停止](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--stopped.dark.png)                |
| 异常结束并已关闭                      | ![浅色异常结束](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--failed.light.png)               | ![深色异常结束](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--failed.dark.png)               |
| 480px 窄窗口（含用量统计）            | ![浅色窄窗](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--completedWithUsageNarrow.light.png) | ![深色窄窗](assets/2026-12-17-subsession-closed-state-page/bots__dispatches__BotSubsessionClosedPage--completedWithUsageNarrow.dark.png) |

## 验证记录

仓库综合检查 `pnpm check:changed --base=f4524b0c8` 未通过。已修正本次测试中的类型断言和系统时间依赖、报告格式及内部诊断文案。其他路径仍触发焦点读取、布局写入、定时器、主进程阻塞 API、翻译与工作区读取、React Compiler 基线、进程导入等检查，例如 `GitHubCliSignIn.tsx` 和 `startup-time-to-type-readiness.ts`。未修改这些无关路径或放宽基线。

接力提交 `a157bbcf2` 后复查时，补齐了最后一个标签移除后没有布局的工作区入口。休眠标签按派发记录中的会话 ID 匹配，空工作区只考虑最近启动的任务。关闭最后一个休眠标签直接返回 Bot，其他标签仍在时保留原工作区。长会话按游标读取到历史起点，离开页面后停止翻页，游标异常时隐藏不完整的用量并记录警告。

复跑 7 个测试文件的 28 项测试通过，包含同工作区多次派发的身份校验。Web 类型检查、格式、静态检查和英文运行时目录检查通过。重新生成了 8 张无头 Chromium 截图并关闭夹具服务。真实主机的关闭、唤醒和长历史分页尚未做端到端验证。

相关 Vitest 共 7 个文件 28 项全部通过，覆盖三态文案、Token/缓存行有数据展示与无数据隐藏、三个按钮回调、40px 顶栏关闭状态、selector 引用稳定性以及关闭状态映射。命令为 `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/components/bots/dispatches/BotSubsessionClosedPage.test.tsx src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx src/renderer/src/components/bots/dispatches/use-dispatch-route-identities.test.tsx src/renderer/src/components/bots/dispatches/bot-dispatch-copy.test.ts src/renderer/src/components/bots/dispatches/bot-error-summary.test.ts`。

Web 类型检查通过：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json` 退出码为 0。改动文件的 `oxfmt --check` 全部通过，`oxlint --deny-warnings` 无输出。截图由无头 Chromium 夹具 `bots/dispatches/BotSubsessionClosedPage` 生成，8 张图片位于 `docs/reports/assets/2026-12-17-subsession-closed-state-page/`，夹具本身断言了 40px 顶栏、卡片不超过 420px 以及横向不溢出。`en-runtime-required.json` 已由同步脚本重新生成并通过检查。

需要说明两点。第一，本次没有启动完整 Electron 应用或真实子会话进行端到端验收，界面验证来自组件夹具和无头 Chromium 截图；关闭触发逻辑按现有 worker 状态、标签页状态和睡眠状态编写并由单元测试覆盖。第二，完整本地化目录校验脚本仍因仓库既有的无关文案问题以非零码退出，报告的是 `appRail.updates.availableHint`、`sidebar.cardSlot.needsYou`、`bots.chats.unread` 等既有键的默认文案不一致，本次新增的 `bots.dispatches.closed.*` 在全部语种中键集合、插值变量与术语检查均通过。

主要改动文件：`src/renderer/src/components/bots/dispatches/BotSubsessionClosedPage.tsx`、`BotSubsessionClosedOverlay.tsx`、`subsession-closed-model.ts`、`subsession-closed-usage.ts`、`BotSubsessionUnifiedHeader.tsx`、`src/renderer/src/components/terminal/workbench/WorkspacePaneOverlayLayers.tsx`、各语言目录文件与 `src/renderer/src/i18n/en-runtime-required.json`。
