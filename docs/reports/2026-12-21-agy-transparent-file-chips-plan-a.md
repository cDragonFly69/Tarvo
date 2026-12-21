# Antigravity 工具行与正文文件胶囊改为极简透明无底色（方案 A）

日期：2026-12-21
范围：`cDragonFly69/rust-all-fixes-and-perf-integration`（`b955e1e31`）上的 Antigravity 文件胶囊视觉样式，覆盖经典工具行、差异卡片与正文 Markdown 文件链接
结论：Antigravity 文件胶囊在默认态已完全透明无底色、无边框，仅在悬停时浮现极淡底色并提亮；门禁、定向测试与四视图冒烟全部通过，已提交到当前隔离分支，未推送、未打包。

## 1. 一句话结论

Antigravity 工具行、差异卡片和正文中的文件引用现在默认完全透明、无边框，只保留语言图标、等宽文件名与差异计数，鼠标悬停时才出现轻微底色和文字提亮。当前改动已完成静态检查与测试并提交在隔离分支，可以直接进入只读审查；尚未合入主集成分支、打包或覆盖安装。

## 2. 做完了什么

**Antigravity 文件胶囊默认态变为透明无边框。** 工具行与差异卡片共用新的 `AntigravityFilePill` 组件，去掉原来的灰底与厚边框，收紧为 `px-1 py-0.5`、`gap-1`、`rounded` 和 12px 等宽文件名；正文 Markdown 文件链接同步去掉底色与边框，改用同一套颜色与字号令牌。文件名文字和悬停色分别由浅色 `#475569` / `#1e293b` 与暗色 `#cbd5e1` / `#f1f5f9` 控制，右侧 `+N` / `-N` 保持原有淡绿与淡红。

**悬停反馈改为极淡底色与文字提亮。** 浅色悬停底色为 `rgba(15, 23, 42, 0.05)`，暗色为 `rgba(255, 255, 255, 0.07)`；工具行与差异卡片使用 `transition-colors duration-150`，正文胶囊使用 140ms 平滑缓动，均无步进或降帧处理。工具行中动词与文件胶囊的间距从 `gap-2` 收紧到 `gap-1.5`，视觉上更紧凑。

**改动严格限制在 Antigravity 路径。** 正文胶囊样式继续通过 `[data-native-chat-agent='antigravity']` 与 `antigravity-cli` 选择器隔离，`NativeChatToolFileTarget` 仅新增可选的 `tone="inherit"`，Claude、Codex、DeepSeek 等其它 Agent 保持原样式；没有新增 Zustand 或 `useSyncExternalStore` selector，不存在 React #185 风险。

文件改动：`src/renderer/src/components/native-chat/antigravity/AntigravityFilePill.tsx`（新增）、`antigravity-chat-tokens.css`、`antigravity-phase1.test.tsx`、`NativeChatClassicToolLine.tsx`、`NativeChatDiffCard.tsx`、`NativeChatToolFileTarget.tsx`。

## 3. 没做完什么

**没有执行 `git push`、打包或覆盖安装。** 按要求改动只提交在当前隔离工作区分支；需要独立只读审查通过后，再统一合入主集成分支、四视图冒烟与打包。

**没有在真实 Electron 窗口中人工逐项悬停验收。** 本次使用离屏组件夹具检查了浅色与深色静态渲染，悬停样式由 CSS 规则与单元测试验证；实际鼠标悬停观感仍需合入打包后在应用窗口确认。

## 4. 证据

### 测试

定向 Vitest 共 8 个测试文件 73 项全部通过，其中 `antigravity-phase1.test.tsx` 覆盖工具行与差异卡片胶囊的透明类名、悬停令牌类名以及 `antigravity-chat-tokens.css` 的浅色/暗色令牌与 Markdown 胶囊悬停规则；`workbench-render-smoke.test.tsx` 4/4 通过。`tc:web`、改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
./node_modules/.bin/oxlint --deny-warnings \
  src/renderer/src/components/native-chat/antigravity/AntigravityFilePill.tsx \
  src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatClassicToolLine.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.tsx \
  src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard.tsx
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/native-chat/WorkerMentionChip.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/p3-mixed-history-regression.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

输出记录见[类型检查](assets/2026-12-21-agy-transparent-file-chips-plan-a/tc-web.txt)、[lint 与格式](assets/2026-12-21-agy-transparent-file-chips-plan-a/static-checks-lint-fmt.txt)与[定向测试](assets/2026-12-21-agy-transparent-file-chips-plan-a/tests-targeted.txt)。

### 截图

组件夹具离屏渲染截图（2x 缩放）。截图证明浅色与深色下工具行、差异卡片和正文文件胶囊都不再带默认底色与边框；不证明真实应用窗口中的鼠标悬停效果。

![浅色主题下的 Antigravity 聊天夹具](assets/2026-12-21-agy-transparent-file-chips-plan-a/native-chat__NativeChatAntigravityPhase1--phase1.light.png)

![深色主题下的 Antigravity 聊天夹具](assets/2026-12-21-agy-transparent-file-chips-plan-a/native-chat__NativeChatAntigravityPhase1--phase1.dark.png)

另有两张正文文件链接夹具截图：[浅色](assets/2026-12-21-agy-transparent-file-chips-plan-a/native-chat__NativeChatAntigravityPhase1--filePathsInProse.light.png)与[深色](assets/2026-12-21-agy-transparent-file-chips-plan-a/native-chat__NativeChatAntigravityPhase1--filePathsInProse.dark.png)。

## 5. 怎么自己复核

在仓库根目录执行，先确保 `node_modules` 可用（本工作区链接到共享安装目录）。截图命令会把 PNG 输出到 `docs/reports/assets/2026-12-21-agy-transparent-file-chips-plan-a/`。

```sh
git checkout cDragonFly69/feat-agy-transparent-file-chips-plan-a
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
node config/scripts/component-fixtures/fixtures-shot.mjs 'native-chat/NativeChatAntigravityPhase1:*' \
  --theme both --scale 2 --out docs/reports/assets/2026-12-21-agy-transparent-file-chips-plan-a
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 组件夹具说明：`docs/agents-md-refs/component-fixtures.md`
- Antigravity 初版界面报告：`docs/reports/2026-12-21-restore-antigravity-phase1-and-fix-history-steps.md`
- 防回归契约：`docs/bug-checklist.md` 第 1217、1226 行（保留 `data-antigravity-file-pill` 契约属性与丝滑 CSS 动效）

---

改动与报告均提交在本地分支 `cDragonFly69/feat-agy-transparent-file-chips-plan-a`，未执行 `git push`，未打包或覆盖安装。
