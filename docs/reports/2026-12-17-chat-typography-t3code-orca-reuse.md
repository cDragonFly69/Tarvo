# 聊天正文与活动流排版对齐 T3 Code 与 Orca（方案 B 精调）

日期：2026-12-17
范围：原生聊天 Markdown 正文、行内代码胶囊、活动流摘要行、实时预览行与展开态工具行
结论：已按主人审阅拍板的方案 B 精调，聊天字体切换为 SF Pro Text 优先的 Claude Sans / Codex 精工无衬线栈，字号收敛为 14 / 13 / 12.5 / 12px，层次改由字族、字距、字重与灰度承担；本地提交接在 `c4edf06e7` 之后，未推送、未打包、未修改 `/Applications/Tavro.app`。

## 一句话结论

聊天正文现在使用 SF Pro Text 优先的系统栈、14px / 23px（1.65）/ 400 字重、`-0.011em` 字距与浅色暖炭黑前景；活动流摘要行 13px / 19px、实时预览与展开明细 12.5px / 18.5px、命令与元信息 12px / 17.5px，全部保持 400 字重，相邻层级差仅 0.5px。行内代码改为 0.88em（约 12.32px）无边框紧凑胶囊，实测高度 16.44px 仍小于 23px 正文行框；深蓝无下划线文件链接、中性灰工具行、单行融合与 340ms 收起、Antigravity 经典路径均保留。

## 做完了什么

**升级字体栈与渲染质感。** `main.css` 的 `--font-sans` / `--app-font-family`、`native-chat-appearance-style.ts` 的 `NATIVE_CHAT_SYSTEM_FONT_FAMILY` 以及 `app-font-family.ts` 的默认回退链统一改为 `"SF Pro Text", -apple-system, BlinkMacSystemFont, "Inter Variable", "PingFang SC", "Hiragino Sans GB", "Segoe UI", system-ui, sans-serif`；`--font-mono` 显式首选 `'SF Mono'`。`body` 与 `.native-chat-appearance` 启用 `-webkit-font-smoothing: antialiased`、`-moz-osx-font-smoothing: grayscale` 与 `text-rendering: optimizeLegibility`，并为 Chromium 中会重置渲染模式的按钮活动行补上 `optimizeLegibility`。字距分层为正文 `-0.011em`（14px 下 `-0.154px`）、Markdown 标题 `-0.015em`（16px 二级标题下 `-0.24px`）、活动流摘要 `-0.005em`（13px 下 `-0.065px`）。`app-font-family.test.ts` 已同步更新到新字体栈。

**浅色采用清晰暖炭黑，深色保持柔和锐利。** 浅色主题新增 `--chat-foreground-ink: #141210` 并以 96% 比例混入聊天画布，实测正文颜色为 `color(srgb 0.115294 0.107765 0.100235)`（约 `rgb(29, 27, 26)`），相比上一版 `rgb(34, 34, 34)` 更深且带克制暖调；深色保持 90% 混合，实测 `color(srgb 0.858431 0.858431 0.877255)`（约 `rgb(219, 219, 224)`）。终端匹配与插件主题匹配时 `--chat-foreground-ink` 回退为 `var(--chat-source-foreground)`，不覆盖终端或插件提供的主题前景色。

**字号收敛为紧凑四级，主次靠字族与灰度。** `main.css` 与 `native-chat-appearance.css` 的令牌调整为：正文 14px / 23px；`text-chat-summary` 13px / 19px；`text-chat-preview` 12.5px / 18.5px；`text-chat-command` 12px / 17.5px。`nativeChatLineHeightPx` 按 1.65 比例计算（14px 下四舍五入为 23px）。此前从正文到命令的落差为 3.5px（15 → 11.5px），现在最大只差 2px（14 → 12px），摘要与预览仅差 0.5px。`WorkLogButton` 按钮本身也带 `text-chat-summary`，确保摘要行 `-0.005em` 字距严格按 13px 计算；预览区最大高度同步为三行 12.5px 预览加内边距，实测 63.5px。

| 层次       | 组件                                                     | 字号              | 行高             | 字重 | 字距 / 颜色                                                         |
| ---------- | -------------------------------------------------------- | ----------------- | ---------------- | ---- | ------------------------------------------------------------------- |
| 聊天正文   | `.native-chat-markdown`、`NativeChatAssistantMessageRow` | 14px              | 23px（1.65）     | 400  | `-0.011em`；浅色暖炭黑 96%，深色 90%                                |
| 行内代码   | `.native-chat-markdown code`                             | 12.32px（0.88em） | 16.63px（1.35）  | 400  | 继承正文；无边框、10% 背景胶囊                                      |
| 活动摘要行 | `WorkLog.tsx`、`NativeChatTurnActivityLine`              | 13px              | 19px（1.4615）   | 400  | `-0.005em`；`text-chat-foreground-faint`                            |
| 实时预览行 | `NativeChatActivityPreview`、`NativeChatToolLine`        | 12.5px            | 18.5px（1.48）   | 400  | 常规字距；`text-chat-foreground-faint`                              |
| 命令/明细  | `NativeChatActivityPreview`、`NativeChatToolLine`        | 12px              | 17.5px（1.4583） | 400  | 等宽 SF Mono；`text-chat-foreground-faint` / `text-chat-foreground` |

**行内代码与命令行再平衡。** `native-chat-markdown.css` 的行内代码改为固定 `font-size: 0.88em`（14px 正文下 12.32px）、`border: 0`、`border-radius: 0.25rem`、`padding: 0.1em 0.35em`、`line-height: 1.35`，保留 `box-decoration-break: clone`；实测内边距 `1.232px 4.312px`，胶囊高度 16.44px，小于正文行高 23px，不再撑高行距。行内代码不再读取已删除的 `--chat-inline-code-ratio`，改为与 T3 Code 一样相对所在句子缩放。预览命令、展开明细命令与时间元信息统一使用 `text-chat-command` 12px 等宽 SF Mono，视觉大小与 12.5px 预览行基本齐平。

**收口上一轮两条 P2。** `WorkLog.tsx` 中 `wrapLabel` 为 true 时，内层 flex 与组件一起切换到 `items-start`；`native-chat-appearance-style.ts` 中 `--chat-inline-code-mix` 的浅色值从 8% 统一为 10%，与 `main.css` 的根与暗色定义一致。

## 上游源码对照表

对照固定提交：T3 Code `pingdotgg/t3code@92101d640217c40f0f7f32e76836700deb173ac5`（MIT，Copyright 2026 T3 Tools Inc.），Orca `stablyai/orca@7803a6c4e23f815aa872e7a849497baf8b45993c`（MIT）。仓库内保留原许可，来源已登记到 `docs/source-provenance.md`。方案 B 在 T3 Code / Orca 基线上按主人审阅意见再次收敛字号与字体栈，下表同时记录上游取值与本次落地值。

| 项目           | T3 Code / Orca 上游                                                                                                               | Tavro 落地（方案 B）                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 无衬线字体栈   | T3 Code：`-apple-system, BlinkMacSystemFont, "Inter Variable", "Segoe UI", system-ui, sans-serif`；Orca 继承 `--chat-font-family` | `"SF Pro Text", -apple-system, BlinkMacSystemFont, "Inter Variable", "PingFang SC", "Hiragino Sans GB", "Segoe UI", system-ui, sans-serif` |
| 等宽字体栈     | T3 Code：`ui-monospace, "SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace`                               | `'SF Mono'` 显式首选，保留 `ui-monospace`、Menlo、Consolas、Liberation Mono 回退                                                           |
| 正文字号与行高 | T3 Code `text-sm leading-relaxed`（14px / 1.625）；Orca 默认 `--text-sm: 0.875rem`                                                | 14px / 23px（1.65），与 T3 Code 同为 14px，行高略增到主人指定的 23px                                                                       |
| 正文颜色       | T3 Code `text-foreground/[90%+boost]`；Orca 聊天对比度设置                                                                        | 浅色暖炭黑 `#141210` 96% 混合，深色 90% 混合；对比度设置两端保持                                                                           |
| 行内代码       | T3 Code：`0.85em`、`0.1em 0.35em` 内边距、`0.25rem` 圆角、10% 前景背景、无可见边框                                                | 沿用胶囊尺寸与 10% 背景，字号按方案 B 调为 `0.88em`（约 12.32px），`border: 0`，高度不撑开正文行距                                         |
| 粗体与标题     | T3 Code `.chat-markdown strong { font-weight: 700 }`                                                                              | 粗体 700，标题 600，字距 `-0.015em`                                                                                                        |
| 摘要行         | T3 Code `WorkLog.tsx` 单行；Orca `NativeChatTurnActivityLine.tsx` 无局部加粗                                                      | 13px / 19px / 400，`-0.005em` 字距，整行统一字重                                                                                           |
| 预览与命令     | T3 Code 代码字号分离；Orca `NativeChatToolLine.tsx` 动词 `text-xs`、目标 `text-chat-code`                                         | 预览与展开明细 12.5px / 18.5px；命令与元信息 12px / 17.5px 等宽 SF Mono，均 400                                                            |
| 颜色语义       | `--foreground`、`--muted-foreground`、`--secondary-label`；Orca `text-chat-foreground-faint`                                      | 统一沿用聊天画布 token，主次通过暖炭黑与柔和次级灰拉开                                                                                     |

## 没做完什么

**没有启动完整 Electron 桌面窗口做端到端验收。** 字体、字号、行高、字重、字距、颜色、对比度与截图来自无头 Chromium 组件夹具和计算样式断言；真实桌面窗口中的历史滚动、长会话虚拟列表和远程会话没有逐项实机点击。

**没有运行全量 `pnpm check:changed` 或打包。** 本次执行了相关 Vitest、Web 类型检查、全部改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings`，以及更新的排版验证脚本；没有构建安装包、没有推送远端、没有修改 `/Applications/Tavro.app`。

**运行环境差异。** 本机可用 Node 为 `v26.12.1`（`/opt/homebrew/bin/node`，仓库 `.nvmrc` 为 `24.22.3`），依赖由本机 pnpm 12.18.0 离线安装；上述检查与截图均在该 Node 会话下完成。

## 证据

### 测试与门禁

相关 9 个 Vitest 测试文件共 52 项全部通过；`npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false` 退出码 0；全部改动文件 `oxfmt --check` 通过；改动 TS/TSX/脚本 `oxlint --deny-warnings` 退出码 0。完整输出见 [gates.txt](assets/2026-12-17-chat-typography-t3code-orca-reuse/gates.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/appearance/app-font-family.test.ts \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/p3-mixed-history-regression.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  src/shared/native-chat/tools/native-chat-tool-run-sentence.test.ts \
  --maxWorkers=2
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
./node_modules/.bin/oxfmt --check <全部改动文件>
./node_modules/.bin/oxlint --deny-warnings <改动 TS/TSX/脚本>
```

### 无头 Chromium 实测样式

`config/scripts/component-fixtures/verify-chat-typography.mjs` 在明暗双主题下断言计算样式，原始指标见 [verification.txt](assets/2026-12-17-chat-typography-t3code-orca-reuse/verification.txt)。本轮实测值如下：

- 正文：14px / 23px（1.643）/ 400，粗体 700；字距 `-0.154px`（`-0.011em`）；标题 16px 下字距 `-0.24px`（`-0.015em`）；字体栈以 `"SF Pro Text"` 开头并包含 `"PingFang SC"`、`"Hiragino Sans GB"`；`-webkit-font-smoothing: antialiased`，`text-rendering: optimizelegibility`。
- 正文颜色：浅色 `color(srgb 0.115294 0.107765 0.100235)`，通道 R > G > B，为暖炭黑；深色 `color(srgb 0.858431 0.858431 0.877255)`；两者对比度均大于 7:1。
- 行内代码：12.32px / 16.63px / 400，`border: 0`，圆角 4px，内边距 `1.232px 4.312px`，高度 16.44px，小于列表行高 23px，未撑高行距。
- 活动流摘要行：13px / 19px / 400，字距 `-0.065px`（`-0.005em`）；摘要头内所有文本节点均为 `13px/400/-0.065px`；纯思考摘要行同样为 13px / 19px / 400 / `-0.065px`。
- 实时预览：思考与读取行 12.5px / 18.5px / 400，命令 12px / 17.5px / 400，`optimizelegibility`；预览区最大高度 63.5px。
- 展开明细：工具行 12.5px / 18.5px / 400，命令与元信息 12px / 17.5px / 400，`optimizelegibility`。
- 层次与字重：正文 14px > 摘要 13px > 预览 12.5px > 命令 12px，摘要与命令仅差 1px，预览与命令仅差 0.5px；所有层级均为 400 字重，无局部加粗。
- 保留路径：Antigravity 经典夹具仍存在 `[data-antigravity-tool-run="true"]`，且不渲染融合预览 `[data-native-chat-activity-preview]`。

### 截图

同一组示例夹具在 760 CSS 像素宽、2 倍像素密度下渲染，示例文案包含中英文混排正文、多个行内代码、活动流摘要「正在运行 110 条命令、读取 7 个文件 · 10m 4s」、思考/命令/读取三行预览和展开明细。

| 对比                      | 浅色                                                                                                                             | 深色                                                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 本轮精调前（`c4edf06e7`） | [精调前浅色](assets/2026-12-17-chat-typography-t3code-orca-reuse/before-b/native-chat__NativeChatTypography--showcase.light.png) | [精调前深色](assets/2026-12-17-chat-typography-t3code-orca-reuse/before-b/native-chat__NativeChatTypography--showcase.dark.png) |
| 本轮方案 B 最终           | [最终浅色](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.light.png)            | [最终深色](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.dark.png)            |
| 首轮改造前（15px 原样式） | [首轮前浅色](assets/2026-12-17-chat-typography-t3code-orca-reuse/before/native-chat__NativeChatTypography--showcase.light.png)   | [首轮前深色](assets/2026-12-17-chat-typography-t3code-orca-reuse/before/native-chat__NativeChatTypography--showcase.dark.png)   |

本轮方案 B 最终浅色：

![最终浅色排版](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.light.png)

本轮方案 B 最终深色：

![最终深色排版](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.dark.png)

既有活动流四状态夹具在方案 B 下的明暗截图也重新生成并保存在同目录，包括进行中三行预览、完成收起、展开明细和 Antigravity 经典路径。

### 状态稳定性

本次未修改任何 Zustand 或 `useSyncExternalStore` 选择器；`native-chat-appearance-style.ts` 继续使用既有的 `useShallow(selectNativeChatAppearanceSettings)`，返回对象结构未新增字段并在终端/插件匹配时补充 `--chat-foreground-ink`，组件 Hook 调用顺序不变。改动文件检索 `useSyncExternalStore`、`useStore(`、`zustand`、`useShallow` 仅命中既有 `useShallow` 导入与调用。

## 需要你决定的问题

**是否推送当前分支并合入主线。** 本地提交、测试、计算样式断言与明暗截图均已就绪；按任务要求保留在本地分支 `cDragonFly69/feat-chat-typography-t3code-orca-reuse` 等待你查看截图后确认。

## 怎么自己复核

在仓库根目录执行：

```sh
git status --short
git log -2 --oneline
TAVRO_FIXTURES_BROWSER="/Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/verify-chat-typography.mjs
TAVRO_FIXTURES_BROWSER="/Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/fixtures-shot.mjs 'native-chat/NativeChatTypography:showcase' --theme both --scale 2 \
  --out docs/reports/assets/2026-12-17-chat-typography-t3code-orca-reuse
```

脚本结束时会停止夹具服务。修改关键样式后若复用已运行的夹具服务，需先执行 `fixtures-shot.mjs --stop` 再重新截图，避免读到旧模块缓存。

## 参考

- T3 Code 固定提交：<https://github.com/pingdotgg/t3code/tree/92101d640217c40f0f7f32e76836700deb173ac5>
- Orca 固定提交：<https://github.com/stablyai/orca/tree/7803a6c4e23f815aa872e7a849497baf8b45993c>
- T3 Code MIT 许可：`resources/licenses/t3-code/LICENSE`
- 原生聊天排版规范：`docs/styleguide/native-chat.md`
- 来源登记：`docs/source-provenance.md`
