# TCode 全工作台主题同步（方案 A）

2026-12-19，分支 `cDragonFly69/feat-tcode-full-workbench-theme-sync`，代码提交 `f33587eb582d4ed3f4757f3ba3d18ddeb08a7889`。本报告记录方案 A 的落点、主题色板、关键文件与验证结果。

## 结果概述

TCode 切换编辑器主题时，顶栏、活动栏、文件树侧边栏、标签栏、面包屑、编辑器、底部状态栏、底部面板、右侧会话面板以及弹出菜单现在使用同一套工作台色板，不再出现浅色外壳配深色编辑区的割裂。主题变量只写在 TCode 根容器 `[data-code-mode][data-openidea]` 的行内样式上，并附带 `data-tcode-theme-kind` 与 `color-scheme`；Tavro 普通聊天页和 `:root` 不写入任何 TCode 变量，切回普通模式后全局主题保持原样。

## 支持的主题与 Workbench 色板

内置 10 套主题全部补齐 Workbench 语义色板，明暗分类如下。每套主题都提供 surface、header、activity、sidebar、tabbar、tabActive、editor、statusbar、panel、popover、border、text、textMuted、inputBg、inputBorder、hover、accent、accentText、scrollbar、focusRing 共 20 个颜色角色。

| 主题             | 类型  | surface   | header    | editor    | accent    | focusRing |
| ---------------- | ----- | --------- | --------- | --------- | --------- | --------- |
| One Dark Pro     | dark  | `#21252b` | `#21252b` | `#282c34` | `#3e4451` | `#61afef` |
| GitHub Dark      | dark  | `#010409` | `#010409` | `#0d1117` | `#264f78` | `#58a6ff` |
| Tokyo Night      | dark  | `#16161e` | `#16161e` | `#1a1b26` | `#2f3b5c` | `#7aa2f7` |
| Dracula          | dark  | `#21222c` | `#21222c` | `#282a36` | `#44475a` | `#bd93f9` |
| Catppuccin Mocha | dark  | `#181825` | `#181825` | `#1e1e2e` | `#45475a` | `#89b4fa` |
| Nord             | dark  | `#242933` | `#242933` | `#2e3440` | `#434c5e` | `#88c0d0` |
| Solarized Dark   | dark  | `#00252f` | `#00252f` | `#002b36` | `#0d4a56` | `#48a4df` |
| GitHub Light     | light | `#f6f8fa` | `#f6f8fa` | `#ffffff` | `#ddf4ff` | `#0969da` |
| Catppuccin Latte | light | `#e6e9ef` | `#e6e9ef` | `#eff1f5` | `#ccd0da` | `#1e66f5` |
| Solarized Light  | light | `#eee8d5` | `#eee8d5` | `#fdf6e3` | `#dfd8c3` | `#126da5` |

色板角色通过 `workbenchStyle()` 同时生成两组变量。第一组是 TCode 专用的 `--tcode-surface`、`--tcode-header`、`--tcode-activity`、`--tcode-sidebar`、`--tcode-tabbar`、`--tcode-tab-active`、`--tcode-editor`、`--tcode-statusbar`、`--tcode-panel`、`--tcode-popover`、`--tcode-border`、`--tcode-text`、`--tcode-text-muted`、`--tcode-input-bg`、`--tcode-input-border`、`--tcode-hover`、`--tcode-accent`、`--tcode-accent-foreground`、`--tcode-scrollbar`、`--tcode-focus-ring`。第二组映射到现有的 Tailwind 与 Radix 语义变量，包括 `--background`、`--foreground`、`--card`、`--popover`、`--primary`、`--secondary`、`--muted`、`--muted-foreground`、`--accent`、`--accent-foreground`、`--border`、`--input`、`--ring`、`--destructive`、`--editor-surface`、`--worktree-sidebar` 系列、`--sidebar` 系列、`--floating-surface`、`--dialog-surface`、`--tab-bar`、`--tab-active`、`--tab-inactive` 与 `--split-divider`。因此 TCode 内部复用现有 Button、Input、Select、Tree、CommandDialog、Popover、ContextMenu 的组件会直接读取当前主题令牌。

未知或已移除的主题名统一由 `normalizeTheme()` 兜底：跟随应用模式回退到 `One Dark Pro` 或 `GitHub Light`，`readTheme()`、`workbenchStyle()` 与 `editorStyle()` 都走同一兜底路径，避免出现空白工作台。

## 实现要点

TCode 根容器挂载 `data-tcode-theme-kind="dark|light"`、`color-scheme` 与主题 CSS 变量，并用 `PortalContainerContext` 把 TCode 内部 Portal 的挂载点指向该根容器，所以 Tooltip、命令面板、右键菜单与后续 Popover 都继承同一组变量与 `color-scheme`。CSS 选择器统一以 `[data-code-mode][data-openidea]` 限定，避免命中工作树创建页里同名的 `data-code-mode` 按钮属性。

`main.css` 的 `dark` 自定义变体增加了 `[data-tcode-theme-kind]` 分支，并显式排除 light 主题子树：应用为浅色但 TCode 选择深色主题时，TCode 内的 `dark:` 工具类正常生效；应用为深色但 TCode 选择浅色主题时，TCode 内不会残留应用的深色工具类。顶栏品牌行、模式滑块、活动栏、工具栏按钮的悬浮与选中态、输入框、下拉框及 option、文件树行、标签栏选中线、面包屑、状态栏、底部面板、会话面板头部与滚动条都有对应的局部规则；`OpenIdeaEditor` 的语法高亮、边框和焦点环继续由 `editorStyle()` 提供，并改为读取同一套色板的 border 与 focusRing。最顶部 macOS 红绿灯外框和 `WindowControls` 不在 TCode 容器内，保持 Tavro 原生外观。

## 关键修改文件

- `src/renderer/src/components/code-mode/code-theme-types.ts`：定义 Workbench 色板与主题定义类型。
- `src/renderer/src/components/code-mode/code-theme-palettes-dark.ts`、`code-theme-palettes-light.ts`：7 套深色与 3 套浅色主题的完整 Workbench 色板。
- `src/renderer/src/components/code-mode/code-theme-palettes.ts`：主题注册、明暗分类、兜底、`workbenchStyle()` 与语义变量映射。
- `src/renderer/src/components/code-mode/editor-themes.ts`：保留主题读写与 `editorStyle()`，读取新色板的 editor、border、focusRing。
- `src/renderer/src/components/code-mode/CodeModeHost.tsx`：在 TCode 根容器应用主题变量与 `color-scheme`，提供 Portal 容器，并标记活动栏、底部面板和面包屑。
- `src/renderer/src/components/code-mode/EditorTabs.tsx`、`OpenIdeaEditor.tsx`：标记标签栏与编辑器底部状态栏，供主题 CSS 精确命中。
- `src/renderer/src/assets/main.css`：新增 TCode 工作台局部主题规则，并扩展 `dark` 变体的 TCode 子树判定。
- `src/renderer/src/components/code-mode/editor-themes.test.ts`、`tcode-theme-container.test.tsx`：覆盖全部内置主题的 Token 生成、明暗分类、对比度、兜底逻辑、容器样式变量应用、切换联动、Portal 继承和全局根节点隔离。

## 验证与证据

定向 Vitest 共 5 个文件 18 项全部通过，其中新增 `editor-themes.test.ts` 7 项与 `tcode-theme-container.test.tsx` 3 项，另外覆盖 `openidea-layout.test.ts`、`openidea-documents.test.ts`、`SidebarModeChrome.test.tsx`。四视图真实渲染烟雾 `workbench-render-smoke.test.tsx` 4 项全部通过，TCode 挂载仍无错误边界、控制台错误或未决异常。Web 类型检查 `pnpm tc:web` 退出码 0；全部改动 TS/TSX 文件通过 `oxlint --deny-warnings` 与 `oxfmt --check`；Web 渲染构建成功，确认新增 CSS 自定义变体与样式规则可被 Tailwind 正常编译。

完整输出见 [定向测试](assets/2026-12-19-tcode-full-workbench-theme-sync/tests.txt) 与 [检查记录](assets/2026-12-19-tcode-full-workbench-theme-sync/checks.txt)。本次在隔离工作区完成，没有启动完整 Electron 应用做像素级截图复核；TCode 内停靠终端的 xterm 字符与背景仍沿用 Tavro 终端主题设置，终端面板外壳与标签区域跟随 TCode 主题变量。
