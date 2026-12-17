# 聊天消息可点击文件链接样式优化报告

日期：2026-12-17
分支：`cDragonFly69/fix-clickable-file-link-deep-blue`
范围：聊天 Markdown 消息与工具行中的可点击文件链接（`file://`、本地路径、行内 code 链接、文件胶囊）
结论：可点击文件链接已统一去掉下划线并改用深浅两套语义深蓝；相关 Vitest、`tc:web`、oxfmt、oxlint 与无头 Chromium 对比度检查全部通过，仅本地提交，未推送、未打包、未修改 `/Applications/Tavro.app`。

## 1. 一句话结论

聊天消息里的文件链接现在默认和悬停都不带下划线，浅色模式使用沉稳深蓝 `#1d4ed8`，深色模式使用清晰钴蓝 `#60a5fa`，包含行内 code、Antigravity 文件胶囊和工具行文件胶囊；普通网页链接保持原有下划线语义不变。无头 Chromium 实测浅色静息对比度 6.15 至 6.70、悬停 7.16 至 8.06，深色静息 6.76 至 7.73、悬停 6.97 至 8.74，全部超过 WCAG AA 的 4.5:1。

## 2. 做完了什么

**新增统一文件链接语义 token。** 在 `src/renderer/src/assets/main.css` 的浅色与深色主题块分别定义 `--chat-file-link: #1d4ed8` 与 `--chat-file-link: #60a5fa`，并通过 `@theme inline` 暴露为 `--color-chat-file-link`，与现有聊天配色体系保持一致。原有通用链接 token 不变，网页链接继续使用原色与下划线。

**文件链接统一改色并彻底去掉下划线。** `NativeChatMarkdown.tsx` 通过 `routeNativeChatHref` 判断链接目标，对所有文件类链接（含 `file://`、绝对路径、相对路径和行内 code 包裹的链接）写入 `data-native-chat-file-link` 标记，普通网页链接不加标记。`native-chat-markdown.css` 对带标记的锚点设置 `color: var(--chat-file-link)` 与 `text-decoration: none`，悬停仅通过向 `--chat-foreground-strong` 混合 15% 做柔和高亮，不出现下划线。Antigravity 主题中旧的“文件胶囊强制前景色”规则已移除，非文件链接仍沿用原 accent 规则。

**工具行与文件胶囊同步统一。** `NativeChatToolFileTarget.tsx` 增加 `data-native-chat-file-link` 标记并移除 `hover:underline` 与 `underline-offset-2` 类，使工具行文件胶囊与 Markdown 内链接共用同一套颜色和无下划线规则；原有点击打开文件、`role="link"` 键盘操作、`title` 与 `aria-label` 交互均保留。

**测试与夹具补齐。** 新增 `native-chat-markdown-file-links.test.tsx`，用真实 `NativeChatMarkdown` 覆盖文件链接、行内 code 链接、网页链接和 Antigravity 文件胶囊标记，并验证点击仍回传给原链接处理器；更新 `WorkerMentionChip.test.tsx` 中断言文件胶囊带标记且无下划线类；新增 `NativeChatMarkdown:fileLinks` 夹具和可复用校验脚本 `config/scripts/component-fixtures/verify-clickable-file-links.mjs`。

**React #185 风险检查。** 本次触及的组件与样式中没有新增或修改任何 Zustand selector 或 `useSyncExternalStore` 调用，`NativeChatMarkdown.tsx` 与 `NativeChatToolFileTarget.tsx` 的 Hook 调用顺序保持不变；对改动文件检索 `useSyncExternalStore`、`zustand`、`useStore(` 均为零命中。

## 3. 没做完什么

**没有推送、打包或改动系统应用。** 按任务要求只在当前隔离分支做本地提交，未执行 `git push`、打包，也未触碰 `/Applications/Tavro.app`。

**没有启动完整 Electron 桌面应用做端到端点击。** 视觉与对比度验证使用无头 Chromium 夹具渲染，交互回归由组件单元测试覆盖；未在真实桌面窗口中逐项点击打开文件，也未覆盖真实远程主机和移动端界面。

## 4. 证据

### 测试与门禁

相关 3 个 Vitest 测试文件共 11 项用例全部通过，`npm run tc:web` 退出码 0，改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均通过；完整命令输出见 [gates.txt](assets/2026-12-17-clickable-file-link-deep-blue/gates.txt)。

`config/tsconfig.tc.web.json` 直接运行 `tsc --noEmit` 时，未改动的 vendored 文件 `src/renderer/src/vendor/openidea/editor/core/cm/gutterDrag.ts` 因 composite 声明检查报两条既有 TS4094；按项目门禁脚本 `tc:web` 的同等参数（`--composite false`）运行退出码为 0，与本次改动无关。

### 实测颜色与对比度

无头 Chromium 对夹具中 6 个文件链接逐一检查静息与悬停状态，锚点与文字本身的 `text-decoration-line` 均为 `none`，网页链接“开发文档”仍为 `underline`。输出日志见 [verification.txt](assets/2026-12-17-clickable-file-link-deep-blue/verification.txt)。

- 浅色模式：文件链接计算颜色 `rgb(29, 78, 216)`，即 `#1d4ed8`；静息对比度正文 6.70、行内 code 与胶囊 6.15，悬停 7.16 至 8.06。
- 深色模式：文件链接计算颜色 `rgb(96, 165, 250)`，即 `#60a5fa`；静息对比度正文 7.73、行内 code 与胶囊 6.76 至 6.84，悬停 6.97 至 8.74。
- 截图视口固定为 900x600、2 倍像素密度，浅色与深色夹具如下。

浅色模式：

![浅色模式文件链接](assets/2026-12-17-clickable-file-link-deep-blue/light.png)

深色模式：

![深色模式文件链接](assets/2026-12-17-clickable-file-link-deep-blue/dark.png)

## 5. 需要你决定的问题

**是否推送当前分支并合入主线。** 本地提交、测试、门禁与明暗截图均已就绪；推送后即可在远端分支查看改动，是否合入由你确认视觉后再决定。

## 6. 怎么自己复核

在仓库根目录执行；本机 pnpm 12 启动 shim 在当前环境报 ENOEXEC，可改用对应 `pnpm` 二进制或项目 `node` 入口。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-destinations.test.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  --maxWorkers=2
npm run tc:web
pnpm exec oxfmt --check \
  src/renderer/src/assets/main.css \
  src/renderer/src/components/native-chat/antigravity/antigravity-chat-tokens.css \
  src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown.css \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.fixture.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-destinations.test.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  config/scripts/component-fixtures/verify-clickable-file-links.mjs
pnpm exec oxlint --deny-warnings \
  src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.fixture.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-destinations.test.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  config/scripts/component-fixtures/verify-clickable-file-links.mjs
TAVRO_FIXTURES_BROWSER="/path/to/chrome-headless-shell" \
  node config/scripts/component-fixtures/verify-clickable-file-links.mjs
```
