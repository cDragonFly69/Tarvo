# Bot 工作者身份标注优化报告

日期：2026-12-15
范围：Bot 主聊天工作者弹层、派发会话条与抽屉、右侧事项工作者标签与活动记录、聊天工作者列表。
结论：这些入口已统一接入共享的工作者身份微标，稳定显示 `提供商/账号 · 模型 · 思考等级 · 耗时`，并在缺失字段时优雅省略；仅改动当前隔离工作区内的 TypeScript 源码与测试。

## 1. 一句话结论

原先底部的“工作者 N”列表多数只显示 `2m`、`3m` 这类耗时，偶有行只显示 `gpt-6.3-astra · 1h`；现在同一条真实 worker/dispatch/session 记录会在各入口统一抽出提供商（含 CC Switch 路由与账号）、模型、思考等级、耗时、工作区与完整任务名，并通过既有 Claude / Codex / Antigravity 等图标与紧凑副标题展示。

## 2. 做完了什么

**单一格式化真相源。** 新增 `src/shared/workers/worker-identity.ts`，统一规范化字段（忽略空值、`unknown`、`--`、`default` 等噪音）、格式化紧凑耗时（`45s` / `4m` / `1h`）、拼接 `Provider · Model · Effort · Elapsed` 副标题，并生成包含完整任务名、身份副标题与工作区名的 hover tooltip。渲染侧新增 `worker-identity/WorkerIdentityLabel.tsx` 与 `use-worker-identity.ts`，共享路由提供商名称解析、工作区名称查询与运行中计时。

**真实运行记录取数。** 主进程从 worker 启动记录 `start_options.launch` 与会话记录 `ccSwitch.route` 提取 `routeProviderId`、`model`、`effort`，并把这些字段贯穿 `OrchestrationSessionWorker`、Worker Dock 快照、Bot Work 记录、事项链接视图与 Chat Tree 工作者；刚启动的 worker 在 launch 元数据落地后即可显示提供商/模型/思考等级，不再等到耗时出现才有信息。

**全部关键入口统一展示。** 主聊天底部的“工作者 N”弹层行现在显示带 agent 图标的完整身份副标题（含运行中计时），hover tooltip 带上完整任务名与身份副标题（工作区可解析时附带对应工作区名）；派发会话条与抽屉行展示同一微标，并按当前会话的有效路由补全提供商与思考等级；右侧事项的工作者标签、悬停详情与活动记录、以及聊天右侧工作者行都复用同一微标与详情字段。

**样式与交互保持不变。** 使用 `main.css` 语义 token（`text-muted-foreground`、`text-2xs`、`border` 等），浅深主题自动适配；长身份文本在各容器内按比例截断并保留 tooltip，不产生横向溢出。既有的打开子会话、停止工作者、清除失败项与展开/折叠列表交互未改动，未触碰左侧边栏、Rust 后端或 `/Applications/Tavro.app`。

## 3. 没做完什么

本次未启动完整 Electron 应用做真实截图验收；验证来自类型检查、lint、格式化与针对性的 Vitest 用例。提供商名称解析依赖已运行的 CC Switch provider 目录；在无 CC Switch 路由时会按需求优雅降级为 agent 名称（如 `Claude`、`Codex`）。

## 4. 证据

见 `docs/reports/assets/2026-12-15-bot-worker-identity-labels/verification.txt`。以下命令均已实际执行并通过：

```sh
PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH" npm run tc:web
PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH" npm run tc:node
npx oxfmt --check <changed files>
npx oxlint <changed files>
npx vitest run --config config/vitest.config.ts <8 files> --maxWorkers=2
```

新增与调整的针对性测试覆盖：刚启动、运行中、已完成工作者的提供商/模型/思考等级/耗时格式化；非正时间戳拒绝、缺失字段与占位噪音省略（含悬停详情）；派发路由缓存的稳定引用与字段变化刷新；以及 Worker Dock 工作者行中的实际渲染断言（含 agent 图标、aria-label 与 title/tooltip 信息）。

## 5. 改动文件

- `src/shared/workers/worker-identity.ts`、`worker-identity.test.ts`（新增统一格式化与测试）
- `src/renderer/src/components/worker-identity/WorkerIdentityLabel.tsx`、`use-worker-identity.ts`、`worker-provider-name.ts`（新增共享微标组件与路由名称解析）
- `src/shared/orchestration-session-workers.ts`、`src/shared/orchestration/dock/worker-dock.ts`、`src/shared/bots/bot-items.ts`、`bot-item-schema.ts`、`bot-chat-tree.ts`、`bot-chat-tree-schema.ts`、`bot-chat-tree-model.ts`、`bot-item-link-rows.ts`
- `src/main/runtime/orchestration/workers/launch/worker-launch-observation.ts`、`src/main/runtime/orchestration/dock/worker-dock-read.ts`、`worker-dock-identity.ts`、`src/main/runtime/rpc/methods/orchestration/worker/session-workers-method.ts`、`session-worker-identity.ts`、`src/main/bots/bot-work-types.ts`、`bot-work-workers-read.ts`、`bot-items-link-join.ts`
- `src/renderer/src/components/native-chat/tools/tasks/dock/WorkerDockRow.tsx`、`WorkerDockRow.identity.test.tsx`
- `src/renderer/src/components/bots/WorkerActivityRow.tsx`、`BotChatTreeWorkerRow.tsx`、`dispatches/bot-dispatches-model.ts`、`BotInlineDispatchesBar.tsx`、`BotDispatchesDrawer.tsx`、`bot-dispatch-attribution.ts`、`use-dispatch-route-identities.ts`
- `src/renderer/src/components/bots/items/BotItemLinkChips.tsx`、`BotItemActivityList.tsx`、`src/renderer/src/lib/orchestration-session-workers.ts`
