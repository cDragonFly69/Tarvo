# Wave 4 输入框与悬浮按钮精调报告

日期：2026-12-16
范围：Gemini 经典思考动画恢复、输入框工具栏对调与模型选择防裁切、微指标行收紧、悬浮布局按钮固定最右下角
结论：四项改动已完成并在本隔离分支本地提交，相关 Vitest、Web 类型检查、格式、lint 与无头 Chromium 几何断言全部通过。

## 1. 一句话结论

Gemini 与 Antigravity 已恢复为合并 `940953a67` 之前的经典思考动效，ChatGPT、Grok、Claude 继续使用 120fps Canvas 动画；输入框左侧改为 `+`、权限、翻译，右侧改为模型、麦克风、发送，模型名称与思考等级纵向 0 裁切且居中对齐；底部微指标行收紧为 24px 高、上下各 4px 留白；悬浮布局按钮固定紧贴窗口右下角并移除了状态栏触发的上移偏移，右侧状态栏留出 56px 空间避免遮挡。本轮未启动完整 Electron 窗口做人工点击验收，未 push、未打包、未触碰 `/Applications/Tavro.app`。

## 2. 做完了什么

**Gemini 思考动画恢复经典样式。** `NativeChatTurnActivityLine` 对 Gemini 恢复蓝色 `Sparkles` 脉冲图标与 `data-task-working-shimmer` 标题；`NativeChatReasoningRow` 的流式 Gemini 恢复为经典星光图标与文字；`main.css` 恢复了经典的 `native-chat-thinking-pulse`、`native-chat-tool-run-sparkle` 与 `native-chat-tool-run-shimmer` 规则，以及离屏暂停与减少动态效果停帧规则。其余三家提供商继续渲染 `NativeChatThinkingMotion` 的 Canvas 动画，实测仍在 1 秒内各绘制 120 帧。改动在 `src/renderer/src/assets/main.css`、`src/renderer/src/components/native-chat/messages/reasoning/NativeChatThinkingGlyph.tsx`、`NativeChatTurnActivityLine.tsx` 与 `NativeChatReasoningRow.tsx`。

**输入框控件对调并修复模型区域裁切。** `NativeChatComposerActions` 现在左侧依次渲染 `+`、权限盾牌、翻译按钮，右侧依次渲染模型选择器、麦克风与发送/停止按钮。模型选择器把名称、思考等级和下拉箭头的行高从 `1` 提高到 `1.35`，内部改为垂直居中并增加 1px 纵向余量，模型触发器仍保持 30px 高、透明无边框底色。普通宽度的模型名称 `gemini-4-neon` 与 `Medium` 完整显示、居中且无裁切；窄窗 compact 模式沿用原横向省略策略，纵向 0 裁切。改动在 `NativeChatComposerActions.tsx` 与 `src/renderer/src/assets/main.css`。

**底部微指标行收紧。** `NativeChatComposerWorkspace` 的微指标行改为固定 24px 高、无上下内边距，上方距输入卡片 4px，输入框 gutter 底部内边距改为 4px，因此微指标行下方距容器底也是 4px。行内主机、目录、分支、缓存、速率与上下文圆环的控件高度统一为 24px，文字行盒不裁剪，浅深色与宽窄窗均完整落在行内。改动在 `NativeChatComposerWorkspace.tsx`、`NativeChatComposerBranchPicker.tsx`、`NativeChatContextUsageRing.tsx`、`NativeChatComposerField.tsx` 与对应夹具。

**悬浮布局按钮固定最右下角。** 按钮默认锚点改为右侧 8px、底部 6px，拖拽边界同步使用同一组边距；旧版停靠在右侧与底部 24px/72px 附近的持久化锚点或绝对坐标读取时会自动忽略并回落到新默认位置。状态栏不再向 keep-clear 登记矩形，按钮不会被状态栏向上顶起；状态栏右侧增加 56px 内边距，使状态栏内容与最右下角按钮保持间距、零重叠。改动在 `floating-terminal-trigger-position.ts` 与 `StatusBarSurface.tsx`。

**Selector 稳定性。** 涉及的 Zustand 与 `useSyncExternalStore` 选择器没有新增每次渲染返回新数组或新对象的写法；只调整了既有 JSX 顺序、样式和定位常量。

## 3. 没做完什么

没有在真实 Electron 窗口里做人工点击验收，也没有检查完整桌面应用里右栏与状态栏联动的所有状态。本轮按任务要求只做源码、单元测试、组件夹具、无头 Chromium 截图与几何断言；无头夹具不能替代主人启动开发版或安装包后的最终外观确认。窄窗 360px 下为释放空间会把权限、翻译与麦克风收进更多菜单，模型名称保留横向省略，这是既有 compact 响应式行为，本轮只保证纵向 0 裁切与居中对齐。

## 4. 证据

### 测试与静态检查

11 个相关 Vitest 文件共 61 项用例全部通过，覆盖 Gemini 经典动画恢复、其余三家继续使用 Canvas、输入框左侧 `+ / 权限 / 翻译` 与右侧 `模型 / 麦克风 / 发送` 顺序、微指标行紧凑高度与间距、悬浮按钮右下角坐标、旧版半空持久化坐标重置、状态栏不再登记 keep-clear 并预留右侧空间。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.performance.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx \
  src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
```

`npm run tc:web` 退出码为 0。全部改动与新增脚本通过 `oxfmt --check` 与 `oxlint --deny-warnings`。

### 无头 Chromium 几何断言

在 1280×900 视口下对输入框 Layout 夹具的 `zhClosed`、`zhOpen`、`zhNarrow` 与浅深两套主题共 6 次渲染、悬浮按钮默认/打开态 4 次渲染、状态栏与悬浮按钮同屏夹具 2 次渲染全部通过断言。完整记录见 `assets/2026-12-16-wave4-gemini-composer-floating-polish/geometry.json`。

- 输入框顺序：左侧组为 `attach, permissions, translation`，右侧组为 `model, dictation` 且模型选择器位于首位，发送按钮紧随右侧组。
- 模型选择器：30px 高；模型名称 `gemini-4-neon` 与思考等级 `Medium` 字号分别为 14px/13px，行高分别为 18.9px/17.55px，文本盒 21px/21px 无纵向溢出；名称、思考等级与箭头都位于触发器与文本行内部，垂直中心偏差不超过 1.5px；常规宽度名称 99px 完整显示，窄窗仅横向省略。
- 微指标行：距输入卡片 4px，行高 24px，上下内边距 0px，距 gutter 底部 4px，底部位于 gutter、夹具与视口内，祖先无裁剪容器，文字与控件均在行内且纵向不裁剪。
- 悬浮按钮：按钮尺寸 40×40px，右侧与底部间距为 8px/6px，位于视口内；状态栏夹具中状态栏右侧内边距 56px，状态栏内可交互控件与按钮重叠数量为 0。

### 思考动画 120fps 复测

`measure-wave4-thinking.mjs` 在 1280×900 视口下对活动行夹具采样 1 秒：Gemini 行渲染经典 `Sparkles` 与 shimmer 且没有 Canvas；ChatGPT、Grok、Claude 三个 Canvas 可见态各 120 帧，减少动态效果时各 0 帧，恢复后各 120 帧，移出视口后各 0 帧。完整记录见 `assets/2026-12-16-wave4-gemini-composer-floating-polish/thinking-motion.json`。

```sh
node config/scripts/component-fixtures/verify-wave4-polish.mjs
node config/scripts/component-fixtures/measure-wave4-thinking.mjs
```

### 截图

以下截图由真实生产组件通过组件夹具在无头 Chrome 中浅深色离屏渲染生成，只证明这些夹具状态下的外观与几何，不代表完整 Electron 应用的所有状态。

![输入框浅色关闭态](assets/2026-12-16-wave4-gemini-composer-floating-polish/native-chat__composer__controls__NativeChatComposerLayout--zhClosed.light.png)
![输入框深色关闭态](assets/2026-12-16-wave4-gemini-composer-floating-polish/native-chat__composer__controls__NativeChatComposerLayout--zhClosed.dark.png)
![输入框浅色翻译开启态](assets/2026-12-16-wave4-gemini-composer-floating-polish/native-chat__composer__controls__NativeChatComposerLayout--zhOpen.light.png)
![输入框浅色窄窗](assets/2026-12-16-wave4-gemini-composer-floating-polish/native-chat__composer__controls__NativeChatComposerLayout--zhNarrow.light.png)
![悬浮按钮浅色右下角](assets/2026-12-16-wave4-gemini-composer-floating-polish/floating-terminal__trigger__FloatingTerminalToggleButton--defaultCorner.light.png)
![悬浮按钮深色右下角](assets/2026-12-16-wave4-gemini-composer-floating-polish/floating-terminal__trigger__FloatingTerminalToggleButton--defaultCorner.dark.png)
![状态栏与悬浮按钮浅色同屏](assets/2026-12-16-wave4-gemini-composer-floating-polish/status-bar__BottomBarHarmony--floatingDock.light.png)
![状态栏与悬浮按钮深色同屏](assets/2026-12-16-wave4-gemini-composer-floating-polish/status-bar__BottomBarHarmony--floatingDock.dark.png)
![四家提供商思考动画浅色](assets/2026-12-16-wave4-gemini-composer-floating-polish/native-chat__messages__reasoning__NativeChatTurnActivityLine--providers.light.png)
![四家提供商思考动画深色](assets/2026-12-16-wave4-gemini-composer-floating-polish/native-chat__messages__reasoning__NativeChatTurnActivityLine--providers.dark.png)

## 5. 怎么自己复核

先在本隔离工作区确认依赖与 workspace 包已构建；若本机 `pnpm` 包装器报 ENOEXEC，可直接调用 `node` 入口或已安装 pnpm 12.18.0 的 `pnpm.mjs`。以下命令都在仓库根目录运行。

```sh
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.performance.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx \
  src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  src/renderer/src/components/status-bar/StatusBarSurface.test.tsx
npm run tc:web
node config/scripts/component-fixtures/verify-wave4-polish.mjs
node config/scripts/component-fixtures/measure-wave4-thinking.mjs
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node config/scripts/component-fixtures/fixtures-shot.mjs \
  'native-chat/composer/controls/NativeChatComposerLayout' \
  'floating-terminal/trigger/FloatingTerminalToggleButton' \
  'status-bar/BottomBarHarmony:floatingDock' \
  'native-chat/messages/reasoning/NativeChatTurnActivityLine:providers' \
  --theme both --scale 2 --out docs/reports/assets/2026-12-16-wave4-gemini-composer-floating-polish
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 设计规范：`docs/STYLEGUIDE.md`
- 经典 Gemini 动画基线：`git show e8ccb75b6:src/renderer/src/components/native-chat/messages/reasoning/NativeChatTurnActivityLine.tsx`
- 上轮输入框与微指标行报告：`docs/reports/2026-12-16-composer-pure-icon-and-footer-fix.md`
- 上轮悬浮按钮报告：`docs/reports/2026-12-16-floating-layout-btn-bottom-right.md`
- 几何记录：`docs/reports/assets/2026-12-16-wave4-gemini-composer-floating-polish/geometry.json`
- 动画采样：`docs/reports/assets/2026-12-16-wave4-gemini-composer-floating-polish/thinking-motion.json`

---

改动已在隔离分支 `cDragonFly69/ui-polish-wave4-composer-gemini-floating` 本地提交，未推送、未打包、未修改 `/Applications/Tavro.app`。
