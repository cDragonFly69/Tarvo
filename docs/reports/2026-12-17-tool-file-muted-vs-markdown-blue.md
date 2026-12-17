# 活动流工具行与最终回复文件链接层次对齐报告

日期：2026-12-17
范围：原生聊天活动流工具行文件目标（`NativeChatToolFileTarget.tsx` 及其读取/编辑文件项）与 `NativeChatMarkdown.tsx` 最终回复正文文件链接
结论：活动流文件目标已改为静默中性灰无框纯文字，最终回复正文的 Markdown 文件链接继续保持深蓝无下划线；相关测试、类型检查、格式、静态检查与无头 Chromium 明暗渲染验证全部通过。

## 1. 一句话结论

活动流里“已读取 / 已编辑”等工具行的文件名现在只显示静默中性灰，没有深蓝色、没有灰底胶囊，悬停时柔和加深到正文色，点击打开文件的能力保持不变。最终回复正文里的可点击文件链接仍保持浅色 `#1d4ed8`、深色 `#60a5fa` 的深蓝无下划线样式，普通网页链接继续带下划线。

## 2. 做完了什么

**工具行文件目标改为静默中性灰纯文字。** 文件目标组件默认透明无背景、无边框、无下划线，使用 `text-muted-foreground`，悬停时加深到 `text-foreground`，并继续保留 `role="link"`、键盘操作、完整路径 `title` 与点击打开文件。`NativeChatToolFilePill` 移除了灰色胶囊背景、圆角、内边距和悬停底色，默认文件图标同样保持中性灰。

**工具行读取/编辑文件项同步去蓝色、去胶囊。** Codex 风格工具行与 Classic 风格工具行的文件目标都使用新的中性灰语义；Diff 卡片中 Gemini/Antigravity 分支原有的边框底色胶囊已移除，普通分支的语言图标也由彩色改为中性灰并在行悬停时跟随加深。

**深蓝只保留给最终回复正文的文件链接。** `native-chat-markdown.css` 中 `--chat-file-link` 深蓝与悬停规则从通用 `[role='link'][data-native-chat-file-link]` 收窄为 `.native-chat-markdown a[data-native-chat-file-link]`，因此 Markdown 正文里的正文链接、行内 code 文件链接和 Antigravity 文件链接仍为深蓝无下划线，而工具行文件目标不会再被该规则染蓝。

**验证夹具与脚本补齐。** 新增 `NativeChatToolFileTarget:toolVsMarkdown` 夹具和可重复执行的无头 Chromium 校验脚本，并更新 Vitest 用例，分别断言工具行中性灰透明无胶囊、Markdown 正文文件链接保持深蓝无下划线的类名与计算样式契约。

**React #185 风险检查。** 本次未新增或修改任何 Zustand / `useSyncExternalStore` selector 或订阅结构，改动组件的 Hook 调用顺序保持不变；对触及的组件文件检索 `zustand`、`useSyncExternalStore`、`useStore(` 均为零命中。

## 3. 没做完什么

**没有启动完整 Electron 桌面应用做端到端点击。** 颜色、透明背景、边框、阴影与悬停对比使用无头 Chromium 夹具渲染验证，点击与键盘交互由组件测试覆盖；未在真实桌面窗口中逐项打开文件，也未覆盖远程主机和移动端界面。

**没有推送、打包或修改系统应用。** 按要求只在独立分支做本地提交，未执行 `git push`、打包，也未触碰 `/Applications/Tavro.app`。

## 4. 证据

### 测试与门禁

相关 3 个 Vitest 测试文件共 12 项用例全部通过；`npm run tc:web` 退出码 0；改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均通过。完整输出见 [gates.txt](assets/2026-12-17-tool-file-muted-vs-markdown-blue/gates.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-destinations.test.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  --maxWorkers=2
PATH="/Users/dragonfly/Library/pnpm/.tools/pnpm/12.18.0/bin:$PATH" npm run tc:web
./node_modules/.bin/oxfmt --check <改动文件>
./node_modules/.bin/oxlint --deny-warnings <改动文件>
```

### 无头 Chromium 实测样式

夹具以 900×600 视口、2 倍像素密度在浅色与深色下渲染，脚本逐项断言静息与悬停状态。完整日志见 [verification.txt](assets/2026-12-17-tool-file-muted-vs-markdown-blue/verification.txt)。

- 工具行文件目标：浅色静息 `rgb(105, 105, 105)`（`#696969`），深色静息 `rgb(161, 161, 170)`（`#a1a1aa`）；悬停浅色 `rgb(10, 10, 10)`、深色 `rgb(242, 242, 247)`；文字与图标颜色一致。
- 工具行去胶囊断言：文字与容器背景均为 `rgba(0, 0, 0, 0)`，边框宽度 `0px`，容器内边距 `0px`，`box-shadow: none`，文字装饰线 `none`，且颜色不等于深蓝。
- Markdown 正文文件链接：浅色静息 `rgb(29, 78, 216)`（`#1d4ed8`），深色静息 `rgb(96, 165, 250)`（`#60a5fa`）；文字装饰线 `none`，悬停仍无下划线；普通网页链接“开发文档”保持 `underline`。

### 截图

截图为离屏无头 Chromium 渲染的组件夹具，证明工具行中性灰无框文字与 Markdown 正文深蓝文件链接的明暗层次；不证明完整 Electron 窗口布局与真实点击链路。

浅色模式：

![浅色模式工具行与 Markdown 文件链接](assets/2026-12-17-tool-file-muted-vs-markdown-blue/light.png)

深色模式：

![深色模式工具行与 Markdown 文件链接](assets/2026-12-17-tool-file-muted-vs-markdown-blue/dark.png)

## 5. 需要你决定的问题

**是否推送当前分支并合入主线。** 本地提交、测试、门禁与明暗截图均已就绪。推送后可在远端分支查看改动，是否合入由你确认视觉后再决定；倾向先按现有分支保留本地提交，等你确认截图效果。

## 6. 怎么自己复核

在仓库根目录执行；本机 pnpm 12 启动 shim 在当前环境报 ENOEXEC，可使用对应 pnpm 二进制或项目 `node` 入口。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-destinations.test.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  --maxWorkers=2
PATH="/Users/dragonfly/Library/pnpm/.tools/pnpm/12.18.0/bin:$PATH" npm run tc:web
./node_modules/.bin/oxfmt --check \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown.css \
  src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatClassicToolLine.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.fixture.tsx \
  config/scripts/component-fixtures/verify-tool-file-vs-markdown-links.mjs
./node_modules/.bin/oxlint --deny-warnings \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatClassicToolLine.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.fixture.tsx \
  config/scripts/component-fixtures/verify-tool-file-vs-markdown-links.mjs
TAVRO_FIXTURES_BROWSER="/Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  node config/scripts/component-fixtures/verify-tool-file-vs-markdown-links.mjs
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 上一轮文件链接报告：`docs/reports/2026-12-17-clickable-file-link-deep-blue.md`
- 源码来源：未引入外部源码

---

已提交到本地分支 `cDragonFly69/fix-tool-file-muted-vs-markdown-blue`，未推送、未打包、未修改 `/Applications/Tavro.app`。
