# Bot 工作者列表状态指示与待确认提示优化

## 1. 一句话结论

已按确认方案完成 Bot 工作者列表的状态展示优化：已读且空闲、已完成或休眠的工作者不再显示容易误导的绿点和灰点，有未读结果时仍显示未读铃铛并在查看后清除，卡在授权或提问处的工作者会额外显示「待确认」标签，相关检查、测试和离屏组件截图均已通过。

## 2. 做完了什么

Bot 侧边栏的工作者行现在只突出展示需要用户关注的状态，减少视觉干扰。

- 静默空闲行：在 `src/renderer/src/components/sidebar/workspace-card/surface/WorktreeCardStatusSlot.tsx` 中接入 `compactLine` 标记，并在 `src/renderer/src/components/sidebar/workspace-card/surface/worktree-card-status-lane.tsx` 传入。对 Bot 工作者行中已读的 `active`、`done`、`inactive`、`interrupted` 状态隐藏绿点和灰点，保留 16px 占位以维持图标和标题对齐，鼠标悬停时仍可点击“标记为未读”。
- 保留未读与活跃信号：工作中（黄色旋转圈）、待确认（橙色问号）、失败（红点）与未读（实心铃铛或角标蓝点）保持原有提醒逻辑；点击打开未读工作者后，未读标记随之清除。
- 增加需要操作的文字提示：新增 `src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-line-attention-badge.tsx`，并在 `src/renderer/src/components/sidebar/workspace-card/template/card-activity-parts.tsx` 与 `src/renderer/src/components/sidebar/workspace-card/template/default-workspace-card.json` 中挂到 `compactLine` 行尾。当工作者处于 `permission` 状态时，直接显示「待确认」（英文 `Needs action`）徽标。
- 修正中文状态文案：在 `src/renderer/src/i18n/locales/zh.json` 中将 `workspace.activity.active` 从「当前」改为「空闲」、`workspace.activity.inactive` 从「未生效」改为「已休眠」，并补充 `workspace.activity.needsActionShort`（「待确认」），同步在 `src/renderer/src/i18n/locales/en.json` 中补充对应英文词条。

## 3. 没做完什么

未对本机 `/Applications/Tavro.app` 执行重新打包与替换安装。原因是本次只修改了前端渲染源码和文案，且工作区内同时存在其他会话的未提交改动；需要你确认是否一起提交并打包。

## 4. 证据

以下验证均在本次修改后执行并通过。

- 代码格式与静态检查：`./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint` 覆盖本次改动的 5 个代码/模板文件，结果 0 warnings、0 errors。
- 前端类型检查：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`，通过。
- 单元测试：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/sidebar/workspace-card/surface/WorktreeCardStatusSlot.test.tsx src/renderer/src/components/sidebar/workspace-card/template/ --maxWorkers=2`，4 项测试全部通过。
- 离屏组件截图：通过 `node config/scripts/component-fixtures/fixtures-shot.mjs sidebar/workspace-card/surface/BotWorkerLine:botWorkerLines` 渲染 Bot 工作者空闲行，确认不再出现多余的绿点/灰点且对齐保持正常，截图已保存到 `docs/reports/assets/2026-12-09-bot-worker-status-indicators/bot-worker-lines-idle.png`。

![Bot 工作者空闲行渲染效果](assets/2026-12-09-bot-worker-status-indicators/bot-worker-lines-idle.png)

上述证据证明类型、模板编译、状态槽逻辑与空闲态离屏渲染正常，未覆盖真实桌面端打包后的全量交互回归。

## 5. 用户怎么自己复核

在仓库根目录执行以下命令复核改动与组件截图：

```bash
git diff src/renderer/src/components/sidebar/workspace-card/ src/renderer/src/i18n/locales/zh.json src/renderer/src/i18n/locales/en.json
node config/scripts/component-fixtures/fixtures-shot.mjs sidebar/workspace-card/surface/BotWorkerLine:botWorkerLines
```

在重新打包并启动桌面应用后，打开左侧 Bot 列表，确认已完成且已读的工作者不再显示绿点或灰点，未读工作者点击后铃铛消失，等待授权的工作者行右侧出现「待确认」提示。

## 6. 参考

- 状态槽：`src/renderer/src/components/sidebar/workspace-card/surface/WorktreeCardStatusSlot.tsx`
- 状态栏入口：`src/renderer/src/components/sidebar/workspace-card/surface/worktree-card-status-lane.tsx`
- 待确认标签：`src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-line-attention-badge.tsx`
- 卡片模板：`src/renderer/src/components/sidebar/workspace-card/template/default-workspace-card.json` 与 `src/renderer/src/components/sidebar/workspace-card/template/card-activity-parts.tsx`
- 文案文件：`src/renderer/src/i18n/locales/zh.json` 与 `src/renderer/src/i18n/locales/en.json`
