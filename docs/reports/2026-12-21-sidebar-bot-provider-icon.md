# 侧边栏 Bot 品牌图标

日期：2026-12-21
范围：左侧栏极简 Bots 列表行
结论：Bot 名称右侧已显示对应提供商/智能体透明品牌图标，待独立只读审查后合入。

## 1. 一句话结论

左侧边栏每个 Bot 名称后现在会显示该 Bot 当前驱动的透明品牌图标，未识别驱动时保持空白，不出现占位图。右侧「N 进行中」、旋转状态和未读圆点的布局保持不变。本分支尚未打包安装，按任务要求等待独立只读审查通过后再统一合入、四视图冒烟与打包。

## 2. 做完了什么

**名称后显示品牌图标。** Bot 名称与右侧状态之间增加了 14 像素的透明品牌图标，使用与侧边栏会话行相同的 `AgentTypeIcon` 图标链路和 13–14 像素透明样式，不带背景、边框或阴影。图标与名称间距为 `gap-1.5`，悬停标题显示驱动名称，例如 Codex、Claude、Antigravity、Cursor、DeepSeek Harness。新增组件位于 `src/renderer/src/components/bots/BotProviderBrandIcon.tsx`。

**防止挤压与破图。** 名称容器保留 `min-w-0 truncate`，图标使用 `shrink-0` 并紧贴名称右侧，长名称在图标前截断，右侧活动徽章不参与压缩。驱动直接读取 Bot 列表项已有的 `agent` 字段，没有新增选择器、网络请求或 IPC 调用。未配置或不在已知驱动列表中的值不渲染图标。

**侧边栏接入。** 极简 Bots 列表行在 `src/renderer/src/components/bots/SidebarBotsNavEntry.tsx` 中把名称与图标放入同一个 `min-w-0 flex-1` 容器，再接原有的 `BotActivityIndicator`。对应单元测试更新在 `src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx`。

## 3. 没做完什么

**打包、覆盖安装与真机截图。** 本任务明确禁止在当前分支打包或覆盖 `/Applications/Tavro.app`，因此未生成安装包和真机截图。需要独立只读审查通过后，再由统一合入流程执行四视图冒烟与打包。当前证据来自 Vitest 单元测试、工作台真实渲染冒烟和类型检查。

## 4. 证据

### 测试

侧边栏 Bot 行测试 7 项全部通过，覆盖 Codex、Claude、Antigravity、Cursor、DeepSeek Harness 的透明图标与 14 像素尺寸，未知/缺失驱动不渲染占位图，以及名称截断与右侧「3 进行中」徽章布局。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx --maxWorkers=2
```

输出：`Test Files 1 passed (1)`，`Tests 7 passed (7)`，退出码 0。

工作台真实渲染冒烟 4 项全部通过，确认未引入 ErrorBoundary 或 React #185。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

输出：`Test Files 1 passed (1)`，`Tests 4 passed (4)`，退出码 0。

### 静态检查

Web 类型检查通过，退出码 0。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
```

改动文件的 `oxlint --deny-warnings` 与 `oxfmt --check` 均通过，退出码 0。全仓运行时存在与本次改动无关的既有告警和格式问题（位于 `docs/`、`mobile/`、`src/main/startup/`、`src/cli/` 等），本次三个改动文件不在任何一条告警中。

```sh
./node_modules/.bin/oxlint --deny-warnings src/renderer/src/components/bots/BotProviderBrandIcon.tsx src/renderer/src/components/bots/SidebarBotsNavEntry.tsx src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx
./node_modules/.bin/oxfmt --check src/renderer/src/components/bots/BotProviderBrandIcon.tsx src/renderer/src/components/bots/SidebarBotsNavEntry.tsx src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx
```

## 6. 怎么自己复核

在已安装依赖的仓库工作区中执行以下命令。如果直接运行 `pnpm` 遇到 `ENOEXEC`，使用上面的 `node` 脚本与 `./node_modules/.bin/` 路径。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx --maxWorkers=2
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 透明品牌图标组件：`src/renderer/src/components/agent/icons/AgentIcon.tsx`
- 侧边栏会话透明图标样式：`src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.tsx`
- 本次改动：`src/renderer/src/components/bots/BotProviderBrandIcon.tsx`、`src/renderer/src/components/bots/SidebarBotsNavEntry.tsx`、`src/renderer/src/components/bots/SidebarBotsNavEntry.test.tsx`

---

改动提交在当前工作分支 `cDragonFly69/feat-sidebar-bot-provider-icon`，未 `git push`。
