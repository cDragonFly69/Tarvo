# 侧边栏会话图标改为 T3 Code 风格纯透明无底色报告

日期：2026-12-18
范围：在独立分支 `cDragonFly69/feat-sidebar-agent-icon-t3code-transparent`（基于 `cDragonFly69/rust-all-fixes-and-perf-integration` 提交 `26eac1928`）将侧边栏会话列表与紧凑摘要中的 Agent 品牌图标改为 T3 Code 源码风格的纯透明显示，并补齐夹具、单元测试、明暗双主题对比截图和门禁记录
结论：改造已完成并本地提交，图标在明暗主题与默认、悬停、选中表面上都清晰透明，未推送、未打包、未修改已安装应用

## 1. 一句话结论

侧边栏会话列表里的 Agent 品牌图标已经去掉外层的白色或深色卡片底、边框和阴影，改为直接画在侧栏背景上的透明图标。Codex、Claude 和 Antigravity 在浅色、深色以及默认、悬停、选中高亮行上都能清晰辨认，原有状态胶囊、未读标记、草稿图标和时间显示保持不变。代码、测试、截图和本报告已提交在本地分支，没有推送远端，也没有重新打包或改动本机已安装的应用。

## 2. 做完了什么

**会话行品牌图标改为纯透明槽位。** 侧边栏每个会话行左侧的模型图标现在直接显示品牌色和品牌形状，外层不再有白色或深色卡片方框、描边和阴影；槽位改为 18px，品牌图标改为 14px，与 T3 Code 列表行的图标比例一致。原有的 `data-compact-agent-avatar`、`data-avatar-state` 和 `title` 语义属性全部保留，右侧状态胶囊、未读圆点、草稿铅笔和时间显示不受影响。这项改动在 `src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx`。

**紧凑摘要里的同类图标底色一并清理。** 折叠会话摘要中的重叠品牌图标原来放在带边框和底色的圆形小徽章里，外层状态分组也有一层淡色方框底。现在这两处都改为透明，图标直接显示在摘要按钮自身的表面上；Bot 头像 `BotAvatar` 的圆角徽章样式、工作区文件夹图标和按钮本身的控件样式没有改动。改动在 `src/renderer/src/components/IconStack.tsx` 与 `src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx`。

**夹具和单元测试补齐。** `src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.fixture.tsx` 增加了 Antigravity 会话行，新增覆盖 Codex、Claude、Antigravity 与未知类型在默认、悬停、选中和 `bg-accent` 四种表面上的 `brandMatrix` 夹具，以及使用真实 `WorktreeCardAgents` 的 `compactSummary` 夹具。新增 `src/renderer/src/components/IconStack.test.tsx` 与 `src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx`，断言头像槽位为 18px、图标为 14px、语义属性保留，并且外层不存在 `bg-card`、`border`、`shadow`、`rounded-md` 等底色框样式。

**状态订阅风险为零。** 本轮改动的源代码文件没有新增或修改 `useAppStore`、`useSyncExternalStore`、`useShallow` 或 `zustand` selector；唯一出现的 `useAppStore.setState` 位于测试夹具的 `setup` 中，不存在 React #185 风险。

## 3. 没做完什么

**没有打包并更新本机应用。** 按任务要求，本轮只做源码改动、测试和本地提交，没有执行桌面打包，也没有修改 `/Applications/Tavro.app`。合并并发布新版本时仍需按原有流程打包安装。

**没有推送远端。** 按任务要求，代码和报告只提交到本地独立分支 `cDragonFly69/feat-sidebar-agent-icon-t3code-transparent`，远端没有改动。

**没有在打包后的 Electron 窗口里逐一肉眼验收。** 本轮验证使用无头 Chromium 组件夹具、单元测试和 Web 类型检查，没有启动打包后的 Electron 应用逐项点击。这些验证能确认组件结构和夹具渲染，但打包应用里的实际像素仍受窗口主题和缩放影响；需要在合并打包后打开应用看一眼。

## 4. 证据

### 测试与门禁

定向 Vitest 共 3 个测试文件、7 项测试全部通过，覆盖新增的头像透明槽位测试、图标栈透明测试，以及既有的 compact agents 展开与折叠回归测试。Web TypeScript 类型检查退出码为 0；6 个改动文件通过 `npx oxfmt --check`；6 个改动文件通过 `npx oxlint --deny-warnings`（0 错误 0 警告）。选择器与样式审计确认改动源码没有 Zustand selector 命中，头像与图标栈源码没有 `bg-card`、`border`、`shadow`、`rounded-md` 命中。完整输出见 [定向测试](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/tests-targeted.txt)、[Web 类型检查](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/typecheck.txt)、[格式与 lint](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/format-lint.txt) 与 [选择器与样式审计](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/selector-and-class-audit.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-sidebar-agent-icon-t3code-transparent
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx \
  --maxWorkers=2
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check \
  src/renderer/src/components/IconStack.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.fixture.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx
npx oxlint --deny-warnings \
  src/renderer/src/components/IconStack.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.fixture.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx
```

### 截图

截图由无头 Chromium 组件夹具在 2 倍缩放下分别以 light 和 dark 主题生成，改造前截图使用旧组件样式，改造后截图使用最终提交 `efc92e12c` 的组件样式。它们证明透明图标的实际显示效果、明暗主题对比度以及不同表面上的可读性，不证明打包后 Electron 窗口的最终像素；夹具里的 hover 和选中表面使用与主样式相同的 `bg-worktree-sidebar-accent` 底色类来稳定复现。生成命令见第 6 节。

#### 品牌矩阵（默认、悬停、选中、bg-accent）

![品牌矩阵改造前浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/brand-matrix.before.light.png)
![品牌矩阵改造后浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/brand-matrix.after.light.png)
![品牌矩阵改造前深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/brand-matrix.before.dark.png)
![品牌矩阵改造后深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/brand-matrix.after.dark.png)

#### 全部会话状态列表

![全部会话状态改造前浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/all-states.before.light.png)
![全部会话状态改造后浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/all-states.after.light.png)
![全部会话状态改造前深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/all-states.before.dark.png)
![全部会话状态改造后深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/all-states.after.dark.png)

#### ProjectSessions 三种品牌真实卡片

![ProjectSessions 改造前浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/project-sessions.before.light.png)
![ProjectSessions 改造后浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/project-sessions.after.light.png)
![ProjectSessions 改造前深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/project-sessions.before.dark.png)
![ProjectSessions 改造后深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/project-sessions.after.dark.png)

#### 紧凑摘要图标栈

![紧凑摘要改造前浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/compact-summary.before.light.png)
![紧凑摘要改造后浅色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/compact-summary.after.light.png)
![紧凑摘要改造前深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/compact-summary.before.dark.png)
![紧凑摘要改造后深色](assets/2026-12-18-sidebar-agent-icon-t3code-transparent/compact-summary.after.dark.png)

另有多会话紧凑行对比图 `assets/2026-12-18-sidebar-agent-icon-t3code-transparent/multi-session-tree.before.light.png` 与 `multi-session-tree.after.dark.png` 等，保存在同一证据目录。

## 5. 需要你决定的问题

没有需要你决定的问题。待合并和打包后，你只需在重启的新应用中确认侧边栏图标的实际显示是否符合预期。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核本地提交、定向测试、类型检查、格式与 lint；若要看最新截图，再运行最后一条夹具命令并将输出与 `docs/reports/assets/2026-12-18-sidebar-agent-icon-t3code-transparent/` 中的改造后截图对照。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-sidebar-agent-icon-t3code-transparent
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline -3
git status --short
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx \
  --maxWorkers=2
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check \
  src/renderer/src/components/IconStack.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.fixture.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx
npx oxlint --deny-warnings \
  src/renderer/src/components/IconStack.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.fixture.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx
pnpm fixtures:shot 'sidebar/workspace-card/activity/CompactAgentBrandAvatar' 'sidebar/ProjectSessions' --theme both --scale 2
```

## 7. 参考

- 源码位置：`src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx`、`src/renderer/src/components/IconStack.tsx`、`src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.tsx`
- 夹具与测试：`src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.fixture.tsx`、`src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx`、`src/renderer/src/components/IconStack.test.tsx`
- 设计规范：`docs/STYLEGUIDE.md`
- 呈现规范：`docs/reporting.md`
- 开发约定：`AGENTS.md`
- 证据目录：`docs/reports/assets/2026-12-18-sidebar-agent-icon-t3code-transparent/`

---

代码提交为 `efc92e12c`，本报告与截图证据随后提交在同一本地分支 `cDragonFly69/feat-sidebar-agent-icon-t3code-transparent`，未推送、未打包、未修改 `/Applications/Tavro.app`。
