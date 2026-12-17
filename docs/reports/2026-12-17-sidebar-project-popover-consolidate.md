# 侧边栏「项目」行瘦身与项目浮层整合报告

日期：2026-12-17
范围：侧边栏 Projects 头部操作、项目筛选浮层底部「排序与显示」区、旧工作区选项筛选菜单清理与 i18n 同步
结论：Projects 行只保留项目、新建与通知三个图标，排序、主机筛选和隐藏休眠已并入项目浮层并通过测试与明暗截图核对

## 1. 一句话结论

侧边栏「项目」行右侧原来的工作区选项滑块按钮及其臃肿菜单已经移除，只保留三个克制图标。原来的排序、主机筛选与隐藏休眠控制移到了项目浮层底部，继续复用现有 store 状态与持久化字段，没有改动底层配置兼容。项目搜索、项目选择和新增项目仍保持原样，明暗两套无头 Chromium 截图与 26 个侧边栏测试文件均通过。

## 2. 做完了什么

**项目行图标已经精简。** 头部右侧现在只显示文件夹项目按钮、新建会话按钮和通知铃铛；原「工作区选项」滑块按钮、分组依据、卡片样式/显示、项目排序、隐藏开关等 Orca 遗留选项连同旧菜单组件一起移除。实现位于 `src/renderer/src/components/sidebar/chrome/SidebarHeader.tsx` 与 `SidebarProjectFilterPopover.tsx`，同时保留了 Agents 视图投放选项菜单所需的挂载点。

**项目浮层底部新增「排序与显示」区。** 浮层上半部分仍是搜索框、添加项目、所有项目和项目列表；底部用细分隔线隔出排序、主机筛选和隐藏休眠三行。排序复用 `sortBy` 与 `setSortBy`，选项改为清爽的紧凑按钮并润色了中文文案；隐藏休眠复用 `setShowSleepingWorkspacesKeepingActiveRow`；两者都不会产生底层字段变更。

**主机筛选按主机数量动态出现。** 控制器通过现有主机选项 hook 与可见主机状态实现，只在可用主机达到两台及以上时显示，只有本机时整段不渲染、不占高度。多主机时提供全部主机和各主机切换，至少保留一台可见主机。逻辑在 `SidebarProjectDisplayControls.tsx`。

**浮层配色统一为中性石墨语义。** 触发按钮激活态、搜索框焦点下划线、选中项目圆圈对勾和已选项目标签都去掉了亮紫色，改为边框、前景透明度与 `primary`/`ring` 语义色。明暗截图中的对比度与层级保持一致。

**旧筛选链路的组件和翻译键已同步清理。** 删除不再引用的旧菜单组件、卡片选项项与无效导出，并从 11 个语种目录及本地化覆盖文件移除旧筛选菜单相关的失引键；新增的 10 个项目浮层键已补齐到所有语种，`en-runtime-required.json` 已按脚本重新同步。复查后还清理了 11 个语种中残留的空 `sidebar.cardProperties` 对象，并把排序标签映射收拢到共享的 `sortChoiceLabel` 函数，避免 UI 与 toast 两处重复维护键。

**Focus-read 棘轮已恢复通过。** 将 `config/focus-setting-read-baseline.txt` 中已删除文件 `workspace-options-menu-items.tsx` 的计数迁移到接替它的 `SidebarProjectDisplayControls.tsx`，同时补回基线中遗漏的既有 `GitHubCliSignIn.tsx` 读取条目；`check-focus-read-ratchet.mjs` 现在以 783 条读取、退出码 0 通过。

## 3. 没做完什么

**没有打包或动 `/Applications/Tavro.app`。** 按任务约束只做了本地源码、测试、截图与本地提交，没有执行 push、打包或覆盖已安装应用；需要发布时再按现有打包流程处理。

**仓库原有两条本地化基线问题仍在。** `verify-localization-catalog` 会因多处既有的复用 fallback 键（如 `appRail.updates.availableHint`、`sidebar.cardSlot.needsYou`）失败，`verify-localization-extraction` 仍有约 25 个与本次无关的历史未引用键和 8 处既有 fallback 漂移；本次改动没有新增失引键或缺失键，新增键在各语种与运行时目录中均可解析。

## 4. 证据

### 测试与检查

侧边栏 26 个测试文件与 Bot 选项菜单测试共 27 个文件 120 项全部通过，其中新增的 `SidebarProjectFilterPopover.test.tsx` 有 5 项，覆盖滑块按钮移除、排序与隐藏休眠真实写入 store、多主机显示与单主机隐藏、项目搜索和选择。Web 类型检查、改动文件 `oxfmt --check`、`oxlint --deny-warnings` 与 `check-focus-read-ratchet.mjs` 均退出 0，详见 [检查记录](assets/2026-12-17-sidebar-project-popover-consolidate/verification.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/sidebar src/renderer/src/components/bots/BotSidebarOptionsMenu.test.tsx --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
pnpm exec oxlint --deny-warnings <changed ts/tsx/mjs files>
pnpm exec oxfmt --check <changed ts/tsx/json/mjs files>
node config/scripts/static-analysis/ratchets/renderer-state/check-focus-read-ratchet.mjs
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
```

### 截图

截图由无头 Chromium 的组件 fixture 渲染，使用真实 `SidebarHeader` 与项目浮层、中文界面和 2 倍缩放；它证明组件在明暗主题下的视觉与文案状态，不证明真实 Electron 窗口内的宿主集成。

多主机（本机 + NAS，显示主机筛选）：

![多主机明色](assets/2026-12-17-sidebar-project-popover-consolidate/sidebar__chrome__SidebarProjectFilterPopover--multiHost.light.png)

![多主机暗色](assets/2026-12-17-sidebar-project-popover-consolidate/sidebar__chrome__SidebarProjectFilterPopover--multiHost.dark.png)

单主机（自动隐藏主机筛选）：

![单主机明色](assets/2026-12-17-sidebar-project-popover-consolidate/sidebar__chrome__SidebarProjectFilterPopover--singleHost.light.png)

![单主机暗色](assets/2026-12-17-sidebar-project-popover-consolidate/sidebar__chrome__SidebarProjectFilterPopover--singleHost.dark.png)

## 5. 怎么自己复核

在仓库根目录运行以下命令可复核测试、类型检查、格式与 lint；截图可重新生成到同一目录。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/sidebar src/renderer/src/components/bots/BotSidebarOptionsMenu.test.tsx --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/static-analysis/ratchets/renderer-state/check-focus-read-ratchet.mjs
node config/scripts/component-fixtures/fixtures-shot.mjs 'sidebar/chrome/SidebarProjectFilterPopover:*' --theme both --scale 2 --out docs/reports/assets/2026-12-17-sidebar-project-popover-consolidate
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 样式规范：`docs/STYLEGUIDE.md`
- 检查记录：`docs/reports/assets/2026-12-17-sidebar-project-popover-consolidate/verification.txt`

---

改动已本地提交在 `cDragonFly69/feat-sidebar-project-popover-consolidate` 分支，未执行 `git push`、打包或修改 `/Applications/Tavro.app`。
