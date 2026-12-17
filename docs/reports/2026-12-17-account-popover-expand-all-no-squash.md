# 切换账号浮层默认全部展开且卡片不被压缩 报告

日期：2026-12-17
范围：左下角「切换账号」浮层中提供商分组的默认展开状态与纵向布局
结论：已完成并通过相关单元测试、Web 类型检查、格式与 lint；无头 Chromium 明暗截图校验通过，未 push、未打包也未修改已安装应用。

## 1. 一句话结论

打开左下角「切换账号」浮层时，Claude、Codex、Antigravity 等所有有账号的提供商分组默认全部展开，不再只展开当前活跃的一个分组。展开多个分组时，各分组和账号卡片保持自然高度并依次向下排列，外层仍只有一条滚动区域；Codex 展开后会把 Antigravity 自然向下推移，卡片不会被压扁或只剩半张可见。

## 2. 做完了什么

**默认展开全部提供商分组。** 分组折叠状态现在只记录用户手动收起的提供商，初始集合为空，因此所有提供商分组在打开浮层时都是展开状态。点击任意分组头可以单独折叠该分组，再点一次重新展开；其他已展开的分组不受影响。这一行为落在 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`。

**展开时向下自然撑开，不挤压卡片。** 外层滚动容器改为纵向 flex 布局，每个提供商分组、账号列表、账号卡片以及空状态都加上 `shrink-0`，禁止 flex 纵向压缩。所有账号卡片在同一层 `overflow-y-auto` 容器里按自然高度排列，只保留这一条滚动区域。改动同样在 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`。

**测试与无头浏览器校验补齐。** `src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx` 更新并新增用例，覆盖初始全部提供商默认展开、点击分组头折叠与再展开、同时展开 Codex 与 Antigravity 多账号时的唯一滚动区域和 `shrink-0` 类名。新增 `config/scripts/component-fixtures/verify-account-popover-expand-all.mjs`，在无头 Chromium 中验证默认展开、卡片高度、唯一滚动容器、折叠推移和向下滚动，并输出明暗截图与几何数据。

## 3. 没做完什么

**未在真实 Electron 打包应用窗口里点击验收。** 本任务要求不打包、不修改 `/Applications/Tavro.app`，因此没有重新构建或替换本机应用。需要在后续获准的打包安装流程后，在真实桌面窗口里打开「切换账号」复核默认展开、滚动与视觉表现。

## 4. 证据

### 测试与静态检查

相关 5 个 Vitest 文件共 58 项全部通过，覆盖账号切换浮层的默认展开、折叠与再展开、Codex 与 Antigravity 多账号布局、筛选排序及状态同步。`config/tsconfig.tc.web.json` 类型检查无错误，3 个改动文件通过 `oxfmt --check` 和 `oxlint --deny-warnings`。本次未改动 Zustand 或 `useSyncExternalStore` selector，无头 Chromium 控制台也未捕获 React #185 或快照缓存警告。

```sh
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts \
  --maxWorkers=2
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
node node_modules/oxfmt/bin/oxfmt --check \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  config/scripts/component-fixtures/verify-account-popover-expand-all.mjs
node node_modules/oxlint/bin/oxlint --deny-warnings \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  config/scripts/component-fixtures/verify-account-popover-expand-all.mjs
```

本机仅提供 Node 26.12.1，以上命令在 Node 26.12.1 下跑通；项目约定版本为 Node 24。

### 无头 Chromium 校验

`config/scripts/component-fixtures/verify-account-popover-expand-all.mjs` 在 1320 × 760 无头 Chromium 中逐项渲染中英文与浅色、深色共 4 组。4 组结果一致：Claude、Codex、Antigravity 三个分组默认均为展开状态，账号卡片共 9 张（Codex 1 张占 110.375 px，Antigravity 7 张中首张占 138.875 px、其余各占 51.375 px），每张卡片内容高度不超过自身高度，未被压扁或裁切；浮层内只有一个纵向滚动容器（`clientHeight` 498 px，`scrollHeight` 814 px），没有嵌套滚动区。折叠 Codex 后 Antigravity 上移 110.375 px，重新展开后卡片顺序恢复；滚动到底部时最后一张卡片完整可见，顶栏位移为 0 px。完整数据见 `docs/reports/assets/2026-12-17-account-popover-expand-all-no-squash/geometry.json`。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/component-fixtures/verify-account-popover-expand-all.mjs
```

### 截图

以下截图来自组件 fixture 离屏渲染，只证明该组件在合成账号与给定视口下的浅色、深色外观和滚动布局，不代表完整 Electron 窗口或全部交互路径。

中文浅色与深色：

![切换账号浮层默认全部展开，中文浅色](assets/2026-12-17-account-popover-expand-all-no-squash/zh-light.png)
![切换账号浮层默认全部展开，中文深色](assets/2026-12-17-account-popover-expand-all-no-squash/zh-dark.png)

英文浅色与深色：

![切换账号浮层默认全部展开，英文浅色](assets/2026-12-17-account-popover-expand-all-no-squash/en-light.png)
![切换账号浮层默认全部展开，英文深色](assets/2026-12-17-account-popover-expand-all-no-squash/en-dark.png)

## 5. 需要你决定的问题

本次没有需要你决定的问题。

## 6. 怎么自己复核

在已安装依赖的仓库根目录执行以下命令，即可重跑单元测试、类型检查、格式与 lint 以及无头 Chromium 校验。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  --maxWorkers=2
node node_modules/typescript/bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false
node config/scripts/component-fixtures/verify-account-popover-expand-all.mjs
```

## 7. 参考

- 需求：R97 桌面账号切换体验与 `docs/requirements.md`
- 阶段文档：`docs/milestones/OT-desktop.md`
- 浮层源码：`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`
- 单元测试：`src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx`
- 校验脚本：`config/scripts/component-fixtures/verify-account-popover-expand-all.mjs`
- 上一轮单滚动区修复：[2026-12-17-fix-account-popover-single-scroll-and-header.md](2026-12-17-fix-account-popover-single-scroll-and-header.md)

改动提交在本地分支 `cDragonFly69/fix-account-popover-expand-all`，未 push。
