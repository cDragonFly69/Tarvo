# P0 热修：第二批合入后「工作区工作台遇到错误」渲染崩溃 报告

日期：2026-12-16
范围：`cDragonFly69/rust-all-fixes-and-perf-integration` 分支第二批合入后的启动崩溃定位与修复
结论：根因已定位并修复，回归测试与门禁通过，等待复审后重新打包安装验证

## 1. 一句话结论

崩溃根因已经找到并完成代码修复，第二批合入的功能全部保留。当前修复已本地提交，但还没有重新打包，所以 `/Applications/Tavro.app` 仍是带崩溃的旧包，需要复审后重新安装才能生效。

## 2. 做完了什么

**定位真实崩溃原因。** 从本机 `~/Library/Application Support/Tavro/crash-reports.json` 取到最新报告：错误边界 `terminal.workbench`，错误为 React #185（Maximum update depth exceeded），错误栈包含 `forceStoreRerender` 和 `updateStoreInstance`，组件栈顶端为 `NativeChatStructuredSession`。这说明不是终端或工作台渲染失败，而是聊天页面挂载时 `useSyncExternalStore` 快照每次都变化，触发无限更新后被边界捕获成了「工作区工作台遇到错误」。证据摘录见 `docs/reports/assets/2026-12-16-p0-workbench-error-boundary-fix/crash-report.json`，用户截图见 `docs/reports/assets/2026-12-16-p0-workbench-error-boundary-fix/symptom.png`。

**修复不稳定的 selector 快照。** `useOwningBotForSubsession` 在 `useAppStoreWithHostStatuses` 的 selector 中，当当前聊天不属于普通 worktree（Bot Home 与文件夹工作区的 owner 是 `folder:<id>`，或者没有 owner）时返回新的 `[]`。每次 `getSnapshot` 都生成新数组，`Object.is` 比较永远判定变化，导致 React 触发 #185。第二批合入的 `760bde658` 把这个 hook 从条件挂载的子组件提升到 `useBotStageChrome`，由 `NativeChatStructuredSession` 无条件调用，因此 Bot Home 聊天启动即崩。修复方式是在 `src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.ts:30` 使用模块级稳定空数组 `NO_ANCESTOR_FOLDERS` 作为空 owner 回退，不改变任何第二批功能。

**补充回归测试并登记问题。** 新增 `src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx`，用真实 React 组件挂载覆盖文件夹工作区 owner 与空 owner 两种场景。修复前测试能稳定复现 `The result of getSnapshot should be cached to avoid an infinite loop` 与 `Maximum update depth exceeded`，修复后 2 项通过。问题已登记到 `docs/bug-checklist.md` 的 `BUG-043`。

## 3. 没做完什么

**没有重新打包，也没有覆盖 `/Applications/Tavro.app`。** 按本轮任务要求，先提交修复等待协调者安排复审，复审通过后再打包替换应用。因此当前安装包仍会复现旧崩溃，需要协调者完成复审和打包后才能重启验新包。

**没有在真实安装包内做重启复验。** 本轮只做了真实组件挂载测试、相关 Vitest、三端类型检查、格式检查和 lint，没有运行 Electron 窗口或打包产物。安装包验收需要在重新打包后进行。

## 4. 证据

### 真实异常与复现

崩溃报告记录的错误信息为 `Minified React error #185`，错误栈位于 `forceStoreRerender` / `updateStoreInstance`，`active_view` 为 `terminal`，`active_tab_type` 为 `agent-session`。报告还注明 React #185 的边界归属不可靠，不能按边界名判断问题位置。修复前运行新增回归测试的输出保存在 `docs/reports/assets/2026-12-16-p0-workbench-error-boundary-fix/repro-before-fix.txt`，其中包含 React 的 `The result of getSnapshot should be cached to avoid an infinite loop` 提示与完整的 `Maximum update depth exceeded` 栈，和安装包崩溃栈一致。

### 测试

修复后新增回归测试 2 项通过，相关 dispatches 测试 4 个文件 13 项通过，结果见 `docs/reports/assets/2026-12-16-p0-workbench-error-boundary-fix/regression-after-fix.txt` 与 `related-tests.txt`。

```sh
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false

node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx src/renderer/src/components/bots/dispatches/use-dispatch-route-identities.test.tsx
```

### 类型检查、格式与 lint

Web、Node、CLI 三端 TypeScript 类型检查均退出 0，两个改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0，完整输出见 `docs/reports/assets/2026-12-16-p0-workbench-error-boundary-fix/typecheck-lint.txt`。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
./node_modules/.bin/oxfmt --check src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.ts src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx
./node_modules/.bin/oxlint --deny-warnings src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.ts src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx
```

### 提交

修复与回归测试提交为 `7cc7dfd94`，位于 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。文档与报告随后的提交只包含 `docs/bug-checklist.md` 与本报告证据。

## 5. 怎么自己复核

在仓库根目录执行以下命令，可先确认新增测试通过，再确认修复文件中的稳定回退常量存在。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx
git show --stat 7cc7dfd94
```

要验证安装包层面的修复，需要等协调者重新打包并覆盖 `/Applications/Tavro.app` 后重启应用，再打开 Bot Home 聊天确认不再出现「工作区工作台遇到错误」。

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的「BUG-043」
- 修复源码：`src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.ts`
- 回归测试：`src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx`
- 第二批合入报告：`docs/reports/2026-12-16-wave2-9-branches-merge.md`
- 呈现规范：`docs/reporting.md`
