# 左下角账号菜单「检查更新」修复报告

日期：2026-12-15
范围：左下角账号菜单「检查更新」入口交互闭环与更新中心反馈
结论：已修复并在本地隔离分支提交；点击后会打开更新中心并强制检查，检查中、有更新与失败均有可见反馈。

## 1. 一句话结论

现在点击左下角账号菜单的「检查更新」会关闭菜单并打开更新中心弹窗，立即同时发起桌面应用与智能体 CLI 的更新检查；已有 `• 1` 等缓存更新时会直接看到更新列表，检查过程中显示转圈与「检查中」，失败时显示具体错误信息。所有改动只在当前隔离分支本地提交，未打包也未替换本机应用。

## 2. 做完了什么

**「检查更新」有了完整交互闭环。** 点击菜单项不再只是静默调用后台接口，而是复用现有更新中心弹窗展示桌面应用与 CLI 的更新详情，并保留原有 `• 1` / 版本角标和其他菜单项行为，落在 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`、`SidebarAccountMenuContent.tsx` 与 `SidebarAccountPopoverCard.tsx`。

**检查过程与失败都有可见反馈。** 打开更新中心时会强制检查一次应用更新和本地 CLI 更新，避免受 10 秒打开冷却影响；应用检查中、错误、更新中心打开期间的失败信息都会显示出来，落在 `src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.ts` 与 `AgentCliUpdateCenterBody.tsx`。

**防回归已登记并补充测试。** `docs/bug-checklist.md` 新增 BUG-025，记录现象、根因、修复与重构注意事项；新增测试覆盖无缓存更新、有 `• 1` 缓存更新、检查中、检查失败、应用错误状态、真实 store 强制检查失败传播以及关闭重开旧请求代次丢弃。

## 3. 没做完什么

**真实桌面应用界面点击验收没有执行。** 本任务约束要求不打包、不修改 `/Applications/Tavro.app`，且本分支未启动 Electron；验证范围是组件级 Vitest 测试、Web 类型检查、格式与 lint。需要打包后用真实账号菜单点击复核视觉效果。

## 4. 证据

### 测试

运行了五份相关测试，共 24 项全部通过，覆盖菜单渲染、`• 1` 角标、更新中心打开与检查调用、检查中状态、失败提示、应用错误展示、真实 store 失败传播、请求代次守卫以及头部徽标状态。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.test.tsx src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx --maxWorkers=2
```

类型检查与静态检查结果：Web 类型检查通过；改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 通过。

```sh
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
node_modules/.bin/oxfmt --check <改动文件>
node_modules/.bin/oxlint --deny-warnings <改动文件>
```

说明：本机 `pnpm` 因 `12.18.0` 包装器 `ENOEXEC` 无法直接运行 `npm run tc:web`，因此直接执行了同项目配置的 `tsc`；本分支未修改 `src/main`。

### 截图

未提供截图，原因见第 3 节。

## 5. 需要你决定的问题

无。

## 6. 怎么自己复核

先准备依赖并进入隔离工作树，然后运行测试与类型检查。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-check-update-no-response
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.test.tsx src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx --maxWorkers=2
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
```

## 7. 参考

- 需求：`docs/requirements.md` 的 R97 更新入口补充，以及本次「检查更新无响应」修复任务。
- 防回归清单：`docs/bug-checklist.md` BUG-025。
- 源码：`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`、`SidebarAccountMenuContent.tsx`、`src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.ts`、`AgentCliUpdateCenterBody.tsx`。

---

本地隔离分支 `cDragonFly69/fix-check-update-no-response` 提交了修复与审查加固提交（`b5f793723`、`6b4545b19`）及本报告，未 push、未打包。
