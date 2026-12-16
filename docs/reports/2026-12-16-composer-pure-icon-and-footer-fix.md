# 输入框纯图标控件与微指标行防裁切报告

日期：2026-12-16
范围：输入框工具栏模型位置、权限与翻译纯图标、底部微指标行留白；对应 R29、R82、R88
结论：改动已完成并在本分支本地提交，单元测试、类型检查、格式与 lint 全部通过；本轮未推送、未打包。

## 1. 一句话结论

输入框左下角现在依次是「+」和模型选择器，权限按钮与翻译按钮都变成无底色、无边框的 30px 纯图标，底部微指标行增加了上下留白且完整显示不再裁切。浅深色与宽窄窗的组件夹具断言全部通过，几何数据为 0 裁切、翻译开关宽度 0 抖动、容器 0 溢出。本轮没有在真实 Electron 窗口里点击验收，也没有改动安装包。

## 2. 做完了什么

**模型选择器移到左侧。** 底部工具栏左侧组成变为「+」后紧跟模型图标、模型名与思考等级，右侧不再出现模型触发器，右侧只保留权限、翻译、麦克风与发送。点击模型触发器仍打开原有模型选择面板，供应商、模型、思考等级与 Bot 路由同步逻辑没有改动。修改在 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.tsx`。

**权限按钮改为纯图标。** 权限控件移除了文字、下拉箭头、圆饼背景和边框，只保留 30×30px 图标命中区；悬停或展开菜单时只出现与「+」一致的淡灰反馈。不同权限模式继续沿用共享的图标映射区分形态，完全访问使用克制的琥珀警示色而不加底色，悬停提示显示完整模式名称与继承提示，点击正常弹出权限菜单。修改在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatPermissionModePicker.tsx` 与 `src/renderer/src/components/ui/button.tsx`。

**翻译按钮改为纯图标两态。** 翻译按钮固定为 30×30px，开启时不再展开成「文A 中→英」胶囊，也不增加底色、边框或圆点。关闭态使用低对比浅灰图标，开启态切换为高对比前景色并略微加粗描边，悬停提示保留开启或关闭状态，开启时同时带出当前翻译方向。修改在 `src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.tsx` 与 `src/renderer/src/components/ui/button.tsx`。

**底部微指标行完整显示。** 微指标行从固定 26px 高度改为带 6px 上内边距、8px 下内边距且最小 28px 的自适应行，并移除会压缩文字行盒的裁剪样式；主机名、目录、分支、缓存、速率与上下文圆环在宽窗和窄窗下都完整落在行盒内。修改在 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`。

**Selector 稳定性检查。** 相关组件没有新增每次渲染返回新数组或新对象的 Zustand 或 `useSyncExternalStore` selector；工作区指标行继续使用带缓存的 memoized selector 加 `useShallow`，翻译状态订阅返回稳定对象或布尔值。检查范围覆盖 `NativeChatComposerWorkspace.tsx`、`NativeChatTranslationToggle.tsx`、`NativeChatPermissionModePicker.tsx` 与模型选择相关 hooks。

## 3. 没做完什么

没有在真实 Electron 窗口中做人工点击验收。本轮按要求不打包、不触碰 `/Applications/Tavro.app`，所以交互与几何只在 Vitest、组件夹具与无头 Chrome 中验证；要继续人工确认，需要单独启动开发版应用或在后续打包流程中验收。

## 4. 证据

### 测试与静态检查

5 个相关 Vitest 测试文件共 11 项全部通过，覆盖模型位于左侧「+」旁、权限按钮无文字纯图标且点击可打开菜单、翻译按钮两态纯图标且宽度不变、微指标行带上下留白且不再裁剪、底栏在有与无微指标行时的留白差异。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerField.layout.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx
```

`npm run tc:web` 退出码为 0。本轮全部改动文件通过 `npx oxfmt --check` 与 `npx oxlint --deny-warnings`，设计系统规则检查 `config/oxlint-design-system.json` 退出码为 0。

### 无头 Chromium 几何断言

在 1280×900 视口下对 Layout 夹具的关闭态、开启态、窄窗态分别跑浅色与深色，共 6 次渲染全部通过断言。同步生成的几何记录保存在 `docs/reports/assets/2026-12-16-composer-pure-icon-and-footer-fix/geometry.json`。

- 微指标行：上距卡片 4px，行高 40px，上内边距 6px，下内边距 8px，距容器底 6px；底边完全位于 gutter、夹具容器与视口内，祖先无裁剪容器，横向 `scrollWidth` 与 `clientWidth` 相等（宽窗 796/796，窄窗 312/312）。
- 翻译按钮：关闭与开启宽度均为 30px，宽度差 0px，两态文字内容均为空；浅色关闭态为 60% 透明度的次要灰色，开启态为 `rgb(10, 10, 10)`，深色开启态为 `rgb(242, 242, 247)`。
- 权限按钮：宽高均为 30×30px，文字为空，仅 1 个图标，背景透明，边框宽度 0px。
- 模型位置：紧邻「+」之后，位于左侧组且不在右侧组；宽窗与窄窗的输入框容器横向均无溢出（宽窗 828/828，窄窗 328/328）。

权限夹具的明暗两主题全量状态也通过断言，包括模式图标形态、30×30 尺寸、无文字无底色无边框、完全访问警示色调、溢出菜单与提示文案。

### 截图

以下截图由真实生产组件通过组件夹具离屏渲染生成，只证明这些夹具状态下的外观与几何，不代表完整 Electron 应用的所有状态。更多明暗与中英文状态图保存在同一目录。

![浅色关闭态](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerLayout--zhClosed.light.png)

![深色关闭态](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerLayout--zhClosed.dark.png)

![浅色翻译开启态](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerLayout--zhOpen.light.png)

![深色翻译开启态](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerLayout--zhOpen.dark.png)

![浅色窄窗](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerLayout--zhNarrow.light.png)

![深色窄窗](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerLayout--zhNarrow.dark.png)

![权限每次询问态](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerPermissions--zhAsk.light.png)

![权限完全访问态](assets/2026-12-16-composer-pure-icon-and-footer-fix/native-chat__composer__controls__NativeChatComposerPermissions--zhFullAccess.light.png)

组件夹具在同一浏览器页面复用时，前一个中文夹具会影响后续未重置语言的 Workspace 夹具英文断言，因此本轮没有把 Workspace 夹具截图作为证据，宽窄窗的微指标行与控件几何由 Layout 夹具完整覆盖。

## 5. 怎么自己复核

先确认依赖已安装且工作区包已构建；本机如果 `pnpm` 报 ENOEXEC，可直接使用仓库内的 `node` 入口执行相同检查。下面命令都在仓库根目录运行。

```sh
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx
npm run tc:web
git show --pretty='' --name-only HEAD | grep -E '\.(tsx?|mjs)$' | xargs npx oxfmt --check
git show --pretty='' --name-only HEAD | grep -E '\.(tsx?|mjs)$' | xargs npx oxlint --deny-warnings
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node config/scripts/component-fixtures/verify-composer-pure-icon.mjs
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node config/scripts/component-fixtures/fixtures-shot.mjs 'native-chat/composer/controls/NativeChatComposerLayout' \
  --theme both --scale 2 --out docs/reports/assets/2026-12-16-composer-pure-icon-and-footer-fix
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 6. 参考

- 确认草图：`docs/reports/2026-12-16-composer-and-bottom-bar-sketch.md`
- 上一轮输入框实现：`docs/reports/2026-12-16-composer-and-bottom-bar-implementation.md`
- 设计规范：`docs/STYLEGUIDE.md`、`docs/styleguide/native-chat.md`
- 新增夹具几何检查：`src/renderer/src/components/native-chat/composer/controls/native-chat-composer-layout-check.ts`
- 几何复验脚本：`config/scripts/component-fixtures/verify-composer-pure-icon.mjs`

---

改动已在隔离分支 `cDragonFly69/ui-composer-pure-icon-and-footer-fix` 本地提交，未推送、未打包，也未修改 `/Applications/Tavro.app`。
