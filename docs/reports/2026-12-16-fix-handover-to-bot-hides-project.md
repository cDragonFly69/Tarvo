# 修复交给 Bot 后项目从「项目 → 全部」消失 报告

日期：2026-12-16
范围：侧边栏项目列表、Bot 交接后的可见性与会话平铺投影
结论：代码修复、回归测试与 Node/Web 类型检查均已完成，等待协调者复审后在安装包内复验

## 1. 一句话结论

交给 Bot 的工作区现在会继续留在原项目的「项目 → 全部」里，单工作区项目不会整个消失，项目下的会话也正常显示和展开；Bot 端仍然保留对该工作区的托管关系和轻量归属提示。修复已在本分支本地提交，没有 push，也没有打包或改动 `/Applications/Tavro.app`。

## 2. 做完了什么

**项目与会话不再因 Bot 归属被移出项目列表。** 交接会把工作区挂到 Bot 的 home folder 下，旧逻辑根据这个父子关系把工作区从 Projects 的可见性、文件夹范围和会话投影里删掉；唯一工作区被移走后，项目头也没有留下。现在共享侧边栏选择、桌面与移动端项目列表、平铺会话投影都只把 Bot 归属当作提示和 Bots 分区信息，不再作为 Projects 的删除条件，改动落在 `src/shared/sidebar-list/feed/sidebar-feed-rows.ts`、`src/renderer/src/components/sidebar/worktree-list/listing/project-sessions-projection.ts` 和 `src/renderer/src/components/sidebar/worktree-list/listing/use-visible-worktrees.ts` 等文件。

**保留轻量的 Bot 归属提示并统一 reveal。** 工作区卡片与平铺会话行现在始终显示 Bot 头像归属提示，`useWorktreeBot` 不再依赖隐藏选项，平铺会话行同时带 `data-bot-owned` 标记；侧边栏 reveal 归属改回 Projects，已删除 Bot 的遗留会话仍显示「Bot 历史」。对应的旧「隐藏 bot 工作区」选项行已移除，持久化字段保留用于旧配置兼容，改动涉及 `src/renderer/src/components/bots/use-worktree-bot.ts`、`src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentRowQuickActions.tsx` 与 `src/renderer/src/components/sidebar/sidebar-reveal-target-state.ts`。

**补齐移动端与标记场景的加固。** 移动端 Bot 工作区行现在带唯一 `sectionListKey`（`bot-worker:<home>:<worker>`），与 Projects 行合并后不再出现 SectionList 重复 key；项目列表只排除拆出的 `homeIdentities`（Bot Home 与 Group Home），legacy、feed、botsOff 与 unreachable 路径不会把 Bot Home 或 Group Home 泄漏为项目行，同时移交 Bot 的项目工作区保持可见。另清理了 `BotSidebarEntry` 对隐藏设置的残留读取与自动展开记忆，`useWorktreeBot` 补充仅 `worktree.bot` 标记的匹配，`isProjectListRow` 复用于项目行过滤，落在 `mobile/src/bots/host-bot-worker-lines.ts`、`mobile/src/bots/host-bot-sections.ts` 与 `src/renderer/src/components/bots/use-worktree-bot.ts`。

**补充回归测试并登记问题。** 新增了覆盖单/多工作区项目、真实可见性 hook、平铺会话投影、选中态、`worktree.bot` 标记场景与移动端 Bot home 过滤/工作区 key 的测试，并在 `docs/bug-checklist.md` 追加 `BUG-044`，记录现象、根因、修复方案与重构注意事项。

## 3. 没做完什么

**没有在真实安装包或 Electron 窗口里做手工复验。** 本轮按任务要求只做本地代码、单元测试和门禁验证，不打包、不触碰 `/Applications/Tavro.app`。需要在复审后重新打包安装，再在应用里执行一次「交给 Bot」确认界面表现。

**没有跑移动端项目的类型检查。** 根工作区的依赖里没有 mobile 独立的 expo、react-native 等依赖，`mobile/tsconfig.json` 无法解析这些模块；移动端改动已通过移动端 Vitest 与 lint。需要按仓库移动端独立安装流程再跑 mobile 类型检查。

## 4. 证据

### 测试

定向与关联 Vitest 共 16 个文件、37 项全部通过：渲染端 13 个文件 32 项，移动端 3 个文件 5 项。覆盖单/多工作区项目在 Bot 交接后仍保留项目头与工作区行、未读过滤与计数包含移交行、真实 `useVisibleSidebarWorktrees` hook 可见性、平铺会话保留 Bot 归属会话、选中高亮和右键菜单、挂载回归、`worktree.bot` 标记匹配、移动端仅过滤 Bot Home / Group Home 与 Bot 工作区行唯一 key 等。输出见 `docs/reports/assets/2026-12-16-fix-handover-to-bot-hides-project/targeted-tests.txt` 与 `mobile-tests.txt`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/sidebar/worktree-list/listing/project-sessions-projection.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/handover-project-visibility.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/handover-visible-worktrees.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/sidebar-activity-focus-filter.test.ts \
  src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.context-menu.test.tsx \
  src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.selection.test.tsx \
  src/renderer/src/components/sidebar/worktree-list/viewport/VirtualizedWorktreeViewport.mount.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx \
  src/renderer/src/components/bots/bot-worker-activity.test.tsx \
  src/renderer/src/components/bots/use-worktree-bot.test.tsx \
  src/renderer/src/components/sidebar/worktree-list/controls/project-filter-reveal.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/lineage-row-projection.active-family-roots.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/lineage-row-projection.guides.test.ts
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config mobile/vitest.config.ts \
  mobile/src/bots/host-bot-worker-lines.test.ts \
  mobile/src/bots/host-bot-sections.test.ts \
  mobile/src/bots/host-bots-read.test.ts
```

### 类型检查、格式与 lint

Node 与 Web 类型检查脚本均退出 0，32 个改动文件（含文档）的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0。输出分别见 `docs/reports/assets/2026-12-16-fix-handover-to-bot-hides-project/` 下的 `tc-node.txt`、`tc-web.txt`、`oxfmt.txt`、`oxlint.txt`。

```sh
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false
npm run tc:node
npm run tc:web
./node_modules/.bin/oxfmt --check <改动文件列表>
./node_modules/.bin/oxlint --deny-warnings <改动文件列表>
```

### 截图

本轮没有进行 Electron 渲染或截图验证，界面视觉表现需要安装包复验时补看。

## 5. 需要你决定的问题

**是否保留「隐藏 bot 工作区」选项。** 该选项原本用于把 Bot 工作区从原项目隐藏，这正是本次问题的来源，因此本轮把它从工作区选项里移除，只保留轻量的 Bot 头像提示。倾向维持移除；如果仍希望提供显式隐藏能力，需要另行定义不导致项目消失的展示方式。

## 6. 怎么自己复核

在仓库根目录执行以下命令，确认新增回归测试与门禁通过；随后可在重新打包的应用里把一个单工作区项目交给 Bot，观察「项目 → 全部」仍显示原项目和会话。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-handover-to-bot-hides-project
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/sidebar/worktree-list/listing/handover-project-visibility.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/handover-visible-worktrees.test.ts \
  src/renderer/src/components/sidebar/worktree-list/listing/project-sessions-projection.test.ts \
  src/renderer/src/components/bots/use-worktree-bot.test.tsx
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config mobile/vitest.config.ts \
  mobile/src/bots/host-bot-worker-lines.test.ts \
  mobile/src/bots/host-bot-sections.test.ts
npm run tc:node
npm run tc:web
```

## 7. 参考

- 问题登记：`docs/bug-checklist.md` 的 `BUG-044`
- 根因来源提交：`359b8cab0`（项目与 Bot 会话隔离及平铺会话列表）
- 交接实现：`src/renderer/src/components/bots/hand-to-bot/HandToBotFlow.tsx`、`src/shared/bots/hand-over-workspace.ts`
- 呈现规范：`docs/reporting.md`

---

已提交到当前隔离分支 `cDragonFly69/fix-handover-to-bot-hides-project`，未 push、未打包、未触碰 `/Applications/Tavro.app`。
