# Bot 工作者额度耗尽改派选择框报告

日期：2026-12-15
范围：Bot 工作者额度耗尽判定、Needs-You 改派确认卡片、结构化确认回传、独立代码审查整改及复审收口
结论：额度耗尽的 Bot 工作者会在 Needs-You 区域显示改派卡片，选中提供商/账号、模型和思考等级后可回传给 Bot 按新配置继续派发；审查提出的 4 项 P1、4 项 P2 以及复审剩余的 4 处细节已全部修复，门禁与针对性测试通过。

## 1. 一句话结论

Bot 工作者因额度耗尽停下时，Needs-You 区域会出现一张紧凑的确认卡片，按草图展示受阻任务、原配置、重置倒计时，以及带剩余额度与 0% 禁用态的提供商/账号列表、模型下拉和思考等级分段按钮。确认后，选择会作为 Needs-You 确认写回事项并唤醒 Bot，`worker-start` 现可携带 `providerId`/`accountId` 与模型、思考等级并在结构化工作者会话上绑定 CC Switch 路由。已关闭事项、被新 dispatch 接管的事项、普通网络抖动和 502 不会误弹卡片，重复确认由 `requestId` 幂等拦下。

## 2. 做完了什么

**额度耗尽识别收紧。** 共享纯函数识别 Antigravity 的 `Individual quota reached`、OpenAI/Codex 的 `insufficient_quota` 与 usage limit、Claude 的配额报错及重置时间、DeepSeek 的 `Insufficient Balance` 等，同时拒绝瞬时网络/5xx 文本与宽泛的中文“配额”字样，避免 `502 + usage limit`、`配额查询服务暂时不可用` 被误判。落在 `src/shared/bots/bot-worker-quota-detection.ts`。

**只收集仍开放且确实受阻的事项。** 汇总函数过滤 `done`/`canceled` 事项、已完成链接，以及已有更新成功或运行中 dispatch 接管的事项；按 `sessionId` 精确匹配同工作区多 worker，缺少 session 时仅在单 worker 工作区回退；保留 `worktreeId` 供续派使用。落在 `src/shared/bots/bot-worker-quota-fallback.ts`。

**续派参数与命令 100% 按真实 schema 生成。** 新增重试参数/命令构造器，要求 `from`、`task`、`retryOf`、`worktree`、`agent`、`model` 齐全，使用真实 `WorkerStartParams` 校验生成载荷；对 agent、providerId、accountId、model、effort、dispatchId 等做严格字符白名单校验，命令参数做 shell 引号转义，评论标题与名称做单行清洗与 JSON 编码。落在 `src/shared/bots/bot-worker-quota-fallback-retry.ts`、`bot-worker-quota-fallback-retry-types.ts`。

**提供商/账号选择真正落地。** `worker-start` 参数与 CLI 新增 `--provider-id`/`--account-id`，共享路由解析校验 CC Switch 路由与账号匹配；本地启动把路由透传到结构化工作者会话创建，以 `replace-model-selection` 和配套模型/思考等级绑定 CC Switch 路由，非结构化终端启动会明确拒绝。落在 `src/shared/orchestration/worker-start-cc-switch-route.ts`、`src/main/runtime/rpc/methods/orchestration/worker/start/worker-start-route.ts`、`structured-workers/structured-worker-route-options.ts` 及相关启动/会话文件。

**复审剩余 4 项细节收口。** 旧版 federation 远程启动协议补齐 `providerId`/`accountId` 字段并透传到 `orchestration.federationAttachStart`，由于该路径只启动终端工作者，发起端与远端入口都会在产生副作用前显式以 `capability_unsupported` fail-closed 拒绝，不再静默丢弃；额度改派的唤醒命令、结构化载荷和评论现在会从远程 dispatch 的启动选项、federation 记录或 remote-owned 记录恢复服务器选择并保留 `--on`，同时支持直接续派 remote-owned dispatch。改派选择前置校验拒绝 `effort='default'`，并要求 `accountId` 与 `providerId` 推导出的订阅/网关账号一致；本地启动在 `placed.mode` 返回后再次复核结构化模式约束；`createStructuredAgentSessionForWorktree` 显式声明 `ccSwitchRoute?: CcSwitchRoute` 类型。落在 `orchestration-federation-start-params.ts`、`federated-worker-start.ts`、`worker-start-validation.ts`、`bots-items-owner-quota-fallback.ts`、`bot-worker-quota-fallback-retry.ts`、`local-worker-start.ts`、`structured-agent-session-create.ts` 及对应单测。

**Needs-You 改派确认卡片按草图落地。** 卡片包含顶部状态条与实时重置倒计时、受阻任务与原配置摘要、跨 CLI 的提供商/账号列表（官方剩余额度、API 标识、0% 置灰禁用）、模型下拉、思考等级分段按钮、底部实时预览与确认/暂不处理；提交中显示加载态并防重复提交，成功后切换为已改派成功态。落在 `BotWorkerQuotaFallbackCard.tsx`、`BotWorkerQuotaFallbackChrome.tsx`、`BotWorkerQuotaFallbackProviderList.tsx`、`bot-worker-quota-fallback-options.ts`。

**作为 Needs-You 输入形态接入，计数统一且可暂不处理。** 卡片由 `BotNeedsYouSection` 渲染；Needs-You 计数统一由 `useBotNow` 计算并对已计入 Needs-you 事项的额度卡片去重，跨发布者一致；「暂不处理」写入共享会话级 store，卡片和待确认计数同步移除。确认调用 `bots.items.owner.quotaFallback`，要求 `requestId` 并在事项 store 中幂等落盘，把事项切回进行中并以带结构化载荷和合法命令的评论唤醒 Bot 聊天。落在 `use-bot-worker-quota-fallbacks.ts`、`bot-quota-fallback-dismissals.ts`、`use-bot-now.ts`、`BotNeedsYouSection.tsx`、`BotActivityPanel.tsx`、`BotGroupItemsPanel.tsx`、`bot-items-owner.ts`、`bots-items-owner-quota-fallback.ts`。

## 3. 没做完什么

**没有在真实桌面窗口里点按截图验收。** 本次通过组件级 happy-dom 测试验证交互与参数回传，没有启动 Electron 窗口或重新打包 `/Applications/Tavro.app`；按任务红线未改动安装包与左侧边栏，未推送到远端。

**确认后的续派仍由 Bot 读取结构化确认执行。** 当前回传路径是事项确认评论唤醒 Bot 聊天，评论附带通过 `WorkerStartParams` 校验的完整参数与 `worker-start --retry-of` 命令；没有新增绕过 Bot 直接创建新 Dispatch 的编排接口。`worker-start` 的 provider/account 路由支持已实现，但依赖真实 CC Switch 账号环境的端到端真实启动未在本机验证。

## 4. 证据

### 测试

新增及更新的相关回归测试 12 个文件共 49 项全部通过，覆盖额度判定、事项过滤、参数与命令安全校验（含远程 `--on` 保留与 `effort='default'`/账号一致性拒绝）、federation 协议字段与 fail-closed、路由透传、卡片选择与暂不处理、Needs-You 计数及 `requestId` 幂等。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/shared/bots/bot-worker-quota-fallback.test.ts src/shared/orchestration/worker-start-cc-switch-route.test.ts src/shared/rpc-contract/bots-items-quota-fallback-params.test.ts src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx src/renderer/src/components/bots/items/BotItemsSection.test.tsx src/renderer/src/components/bots/BotGroupItemsPanel.test.tsx src/renderer/src/components/bots/BotChatsPanel.test.tsx src/main/bots/bot-items-owner-quota-fallback.test.ts src/main/runtime/rpc/methods/orchestration/worker/start/placement/worker-placement-topology-route.test.ts src/main/runtime/rpc/methods/orchestration/structured-workers/structured-worker-route-options.test.ts src/main/runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create-route.test.ts src/main/runtime/orchestration/legacy-remote-home/federated-worker-provider-route.test.ts --maxWorkers=2
```

另复跑既有 `worker-retry-launch-defaults.test.ts`：9 项中 8 项通过，唯一失败为当前工作区缺少 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 导致 `worktree_create` 阶段失败，属于本工作区未构建 native 二进制的环境限制。

### 类型、格式与 lint 门禁

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/plugin-authoring/rpc-catalog/generate-rpc-params-catalog.mjs --check
./node_modules/.bin/oxfmt --check <changed files>
./node_modules/.bin/oxlint --deny-warnings <changed files>
```

以上命令均退出码 0，`tc:web`/`tc:node`/`tc:cli` 类型检查通过，RPC 参数目录校验通过，`oxfmt` 格式检查通过，`oxlint` 0 warning / 0 error。

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/feat-bot-worker-quota-fallback-picker` 下执行上述测试与门禁命令。额度判定、事项过滤、重试参数与远程 `--on` 用例位于 `src/shared/bots/bot-worker-quota-fallback.test.ts`，federation 协议字段与远端拒绝用例位于 `src/main/runtime/orchestration/legacy-remote-home/federated-worker-provider-route.test.ts`，路由读取与透传用例位于 `src/shared/orchestration/worker-start-cc-switch-route.test.ts` 与 `structured-worker-route-options.test.ts`，卡片与暂不处理用例位于 `src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx`，幂等与远程事项续派用例位于 `src/main/bots/bot-items-owner-quota-fallback.test.ts`。

## 6. 参考

- 交互草图：`/Users/dragonfly/Library/Application Support/Tavro/chat-scratch/9d8d22022419219c7d49f517401b9cef/worker-quota-fallback-picker-v1.html`
- 呈现规范：`docs/reporting.md`
- 样式规范：`docs/STYLEGUIDE.md`
