# 侧边栏工作区列表崩溃与派发会话计数失真修复报告

本次修复解决了新版 `Tavro.app` 打开后左侧工作区列表直接触发 `ErrorBoundary` 崩溃（`BUG-019`），以及右侧 Bot 顶栏把历史已完成/空闲工作者误统计为「进行中」的问题，并完成了本地回归验证与 macOS arm64 体验版重打包。

## 根因定位

查看本机渲染层崩溃日志 `~/Library/Application Support/Tavro/logs/main.trace.ndjson` 与 `tsc --noEmit -p config/tsconfig.tc.web.json` 输出后，确认了两处独立根因：

- **侧边栏运行时崩溃（`TypeError: Cannot read properties of undefined (reading 'parent')`）**：`VirtualizedWorktreeViewport.tsx` 使用拍平后的 `renderRows` 构建 `projection.frames` 与 `virtualization`，却把未拍平且更长的 `rows` 传给了 `useWorktreeRowGeometry` 与 `useWorktreeDragSession`。当 `rows` 中 `item` 行下标超过 `projection.frames.length` 时，`use-row-geometry.ts` 直接读取 `projection.frames[first].parent` 导致整个左侧栏崩溃落入 `sidebar.worktrees` ErrorBoundary；同时 `worktree-drag-units.ts` 与 `drag/groups.ts` 未适配 `project-sessions` 行类型，触发了 `tc:web` 类型错误。
- **派发会话「进行中」计数失真（`29/43 进行中`）**：`bot-dispatches-model.ts` 中的 `classifyDispatchBucket` 将 `WorktreeStatus === 'active'`（仅表示存在已打开终端或空闲会话）误判为 `'running'`，导致 29 个历史空闲工作者被统计为进行中，顶部按钮显示 `(29/43)` 且内联条显示虚假的 `正在执行任务…`。

## 修复内容

- **统一虚拟列表行源与类型契约**：修改 `VirtualizedWorktreeViewport.tsx` 将 `renderRows` 统一传入 `useWorktreeRowGeometry` 与 `useWorktreeDragSession`；在 `worktree-drag-units.ts`、`drag/groups.ts`、`drag/use-session.ts` 完整支持 `RenderRow`（跳过 `project-sessions` 行）；在 `use-row-geometry.ts` 补充 `projection.frames` 边界保护。
- **修正派发会话运行中判定**：修改 `bot-dispatches-model.ts` 的 `classifyDispatchBucket` 仅将 `'working' | 'monitoring'` 归入 `'running'`，`activeCount` 严格取 `running.length`；修改 `BotInlineDispatchesBar.tsx` 在无运行中任务时显示待确认数或 `N 个子任务`，不再展示虚假的 `正在执行任务…`。
- **补全组件挂载与计数回归测试**：新增 `VirtualizedWorktreeViewport.mount.test.tsx`，在 `RecoverableRenderErrorBoundary` 内真实挂载多项目、多 worktree、置顶、空项目、活跃/孤儿 Bot 与 `SidebarBotsNavEntry`，覆盖 `groupBy` 切换与折叠交互；扩展 `bot-dispatches-interaction.test.tsx` 覆盖 29 个 `'active'` + 14 个 `'done'` 历史工作者场景与真实运行中计数场景。

## 验证证据

- **格式化与静态检查**：`oxfmt` 与 `oxlint` 对全部 9 个改动文件均为 **0 warnings, 0 errors**。
- **TypeScript 类型检查**：`tsc --noEmit -p config/tsconfig.node.json` 为 **0 errors**；`tsc --noEmit -p config/tsconfig.tc.web.json` 对 `use-row-geometry.ts` 及本次全部修改/新增文件均为 **0 errors**。
- **Vitest 回归测试**：4 个测试文件共 11 个用例全部通过（`VirtualizedWorktreeViewport.mount.test.tsx`、`project-sessions-projection.test.ts`、`sidebar-nav-header-layout.test.tsx`、`bot-dispatches-interaction.test.tsx`）。
- **macOS arm64 打包与签名校验**：重新编译打包 `Tavro.app` 与 `.dmg` 并通过 `codesign --verify --deep --strict`（具体产物路径见本次交付回执）。
