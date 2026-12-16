# 修复 1% 账号额度保护失效与兜底中止过慢

日期：2026-12-16
范围：Codex 官方订阅账号 1% 额度保护（主进程额度预留状态机、结构化会话暂停与关闭链路、共享阈值 helper）
结论：根因已修复并通过定向单测与类型检查；未在真实联网账号上故意耗尽额度验证，也未打包或推送。

## 1. 一句话结论

1% 额度保护现在会在命中时立即优先打断当前回合，并在未确认暂停时使用短宽限快速结束进程，同时活动回合会持续刷新额度快照，避免长时间任务把最后 1% 消耗到 0%。本次修复只改了本地工作树并完成定向验证，尚未在真实账号上做耗尽实测，也未构建安装包。

## 2. 做完了什么

**额度命中后优先打断当前回合。** 停止目标时不再先串行执行目标查询与修改，而是立即发送 `turn/interrupt` 并与目标协调并行推进，额度保护使用 600ms 的短优雅预算；一次瞬时的目标探测失败也不会再永久把暂停结果标成未确认。改动落在 `src/main/codex/structured/turns/codex-structured-goal-stop.ts`、`src/main/codex/structured/prompts/codex-structured-prompt-ownership.ts` 与 `src/main/codex/structured/turns/codex-structured-turn-cancellation.ts`。

**未确认暂停时快速兜底关闭。** 当优雅暂停未能在短时间内确认，额度保护以 `brief` 优雅预算关闭连接，复用已有的 SIGTERM/SIGUSR2 快速回收路径，避免旧行为中约 4 秒的完整退出宽限继续放行请求。改动落在 `src/main/codex/structured/session-lifecycle/codex-quota-protection.ts`、`src/main/codex/structured/session-lifecycle/codex-structured-session-close.ts` 与 `src/main/codex/app-server/codex-app-server-connection.ts`。

**运行中持续刷新额度并统一阈值判断。** 活动回合新增额度观察器，在工具调用开始/结束边界和 3 秒定时器上刷新最新额度快照，即使没收到 `account/rateLimits/updated` 通知也会在阈值命中后暂停；发送前快照有效期从 180 秒收紧到 15 秒。5 小时与每周窗口的剩余 1% 边界统一由共享 `quotaReserveReached()` 判断，修正浮点误差，并让渲染层提示复用同一阈值。改动落在 `src/main/codex/structured/session-lifecycle/codex-quota-turn-watcher.ts`、`src/main/codex/structured/catalog/codex-quota-reserve.ts` 与 `src/shared/agent-usage/rate-limits/quota-reserve-threshold.ts`。

## 3. 没做完什么

**未做真实账号耗尽与安装包验收。** 没有故意把真实账号额度消耗到 1% 或 0%，也没有构建或覆盖 `/Applications/Tavro.app`。本次只按任务要求进行源码修复、本地提交和单元测试，真实联网行为需要后续用隔离账号或测试环境复核。

**Antigravity 与 Claude 没有新增 1% 预留拦截。** 排查确认当前仓库的 1% 额度预留只实现在 Codex 官方订阅链路上，Antigravity 与 Claude 只有供应商额度耗尽后的暂停/继续与账号持有逻辑；本次未替它们新增预留功能，避免改变既有产品范围。如果需要对这两个供应商也启用 1% 预留，需要另行定义账号归属与发送前守卫需求。

## 4. 证据

### 实机日志定位

本地 trace 与 Codex rollout 显示，2026-12-16 09:35:05（本地时间）5 小时窗口上报已用 99%（剩余 1%）后，保护状态在约 50ms 内写入 `usageReserveReached`；但暂停流程约 1.5 秒后才在 09:35:06.882 记录 `Codex did not confirm quota-protection pause.`，进程直到 09:35:10.978 才结束。源码检查表明原因是 `stopCodexGoal` 把目标查询/修改串行放在回合打断之前并共用 1,500ms 宽限，未确认后强杀又走完整优雅关闭宽限。日志未复制进仓库，避免包含用户会话内容。

### 测试

新增与相关测试 2 个文件共 18 项全部通过，覆盖剩余恰为 1%、低于/高于 1%、5 小时与每周窗口、发送前拦截、运行中无通知刷新暂停、目标探测阻塞时立即打断，以及未确认暂停后的 `brief` 强制关闭。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/codex/structured/catalog/codex-quota-reserve.test.ts \
  src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts --maxWorkers=2
```

扩大回归运行了 Codex structured、shared agent-usage、native-chat usage 与 rate-limits 目录共 38 个测试文件：37 个通过（203 项通过、4 项跳过），唯一失败为既有的 `cursor-auth.test.ts`，原因是本机缺少 win32 `tavro-rust.exe`（与本轮改动无关）。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
npx tsc -p config/tsconfig.node.json --noEmit
./node_modules/.bin/oxfmt --check <changed files>
./node_modules/.bin/oxlint --deny-warnings <changed files>
```

Node 类型检查、Web 类型检查、改动文件格式与 lint 均退出 0。

## 5. 怎么自己复核

在仓库根目录（Node 24 环境建议使用既有工具链）执行：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/codex/structured/catalog/codex-quota-reserve.test.ts \
  src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts --maxWorkers=2
```

## 6. 参考

- 需求记录：[`docs/requirements.md`](../requirements.md#r97-codex-quota-reserve-20261204)
- Bug 清单：[`docs/bug-checklist.md`](../bug-checklist.md) `BUG-040`
- 主要源码：`src/main/codex/structured/session-lifecycle/codex-quota-protection.ts`、`src/main/codex/structured/session-lifecycle/codex-quota-turn-watcher.ts`、`src/main/codex/structured/turns/codex-structured-goal-stop.ts`、`src/shared/agent-usage/rate-limits/quota-reserve-threshold.ts`
