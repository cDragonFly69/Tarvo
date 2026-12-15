# 默认窗口尺寸、T3 Code 排版令牌与图标描边微调报告

日期：2026-12-15
范围：默认窗口打开尺寸、全局字体与排版令牌、默认图标描边
结论：三项改动已完成并通过类型检查、格式检查与目标单测，改动只保留在当前隔离工作区的本地提交中。

## 1. 一句话结论

Tavro 首次打开时的默认窗口现在与 Claude.app 一致，为 1200×800 并受主屏工作区约束，用户手动缩放后的窗口尺寸记忆保留不变。全局字体与排版令牌补齐了 T3 Code 的细字号阶梯与残留硬编码字体，默认 lucide 图标描边降为 1.75。既有顶栏、侧边栏、底栏、Bot 页面、任务详情、思考时间轴、已排队托盘、像素伙伴和 Toast 均未改动。

## 2. 做完了什么

**默认窗口尺寸与 Claude.app 一致。** 只读检查本机 `/Applications/Claude.app` 主进程包后确认，Claude.app 首次打开使用 1200×800 的默认窗口并按主屏工作区裁剪，最小尺寸为 600×400；本机 `~/Library/Application Support/Claude/window-state.json` 中保留的 1314×731 是用户手动调整后的存档。Tavro 在 [createMainWindow.ts](../src/main/window/createMainWindow.ts) 中把首次启动默认尺寸从铺满工作区改为 1200×800 并用 `Math.min` 约束到主屏工作区，已保存的 `windowBounds` 分支和最小尺寸 600×400 均保持不变。

**全局排版令牌对齐 T3 Code。** 核对 T3 Code `apps/web/src/index.css` 后确认，Tavro 的全局无衬线/等宽字体栈、`letter-spacing: normal`、`antialiased` 平滑和 2xs/3xs 字号阶梯已在前序提交中与上游一致。本次在 [main.css](../src/renderer/src/assets/main.css) 补上上游的 `--text-4xs`（8px / 行高 1）与 `--text-5xs`（7px / 行高 1），并在 [class-names.ts](../src/renderer/src/lib/class-names.ts) 注册这两个字号；同时清除了 emoji 选择器里残留的 `Geist` 字体声明，以及编辑器路径栏和终端标题输入框里两份旧的硬编码等宽字体栈，统一改为 `var(--font-sans)` / `var(--font-mono)`。字体设置说明同步更新在 [STYLEGUIDE.md](../STYLEGUIDE.md)。

**默认图标描边轻量化。** 采用 T3 Code 在 base 层声明的 `:where(svg.lucide[stroke-width="2"]) { stroke-width: 1.75; }` 规则，放在 [main.css](../src/renderer/src/assets/main.css) 的 `@layer base` 中。未显式指定 `strokeWidth` 的 lucide 图标统一使用 1.75 描边，组件里显式写的 `strokeWidth` 工具类仍然优先；本次没有修改任何图标尺寸、控件布局或交互。

**来源登记。** 新增的 T3 Code 排版令牌与图标规则继续沿用 `pingdotgg/t3code@6d4264cdb8f3f19e0e4ca8f1b53cfffc1d3fb53e`（MIT，Copyright 2026 T3 Tools Inc.），已登记到 [docs/source-provenance.md](../source-provenance.md)。Claude.app 只读取了默认尺寸与最小尺寸数值，没有复制其源码。

## 3. 没做完什么

**没有重新打包或安装应用。** 任务要求不打包、不修改 `/Applications/Tavro.app` 或 `/Applications/Claude.app`，因此当前磁盘上的已安装应用不会包含本次改动；需要新包时请在后续打包任务中构建。

**没有在真实窗口中启动测量默认尺寸。** 窗口尺寸通过主进程源码核对与 Claude.app 包内常量比对确认，没有在隔离显示器上实际启动 Electron 窗口读取 `BrowserWindow.getBounds()`；截图证据全部来自现有 component fixtures。

**没有推送远端。** 按任务要求在隔离工作区仅做本地提交。

## 4. 证据

### 测试与检查

以下检查均以 `PATH=/tmp/tavro-pnpm-bin:$PATH` 调用本机 pnpm 12.18.0 执行，退出码均为 0。

- `pnpm tc:node` 退出码 0，无错误输出。
- `pnpm tc:web` 退出码 0，无错误输出。
- `pnpm exec oxfmt --check` 检查本次 5 个代码文件与 3 个文档文件全部通过；`pnpm check:changed` 首次运行指出的报告 Markdown 格式问题已修复。
- `pnpm exec oxlint src/main/window/createMainWindow.ts src/renderer/src/lib/class-names.ts` 0 warning、0 error。
- `pnpm test src/renderer/src/app-shell/appearance/app-font-family.test.ts --maxWorkers=2`：1 个测试文件、1 个测试通过，耗时 377ms。
- `pnpm check:changed --base=HEAD` 首次运行 39 项检查中 17 项失败：`format` 仅因本报告 Markdown 未格式化，修复后复查通过；其余 16 项为仓库既有 ratchet 基线、本地化目录与导入边界失败。其中 `main-blocking-helper-ratchet` 报 `createMainWindow.ts` 有 3 处阻断辅助调用而基线允许 2 处，这 3 处调用在 `HEAD` 中已存在，本次只调整了默认窗口宽高。

```sh
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm tc:node
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm tc:web
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm exec oxfmt --check src/main/window/createMainWindow.ts src/renderer/src/assets/main.css src/renderer/src/assets/rich-markdown-editor.css src/renderer/src/assets/terminal.css src/renderer/src/lib/class-names.ts docs/STYLEGUIDE.md docs/source-provenance.md docs/reports/2026-12-15-window-size-and-t3code-typography.md
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm exec oxlint src/main/window/createMainWindow.ts src/renderer/src/lib/class-names.ts
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm test src/renderer/src/app-shell/appearance/app-font-family.test.ts --maxWorkers=2
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm check:changed --base=HEAD
```

### Claude.app 默认尺寸核对记录

只读提取 `/Applications/Claude.app/Contents/Resources/app.asar` 到临时目录后，主进程包中窗口状态初始化调用为 `Qze(p5i, void 0, Jdu)`，其中 `p5i = { width: 1200, height: 800 }`；最小尺寸来源为 `m5i = { width: 600, height: 400 }`，经 `TIe(m5i)` 映射为 `minWidth` / `minHeight`。本机 `~/Library/Application Support/Claude/window-state.json` 保存的 `width: 1314, height: 731` 说明用户手动调整后的窗口状态会被持久化并优先于默认尺寸。Tavro 现有 `MIN_WIDTH = 600`、`MIN_HEIGHT = 400` 与该最小尺寸策略一致，因此本次只改首次启动默认尺寸。

### 截图

截图由 `pnpm fixtures:shot --theme both --scale 2` 在修复前后各跑一次生成，使用同一工作区与相同 fixture，隔离服务器在两次运行间重启以避免 Vite 缓存旧样式。fixture 离屏渲染证明标题栏与聊天消息区的图标描边和文字排版在浅色/深色主题下保持一致；它不证明真实 Electron 窗口的默认尺寸、原生红绿灯位置或真实账号会话。

![修复前聊天浅色](assets/2026-12-15-window-size-and-t3code-typography/before-chat.light.png)

![修复后聊天浅色](assets/2026-12-15-window-size-and-t3code-typography/after-chat.light.png)

![修复前聊天深色](assets/2026-12-15-window-size-and-t3code-typography/before-chat.dark.png)

![修复后聊天深色](assets/2026-12-15-window-size-and-t3code-typography/after-chat.dark.png)

| 场景     | 浅色对比                                                                                                                                                                         | 深色对比                                                                                                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 聊天流程 | [修复前](assets/2026-12-15-window-size-and-t3code-typography/before-chat.light.png) · [修复后](assets/2026-12-15-window-size-and-t3code-typography/after-chat.light.png)         | [修复前](assets/2026-12-15-window-size-and-t3code-typography/before-chat.dark.png) · [修复后](assets/2026-12-15-window-size-and-t3code-typography/after-chat.dark.png)         |
| 标题栏   | [修复前](assets/2026-12-15-window-size-and-t3code-typography/before-titlebar.light.png) · [修复后](assets/2026-12-15-window-size-and-t3code-typography/after-titlebar.light.png) | [修复前](assets/2026-12-15-window-size-and-t3code-typography/before-titlebar.dark.png) · [修复后](assets/2026-12-15-window-size-and-t3code-typography/after-titlebar.dark.png) |

像素对比显示前后差异集中在 lucide 图标的描边像素上：聊天 fixture 差异区域为 `(123, 1009, 1805, 1507)`，标题栏 fixture 差异区域为 `(509, 70, 1268, 96)`，文字和布局区域没有像素变化。

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/ui-window-size-and-t3code-typography` 下执行。

```sh
git status --short
git log -1 --oneline
grep -n "Match Claude.app" src/main/window/createMainWindow.ts
grep -n "text-4xs\|svg.lucide" src/renderer/src/assets/main.css
PATH=/tmp/tavro-pnpm-bin:$PATH pnpm test src/renderer/src/app-shell/appearance/app-font-family.test.ts --maxWorkers=2
```

## 6. 参考

- T3 Code 固定提交：<https://github.com/pingdotgg/t3code/tree/6d4264cdb8f3f19e0e4ca8f1b53cfffc1d3fb53e>
- T3 Code MIT 许可证：`resources/licenses/t3-code/LICENSE`
- 源码来源登记：`docs/source-provenance.md`
- 前序排版对齐记录：`docs/reports/2026-12-13-t3code-settings-modal-and-typography.md`
- 呈现规范：`docs/reporting.md`

---

本次改动提交在本隔离工作区本地，未推送远端，未打包或修改已安装应用。
