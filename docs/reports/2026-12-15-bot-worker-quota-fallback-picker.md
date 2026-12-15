# Bot 工作者额度耗尽改派选择框报告

日期：2026-12-15
范围：Bot 工作者额度耗尽判定、Needs-You 改派确认卡片、结构化确认回传
结论：额度耗尽的 Bot 工作者会在 Needs-You 区域显示改派卡片，选中提供商/账号、模型和思考等级后可回传给 Bot 继续派发；类型检查、格式检查、lint 与针对性测试通过。

## 1. 一句话结论

Bot 工作者因额度耗尽停下时，现有 Needs-You 区域会出现一张紧凑的确认卡片。卡片按已确认草图展示受阻任务、原配置、重置倒计时，以及带剩余额度与 0% 禁用态的提供商/账号列表、模型下拉和思考等级分段按钮；点击「确认并继续派发」后，选择会作为 Needs-You 确认写回事项并唤醒 Bot 按新配置续派。普通网络抖动、502 和非额度失败不会触发这张卡片。

## 2. 做完了什么

**额度耗尽识别覆盖多提供商报错。** 共享纯函数识别 Antigravity 的 `Individual quota reached`、OpenAI/Codex 的 `insufficient_quota` 与 usage limit、Claude 的配额报错及重置时间、DeepSeek 的 `Insufficient Balance` 等，并排除 `ECONNRESET`、超时、502/503/504 等普通网络与服务器错误。落在 `src/shared/bots/bot-worker-quota-detection.ts`。

**受阻工作者与原配置被整理为可改派事项。** 共享汇总函数把额度停止会话、任务/工作者、关联事项和报错原因合并为受阻块，记录任务名、事项编号、Dispatch ID、原 CLI/提供商、模型、思考等级、重置时间与原因摘要；同时兼容事项关联工作者原因文本中的额度错误。落在 `src/shared/bots/bot-worker-quota-fallback.ts`。

**Needs-You 改派确认卡片按草图落地。** 卡片包含顶部状态条与实时重置倒计时、受阻任务与原配置摘要、跨 CLI 的提供商/账号列表（带官方剩余额度、API 标识、0% 置灰禁用）、模型下拉、思考等级分段按钮、底部实时预览与「确认并继续派发」「暂不处理」按钮；提交中显示加载态并禁用重复提交，成功后切换为已改派成功态。落在 `src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.tsx`、`BotWorkerQuotaFallbackChrome.tsx`、`BotWorkerQuotaFallbackProviderList.tsx`、`bot-worker-quota-fallback-options.ts`。

**作为 Needs-You 输入形态接入并回传 Bot。** 卡片由 `BotNeedsYouSection` 渲染，计入 Needs-You 区域；确认后调用新增的 `bots.items.owner.quotaFallback` RPC，将事项切回进行中、写入带结构化配置 JSON 与 `worker-start --retry-of` 参数的确认评论，并唤醒事项所属 Bot 聊天继续派发。落在 `src/renderer/src/components/bots/use-bot-worker-quota-fallbacks.ts`、`BotNeedsYouSection.tsx`、`BotActivityPanel.tsx`、`src/main/runtime/rpc/methods/bots-items-owner-quota-fallback.ts`。

## 3. 没做完什么

**没有在真实桌面窗口里点按截图验收。** 本次通过组件级 happy-dom 测试验证交互与参数回传，没有启动 Electron 窗口或重新打包 `/Applications/Tavro.app`；按任务红线未改动安装包与左侧边栏。需要时可在隔离工作区按组件夹具与 CDP 流程补视觉截图。

**确认后的续派由 Bot 读取结构化确认执行。** 当前回传路径是事项确认评论唤醒 Bot 聊天，并附带准确的新配置与重试命令；没有新增绕过 Bot 直接创建新 Dispatch 的编排接口。

## 4. 证据

### 测试

新增 11 个针对性测试：共享额度判定与汇总 6 个，卡片选择与回调 5 个。复跑 Bot 列表与分组相关测试时 4 个文件共 17 项通过，复跑聊天面板测试时 3 个文件共 13 项通过。

```sh
./node_modules/.bin/vitest run src/shared/bots/bot-worker-quota-fallback.test.ts src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx src/renderer/src/components/bots/items/BotItemsSection.test.tsx src/renderer/src/components/bots/BotGroupItemsPanel.test.tsx --config config/vitest.config.ts --maxWorkers=2
./node_modules/.bin/vitest run src/shared/bots/bot-worker-quota-fallback.test.ts src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx src/renderer/src/components/bots/BotChatsPanel.test.tsx --config config/vitest.config.ts --maxWorkers=2
```

### 类型、格式与 lint 门禁

```sh
npm run tc:web
./node_modules/.bin/tsc -p config/tsconfig.node.json --pretty false
node config/scripts/plugin-authoring/rpc-catalog/generate-rpc-params-catalog.mjs --check
./node_modules/.bin/oxfmt --check <changed files>
./node_modules/.bin/oxlint <changed files> --deny-warnings
```

以上命令均退出码 0，`oxlint` 0 warning / 0 error，RPC 参数目录已同步生成。

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/feat-bot-worker-quota-fallback-picker` 下执行上述测试与门禁命令。额度判定用例位于 `src/shared/bots/bot-worker-quota-fallback.test.ts`，选择与回传用例位于 `src/renderer/src/components/bots/BotWorkerQuotaFallbackCard.test.tsx`。

## 6. 参考

- 交互草图：`/Users/dragonfly/Library/Application Support/Tavro/chat-scratch/9d8d22022419219c7d49f517401b9cef/worker-quota-fallback-picker-v1.html`
- 呈现规范：`docs/reporting.md`
- 样式规范：`docs/STYLEGUIDE.md`
