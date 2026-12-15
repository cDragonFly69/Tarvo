# OT Bot 主聊天与右侧任务详情

2026-12-15，基于集成分支的 `e992b8b50`，对应 R97、ADR-078 和 [OT 桌面完成记录](../milestones/OT-desktop.md#bot-page-panel-20261215)。

## 使用变化

现在可以在 Bot 主聊天里查看当前进度，点开进度条可切换活跃任务。右上角按活跃数和总数展示派发会话，右侧可搜索历史，默认先列最近五条。待确认会话排在前面，输入框上方的处理入口只在有请求时出现。

**主聊天。** 标题栏保留 Bot 切换和原生操作。输入框继续使用原生附件、模型、提供商、指令、语音及发送控件。较长的粘贴诊断和错误通知可展开原文。主入口在 `BotStage.tsx` 和 `BotHomeBanner.tsx`。

**任务详情。** 右侧活动面板按窗口宽度的 29% 取 368 到 420 像素，仍受原有窗口宽度上限约束。任务切换移到右上，标题下方显示状态、来源与创建时间。工作者单列，可打开会话或确认停止。说明与验收可展开。见 `RightSidebar.tsx`、`BotItemPane.tsx` 与 `BotItemWorkers.tsx`。

**活动和评论。** 活动按最新优先显示，连续启动和状态记录合并后仍可展开。评论页按对话顺序显示，底部保留按事项保存的草稿。原有自动化和已关闭分组不变。见 `BotItemView.tsx` 和 `bot-item-activity-noise.ts`。

## 验证与边界

定向 Vitest 共 9 个文件，33 项通过，用时 7.76 秒，覆盖状态、筛选、合并、报错、草稿、待发送评论及问题回复。Web 类型检查通过，40 个改动源码文件格式和 lint 均为零警告、零错误。

仓库增量检查运行 40 项，25 项通过、15 项失败。改动代码质量、设计系统、关联单测和四个类型检查项目均通过。失败输出指向本次改动源码的一条翻译扫描诊断是 `NativeChatNoticeRow.tsx` 中的 `error: 'text-destructive'`，基线同一文件第 96 行已有。其余诊断涉及仓库其他路径和全局词典，未修改无关模块，不能据此认定仓库整体通过。

<details>
<summary>查看未通过的检查</summary>

```text
focus-read-ratchet
layout-writer-ratchets
main-blocking-api-ratchet
main-sync-fs-ratchet
path-literal-ratchet
main-sync-spawn-ratchet
recurring-timer-ratchet
render-path-translate-ratchet
workspace-record-read-ratchet
localization coverage
main-blocking-helper-ratchet
localization catalogs
import boundaries
react-compiler-compat-ratchet
localization extraction
```

</details>

无头 Chromium 运行 234 个明暗主题预览，耗时 82.65 秒，无页面错误。下列 6 个页面场景检查了进度展开、待确认条、日志折叠及主要容器横向溢出。宽度为聊天和右栏的组合宽度，预览固定右栏尺寸，未包含左栏。浏览器与服务均已关闭。

截图来自真实组件和预览样例。没有启动安装版，未向真实账号发送消息、批准权限或停止工作者，未在 Electron 实测拖拽及跨主机跳转。手动宽度仅在右栏挂载期间保留。历史范围沿用主机返回记录和可用工作区，停止操作仍限当前运行时支持的主机。

![宽屏 1248，右栏 420，浅色](assets/2026-12-15-bot-page-and-right-panel-ui/wide.light.png)

![窄屏 936，右栏 368，深色，显示待确认和历史](assets/2026-12-15-bot-page-and-right-panel-ui/narrow.dark.png)

另见[宽屏深色](assets/2026-12-15-bot-page-and-right-panel-ui/wide.dark.png)、[待确认浅色](assets/2026-12-15-bot-page-and-right-panel-ui/narrow.light.png)、[窄屏详情浅色](assets/2026-12-15-bot-page-and-right-panel-ui/narrowDetail.light.png)和[窄屏详情深色](assets/2026-12-15-bot-page-and-right-panel-ui/narrowDetail.dark.png)。

## 复核方式

在仓库根目录使用 Node 24 和 pnpm 12.18.0。提交后可按以下命令复核当前提交。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test \
  src/renderer/src/components/bots/dispatches/bot-error-summary.test.ts \
  src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx \
  src/renderer/src/components/bots/items/bot-item-workgroup-ux.test.tsx \
  src/renderer/src/components/bots/items/bot-item-comment-draft.test.ts \
  src/renderer/src/components/bots/items/use-bot-item-pending-comments.test.tsx \
  src/renderer/src/components/bots/items/use-bot-item-question-steps.test.tsx \
  src/renderer/src/components/bots/items/BotItemCommentCard.test.tsx \
  src/renderer/src/components/bots/items/BotItemsSection.test.tsx \
  src/renderer/src/components/bots/bot-worker-activity.test.tsx --maxWorkers=2
timeout 900 npm run tc:web
git diff --name-only HEAD^ HEAD -- src/renderer/src | xargs timeout 900 npx oxfmt --check
git diff --name-only HEAD^ HEAD -- 'src/renderer/src/*.ts' 'src/renderer/src/*.tsx' 'src/renderer/src/*.css' | xargs timeout 900 npx oxlint
timeout 900 pnpm fixtures:shot bots/dispatches/BotPage native-chat/pane/actions/NativeChatPaneHeader bots/items/BotItemPane bots/items/BotItemReplyingBox bots/items/BotItemStepper bots/items/BotItemSectionWalk --theme both
timeout 900 pnpm fixtures:shot --stop
timeout 900 pnpm check:changed --base=HEAD^
```

## 改动文件

源码路径均相对 `src/renderer/src/`。中英文目录是 `i18n/locales/en.json`、`i18n/locales/zh.json`，英文运行时目录是 `i18n/en-runtime-required.json`，停止操作的文案键登记在 `src/shared/plugins/languages/protected-copy-keys.json`。文档包括本报告、上述六张截图和 `docs/milestones/OT-desktop.md`。本次只复用仓库现有组件和数据接口，没有新增依赖，左侧栏和原设计稿保持不变。

<details>
<summary>展开 40 个源码、预览和测试文件</summary>

```text
component-fixtures/fixture-bot-panel.tsx
components/bots/BotActivityPanel.tsx
components/bots/dispatches/BotComposerNeedsYouBar.tsx
components/bots/dispatches/BotDispatchesDrawer.tsx
components/bots/dispatches/BotErrorDisclosure.tsx
components/bots/dispatches/BotInlineDispatchesBar.tsx
components/bots/dispatches/BotPage.fixture.tsx
components/bots/dispatches/BotStage.tsx
components/bots/dispatches/bot-dispatch-navigation.ts
components/bots/dispatches/bot-dispatches-interaction.test.tsx
components/bots/dispatches/bot-dispatches-model.ts
components/bots/dispatches/bot-error-summary.test.ts
components/bots/dispatches/bot-error-summary.ts
components/bots/home-chat/BotHomeBanner.tsx
components/bots/home-chat/bot-home-banner.css
components/bots/items/BotItemAcceptanceSummary.tsx
components/bots/items/BotItemActivityList.tsx
components/bots/items/BotItemActivityNoiseGroup.tsx
components/bots/items/BotItemCommentBox.tsx
components/bots/items/BotItemHeader.tsx
components/bots/items/BotItemLinkChips.tsx
components/bots/items/BotItemPane.fixture.tsx
components/bots/items/BotItemPane.tsx
components/bots/items/BotItemReplyingBox.fixture.tsx
components/bots/items/BotItemSectionWalk.fixture.tsx
components/bots/items/BotItemStepper.fixture.tsx
components/bots/items/BotItemStepper.tsx
components/bots/items/BotItemView.tsx
components/bots/items/BotItemWorkerEvent.tsx
components/bots/items/BotItemWorkers.tsx
components/bots/items/bot-item-activity-noise.ts
components/bots/items/bot-item-open.ts
components/bots/items/bot-item-workgroup-ux.test.tsx
components/bots/items/use-bot-item-comment-stacked.ts
components/bots/use-bot-worker-statuses.ts
components/native-chat/NativeChatStructuredSession.tsx
components/native-chat/messages/notices/NativeChatNoticeRow.tsx
components/native-chat/messages/rows/NativeChatUserMessageRow.tsx
components/native-chat/pane/actions/NativeChatPaneHeader.fixture.tsx
components/right-sidebar/RightSidebar.tsx
```

</details>
