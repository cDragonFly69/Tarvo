# SSE 流式窗口抖动与 Bot 设置模型配置同步修复报告

日期：2026-12-16
范围：原生聊天流式滚动稳定性、Bot 设置模型配置弹窗与主聊天模型同步
结论：两类问题均已在隔离分支修复，并通过定向单元测试与无头几何、交互验证。

## 1. 一句话结论

流式输出时聊天窗口不再上下抖动，向上回看历史也不会被拉回底部。Bot 设置里的模型配置现在点击提供商、账号或模型会立即更新并保存，显式选择的模型会同步到该 Bot 当前的 Home Chat；弹窗在常规窗口与窄窗口下都不超出视口，提供商名称可以完整阅读。

## 2. 做完了什么

**流式输出保持跟底且不抖动。** 流式追加时由最终布局的 ResizeObserver 统一把视图钉在底部，虚拟列表基于估算高度产生的中间滚动修正不再与它竞争，因此逐字输出期间滚动位置只向前推进、不会反向回弹。用户主动向上离开底部后，内容收拢触发浏览器被动夹紧到尾部也不会被误判为回到底部，后续新输出不会把正在看历史的视图拉回去。改动落在 `src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-transcript-window.ts`、`src/renderer/src/components/native-chat/viewport/scroll/native-chat-autoscroll.ts` 与 `src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-transcript-scroll.ts`。

**Bot 设置里的模型选择立即生效并双向同步。** 以前在「API 提供商与模型」浮层点来源不触发保存，或者在已有 API 路由时模型选择被旧 launch 覆盖；现在选中任意提供商、账号、模型与思考等级都会立即更新顶部摘要并持久化。Bot 设置保存后会同步该 Bot 的 Home Chat 路由，主聊天底部选择器改模型也会回写 Bot 的默认模型；原生未路由模式（客户端当前配置或 Antigravity 原生订阅账号）下在 Home Chat 改模型或思考等级，同样会回写 Bot 默认 launch。原生模型重置为默认思考等级时主进程校验允许并清除旧配置，回写路径把 `default` 归一为未设置。相关逻辑在 `src/shared/bots/bot-launch.ts`、`src/renderer/src/components/bots/bot-home-model-sync.ts`、`src/renderer/src/components/bots/BotApiModelPicker.tsx`、`src/renderer/src/components/bots/BotAgentLaunchPicker.tsx`、`src/renderer/src/components/settings/bots/BotGeneralSettings.tsx`、`src/renderer/src/components/native-chat/session/options/controls/native-chat-option-bot-launch-sync.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPickers.tsx`、`src/main/cc-switch/cc-switch-session-policy.ts` 与 `src/main/cc-switch/cc-switch-ipc.ts`。

**模型弹窗适配窄栏与窄窗口。** 浮层改为按可用宽高约束并向右对齐，底部与左右边界保留 12 像素间距；中间来源列从三分之一扩大到 40%，紧凑模式下来源名称换行完整显示，不再被状态和模型数量徽标挤成零宽。窄视口下三列改为上下布局，来源列按内容高度展开，名称与状态在单行内保持可读。改动在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx` 与 `src/renderer/src/components/bots/BotApiModelPicker.tsx`。

## 3. 没做完什么

没有在真实 Electron 桌面进程里用主人自己的真实账号重放点击流程。本轮任务明确禁止打包与修改 `/Applications/Tavro.app`，因此验证使用组件夹具加无头 Chromium，真实 RPC 与桌面窗口行为仍需要主人在可用的本地开发构建中复核。

## 4. 证据

### 测试

定向 Vitest 共运行 9 个文件 48 项测试全部通过，覆盖 `botLaunchForModel`/`botHomeModelSelection` 映射、ccSwitch 会话路由的默认 effort 重置、Bot 默认模型与 Home Chat 的双向同步（含原生 route 为空时改模型与改思考等级回写、以及默认 effort 边界归一），以及原生聊天滚动稳定性；此前新增的滚动用例包含 120 次高频流式追加下滚动位置严格单调、零反向写入、零 `scrollTo` 循环。另运行会话选项与滚动目录测试及相关 Bot、cc-switch 测试全部通过。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/bots/bot-launch-route.test.ts \
  src/main/cc-switch/cc-switch-session-policy.test.ts \
  src/renderer/src/components/bots/bot-home-model-sync.test.ts \
  src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-bottom-scroll-stability.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts \
  src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts --maxWorkers=2
```

Web 类型检查、Node 类型检查（含直接执行 `config/tsconfig.node.json` 编译）、21 个变更 TypeScript 文件的 `oxlint --deny-warnings` 与 23 个变更代码文件的 `oxfmt --check` 均通过。

### 无头几何与交互验证

脚本 `docs/reports/assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/verify.mjs` 在无头 Chromium 中运行，原始输出保存在同目录 `verify-results.json` 与 `verify-output.txt`。

流式部分使用 8,192 条合成历史与真实聊天组件，连续触发 96 次流式更新并采样 112 帧，滚动位置无反向变化，距底最大间隙为 1 像素，视口顶部坐标保持不变。向上滚动 450 像素后继续流式输出，滚动位置变化为 0；工具区块从 540 像素收拢到 28 像素再恢复输出，滚动位置变化仍为 0。

Bot 模型弹窗部分在浅色、深色与窄视口下验证通过。常规 1100×840 视口下弹窗尺寸为 672×464，四边溢出为 0；来源列宽 268 像素，模型列宽 325 像素，名称宽约 111 像素且完整位于列内。长名称提供商在 268 像素列内换成三行，高度 52.5 像素，未被裁切。窄 520×420 视口下弹窗尺寸 496×318，四边距边界 12 像素，无横向溢出，三列纵向布局下来源列宽 494 像素且无需滚动。点击来源后状态立即更新为对应提供商与首个模型，点击另一个模型后顶部摘要更新为所选模型并关闭弹窗。

### 截图

以下截图由组件夹具离屏渲染，使用合成数据，证明修复后的弹窗布局与名称可读性，不证明真实账号额度数据。

![浅色主题下的 Bot 模型配置弹窗](assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/bot-picker-light.png)

![深色主题下的 Bot 模型配置弹窗](assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/bot-picker-dark.png)

![窄窗口深色主题下的纵向布局](assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/bot-picker-narrow-dark.png)

## 5. 需要你决定的问题

**Bot 显式更改模型是否同步到当前 Home Chat。** 当前实现是保存默认模型后，如果该 Bot 已经有 Home Chat 会话，就把新模型同步到主聊天的下一条消息，设置页文案也说明了这一点。如果你希望 Bot 设置只作为新对话和自动化的默认值、不改动当前 Home Chat，可以去掉保存后的主聊天同步，只保留主聊天回写 Bot 默认模型的单向同步。

## 6. 怎么自己复核

以下命令在仓库根目录、Node 24 与 pnpm 12.18.0 环境执行；本机 `pnpm` 报 ENOEXEC 时使用仓库自带的 `run-vitest.mjs` 入口。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/bots/bot-launch-route.test.ts \
  src/main/cc-switch/cc-switch-session-policy.test.ts \
  src/renderer/src/components/bots/bot-home-model-sync.test.ts \
  src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-bottom-scroll-stability.test.tsx --maxWorkers=2
npm run tc:web
npx tsc -p config/tsconfig.node.json --noEmit
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node docs/reports/assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/verify.mjs
```

## 7. 参考

- Bug 登记：`docs/bug-checklist.md` 的 BUG-040 与 BUG-041
- 源码位置：`src/shared/bots/bot-launch.ts`、`src/renderer/src/components/bots/bot-home-model-sync.ts`、`src/renderer/src/components/native-chat/viewport/scroll/native-chat-autoscroll.ts`
- 验证脚本与原始数据：`docs/reports/assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/verify.mjs`、`verify-results.json`
- 呈现规范：`docs/reporting.md`

本次改动仅在隔离分支 `cDragonFly69/fix-sse-jitter-and-bot-settings-model` 本地提交，未推送、未打包，也未修改 `/Applications/Tavro.app`。
