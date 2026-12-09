# 聊天小宠物遮挡排队消息操作与 Bot 任务 Antigravity 切换修复

## 1. 一句话结论

已修复聊天小宠物遮挡排队消息按钮，以及 Bot 发起的 Antigravity 任务无法切到新账号并使用 Hydrogen 等账号专属模型的问题。所有源码改动和本地验证均已通过，目前改动仅在工作区源码中，尚未重新打包安装桌面应用。

## 2. 做完了什么

### 聊天小宠物不再遮挡排队消息操作

当输入框上方出现排队消息列表或暂停队列提示条时，像素小宠物会自动让出空间并关闭交互响应，排队消息里的立即发送、编辑、删除、折叠和清空按钮都不再被遮挡或截获点击。排队消息清空后，小宠物会平滑恢复到输入框顶部，位置不会被重置。

相关改动放在 `src/renderer/src/components/native-chat/queue/NativeChatQueuedMessageList.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerMascot.tsx` 和 `src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.css`。队列容器在有排队项或暂停状态时输出 `data-has-items` 标记并提升叠放层级；小宠物通过 CSS `:has()` 规则即时隐藏并禁用点击，同时通过 `MutationObserver` 将舞台置为 `yieldMode: 'peek'` 以停止拖拽和游走。

### Bot 发起的任务可以切换 Antigravity 账号并使用 Hydrogen 模型

在 Bot 发起的任务会话中，以前只要任务还挂着未结束的 Bot 调度，切换 Antigravity 账号时旧的 `agy acp` 子进程就会被拦截而不重启，导致后续发送消息仍落回额度耗尽的旧账号，也切不到新账号才提供的 Gemini 4 Hydrogen 等模型。现在空闲的 Bot 工作会话在切换账号后会立即释放旧子进程但保留会话句柄，若切换发生在忙碌期间，下一条消息发给进程前也会先淘汰旧账号子进程再用新账号重启。

此外，在模型面板里切换 Antigravity 账号后，会话会主动重新拉取新账号的模型目录并刷新当前选项快照，同时选择模型或思考强度前会等待正在进行的账号切换落地，避免请求抢跑写进即将退出的旧进程。

相关改动放在 `src/main/native-chat/agent-session-wire/termination/structured-agent-session-idle-sweep.ts`、`src/main/native-chat/agent-session-wire/delivery/structured-agent-session-outgrown-retirement.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPickers.tsx` 和 `src/renderer/src/components/native-chat/session/options/structured/use-structured-agent-session-options.ts`。

## 3. 没做完什么

未重新打包和安装 `/Applications/Tavro.app`，也未在打包后的桌面应用中做真实账号的端到端切换实测。原因是当前工作区里同时存在其他会话的未提交改动，本次仅完成源码修复与自动化验证；如需在桌面端直接验证，确认打包范围后重新构建安装应用即可。

未修改 `src/renderer/src/components/native-chat/queue/NativeChatQueuedMessageList.test.tsx` 中原本已失败的 1 条旧用例（编辑和删除按钮静止态隐藏断言），因为该失败来自仓库更早提交 `91eac2424` 将按钮改为常驻可见，与本次修复无关；同文件其余 14 条用例均通过。

## 4. 证据

以下本地检查均在最终修改后执行并通过，覆盖格式、静态检查、前后端类型检查、后端状态机回归测试、前端选项控件测试和组件离线渲染截图。

- 代码格式：`./node_modules/.bin/oxfmt --check` 检查全部 10 个改动文件，通过。
- 静态检查：`./node_modules/.bin/oxlint` 检查全部 9 个 TS/TSX 改动文件，0 warnings、0 errors。
- 类型检查：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json`，主进程和前端工程全部通过。
- 后端账号切换与 Bot 调度回归测试：`src/main/cc-switch/cc-switch-session-change.test.ts` 与 `src/main/runtime/rpc/methods/accounts/antigravity-accounts.test.ts` 共 2 个文件 24 项测试全部通过，包含新增的 2 项开放 Bot 调度下强制账号切换释放子进程、发送前淘汰过期账号子进程用例。
- 前端模型选项控件单元测试：`src/renderer/src/components/native-chat/session/options/controls/` 下 8 个测试文件共 40 项测试全部通过。
- 组件离线渲染截图：`node config/scripts/component-fixtures/fixtures-shot.mjs native-chat/queue/NativeChatQueuedMessageList:onRealComposer` 生成的截图保存在 `docs/reports/assets/2026-12-09-mascot-queue-and-bot-antigravity-switch/queued-on-real-composer.png`。

![排队消息与输入框同屏时小宠物不再遮挡操作按钮](assets/2026-12-09-mascot-queue-and-bot-antigravity-switch/queued-on-real-composer.png)

单元测试证明了 Bot 调度状态机在账号切换和下次发送时的子进程淘汰不变量成立，以及模型选项控件逻辑无回归；离线组件截图证明排队消息出现时输入框上方区域无小宠物遮挡。两者均不替代真实桌面应用里调用本机 Keychain 与真实 `agy acp` 进程的端到端测试。

## 5. 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令可复核格式、静态检查、类型检查和回归测试（本机 `pnpm` 切换 12.18.0 存在 `ENOEXEC`，因此直接通过 `node` 与 `node_modules/.bin` 执行）。

```bash
./node_modules/.bin/oxlint \
  src/renderer/src/components/native-chat/queue/NativeChatQueuedMessageList.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerMascot.tsx \
  src/main/native-chat/agent-session-wire/termination/structured-agent-session-idle-sweep.ts \
  src/main/native-chat/agent-session-wire/delivery/structured-agent-session-outgrown-retirement.ts \
  src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPickers.tsx \
  src/renderer/src/components/native-chat/session/options/structured/use-structured-agent-session-options.ts \
  src/main/cc-switch/cc-switch-session-change.test.ts

node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.node.json \
  --project=config/tsconfig.tc.web.json

node config/scripts/test-runtime/execution-policy/run-vitest.mjs run \
  --config config/vitest.config.ts \
  src/main/cc-switch/cc-switch-session-change.test.ts \
  src/main/runtime/rpc/methods/accounts/antigravity-accounts.test.ts \
  src/renderer/src/components/native-chat/session/options/controls/ \
  --maxWorkers=2
```

重新打包并启动桌面应用后，可以做两项人工核验：在开启小宠物时连续排队发送两条消息，确认小宠物自动隐退、排队卡片上的编辑/删除/立即发送均可直接点击且清空队列后小宠物恢复；在 Bot 发起的 Antigravity 任务里切到有 Gemini 4 Hydrogen 的账号并选择该模型后发送「继续」，确认不再报旧账号额度已满且按新模型执行。

## 6. 参考

- 排队与小宠物修复：`src/renderer/src/components/native-chat/queue/NativeChatQueuedMessageList.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerMascot.tsx`、`src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.css`
- Bot 调度下账号切换与子进程淘汰：`src/main/native-chat/agent-session-wire/termination/structured-agent-session-idle-sweep.ts`、`src/main/native-chat/agent-session-wire/delivery/structured-agent-session-outgrown-retirement.ts`
- Antigravity 账号切换后模型目录刷新与竞态保护：`src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPickers.tsx`、`src/renderer/src/components/native-chat/session/options/structured/use-structured-agent-session-options.ts`
- 回归测试：`src/main/cc-switch/cc-switch-session-change.test.ts`
- 截图证据：`docs/reports/assets/2026-12-09-mascot-queue-and-bot-antigravity-switch/queued-on-real-composer.png`
