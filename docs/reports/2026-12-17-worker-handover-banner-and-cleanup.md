# 工作者交接提示条与原工作者自动清理报告

日期：2026-12-17
范围：工作者交接元数据与清理流程、`worker-start` 交接参数、机器人/工作者界面交接提示与跳转、i18n 与明暗对比截图
结论：被替代的工作者会记录 `handedOverTo`，其会话与额度续跑会被自动清理；原工作者展示一条可点击的交接提示，点击后直接打开并聚焦接替会话。

## 1. 一句话结论

现在 `worker-start` 支持 `--supersede` / `--handover-from`，并会在 `--retry-of` 或同 `--item` 的新工作者接替已停止/额度暂停/失败的工作者时自动完成交接：旧工作者记录接替者信息，旧会话被停止或释放，额度重置自动续跑被取消；界面上旧工作者以完成态展示并带一条「已交接给 <提供商图标> 接替会话 / 模型」的提示条，点击即跳转到接替工作者会话。

## 2. 做完了什么

**交接数据与持久化。** 新增共享类型与解析器 `worker-handover.ts`，在 `worker_dispatches` 上新增 `handover_json` 字段（Schema v53 迁移、版本探针和启动表结构同步更新）。交接记录包含 `handedOverTo`（目标 `dispatchId`、`sessionId` / `terminalId`、标题、agent、provider、模型、思考等级、workspace、host）以及原因（`quota-paused`、`waiting`、`failed`、`superseded`）。相关落点：`src/shared/workers/worker-handover.ts`、`src/main/runtime/orchestration/db/worker-dispatch/worker-handover.ts`、`src/main/runtime/orchestration/db/schema/migrate-v53.ts`。

**worker-start 交接与自动清理。** CLI 参数、Zod 协议与执行处理器都接入了 `--supersede` / `--handover-from`，并校验参数冲突与未知旧 dispatch。新工作者启动成功后写入旧工作者的交接记录；随后关闭其启动等待、撤回残留邮件、取消结构化会话的 usage-limit 自动续跑，并对运行中的旧工作者执行停止流程，对已结束的旧工作者释放终端资源。同事项自动候选只会选择已停止、失败或额度耗尽的旧工作者，不会误伤并行运行中的工作者。相关落点：`src/cli/orchestration/workers/worker-launch-handler.ts`、`src/shared/rpc-contract/orchestration/orchestration-worker-start-params.ts`、`src/main/runtime/rpc/methods/orchestration/worker/start/worker-handover.ts`、`worker-handover-cleanup.ts`、`worker-start-prepare.ts`。

**worker-show 与读取层暴露交接状态。** `worker-show` 返回 `handover` 与 `handedOverTo`，CLI 文本视图列出接替 dispatch 与原因；`orchestration.sessionWorkers`、机器人活动、事项链接、聊天树都携带交接信息。事项链接里的交接旧工作者显示为完成而非失败或进行中，事项不再被旧交接链接判为 live。相关落点：`worker-show-custody.ts`、`session-workers-method.ts`、`bot-items-link-join.ts`、`bot-chat-tree-model.ts`、`bot-activity-recorded-workers.ts`、`bot-item-worker-row.ts`。

**交接提示条与点击跳转。** 新增共用 `WorkerHandoverBanner` 与 `worker-handover-open.ts`：提示条展示本地化标签、提供方图标、接替会话标题与 provider/模型/思考等级，并带「跳转查看」动作；点击调用现有 `openOrchestrationWorker` 聚焦接替会话标签。提示条挂载在原工作者的位置：机器人事项详情的工作者列表、聊天树工作者行（含搜索与事项链接）、当前聊天的 Workers 活动列表、派发会话抽屉、子会话统一头部下方。旧工作者在这些视图里统一按完成态处理，并从活跃列表移除。相关落点：`WorkerHandoverBanner.tsx`、`BotItemWorkers.tsx`、`BotChatTreeWorkerRow.tsx`、`WorkerActivityRow.tsx`、`ChatWorkersActivity.tsx`、`BotDispatchesDrawer.tsx`、`bot-dispatches-model.ts`、`BotSubsessionUnifiedHeader.tsx`。

**i18n 与运行时英文目录。** 新增 `bots.handover.*` 文案，补齐 en、zh、zh-Hant、de、es、fr、ja、ko、pt、ru、tr 共 11 份语言目录并重新生成 `en-runtime-required.json`。本次没有新增 Zustand / `useSyncExternalStore` selector，也没有引入每次新建的 `[]` / `{}` 快照。

**审查整改（1 项 P1 + 3 项 P2）。** 子会话交接提示改为按当前会话 / dispatch 身份精确匹配（`subsession-handover.ts`），不再仅凭 `worktreeId` 匹配，并显式跳过目标接替者自身，避免共享工作区的接替者看到指向自己的横幅；`recordWorkerHandover` 写入后通知 `workerDockSources.changedDispatch` 刷新；`findItemHandoverCandidate` 严格排除 worker 已 succeeded、dispatch 已 completed 或任务已 completed 的候选，避免成功结果里出现 quota 关键词时误判为额度暂停；交接提示在标题为空、用模型名兜底时不再重复渲染模型名。

## 3. 没做完什么

**没有在真实桌面窗口里走完整额度暂停交接。** 后端交接与清理使用真实编排处理器、数据库和 worker 终端夹具验证；自动续跑取消针对 helper 用假结构化 host 验证调用参数，未启动真实结构化会话触发一次真实额度重置。前端通过组件级 happy-dom 测试和组件 fixture 明暗截图验证，未启动 Electron 或修改 `/Applications/Tavro.app`。

**子会话关闭页来自并行分支。** 当前分支基线尚无 `BotSubsessionClosedPage`；本次把提示条接到了现有 `BotSubsessionUnifiedHeader` 并做成独立可复用组件，等该分支合并后可直接放进关闭页，不需要改数据结构。`--supersede` 的未知 dispatch / 参数冲突在启动前校验，远程旧工作者清理为尽力而为并记录警告，不阻断新工作者启动。

## 4. 证据

### 测试

新增后端测试 `worker-handover.test.ts` 7 项、前端测试 `WorkerHandoverBanner.test.tsx` 9 项；与既有相关用例合并执行 13 个文件 57 项全部通过：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/runtime/rpc/methods/orchestration/worker/start/worker-handover.test.ts \
  src/renderer/src/components/bots/WorkerHandoverBanner.test.tsx \
  src/renderer/src/components/bots/items/BotItemWorkers.test.tsx \
  src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx \
  src/renderer/src/components/bots/BotChatsPanel.test.tsx \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx \
  src/main/bots/bot-items-link-join.test.ts \
  src/main/bots/bot-chat-dispatches.test.ts \
  src/main/bots/bot-items-owner-quota-fallback.test.ts \
  src/main/runtime/orchestration/db/schema/bot-dispatch-migration.test.ts \
  src/cli/orchestration/workers/worker-show-handed-on-view.test.ts \
  src/shared/bots/bot-activity-handed-agents.test.ts --maxWorkers=2
```

覆盖：显式 `--supersede` 写入 `handedOverTo`、停止/关闭旧工作者终端、通知 dock 刷新并取消自动续跑；`--retry-of` 额度失败自动交接并归类为 `quota-paused`；同 `--item` 停止工作者自动候选；succeeded 结果含 quota 文案不会被误选；参数冲突与未知旧 dispatch 拒绝；`worker-show` 暴露交接；交接提示渲染、提供方图标、标题为空时不重复模型名、禁用态、事项/聊天树/子会话头部挂载与点击跳转；同工作区接替者不显示自指横幅；旧工作者按完成态展示且不进入活跃列表。

### 类型、格式与 lint 门禁

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/plugin-authoring/rpc-catalog/generate-rpc-params-catalog.mjs --check
git status --porcelain | awk '{print $2}' | grep -E '\.(ts|tsx)$' | xargs ./node_modules/.bin/oxfmt --check
git status --porcelain | awk '{print $2}' | grep -E '\.(ts|tsx)$' | xargs ./node_modules/.bin/oxlint --deny-warnings
git status --porcelain | awk '{print $2}' | grep -E '\.(json)$' | xargs ./node_modules/.bin/oxfmt --check
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs --fix
```

以上类型检查、RPC 参数目录校验、oxfmt（改动 TS/TSX 与 12 个 JSON 文件）与 oxlint 均通过；`en-runtime-required.json` 已同步（3092 / 26362 条英文条目）。`verify-localization-catalog.mjs` 打印的是既有键复用提示，本次新增 `bots.handover.*` 未出现在报错中。

### 截图

组件 fixture `bots/WorkerHandoverBanner:handoverBanner` 在无头 Chromium 中生成明暗两套对比截图，均位于 `docs/reports/assets/2026-12-17-worker-handover-banner-and-cleanup/`：

- `bots__WorkerHandoverBanner--handoverBanner.light.png`
- `bots__WorkerHandoverBanner--handoverBanner.dark.png`

截图展示额度暂停交接与普通替代交接两种旧工作者行，提示条包含提供商图标、接替会话名称与身份，以及「跳转查看」动作；两套主题均无溢出与对比度问题。

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/feat-worker-handover-banner-and-cleanup` 下执行上述 Vitest 与门禁命令。重点复核：`worker-handover.test.ts` 断言旧工作者 `handover_json` 与终端关闭；`WorkerHandoverBanner.test.tsx` 断言三种展示位置的提示条和点击跳转；`docs/reports/assets/2026-12-17-worker-handover-banner-and-cleanup/` 查看明暗截图。本地分支已提交，未 push、未打包、未改动 `/Applications/Tavro.app`。

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 样式规范：`docs/STYLEGUIDE.md`
- 额度改派既有报告：`docs/reports/2026-12-15-bot-worker-quota-fallback-picker.md`
