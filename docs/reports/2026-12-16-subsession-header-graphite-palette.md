# 子会话顶栏配色升级：极简石墨灰方案报告

日期：2026-12-16
范围：Bot 工作者子会话 40px 顶栏的返回按钮与生命周期状态胶囊改为极简石墨灰（方案 A）
结论：已完成并通过相关 Vitest、Web 类型检查、格式与 lint 门禁及无头 Chromium 浅深色三态验证，当前分支已本地提交。

## 1. 一句话结论

子会话顶栏已从亮蓝、亮绿、亮琥珀胶囊改为中性石墨灰微边框与 6px 状态微点，浅色和深色主题下的文字对比度全部高于 4.5:1，可以直接使用。

## 2. 做完了什么

**顶栏恢复安静的中性分层。** 40px 顶栏去掉了原来的冷蓝渐变和亮色胶囊染色，浅色使用 `#fafafa` 底色与 1px 中性灰底边，深色使用 `#191c23` 底色与 1px 暗灰底边，仍然位于文档流内且不遮挡首条消息。

**左侧返回按钮改为中性微边框按钮。** 「← 返回 …」换成浅色纯白底、浅灰边框与深石墨文字，深色使用深灰底、暗灰边框与浅灰文字，悬停时底色和边框轻微变化，键盘焦点仍使用不透明 `ring-ring`。详情图标按钮也改为中性悬停色，不再借用蓝色 token。

**右侧生命周期胶囊只保留状态微点传意。** 三种状态共用同一套中性胶囊底色、边框和状态文字，动作文字保持加粗与高对比；运行中、倒计时关闭、已保持打开分别使用柔绿、柔和琥珀、中性石墨灰的 6px 圆点，原来的对勾与计时器图标已移除。所有颜色通过 `main.css` 中新增的浅色与深色语义 token 提供，组件内没有硬编码色值或任意字号。

**普通聊天顶栏与状态订阅保持不变。** 非子会话仍使用原有的 `.pane-title-bar`，相关测试确认没有变化；本次没有改动任何 Zustand 或 `useSyncExternalStore` selector，不存在每次渲染返回新数组或新对象的问题。

## 3. 没做完什么

**未在完整 Electron 应用内拍真实子会话截图。** 本次验证使用组件夹具与无头 Chromium，覆盖 1280px、560px、480px 及浅色、深色、三态共 14 个场景；真实应用窗口里的 Bot 派发会话需要在桌面应用中打开后目视复核。当前隔离工作区没有启动完整 Electron 应用，也不应在其他 Agent 会话运行时抢占窗口。

## 4. 证据

相关 Vitest 4 个文件共 15 项全部通过，其中顶栏单测覆盖三态微点、中性胶囊、返回按钮中性样式、focus-visible 焦点环、无任意字号、`state === null` 时隐藏分隔线以及普通聊天顶栏不变。`npm run tc:web` 退出码为 0，5 个改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 通过，设计系统 lint 通过。完整命令与摘要见 `docs/reports/assets/2026-12-16-subsession-header-graphite/verification.txt`。

无头 Chromium 断言验证了 14 个夹具场景的 40px 高度、平铺底色、按钮与胶囊的实际计算颜色、6x6px 状态微点，以及 44 组文字与背景对比度均不低于 4.5:1；浅色最低 5.26:1，深色最低 6.13:1。测量数据在 `docs/reports/assets/2026-12-16-subsession-header-graphite/layout-measurements.json` 与 `contrast-check.json`。

浅色宽窗倒计时状态：

![浅色宽窗倒计时状态](assets/2026-12-16-subsession-header-graphite/bots__dispatches__BotSubsessionHeader--wideClosing.light.png)

深色宽窗倒计时状态：

![深色宽窗倒计时状态](assets/2026-12-16-subsession-header-graphite/bots__dispatches__BotSubsessionHeader--wideClosing.dark.png)

浅色窄窗保持打开状态：

![浅色窄窗保持打开状态](assets/2026-12-16-subsession-header-graphite/bots__dispatches__BotSubsessionHeader--narrow480Kept.light.png)

其余截图位于 `docs/reports/assets/2026-12-16-subsession-header-graphite/`，覆盖 1280px、560px、480px 与三种状态的明暗组合。

## 5. 用户怎么自己复核

先确保使用仓库工具链的 Node 24 与 pnpm 12.18.0，并在本工作树安装依赖后执行：

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatch-copy.test.ts --maxWorkers=2
node config/scripts/component-fixtures/fixtures-shot.mjs 'bots/dispatches/BotSubsessionHeader:*' \
  --theme both --out docs/reports/assets/2026-12-16-subsession-header-graphite
node config/scripts/component-fixtures/verify-subsession-header-graphite.mjs \
  --out=docs/reports/assets/2026-12-16-subsession-header-graphite
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 设计规范与色彩 token：`docs/STYLEGUIDE.md`、`src/renderer/src/assets/main.css`
- 相关实现：`src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.tsx`、`src/renderer/src/components/bots/dispatches/BotSubsessionHeader.fixture.tsx`、`src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx`
- 验证脚本：`config/scripts/component-fixtures/verify-subsession-header-graphite.mjs`
