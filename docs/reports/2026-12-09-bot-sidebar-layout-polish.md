# Bot 侧边栏列表排版、缩进与提示色优化

## 1. 一句话结论

已优化左侧 Bot 列表里工作者行缩进过大、图标热区撑高撑宽、项目徽标过重以及「需要你」提示缺少高亮的问题，所有格式、静态检查、前端类型检查、单元测试与离屏组件截图均已通过。当前改动仅在工作区源码中，尚未重新打包安装桌面应用。

## 2. 做完了什么

### 收紧 Bot 工作者行缩进与隐藏热区占位

此前展开的 Bot 工作者行（如 `rust-5-fil...` 和 `rust-42-...`）左侧空出约 80 像素以上，导致名称在常规侧边栏宽度下只剩几个字符就被截断。问题来自两处叠加：展开容器的 `ml-3`、模板内多余的 `inset: start`，以及 `icon-control` 工具类给本该 16 像素的静音状态槽强行撑出了 32×32 像素的最小宽高。

本次将展开工作者的左缩进收紧为与「主聊天」标题对齐，移除 `compactLine` 行内的多余左内边距，并为紧凑状态槽和快捷删除按钮加上独立的目标尺寸变量，在保留触屏 44 像素无障碍热区的同时让桌面端紧凑行回到 16–20 像素占位；同时将「再显示 N 个工作者」分页链接与工作者文本左对齐。相关改动位于 `src/renderer/src/components/bots/BotSidebarChats.tsx`、`src/renderer/src/components/sidebar/workspace-card/surface/WorktreeCardStatusSlot.tsx`、`src/renderer/src/components/sidebar/workspace-card/template/default-workspace-card.json`、`src/renderer/src/components/sidebar/workspace-card/template/card-identity-parts.tsx` 和 `src/renderer/src/components/sidebar/workspace-card/identity/worktree-card-header-items.tsx`。

### 缩小紧凑行项目徽标并修正快捷删除按钮交互

此前每个 Bot 工作者行右侧的项目徽标在 32×32 像素按钮中渲染 20×20 像素图标，既高于 14 像素的智能体图标与标题文字，又进一步压缩了标题宽度；同时快捷删除按钮在透明状态下仍可拦截指针事件。

现在紧凑模式下的项目徽标收紧为 16×16 像素（20×20 像素点击热区），快捷删除按钮在未悬停或未聚焦时保持 `pointer-events-none` 并修复了重复的 `transition` 类名。相关改动位于 `src/renderer/src/components/sidebar/workspace-card/identity/worktree-card-header-items.tsx` 和 `src/renderer/src/components/sidebar/workspace-card/template/card-identity-parts.tsx`。

### 高亮 Bot 行「需要你」状态提示

Bot 主行第二行的「1 个需要你」此前与普通活动文案同样使用灰字，容易和常规描述混在一起。现在在 `src/renderer/src/components/bots/BotRowActivityLine.tsx` 中为 `needYouElsewhere` 状态使用统一的琥珀色提示（`text-agent-question-text`），方便在侧边栏扫视时立刻定位需要介入的 Bot。

## 3. 没做完什么

未对本机 `/Applications/Tavro.app` 执行重新打包与替换安装，也未运行真实数据下的桌面端整窗截图。原因是工作区当前包含多个功能的未提交源码改动，本次仅完成前端渲染优化与组件级验证；如需在桌面端查看真实会话效果，确认范围后打包启动即可。

## 4. 证据

以下本地验证均在最终修改后执行并通过，覆盖格式、静态检查、前端类型检查、单元测试与离屏组件渲染截图。

- 代码格式：`./node_modules/.bin/oxfmt --check` 检查全部 6 个改动文件，通过。
- 静态检查：`./node_modules/.bin/oxlint` 检查全部 5 个 TS/TSX 改动文件，0 warnings、0 errors。
- 前端类型检查：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`，通过。
- 单元测试：`src/renderer/src/components/sidebar/workspace-card/` 与 `src/renderer/src/components/bots/BotRowActivityLine.test.tsx` 共 7 个测试文件 26 项测试全部通过。
- 离屏组件截图：`node config/scripts/component-fixtures/fixtures-shot.mjs` 生成的 `docs/reports/assets/2026-12-09-bot-sidebar-layout-polish/bot-sidebar-entry.png`、`docs/reports/assets/2026-12-09-bot-sidebar-layout-polish/bot-sidebar-run-open.png` 和 `docs/reports/assets/2026-12-09-bot-sidebar-layout-polish/bot-worker-lines.png`。

![优化后的 Bot 侧边栏紧凑工作者行效果](assets/2026-12-09-bot-sidebar-layout-polish/bot-worker-lines.png)

![优化后的 Bot 侧边栏列表主视图](assets/2026-12-09-bot-sidebar-layout-polish/bot-sidebar-entry.png)

单元测试与类型检查证明界面逻辑与多语言文案回归正常，离屏组件截图证明紧凑工作者行高、左对齐与项目徽标比例改善；真实窗口里含中文「1 个需要你」和 6 个子工作者展开的画面仍需打包后实测确认。

## 5. 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令复核检查、测试和离屏截图。

```bash
./node_modules/.bin/oxlint \
  src/renderer/src/components/sidebar/workspace-card/surface/WorktreeCardStatusSlot.tsx \
  src/renderer/src/components/sidebar/workspace-card/identity/worktree-card-header-items.tsx \
  src/renderer/src/components/sidebar/workspace-card/template/card-identity-parts.tsx \
  src/renderer/src/components/bots/BotSidebarChats.tsx \
  src/renderer/src/components/bots/BotRowActivityLine.tsx

node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json

node config/scripts/test-runtime/execution-policy/run-vitest.mjs run \
  --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/workspace-card/ \
  src/renderer/src/components/bots/BotRowActivityLine.test.tsx \
  --maxWorkers=2
```

## 6. 参考

- 工作者展开缩进与分页对齐：`src/renderer/src/components/bots/BotSidebarChats.tsx`
- 紧凑行状态槽与热区尺寸：`src/renderer/src/components/sidebar/workspace-card/surface/WorktreeCardStatusSlot.tsx`
- 项目徽标与快捷删除按钮：`src/renderer/src/components/sidebar/workspace-card/identity/worktree-card-header-items.tsx`、`src/renderer/src/components/sidebar/workspace-card/template/card-identity-parts.tsx`
- 卡片布局模板：`src/renderer/src/components/sidebar/workspace-card/template/default-workspace-card.json`
- Bot 行「需要你」提示色：`src/renderer/src/components/bots/BotRowActivityLine.tsx`
- 离屏截图：`docs/reports/assets/2026-12-09-bot-sidebar-layout-polish/bot-worker-lines.png`、`docs/reports/assets/2026-12-09-bot-sidebar-layout-polish/bot-sidebar-entry.png`、`docs/reports/assets/2026-12-09-bot-sidebar-layout-polish/bot-sidebar-run-open.png`
