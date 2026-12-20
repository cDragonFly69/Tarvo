# 工作者额度不足智能切换与交互式选择卡片报告

日期：2026-12-17
范围：三档额度切换策略、设置页策略开关、真实后端交接接口、交互式切换卡片与自由选择器、卡片在子会话与事项工作者行的挂载、11 语种与运行时英文目录、明暗双主题截图、审查加固（3 个 P0、3 个 P1、3 个 P2）
结论：已实现智能、自动、提醒三档策略与可直接完成交接的交互卡片，后端会按选择启动替代工作者、记录交接并清理旧工作者；独立只读审查提出的并发互斥、跨引擎活跃账号误过滤、自动切换目录加载与多工作者串用、远端 `--on` 误抛错、等待动作空操作、工作者行重复卡片以及词条与验证报告问题已全部修复并通过回归测试，未推送、未打包、未改动安装包。

## 1. 一句话结论

现在工作者因额度上限停下时，可以按“智能切换（推荐）”“总是自动切换”“总是提醒我选”三种策略处理：同引擎有余量账号时自动交接，需要跨引擎或选择提醒策略时弹出交互式选择卡片，卡片支持一键推荐、自由选择任意提供商/账号/模型/思考等级、等待重置续跑与停止任务，交接动作走真实后端 `worker-start --supersede` 链路并清理旧工作者；并发重复交接只会启动一个替代工作者，远端 `--on` 工作者会保留远程参数走既有唤醒路径，等待续跑会真实写入续跑记录并向前端返回是否已排程。

## 2. 做完了什么

**设置页新增三档切换策略并持久化。** 在「设置 → 智能体」的 Agent orchestration 区域新增「工作者额度切换」分段开关，包含智能切换、总是自动切换、总是提醒我选三档，默认选中智能切换，并把当前档位的说明直接显示在开关下方，同时纳入设置搜索关键词。设置项为 `workerQuotaSwitchPolicy`，通过 `GlobalSettingsBase` 组合进全局设置，默认值在 `src/shared/settings/default-global-settings.ts`。

**策略判定集中为可测试的纯函数。** 新增 `src/shared/bots/worker-quota-switch.ts`，负责候选排序、可用性判断与三档决策。智能策略只在同引擎（同一 agent 家族）存在有余量且非当前的备用账号时返回自动交接，否则返回询问；自动策略先选同引擎，再选任意可用路由，全部不可用时询问；提醒策略始终返回询问。排序把同家族可用账号放在最前，其余可用路由次之，耗尽候选排在后面。

**后端交接接口直接启动替代工作者并收敛旧工作者。** 新增 RPC `bots.items.owner.quotaSwitch`，支持 `handover`、`wait`、`stop` 三个动作。交接动作复用 `botWorkerQuotaFallbackStartParams` 校验选择，构造带 `--supersede` 与 `--retry-of` 的 `worker-start` 参数，通过 `startWorker` 启动替代工作者，自动继承原任务、原工作区与 `origin_ref`，记录 `handedOverTo` 交接信息，调用既有清理流程停止或释放旧工作者终端并取消其额度自动续跑，再把新 dispatch 链接回事项并推进事项状态；重复请求会直接返回已记录的交接，不会启动第三个工作者。远端或 caller-less 的 dispatch 保留原有唤醒机器人聊天执行 `worker-start` 的路径。停止动作调用 `worker-stop` 并关闭事项。落在 `src/main/runtime/rpc/methods/bots-items-owner-quota-switch.ts` 与 `src/main/bots/bot-worker-quota-switch.ts`。

**交互式卡片按草图重做并支持快捷推荐与自由选择。** 卡片在事项 Needs-You 区域、工作者子会话输入框上方（`BotStageDockSlot` 内的 `WorkerQuotaSwitchDock`）以及事项工作者行（`BotItemWorkers`）都会展示。卡片头部显示警告图标、当前提供商/账号与“额度已达上限，请选择切换方式”，并带重置倒计时；快捷推荐按钮带引擎图标、模型名和实时 5 小时/周余量百分比徽标，点击即刻发起交接；展开自由选择后先选提供商（Claude、Codex、Antigravity、OpenCode、Cursor、Grok、MiniMax、ZCode），再联动选择该提供商下全部官方账号、CC Switch 自定义 API 提供商或系统默认账号，模型下拉与思考等级联动，没有静态模型目录的引擎支持手填模型 ID，确认交接后显示成功态。卡片底部提供「等待额度重置后自动续跑」「暂不处理」「停止任务」三个次级操作，成功、等待或停止后显示结果行。主要代码在 `BotWorkerQuotaFallbackCard.tsx`、`WorkerQuotaSwitchQuickList.tsx`、`WorkerQuotaSwitchFreePicker.tsx`、`WorkerQuotaSwitchCardStatus.tsx`、`WorkerQuotaSwitchSecondaryActions.tsx`、`worker-quota-switch-catalog.ts`、`worker-quota-switch-catalog-types.ts` 与 `use-worker-quota-switch-catalog.ts`。

**自动策略触发与状态稳定性。** `useBotWorkerQuotaFallbacks` 在读取策略后为每个额度受阻工作者构建身份匹配的目录，等待目录加载完成后再运行决策函数，自动交接用跨实例去重的声明避免多个卡片或面板重复触发，同一次受阻只发起一次自动交接，并在请求上显式标记 `automatic: true`；提醒或没有合适候选时保留卡片等待用户选择。新增的 selector 只读取已有引用或以字符串为结果，没有返回每次渲染新建的数组、对象或派生集合。

**审查加固：3 个 P0。** 后端交接按 `dispatchId` 维护模块级 `inFlightHandovers` 互斥表，并在进入和启动前各查一次 `handedOverTo`，并发重复请求复用同一进行中结果或返回已有交接，只拉起一个替代工作者。目录构建把 `current` 严格限制在“当前耗尽额度的同一引擎且为当前耗尽账号”上，其他引擎的主活跃账号不再被误标为 current，可继续出现在快捷推荐和自动策略候选中。自动切换 Hook 改为按受阻工作者块 id 构建独立目录映射，等待整体加载完成且目录 `blockId` 与当前 Worker 一致后才判定，多个受阻 Worker 不再共用首个目录。

**审查加固：3 个 P1。** 远端执行工作者（含 `dispatch && on`）改为走保留 `--on` 的既有机器人唤醒路径，不再因本地协调者不存在而误抛错，启动参数构造器同时支持透传 `on`。`wait` 动作改为通过结构化会话宿主的 `usageLimitContinue.arm` 为当前额度截断写入 `cancelled: false` 续跑记录并发布状态，前端根据后端返回的 `scheduled` 展示真实生效或无法排程状态，且只在排程成功时开启全局续跑设置。`BotItemWorkers` 仅按精确 `dispatchId` 或 `sessionId` 匹配切换卡片，移除按 `itemUid` 兜底，避免同一事项下其他工作者行重复渲染卡片。

**审查加固：3 个 P2。** 为 11 个 locale 补齐 `common.close` 与 `bots.quotaSwitch.waitUnavailable` 词条并同步进 `en-runtime-required.json`；自动交接请求显式携带 `automatic: true`；本报告的命令、退出码与测试数量已按最终实际运行结果更新。

**国际化与运行时英文目录。** 新增 `bots.quotaFallback.*`、`bots.quotaSwitch.*` 与 `settings.orchestration.workerQuotaSwitch.*` 文案，补齐 en、zh、zh-Hant、de、es、fr、ja、ko、pt、ru、tr 共 11 个 locale 文件，并把运行时新增条目写入 `en-runtime-required.json`。

## 3. 没做完什么

**没有在真实 Electron 桌面窗口里完成一次真实额度耗尽与点按交接。** 后端交接用真实编排数据库、真实 `startWorker` 和终端夹具验证了旧工作者收敛、事项链接、远端 `--on` 唤醒与交接记录；前端用 happy-dom 组件测试与无头 Chromium 组件 fixture 截图验证，没有启动 Electron 或改动 `/Applications/Tavro.app`。

**自动交接的触发挂在渲染层钩子上。** 当机器人面板、子会话或事项工作者行挂载时，额度停止事件会在目录加载完成后触发智能/自动交接；如果没有任何相关界面挂载，不会在后台主进程里单独跑自动交接。需要主进程后台触发时，可以复用现有 `BotItemUsageLimitWaits` 的停止观察点接入同一套决策与 RPC。

**远端 `--on` 工作者通过既有机器人唤醒路径交接。** 远端 dispatch 或带 `on` 的 dispatch 会由机器人聊天按保留的 `--on`、工作区与重试参数执行 `worker-start`，本次没有在真实远端服务器上端到端执行远程交接；本地结构化工作者的 `wait` 动作已通过真实续跑类单元测试与 Handler 夹具验证。

**CC Switch 自定义提供商的结构化启动未在本机账号环境端到端验证。** 后端测试验证了自定义 provider、账号、模型的 `worker-start` 参数构造与校验，并验证了真实终端工作者交接与旧工作者收敛；真正带 CC Switch 路由的启动依赖本机已配置的结构化会话宿主，本次没有连接真实自定义提供商做联网启动。

## 4. 证据

### 测试

最终关联复跑 17 个测试文件共 85 项全部通过，退出码 0；其中覆盖新增及加固回归：并发双发同一 `dispatchId` 的交接只创建 1 个替代工作者、其他引擎活跃账号保留在快捷推荐与 `auto` 候选中、目录加载中不提前触发自动交接且双受阻 Worker 各自按自身目录判定、自动交接带 `automatic: true`、远端 `--on` 不误抛错并保留唤醒命令、`wait` 真实调用续跑补挂并返回排程结果、`BotItemWorkers` 多行仅对应 dispatch 行渲染 1 张卡片、等待失败态展示不可排程文案。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/bots/worker-quota-switch.test.ts \
  src/shared/bots/bot-worker-quota-fallback.test.ts \
  src/shared/rpc-contract/bots-items-quota-fallback-params.test.ts \
  src/main/bots/bot-items-owner-quota-switch.test.ts \
  src/main/bots/bot-items-owner-quota-fallback.test.ts \
  src/main/native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-continue-arm.test.ts \
  src/main/runtime/rpc/methods/orchestration/worker/start/worker-handover.test.ts \
  src/renderer/src/components/bots/worker-quota-switch-catalog.test.ts \
  src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx \
  src/renderer/src/components/bots/use-bot-worker-quota-fallbacks.test.tsx \
  src/renderer/src/components/bots/items/BotItemWorkers.quota.test.tsx \
  src/renderer/src/components/bots/items/BotItemWorkers.test.tsx \
  src/renderer/src/components/bots/BotGroupItemsPanel.test.tsx \
  src/renderer/src/components/bots/items/BotItemsSection.test.tsx \
  src/renderer/src/components/bots/WorkerHandoverBanner.test.tsx \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/settings/orchestration/WorkerQuotaSwitchPolicySetting.test.tsx --maxWorkers=2
```

单元测试证明策略与参数逻辑、组件交互和数据库交接行为；组件截图只证明离屏渲染效果，不代表真实 Electron 窗口或真实账号额度环境。

### 类型、格式、lint 与本地化

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
node node_modules/.bin/tsc -p config/tsconfig.node.json --noEmit
node node_modules/.bin/tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
node config/scripts/plugin-authoring/rpc-catalog/generate-rpc-params-catalog.mjs --check
git diff --name-only; git ls-files --others --exclude-standard
# 对以上改动文件执行
node_modules/.bin/oxfmt --check
node_modules/.bin/oxlint --deny-warnings
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
```

本次实际退出码与结果：Vitest 退出码 0（17 个文件 85 项通过）；`oxfmt --check` 退出码 0（35 个改动代码与 JSON 文件全部通过）；`oxlint --deny-warnings` 退出码 0（全部改动 TS/TSX 文件零告警）；RPC 参数目录校验退出码 0；`en-runtime-required` 校验退出码 0（覆盖 3166 条英文条目，180 条既有冗余条目提示为无害）。Node 与 Web 类型检查退出码均为 1，错误只来自仓库既有缺失可选依赖 `mysql2`、`pg`、`@codemirror/merge`（Node 4 条、Web 1 条），本次改动文件无类型错误。

### 截图

组件 fixture 在无头 Chromium 中生成明暗两套截图，位于 `docs/reports/assets/2026-12-17-worker-quota-smart-switch-and-picker/`，共 10 张（加固改动不改变卡片默认与展开布局，截图沿用原渲染）：

- 设置页三档策略开关：`settings__orchestration__WorkerQuotaSwitchPolicySetting--smart.light.png`、`settings__orchestration__WorkerQuotaSwitchPolicySetting--smart.dark.png`
- 提醒选择卡片默认态：`bots__WorkerQuotaSwitchCard--cardDefault.light.png`、`bots__WorkerQuotaSwitchCard--cardDefault.dark.png`
- 展开自由选择提供商/账号/模型态：`bots__WorkerQuotaSwitchCard--cardExpanded.light.png`、`bots__WorkerQuotaSwitchCard--cardExpanded.dark.png`
- 快捷推荐确认后的成功态：`bots__WorkerQuotaSwitchCard--cardConfirmed.light.png`、`bots__WorkerQuotaSwitchCard--cardConfirmed.dark.png`
- 交接后 `WorkerHandoverBanner` 态：`bots__WorkerQuotaSwitchCard--handoverBanner.light.png`、`bots__WorkerQuotaSwitchCard--handoverBanner.dark.png`

## 5. 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/feat-worker-quota-smart-switch-and-picker` 下先切到 Node 24 工具链，再执行第 4 节的测试与门禁命令即可复核策略、交接、审查加固回归与界面逻辑。截图可用下面命令重新生成：

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
node config/scripts/component-fixtures/fixtures-shot.mjs \
  "settings/orchestration/WorkerQuotaSwitchPolicySetting:smart" \
  "bots/WorkerQuotaSwitchCard:cardDefault" \
  "bots/WorkerQuotaSwitchCard:cardExpanded" \
  "bots/WorkerQuotaSwitchCard:cardConfirmed" \
  "bots/WorkerQuotaSwitchCard:handoverBanner" \
  --theme both --out docs/reports/assets/2026-12-17-worker-quota-smart-switch-and-picker
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 样式规范：`docs/STYLEGUIDE.md`
- 策略与决策：`src/shared/bots/worker-quota-switch.ts`、`src/shared/settings/worker-quota-switch-policy.ts`
- 后端交接与等待续跑：`src/main/runtime/rpc/methods/bots-items-owner-quota-switch.ts`、`src/main/bots/bot-worker-quota-switch.ts`、`src/main/native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-arm.ts`
- 前端卡片与挂载：`src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.tsx`、`src/renderer/src/components/bots/WorkerQuotaSwitchDock.tsx`、`src/renderer/src/components/bots/items/BotItemWorkers.tsx`
- 设置项：`src/renderer/src/components/settings/orchestration/WorkerQuotaSwitchPolicySetting.tsx`
- 既有报告：`docs/reports/2026-12-15-bot-worker-quota-fallback-picker.md`、`docs/reports/2026-12-17-worker-handover-banner-and-cleanup.md`
