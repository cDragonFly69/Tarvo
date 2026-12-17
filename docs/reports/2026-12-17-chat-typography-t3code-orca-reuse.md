# 聊天正文与活动流排版对齐 T3 Code 与 Orca

日期：2026-12-17
范围：原生聊天 Markdown 正文、行内代码胶囊、活动流摘要行、实时预览行与展开态工具行
结论：已按 T3 Code 与 Orca 的字体栈、字号阶梯和行高重做聊天排版，四层层次在明暗双主题下可复现验证；本地提交在独立分支，未推送、未打包、未修改 `/Applications/Tavro.app`。

## 一句话结论

聊天正文现在采用 T3 Code 的 `text-sm leading-relaxed`（默认 14px、行高 23px、深色主文字 90% 对比度），行内代码回到 12px（0.85em）无边框紧凑胶囊；活动流拆成 13px 摘要、12px 预览与 11.5px 等宽命令三级，全部统一为 400 字重。原先 15px/13px 的默认字号与局部加粗造成的松散和割裂已消除，深蓝无下划线文件链接、中性灰工具行、单行融合与 340ms 收起、Antigravity 经典路径均保留。

## 做完了什么

**正文与行内代码对齐 T3 Code / Orca。** `native-chat-appearance.css` 的默认正文从 15px 改为 T3 Code 与 Orca 的 14px（`0.875rem`），行高按 T3 Code `leading-relaxed` 的 1.625 比例随字号计算（14px 下为 23px，比例 1.643），并恢复 Orca 的 `.native-chat-markdown.text-sm` 行高规则。`native-chat-appearance-style.ts` 的正文对比度基准从 88% 提到 T3 Code 的 90%，正文颜色在浅色从 `rgb(40,40,40)` 提升到 `rgb(34,34,34)`，深色保持 90% 混合的锐利前景。默认代码字号同步从 13px 改为 T3 Code 与 Orca 的 12px，设置页代码字号默认值也改用共享常量，避免此前硬编码与共享默认值不一致。

**行内代码改为 T3 Code 式芯片。** `native-chat-markdown.css` 直接采用 T3 Code `.chat-markdown :not(pre) > code` 的规格：`font-size: 0.85em`（14px 正文下为 12px）、`padding: 0.1em 0.35em`、`border-radius: 0.25rem`、`border: 1px solid transparent`、`box-decoration-break: clone`，背景混合度对齐 10%。同时为代码设置 1.35 行高，并在 `pre code` 中继承外层行高，实测胶囊高度 18.375px，小于正文行框 23px，不再撑高行距。Markdown 粗体字重改为 T3 Code 的 700，标题保持 600。

**活动流建立四级字号层次并统一字重。** `main.css` 的 `@theme` 与 `native-chat-appearance.css` 新增三个随界面字号缩放的活动流阶梯：`text-chat-summary`（13px / 1.45）、`text-chat-preview`（12px / 1.5）、`text-chat-command`（11.5px / 1.45），并登记到 `class-names.ts` 的 tailwind-merge 字号列表。默认设置从 15px/13px 改为 14px/12px 后，现有 `text-sm`、`text-xs`、`text-2xs`、`text-3xs` 阶梯在默认值下为 14/12/11/10px，与 T3 Code 的 `text-sm`/`text-xs`/`text-2xs`/`text-3xs` 一致。

**摘要行与预览逐级收敛。** `WorkLog.tsx` 的 `WorkLogLine` 改用 `text-chat-summary font-normal`，摘要行不再混入任何 `font-medium`；图标改为 24px 居中槽位，与 `ps-8` 的预览对齐保持一致。`NativeChatTurnActivityLine` 的非 Gemini 分支把外框、标签与耗时统一为 13px/400 字重，去掉了原先标签 `font-medium`、耗时 `font-normal` 的割裂，并把行高从 `min-h-7` 收到 `min-h-6`。`NativeChatActivityPreview` 的思考与工具预览行改为 12px/400，命令目标用 11.5px 等宽字体；`NativeChatToolLine` 展开明细的行字号改为 12px，命令与元信息改为 11.5px 等宽，行最小高度从 26px 收到 24px。预览区最大高度改为按三行 12px 预览加内边距计算，实测 62px。Gemini/Antigravity 分支和三套 classic 组件未改。

| 层次       | 组件                                                     | 字号   | 行高             | 字重 | 颜色 token                                            |
| ---------- | -------------------------------------------------------- | ------ | ---------------- | ---- | ----------------------------------------------------- |
| 聊天正文   | `.native-chat-markdown`、`NativeChatAssistantMessageRow` | 14px   | 23px（1.643）    | 400  | `text-chat-foreground`（90% 前景混合）                |
| 行内代码   | `.native-chat-markdown code`                             | 12px   | 16.2px（1.35）   | 400  | `--chat-inline-code-foreground` / `--chat-foreground` |
| 活动摘要行 | `WorkLog.tsx`、`NativeChatTurnActivityLine`              | 13px   | 18.85px（1.45）  | 400  | `text-chat-foreground-faint`                          |
| 实时预览行 | `NativeChatActivityPreview`                              | 12px   | 18px（1.5）      | 400  | `text-chat-foreground-faint`                          |
| 命令/明细  | `NativeChatActivityPreview`、`NativeChatToolLine`        | 11.5px | 16.675px（1.45） | 400  | `text-chat-foreground-faint` / `text-chat-foreground` |

## 上游源码对照表

对照固定提交：T3 Code `pingdotgg/t3code@92101d640217c40f0f7f32e76836700deb173ac5`（MIT，Copyright 2026 T3 Tools Inc.），Orca `stablyai/orca@7803a6c4e23f815aa872e7a849497baf8b45993c`（MIT）。仓库内保留原许可，来源已登记到 `docs/source-provenance.md`。

| 项目           | T3 Code 源码                                                                                                                 | Orca 源码                                                                                                         | Tavro 落地                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 无衬线字体栈   | `index.css` `@theme --font-sans`: `-apple-system, BlinkMacSystemFont, "Inter Variable", "Segoe UI", system-ui, sans-serif`   | 已有字体 token，聊天根继承 `--chat-font-family`                                                                   | 沿用全局 `--font-sans` 与聊天跟随终端字体                   |
| 等宽字体栈     | `index.css` `@theme --font-mono`: `ui-monospace, "SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace` | 已有终端/编辑器字体栈                                                                                             | 沿用 `--font-mono` 与代码编辑器字体                         |
| 正文字号与行高 | `ChatMarkdown.tsx` 根类 `text-sm leading-relaxed`（14px / 1.625）                                                            | `native-chat-appearance.css` `--text-sm: var(--chat-font-size, 0.875rem)` 与 `.native-chat-markdown.text-sm` 规则 | 默认 14px，`nativeChatLineHeightPx` 按 1.625 计算为 23px    |
| 正文颜色       | `ChatMarkdown.tsx` `text-foreground/[calc(90%+var(--appearance-contrast-boost)/10)]`                                         | 聊天对比度设置体系                                                                                                | `nativeChatContrastMix` 基准 88% → 90%，CSS 回退同步        |
| 行内代码       | `index.css` `.chat-markdown :not(pre) > code`: 10% 前景背景、透明边框、`0.25rem` 圆角、`0.1em 0.35em` 内边距、`0.85em` 字号  | 已有行内代码 token；默认代码字号 `0.75rem`                                                                        | 应用相同尺寸节奏，背景混合 10%，12px / 0.85em，去掉可见边框 |
| 粗体           | `index.css` `.chat-markdown strong { font-weight: 700 }`                                                                     | 保留现有 Markdown 渲染                                                                                            | 粗体 600 → 700，标题保持 600                                |
| 段落与列表间距 | `index.css` `.chat-markdown p/ul/ol { margin: 0.65rem 0 }`、`li + li { margin-top: 0.25rem }`                                | 12px 间距体系                                                                                                     | 沿用 `my-2.5`（10px）与 `space-y-0.75`                      |
| 摘要行         | `WorkLog.tsx` `WorkLogLine` 单行、无局部加粗                                                                                 | `NativeChatTurnActivityLine.tsx` 标签统一 `text-chat-foreground`，无 `font-medium`                                | 13px/400 单字重摘要行，图标 24px 居中槽位                   |
| 预览与命令     | `index.css` 三级字号阶梯与 `.chat-markdown` 代码字号分离                                                                     | `NativeChatToolLine.tsx` 动词 `text-xs`、目标 `text-chat-code`                                                    | 预览 12px、命令 11.5px、展开明细行 12px，均 400 字重        |
| 颜色语义       | `--foreground`、`--muted-foreground`、`--secondary-label`                                                                    | `text-chat-foreground-faint` / `text-chat-foreground`                                                             | 统一沿用聊天画布 token，工具行保持中性灰                    |

## 没做完什么

**没有启动完整 Electron 桌面窗口做端到端验收。** 字号、行高、字重、颜色、对比度与截图来自无头 Chromium 组件夹具和计算样式断言；真实桌面窗口中的历史滚动、长会话虚拟列表和远程会话没有逐项实机点击。

**没有运行全量 `pnpm check:changed` 或打包。** 本次执行了相关 Vitest、Web 类型检查、全部改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings`，以及新增的排版验证脚本；没有构建安装包、没有推送远端、没有修改 `/Applications/Tavro.app`。

**运行环境差异。** 本机可用 Node 为 `v26.12.1`（`/opt/homebrew/bin/node`，仓库 `.nvmrc` 为 `24.22.3`），依赖由本机 pnpm 12.18.0 离线安装；上述检查与截图均在该 Node 会话下完成。

## 证据

### 测试与门禁

相关 8 个 Vitest 测试文件共 50 项全部通过；`npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false` 退出码 0；全部改动文件 `oxfmt --check` 通过；改动 TS/TSX/脚本 `oxlint --deny-warnings` 退出码 0。完整输出见 [gates.txt](assets/2026-12-17-chat-typography-t3code-orca-reuse/gates.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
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

新增 `config/scripts/component-fixtures/verify-chat-typography.mjs` 对示例夹具在明暗双主题下断言计算样式，并把原始指标写入 [verification.txt](assets/2026-12-17-chat-typography-t3code-orca-reuse/verification.txt)。主要实测值如下：

- 聊天正文：14px / 23px（1.643）/ 400，粗体 700；浅色 `color(srgb 0.135 0.135 0.135)`，深色 `color(srgb 0.858 0.858 0.877)`，正文对比度大于 7:1。
- 行内代码：12px / 16.2px / 400，内边距 `1.2px 4.2px`，圆角 4px，边框透明；胶囊高度 18.375px，小于列表行高 23px，未撑高行距。
- 活动流摘要行：13px / 18.85px / 400，摘要头内所有文本节点均为 `13px/400`；纯思考摘要行标签也是 `13px/400`。
- 实时预览：思考与读取行 12px / 18px / 400，命令 11.5px / 16.675px / 400；预览区最大高度 62px。
- 展开明细：工具行 12px / 18px / 400，命令与时间元信息 11.5px / 400。
- 字重与层次：正文 14px > 摘要 13px > 预览 12px > 命令 11.5px；摘要与预览无局部加粗。
- 保留路径：Antigravity 经典夹具仍存在 `[data-antigravity-tool-run="true"]`，且不渲染融合预览 `[data-native-chat-activity-preview]`。

### 截图

同一组示例夹具在 760 CSS 像素宽、2 倍像素密度下分别用旧样式和改造后样式渲染，示例文案包含中英文混排正文、多个行内代码、活动流摘要「正在运行 110 条命令、读取 7 个文件 · 10m 4s」、思考/命令/读取三行预览和展开明细。

| 主题 | 改造前                                                                                                                         | 改造后                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 浅色 | [改造前浅色](assets/2026-12-17-chat-typography-t3code-orca-reuse/before/native-chat__NativeChatTypography--showcase.light.png) | [改造后浅色](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.light.png) |
| 深色 | [改造前深色](assets/2026-12-17-chat-typography-t3code-orca-reuse/before/native-chat__NativeChatTypography--showcase.dark.png)  | [改造后深色](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.dark.png)  |

改造后浅色：

![改造后浅色排版](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.light.png)

改造后深色：

![改造后深色排版](assets/2026-12-17-chat-typography-t3code-orca-reuse/native-chat__NativeChatTypography--showcase.dark.png)

既有活动流四状态夹具在改造后的明暗截图也保存在同目录，包括进行中三行预览、完成收起、展开明细和 Antigravity 经典路径；改造前版本对照上一轮 [时间线单行预览报告](2026-12-17-timeline-single-line-preview-auto-collapse.md)。

### 状态稳定性

本次未修改任何 Zustand 或 `useSyncExternalStore` 选择器；`native-chat-appearance-style.ts` 继续使用既有的 `useShallow(selectNativeChatAppearanceSettings)`，返回对象结构未新增字段，组件 Hook 调用顺序不变。改动文件检索 `useSyncExternalStore`、`useStore(`、`zustand`、`useShallow` 仅命中既有 `useShallow` 导入与调用。

## 需要你决定的问题

**是否推送当前分支并合入主线。** 本地提交、测试、计算样式断言与明暗截图均已就绪；按任务要求保留在本地分支 `cDragonFly69/feat-chat-typography-t3code-orca-reuse` 等待你查看截图后确认。

## 怎么自己复核

在仓库根目录执行：

```sh
git status --short
git log -1 --oneline
git diff HEAD~1 --stat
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
