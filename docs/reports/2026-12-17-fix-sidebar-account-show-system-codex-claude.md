# 修复侧边栏账号按需显示误隐藏系统默认 Codex / Claude 账号报告

日期：2026-12-17
范围：`BUG-055`，侧边栏底部账号卡片与切换账号浮层的提供商存在性判定
结论：已修复并通过侧边栏账号相关测试、Web 类型检查、格式与 lint；已本地提交到独立分支，未推送、未打包、未修改 `/Applications/Tavro.app`。

## 1. 一句话结论

现在只登录系统默认 Codex 或 Claude 账号、没有额外添加托管账号时，侧边栏底部账号卡片和切换浮层中的对应分组会正常显示，不会再被“按需显示”规则误隐藏。真正没有任何已添加或已登录账号时，卡片与空分组仍然保持隐藏。

## 2. 做完了什么

**系统默认已登录账号计入账号存在性。** Codex 与 Claude 的存在性判定现在会同时检查托管账号列表和系统默认登录快照。即使 `codexManagedAccounts` 或 `claudeManagedAccounts` 为空，只要渲染层用量快照显示系统默认账号已登录，就会保留对应提供商，浮层会生成该提供商分组和 `codex-system-default` 或 `claude-system-default` 账号卡片。改动位于 `src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts`。

**未登录与占位快照不会误触发显示。** 判定复用 `isProviderConfigured`，并排除未登录的 `unavailable` 快照、`missing-credentials` 错误、远端 `ownerNotSetUp` 占位、`unverifiableOwner` 占位以及 `idle` 空快照。没有任何提供商满足条件时，切换器仍返回空内容，工具栏账号行随之退出布局。

**切换浮层与工具栏沿用已有数据流。** `use-sidebar-account-switcher.ts` 本来就把完整的 `controller?.ownerUsage.rateLimits` 传入过滤；扩展判定所需字段后，`SidebarAccountSwitcher.tsx`、`SidebarAccountSwitchView.tsx`、`SidebarToolbar.tsx` 和账号映射逻辑无需改动结构。本次没有新增或修改 Zustand / `useSyncExternalStore` selector，不存在新增 React #185 风险。

**夹具与防回归文档同步更新。** `SidebarToolbar.fixture.tsx` 中原先代表“零账号”和“无 Claude 账号”的夹具改为真实未登录快照形状，避免继续固化旧误判；`docs/bug-checklist.md` 新增 `BUG-055`，记录现象、根因、修复、测试与重构注意事项。

## 3. 没做完什么

**没有在真实 Electron 或已安装应用里验收。** 任务要求不推送、不打包、不修改 `/Applications/Tavro.app`，所以本次只通过 Vitest 真实渲染 `SidebarAccountSwitcher` 的 happy-dom 用例验证组件行为。这些用例证明过滤与渲染逻辑正确，但不能替代本机账号在完整应用中的实机确认；如需实机确认，需要后续获准的打包与安装流程。

**没有重新生成上一轮「按需显示」的无头 Chromium 截图。** 旧的组件夹具脚本依赖真实浏览器并会覆盖 `docs/reports/assets/2026-12-17-sidebar-account-card-conditional-display/` 下的已有截图，本次任务未要求截图验收，因此只更新了夹具数据并保留原报告资产。需要重新出图时可在有浏览器的环境执行原脚本。

**零托管账号时 Claude 系统默认卡片仍显示回退名称。** 主进程的 Claude 账号列表只在存在托管账号时解析 `systemDefaultEmail`，所以只登录系统默认 Claude 且未添加托管账号时，卡片照常出现但标签回退为「System Default」；本次聚焦隐藏误判，没有改动主进程账号列表的标签解析。如果希望此时直接显示邮箱，需要另行调整账号列表与标签来源。

## 4. 证据

### 测试

侧边栏目录、账号同步与配额分组共 30 个测试文件、153 项测试全部通过，耗时 23.50 秒。新增与扩展的覆盖包括：零托管账号加已登录系统默认 Codex 或 Claude 显示对应分组与账号卡片；未登录 Codex 隐藏分组；全部提供商无托管账号且无已登录系统默认账号时整个卡片隐藏；`missing-credentials`、远端占位、不可验证占位和 `idle` 快照不误判为已登录。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar \
  src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts \
  src/renderer/src/components/status-bar/usage/session-quota-accounts.test.ts \
  --maxWorkers=2
```

Web 类型检查退出 0。

```sh
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
```

改动源文件格式检查与 lint 退出 0。

```sh
npx oxfmt --check \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx
npx oxlint --deny-warnings \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx
```

### 字段核查记录

渲染层可见的已登录与未登录差异来自主进程用量与账号实现，而不是账号列表是否存在。Codex 在 `~/.codex/auth.json` 存在且读取成功时返回 `status: 'ok'` 或错误快照；缺少登录文件时由 `probeCodexAuthPresence` 判定为缺失，返回 `status: 'unavailable'` 与 `Codex not signed in`。Claude 已登录时有可用的 OAuth 凭据和用量快照；未登录时返回 `status: 'unavailable'` 与 `missing-credentials`，或返回需要重新登录的 `missing-credentials` 错误。`ccSwitch.accounts` 始终包含名称可能回退为 `ChatGPT` / `Claude` 的 `account:system`，Claude 零托管账号时 `systemDefaultEmail` 也不会填充，因此修复选择用量快照字段作为系统默认登录信号。

### 截图

本次没有新增截图；逻辑与组件显示由上述 Vitest 用例覆盖。

## 5. 需要你决定的问题

**是否要让零托管账号时的 Claude 系统默认卡片直接显示邮箱。** 目前卡片会出现，但标签回退为「System Default」。显示邮箱需要让主进程在零托管账号时也解析 Claude 系统默认登录身份，涉及账号列表接口输出变化；保持现状则不影响账号显示与切换。倾向于先保持现状，避免扩大本次修复范围。

## 6. 怎么自己复核

在仓库根目录确认已安装依赖后执行以下命令，可重跑测试、类型检查、格式与 lint。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar \
  src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts \
  src/renderer/src/components/status-bar/usage/session-quota-accounts.test.ts \
  --maxWorkers=2
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx
npx oxlint --deny-warnings \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.fixture.tsx
```

## 7. 参考

- 缺陷清单：`docs/bug-checklist.md` 中的 `BUG-055`
- 账号存在性判定：`src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts`
- 侧边栏账号 Hook：`src/renderer/src/components/sidebar/chrome/use-sidebar-account-switcher.ts`
- 用量可见性判定：`src/renderer/src/components/status-bar/composition/status-bar-provider-visibility.ts`
- 上一轮按需显示报告：`docs/reports/2026-12-17-sidebar-account-card-conditional-display.md`
- 呈现规范：`docs/reporting.md`

---

改动已本地提交在独立分支 `cDragonFly69/fix-sidebar-account-show-system-codex-claude`，基于 `cDragonFly69/rust-all-fixes-and-perf-integration`；未执行 `git push`、打包或修改 `/Applications/Tavro.app`。
