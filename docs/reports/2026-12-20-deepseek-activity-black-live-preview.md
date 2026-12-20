# DeepSeek 运行态活动栏修复报告

日期：2026-12-20
范围：原生聊天 DeepSeek 运行态活动摘要与实时预览
结论：DeepSeek 运行中已恢复三行实时预览，状态栏改为中性黑色系并保留连续扫光动效，可以直接复核。

## 1. 一句话结论

DeepSeek 运行中现在会像 Claude、Codex 一样在状态行下方显示可点击的三行实时活动预览，状态文案和图标在浅色主题为黑色、深色主题为中性浅色。三叶花旋转、省略号呼吸和横向扫光都保持原有连续动画，没有降帧或改成逐帧跳动。本次改动只留在独立分支，尚未合入主分支或打包安装。

## 2. 做完了什么

**DeepSeek 运行中恢复实时预览。** 原先工具运行行和思考摘要行都专门排除了 DeepSeek，导致状态行下方只剩一片空白。现在这两处都恢复了预览展开，并保留展开详情时、结束运行时的 340ms 平滑收起过渡；DeepSeek 的思考预览不再画额外星形图标，缩进与标题文案左缘对齐。落在 `src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.tsx` 与 `src/renderer/src/components/native-chat/messages/reasoning/NativeChatTurnActivityLine.tsx`。

**DeepSeek 状态栏由蓝色改为黑色系。** 浅色主题的活动色从蓝色改为与 GPT 一致的中性黑 `#18181b`，深色主题改为中性浅色 `#e4e4e7`；扫光层不再使用蓝色文件链接色，改为在黑色文字上清晰可见的中性深灰。落在 `src/renderer/src/assets/main.css` 与 `src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.tsx`。

**排查了其他白色空白来源。** 界面里没有硬编码白色块、纯白遮罩或未折叠的占位容器，截图里的白色就是浅色主题的画布背景。主对话区底部还有一段 72px 留白（`src/renderer/src/components/native-chat/appearance/native-chat-appearance-style.ts` 的 `pb-18`），那是之前为了避让输入框顶部小宠物、避免遮挡复制按钮而加的，所有模型共用；它不是 DeepSeek 专属的异常空白，本次保留不动。

## 3. 没做完什么

**没有合入主分支，也没有重新打包。** 按任务要求先保留在当前分支等待独立只读审查，审查通过后再统一合入和执行安装包构建；用户当前打开的 `/Applications/Tavro.app` 没有改动，需要等审查流程完成后才能看到安装版效果。

## 4. 证据

### 测试

定向运行 4 个测试文件共 43 项全部通过，覆盖新增的 DeepSeek 活动样式与主题令牌校验、DeepSeek 工具运行三行预览及结束收起、DeepSeek 思考行预览对齐，以及 `BotSubsessionUnifiedHeader.test.tsx` 已有类名契约；连同四视图真实渲染冒烟测试共 5 个测试文件 47 项全部通过。Web 类型检查退出 0，改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过。

```sh
node ~/Library/pnpm/.tools/pnpm/12.18.0/node_modules/pnpm/bin/pnpm.mjs test \
  src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx --maxWorkers=2
node ~/Library/pnpm/.tools/pnpm/12.18.0/node_modules/pnpm/bin/pnpm.mjs test \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
node ~/Library/pnpm/.tools/pnpm/12.18.0/node_modules/pnpm/bin/pnpm.mjs tc:web
```

### 截图

使用无头 Chromium 离屏渲染 `native-chat/DeepSeekLive:deepSeekLive` 夹具，宽度 720 像素，分别截取浅色和深色主题。截图证明黑色系状态行、明暗主题对比度、三行实时预览与缩进对齐；静态截图不证明扫光在真实会话中的运动节奏，动效连续性由现有 CSS 2.2s linear infinite 扫光规则与旋转、脉冲规则保留来保证。

![浅色主题下的 DeepSeek 思考和工具运行预览](assets/2026-12-20-deepseek-activity-black-live-preview/light.png)

![深色主题下的 DeepSeek 思考和工具运行预览](assets/2026-12-20-deepseek-activity-black-live-preview/dark.png)

## 5. 怎么自己复核

在仓库根目录执行以下命令，查看定向测试与明暗主题截图；截图输出到 `.cache/fixtures/`。

```sh
node ~/Library/pnpm/.tools/pnpm/12.18.0/node_modules/pnpm/bin/pnpm.mjs test \
  src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx --maxWorkers=2
node ~/Library/pnpm/.tools/pnpm/12.18.0/node_modules/pnpm/bin/pnpm.mjs fixtures:shot native-chat/DeepSeekLive:deepSeekLive --theme both
```

在真实应用中复核时，打开一个 DeepSeek 会话并运行一条耗时命令，观察状态行是否为黑色或中性浅色、下方是否出现三行实时命令/文件/思考预览、结束后预览是否平滑收起。

## 6. 参考

- 问题记录：`docs/bug-checklist.md` 的 BUG-057
- 前序 DeepSeek 活动摘要：`docs/reports/2026-12-20-deepseek-activity.md`
- 底部小宠物留白来源：`docs/reports/2026-12-09-effort-tiers-quota-pool-and-mascot-clearance.md`
- 呈现规范：`docs/reporting.md`
