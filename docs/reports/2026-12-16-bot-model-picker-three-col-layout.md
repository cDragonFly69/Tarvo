# Bot 设置「API 提供商与模型」三栏弹窗布局修复报告

日期：2026-12-16
范围：Bot 设置中的「API 提供商与模型」三栏弹窗，以及复用同一选择器的聊天模型选择器
结论：已修复并通过门禁验证，当前位于隔离分支本地提交，尚未推送

## 1. 一句话结论

三栏弹窗现在按桌面标准 760×500 展开，窄窗自动收缩且不超出视口。左栏厂商、中栏来源、右栏模型各自拥有独立的纵向滚动容器，Mistral 等靠后的厂商可以完整滚动显示。中栏每项改为双行卡片，名称独占第一行，不会再被状态点和模型数量挤成 0 宽度。右栏模型卡片允许主标题换行，并在展示名与真实 ID 不同时用等宽字体展示真实 ID。

## 2. 做完了什么

**弹窗尺寸与视口约束。** Bot 设置中的三栏弹窗宽度改为 `min(760px, calc(100vw - 24px))`，高度改为 `min(500px, calc(100vh - 96px))`，同时保留 Radix 可用宽高校验，窗口变窄时平滑收缩且不溢出视口。改动落在 `src/renderer/src/components/bots/BotApiModelPicker.tsx`。

**左栏厂商独立滚动。** 左栏宽度固定为 78px，滚动区域补充了 `min-h-0`、底部内边距与细滚动条，所有厂商项保持 `shrink-0`，滚动到底后 Mistral 与「其他」都能完整显示而不被弹窗下边缘裁切。改动落在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx`。

**中栏来源改为双行卡片。** 第一行只放供应商或账号名称与可选短类型标签（默认、中转、订阅），名称使用 `min-w-0 flex-1 truncate` 并带完整名称悬停提示；第二行单独放可用状态点与模型数量胶囊，长邮箱和长账号名不会再与状态挤在同一行。选中高亮、图标对勾与点击、键盘交互保持原样。改动落在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`。

**右栏模型完整展示。** 搜索框固定在右栏顶部并补齐内边距，模型列表成为独立滚动区；模型主标题不再强制单行截断，允许优雅换行，展示名与底层模型 ID 不同时在副行以 `font-mono text-2xs text-muted-foreground break-all` 展示真实 ID。改动落在 `src/renderer/src/components/ui/model-picker.tsx` 与 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCombobox.tsx`。

**三栏比例与复用场景确认。** 三栏布局明确为左栏 78px、中栏 274px（`min-w-[220px]`，窄窗可缩至 220px）、右栏 `flex-1 min-w-0`；聊天模型选择器继续复用同一套组件，模型名称完整显示且切换行为正常。改动落在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx`。

## 3. 没做完什么

**未在真实 Electron 安装包中打开 Bot 设置做肉眼验收。** 任务明确要求不要触碰 `/Applications/Tavro.app` 且不要打包，因此本轮只做了组件夹具的无头渲染和单元测试验证。需要在合并后由主人打开桌面应用里的 Bot 设置窗口实际查看一次，确认与真实账号数据下的观感一致。

## 4. 证据

### 测试

在隔离工作树运行了控件目录下全部 16 个 Vitest 文件，共 69 项全部通过；其中新增的 `NativeChatModelRoutePicker.layout.test.tsx` 有 2 项测试，覆盖中栏每项名称完整且与状态、模型数分行，三栏独立滚动容器与完整厂商、模型项，以及选择供应商和模型后的回调与高亮状态同步。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/native-chat/session/options/controls --maxWorkers=2
```

### 类型与静态检查

本机 `pnpm` 12.18.0 触发 `ENOEXEC`，`npm run tc:web` 的包装脚本也会在 workspace build 步骤失败，因此直接使用相同脚本入口执行 web 类型检查，结果通过。改动文件已通过 `oxfmt --check`（11 个文件）与 `oxlint --deny-warnings`（9 个源码、测试和脚本文件）。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
npx oxfmt --check src/renderer/src/components/bots/BotApiModelPicker.fixture.tsx src/renderer/src/components/bots/BotApiModelPicker.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCombobox.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx src/renderer/src/components/ui/model-picker.tsx config/scripts/component-fixtures/verify-bot-model-picker.mjs src/renderer/src/i18n/locales/en.json src/renderer/src/i18n/locales/zh.json
npx oxlint --deny-warnings src/renderer/src/components/bots/BotApiModelPicker.fixture.tsx src/renderer/src/components/bots/BotApiModelPicker.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCombobox.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx src/renderer/src/components/ui/model-picker.tsx config/scripts/component-fixtures/verify-bot-model-picker.mjs
```

### 离屏渲染几何验证

使用夹具 `bots/BotApiModelPicker:catalogStress` 在无头 Chromium 中验证浅色与深色主题，两个主题的几何数据一致。弹窗实测 760×500，位于 1280×900 视口内；三栏实测宽度为 79px、274px、405px（左栏 78px 宽度类加右侧边框）；中栏 8 行名称的可见宽度在 157px 到 197px 之间，没有 0px 挤压，名称行与状态行垂直分离。左栏滚动 205px 到底后 Mistral 与「其他」完整可见，中栏滚动 95px 到底后最后一行完整可见，右栏滚动 152px 到底后最后一个模型完整可见，搜索框在滚动前后位置变化为 0px。600px 与 460px 窄视口下弹窗宽度分别为 576px 和 436px，均未超出视口。

```sh
node config/scripts/component-fixtures/verify-bot-model-picker.mjs
```

完整几何指标保存在 `docs/reports/assets/2026-12-16-bot-model-picker-three-col-layout/geometry.json`。

### 截图

截图来自无头 Chromium 渲染组件夹具，证明实际 DOM 布局、换行、滚动与浅深色外观；不证明真实 Electron 进程、系统原生焦点或真实账号凭据加载。

![浅色主题三栏弹窗](assets/2026-12-16-bot-model-picker-three-col-layout/bot-model-picker-light.png)

![深色主题三栏弹窗滚动到底](assets/2026-12-16-bot-model-picker-three-col-layout/bot-model-picker-dark-scrolled.png)

![600px 窄视口三栏布局](assets/2026-12-16-bot-model-picker-three-col-layout/bot-model-picker-narrow-600.png)

![460px 窄视口堆叠布局](assets/2026-12-16-bot-model-picker-three-col-layout/bot-model-picker-narrow-460.png)

## 5. 怎么自己复核

在工作树根目录且依赖已安装的前提下，依次运行下面的命令可以复现本报告中的全部验证。

```sh
node config/scripts/component-fixtures/verify-bot-model-picker.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/native-chat/session/options/controls --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
```

也可以单独查看夹具截图：`node config/scripts/component-fixtures/fixtures-shot.mjs bots/BotApiModelPicker:catalogStress --theme both`。

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 组件夹具说明：`docs/agents-md-refs/component-fixtures.md`
- 样式规范：`docs/styleguide/native-chat.md` 与 `docs/STYLEGUIDE.md`
- 主要源码：`src/renderer/src/components/bots/BotApiModelPicker.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCombobox.tsx`、`src/renderer/src/components/ui/model-picker.tsx`
- 新增测试与验证脚本：`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx`、`config/scripts/component-fixtures/verify-bot-model-picker.mjs`

---

提交位于分支 `cDragonFly69/fix-bot-model-picker-three-col-layout` 的本地提交，未推送，未打包，未改动 `/Applications/Tavro.app`。
