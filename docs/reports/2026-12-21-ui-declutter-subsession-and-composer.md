# UI 减负：子会话顶栏与输入框底栏降噪 报告

日期：2026-12-21
范围：基于「子会话顶栏精简 + 输入框与底栏降噪，完整保留小宠物」的减负改动
结论：源码改动完成，组件单测、四视图渲染冒烟、Web 类型检查、lint 与格式检查全部通过；按约束未推送、未打包、未覆盖安装。

## 1. 一句话结论

这次只做减法，没有改动输入框右上角的像素小宠物及其动画。子会话顶栏的静态说明文字已移除，右侧图标统一收进 `···` 菜单且原有操作全部保留。输入框上方不再悬浮独立的工作者胶囊，活跃工作者改为在底栏状态条中柔和呈现；底栏默认只显示分支名、缓存百分比和上下文百分比。

## 2. 做完了什么

**小宠物与动效保持不变。** 没有修改 `NativeChatComposerMascot` 及其双小宠物舞台逻辑，像素小宠物继续位于输入框右上角，前台动效维持原有渲染节奏。输入框顶部的工作者独立胶囊改为渲染到底栏状态条内联位置，不再与输入框顶部争夺空间。

**子会话顶栏清爽化。** 去掉「子会话 · 可直接在此子会话插话纠偏」这行占位说明，仅保留返回按钮、任务标题和生命周期状态胶囊；顶栏右侧多个平铺图标收束为 `···` 更多菜单，任务详情与所有动作项仍可从菜单中访问。将「可直接在此子会话插话纠偏」提示融入子会话输入框的默认 placeholder，相关地址分别落在 `BotSubsessionUnifiedHeader.tsx` 与 `NativeChatComposerField.tsx`。

**工作者入口移入底栏。** 新增底栏槽位，折叠态的工作者入口仅在有活跃或待处理工作者时出现，采用轻量文字与状态字形，不再使用悬浮边框胶囊。点击后仍在输入框上方展开原有工作者面板，行操作、全部停止与可清除项等能力全部保留。实现落在 `WorkerDockRoster.tsx`、`WorkerDockPill.tsx`、`WorkerDockExpandedPanel.tsx` 与 `worker-dock-footer-slot.tsx`。

**输入框工具栏与底栏降噪。** 防泄漏控件从带底色的小胶囊改为轻量幽灵状态，保留状态文案与详情弹层；左侧权限与翻译继续保留为低频纯图标。底栏默认只显示分支名（文件夹工作区回退为文件夹名，游离头像回退为提交短哈希）、缓存命中百分比和上下文百分比；主机名与吞吐速率放入 hover `title` 与既有提示层，移除主机、文件夹、缓存、速度的冗余图标。上下文百分比在紧凑底栏中始终可见。

**新消息分隔线弱化。** 活动流中的「新消息」标记去掉亮蓝色边框胶囊与高对比横贯线，改为中性低对比细线和纯文字，并保留仅在有未读新消息时才出现的行为。

## 3. 没做完什么

**未做 Electron 应用截图与安装包验证。** 本任务位于隔离工作区且明确要求不打包、不覆盖 `/Applications/Tavro.app`，因此本轮只完成了源码、组件测试与静态门禁；四视图冒烟与安装包验收待独立只读审查和统一合入后执行。

## 4. 证据

### 测试

运行了受影响的 7 个组件测试文件，共 31 项全部通过，其中包括 `workbench-render-smoke.test.tsx` 的 4 项渲染冒烟。覆盖子会话顶栏、底栏指标、输入框工具栏、placeholder 与工作者 dock 基础用例。

```sh
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx \
  src/renderer/src/components/native-chat/tools/tasks/dock/WorkerDockGlyph.test.tsx \
  src/renderer/src/components/native-chat/tools/tasks/dock/worker-dock-feed.test.tsx \
  --maxWorkers=2
```

### 类型、Lint 与格式

宿主机 `pnpm` 直接调用报 `ENOEXEC`，通过 `node .../pnpm/bin/pnpm.mjs` 包装后执行底层脚本。`tc:web` 通过且无输出；对全部改动文件执行 `oxlint --deny-warnings` 通过；`oxfmt --check` 通过（23 个文件全部格式一致）。

```sh
PATH="/tmp/tavro-pnpm-bin:$PATH" node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json
./node_modules/.bin/oxlint --deny-warnings <changed .ts/.tsx files>
./node_modules/.bin/oxfmt --check <changed files>
```

## 5. 怎么自己复核

在工作区安装依赖并构建工作区包后运行上面的测试与门禁命令即可。当前分支为 `feat-ui-declutter-subsession-and-composer`，提交位于该分支本地，未推送远端。

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 工作区源码与历史报告：`src/renderer/src/components/bots/dispatches/`、`src/renderer/src/components/native-chat/`
- 本次未新增外部源码复用，无需登记来源变更
