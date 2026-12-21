# 右侧文件树隐藏项折叠报告

日期：2026-12-21

范围：右侧文件树的名称视图默认折叠根目录点文件与 gitignore 忽略项，并轻微增加行高与呼吸感。

## 一句话结论

右侧文件树打开时会先把根目录中以 `.` 开头的点条目和已被 gitignore 标记为 ignored 的条目收进列表底部的一行「隐藏文件与目录 (N)」，`src/`、`docs/` 等核心目录直接出现在首屏；点击该行可原地展开或收起，工具栏「更多」菜单新增可持久化的「展开全部隐藏项」勾选项，查找文件时仍能搜到这些被折叠的条目。代码、单测与报告已完成并提交在本分支，按任务约束未推送、未打包、未覆盖本地安装包。

## 做完了什么

**默认折叠根目录低关注度条目。** 行投影在根目录层识别名称以 `.` 开头的目录和文件，以及 `ignoredSet` 命中的条目（例如 `dist`、`out`），默认把它们从主列表移出并记录数量，由列表底部的柔和折叠行显示「隐藏文件与目录 (N)」。折叠行使用次要文字颜色和前置折叠箭头，展开后箭头旋转；根目录只有隐藏项时也会保留折叠行，不会误显示为空目录。主要改动在 `src/renderer/src/components/right-sidebar/file-explorer/tree/useFileExplorerVisibleRowProjection.ts`、`tree/file-explorer-row-projection.ts` 与 `panel/FileExplorerHiddenEntriesRow.tsx`。

**展开、收起与偏好持久化。** 点击底部折叠行可在根目录内展开或收起被折叠条目，展开后仍按原有的目录优先顺序显示。工具栏「更多」菜单新增「展开全部隐藏项」勾选项，绑定到全局设置 `expandExplorerHiddenEntries`（默认关闭），开启后不再折叠并持久化偏好。名称搜索走独立过滤投影，不受折叠状态影响，仍可命中被折叠的点文件和 ignored 条目。

**轻微增加行高与视觉呼吸感。** 文件行与行内重命名行统一为 28px 高，图标与文本间距从 4px 增至 6px；虚拟列表估算行高同步改为 28px，多选拖拽影子行也按相同高度生成。

## 没做完什么

按任务约束，本次未执行 `git push`，未在本分支打包，也未覆盖 `/Applications/Tavro.app`；合入、四视图应用冒烟与打包留待独立只读审查通过后统一进行。没有在真实 Electron 窗口中做人工截图验收，本次视觉与交互证据来自单测和工作台渲染冒烟。

## 证据

Vitest 共 3 个文件 10 项全部通过，其中新增 `file-explorer-hidden-root-entries.test.tsx` 5 项覆盖「默认折叠（含 hook 默认值）」「展开后恢复内联显示」「点击底部行展开与收起」「搜索仍能命中隐藏点文件和 ignored 目录」，既有 `use-file-explorer-ignored-paths.test.ts` 1 项通过，`workbench-render-smoke.test.tsx` 4/4 通过且没有 ErrorBoundary 或 React #185。

`node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json` 退出 0；全部改动文件的 `oxlint --deny-warnings` 与 `oxfmt --check` 均通过。

附带运行 `node config/scripts/localization/catalog-validation/verify-localization-catalog.mjs` 时，发现主分支已有缺失键（`StartupChangelogCard.tsx` 的 `updates.startupChangelog.*` 与 `AgentCliUpdateCenterBody.tsx` 的 `updates.center.viewChangelog`）；本次新增的 `fileExplorer.root.hiddenEntries` 与 `fileExplorer.root.expandHiddenEntries` 已加入 `en.json`、`zh.json`、`zh-Hant.json`。

## 用户怎么自己复核

在本工作区执行以下命令即可复跑单测、工作台冒烟与 Web 类型检查（本工作区的 `node_modules` 链接到集成工作区已安装依赖，因为宿主机 `pnpm` 报 ENOEXEC）：

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-ui-declutter-right-filetree-hidden
./node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/renderer/src/components/right-sidebar/file-explorer/tree/file-explorer-hidden-root-entries.test.tsx \
  src/renderer/src/components/right-sidebar/file-explorer/tree/use-file-explorer-ignored-paths.test.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json
```

## 参考

源码入口：`src/renderer/src/components/right-sidebar/file-explorer/tree/useFileExplorerVisibleRowProjection.ts`、`src/renderer/src/components/right-sidebar/file-explorer/tree/file-explorer-row-projection.ts`、`src/renderer/src/components/right-sidebar/file-explorer/panel/FileExplorerHiddenEntriesRow.tsx`、`src/renderer/src/components/right-sidebar/file-explorer/panel/FileExplorer.tsx`、`src/renderer/src/components/right-sidebar/file-explorer/panel/FileExplorerToolbar.tsx`。

设置类型与默认值：`src/shared/settings/file-explorer-settings.ts`、`src/shared/settings/global-settings-base.ts`、`src/shared/settings/default-global-settings.ts`。

单测：`src/renderer/src/components/right-sidebar/file-explorer/tree/file-explorer-hidden-root-entries.test.tsx`。
