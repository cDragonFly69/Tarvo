# Bot 工作者空闲时被派发状态锁死无法切换 API 供应商修复

## 1. 一句话结论

已修复 Bot 工作者在当前回合已经结束或因订阅额度不足失败后，仍被提示「当前工作和排队消息结束或停止后，可更换 API 供应商」并导致模型置灰无法切换的问题，相关检查、类型校验和回归测试均已通过；当前改动尚未提交和重新打包桌面应用。

## 2. 做完了什么

当 Bot 派发给工作者的任务尚未结单，而工作者自身当前处于空闲（例如遇到订阅额度耗尽报错后停下）时，用户现在可以直接在模型面板中切换到 `agentroute` 等 API 供应商并选择对应模型，不再陷入“账号没额度跑不完任务、任务没结单又换不了供应商”的死锁。

问题根因位于 `src/main/native-chat/agent-session-wire/options/structured-agent-session-launch-change.ts`。原先 `canChange` 和 `change` 复用了空闲回收所用的 `retainedWork`，其中 `hasOpenDispatch` 会在 `orchestration.db` 的 `dispatch_contexts` 仍处于 `pending` 或 `dispatched` 时返回 `true`，导致即便当前没有活跃回合、没有排队消息、也没有待授权提示，仍被误判为“有正在进行的工作”而禁止更换 API 供应商。

本次在 `createStructuredAgentSessionLaunchChanges` 中引入 `launchChangeWork`，仅在检查与执行供应商切换时忽略 `hasOpenDispatch`（派发任务状态本身持久化在数据库中，跨子进程重启不会丢失），同时完整保留活跃回合、排队消息、未决提交、进程内子代理和待确认提示的防打断保护。空闲回收、工作区休眠与删除保护仍继续使用原始 `hasOpenDispatch`。

## 3. 没做完什么

尚未提交推送本次改动，也尚未重新打包安装 `/Applications/Tavro.app`。需要你确认后可立即提交推送并重新打包安装。

## 4. 证据

以下验证均在本次修改后执行并通过。

- 代码格式与静态检查：`./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint` 覆盖本次修改的 2 个文件，结果 0 warnings、0 errors。
- Node 主进程类型检查：`NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm run tc:node`，通过。
- 回归测试：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/cc-switch/cc-switch-session-change.test.ts --maxWorkers=2`，共 15 项测试全部通过，包含新增用例 `an idle worker with an open bot dispatch can switch API providers between turns`。

上述测试验证了携带未结单 Bot 派发任务的空闲工作者能够通过 `canChange` 校验并成功切换路由且安全关闭旧空闲子进程，同时不破坏运行中回合和排队消息的锁定规则；尚未在重新打包后的桌面端中做实机复测。

## 5. 用户怎么自己复核

在仓库根目录执行以下命令复核本次代码改动和回归测试：

```bash
git diff src/main/native-chat/agent-session-wire/options/structured-agent-session-launch-change.ts src/main/cc-switch/cc-switch-session-change.test.ts
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/cc-switch/cc-switch-session-change.test.ts --maxWorkers=2
```

重新打包安装并启动 Tavro 后，打开一个仍有未完成派发任务但当前已停止（例如报额度不足）的 Bot 工作者会话，在模型选择器中切换到 `agentroute`，确认顶部不再提示“当前工作和排队消息结束或停止后，可更换 API 供应商”，且 `gemini-4-neon` 可直接点选生效。

## 6. 参考

- 修复代码：`src/main/native-chat/agent-session-wire/options/structured-agent-session-launch-change.ts`
- 回归测试：`src/main/cc-switch/cc-switch-session-change.test.ts`
- 派发状态来源：`src/main/runtime/orchestration/terminal-authority/structured-sessions/structured-worker-custody.ts` 中的 `structuredWorkerOwesWork`
