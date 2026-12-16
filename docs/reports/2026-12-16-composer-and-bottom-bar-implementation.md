# 紧凑底栏与图 2 输入框控件实装报告

2026 年 12 月 16 日 · 基于 `8d209a5f1b73` · 本地提交，未推送与打包

## 1. 一句话结论

推荐方案已经落地到当前隔离分支的本地提交中，底部微指标行收紧为 4px 上距、26px 行高、6px 底距，输入框控件按图 2 与确认草图重做，翻译开关两态、权限徽章、模型位置与发送按钮三态均已生效；10 项单元测试、Web 类型检查、格式检查、lint 与组件夹具浏览器断言全部通过。

## 2. 做完了什么

### 底部微指标行

输入框下方的微指标行从原来的宽松留白收紧到上距 4px、行高 26px、底距 6px，合计占位 36px。带微指标行的普通聊天输入框使用 6px 底部留白，编辑队列消息等没有微指标行的场景仍保留原来的 12px 底部留白。

上下文圆环从工具栏移入微指标行尾部，以 13px 圆环加“上下文 38%”文字呈现，在窄容器下自动隐藏文字只留圆环；悬停与点击展开的用量详情、百分比与 token 数保持不变。主机、工作区、分支、缓存与速度仍在同一行，工作区路径复制、分支切换与复制、窄窗收起主机与缓存等既有行为未变。短工作区名不再被压缩截断，空间不足时优先截断分支名，长文件夹名仍会正确截断。

修改位于 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerBranchPicker.tsx`、`src/renderer/src/components/native-chat/usage/NativeChatContextUsageRing.tsx` 与 `src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.tsx`。

### 输入框工具栏与控件

发送按钮统一为 30px 圆形。空闲且草稿为空时为浅底浅箭头，可发送时为实心主色圆配白色上箭头，生成中为同样的实心圆配 10px 圆角方块，等待停止或继续确认时保留加载指示。附件、麦克风、更多控件也都是 30px 命中区，麦克风使用细线图标，工具栏没有竖线分隔。

模型选择器触发按钮改为单行紧凑样式：18px 模型图标、14px 半粗模型名、13px 思考等级和 13px 下拉微标，高度 30px；它仍留在输入框右侧工具组内，没有挪到左侧“+”旁边。原有的模型选择、思考等级、来源详情与禁用原因提示继续通过同一个弹出面板提供，机器可读的详情保留在视觉隐藏节点中。

权限徽章改为统一盾牌轮廓加权限文字和下拉微标，高度 30px。默认、接受编辑与自动批准使用纤细的盾牌勾选图标，完全访问使用盾牌警示图标与琥珀色淡底；权限菜单仍保留四种既有模式、代理设置继承、延迟生效与未知模式提示，菜单项图标与选择逻辑未改动。现有“规划”模式不在权限枚举中，仍由原来的独立模式芯片呈现。

翻译按钮放在权限徽章右侧、麦克风左侧。关闭时是 30px 低对比单色“文A”图标按钮，悬停与键盘聚焦提示“翻译已关”；点击后展开为淡彩胶囊，显示“文A”图标与 11px 的“中→英”微标，提示“翻译已开”。再点一次回到关闭态。翻译进行中显示旋转图标，点击取消当前草稿翻译；这条路径完整复用原有的 `setFlag`、取消、状态订阅与错误提示逻辑。

输入框卡片圆角调整为 20px，增加了底部留白与工具栏上间距，并把编辑区最小高度从 48px 收到 40px，使默认卡片高度贴近草图；启动提示等特殊输入态保留原有紧凑布局。

修改位于 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.tsx`、`NativeChatComposerToolbar.tsx`、`NativeChatComposerPrimaryButton.tsx`、`NativeChatDictationButton.tsx`、`NativeChatAttachButton.tsx`、`NativeChatComposerModeChip.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatPermissionModePicker.tsx`、`NativeChatPickerTrigger.tsx`、`NativeChatSessionOptionPopover.tsx`、`src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.tsx`、`src/renderer/src/components/native-chat/composer/NativeChatComposerPane.tsx`、`native-chat-composer-field-props.ts`、`src/renderer/src/components/ui/button.tsx` 与 `src/renderer/src/assets/main.css`。

### 设计规格与可访问性

新增的尺寸全部使用聊天视图区的间距与字号阶梯，在默认界面字号下对应下面的数值，并随用户的聊天界面大小设置一起缩放。

| 区域 | 规格 |
| --- | --- |
| 微指标行 | 上距 4px、行高 26px、底距 6px；项间距 4px，项内边距 6px；11px 文字、12px 图标、13px 上下文环 |
| 发送按钮 | 30×30px 圆形；箭头 15px、约 1.95 线宽；停止方块 10px、圆角 2.5px |
| 附件、麦克风、更多 | 30×30px、圆角 9px；麦克风 17px、1.65 线宽；附件加号 18px、1.7 线宽 |
| 模型触发按钮 | 高 30px、圆角 9px；图标 18px；模型名 14px / 600 / -0.01em；思考等级 13px / 400；下拉微标 13px |
| 权限徽章 | 高 30px、圆角 9px；盾牌 16px、1.6 线宽；文字 12.86px / 500；下拉微标 12.86px；菜单宽度 288px 保持不变 |
| 翻译按钮关闭态 | 30×30px、圆角 9px；图标 16px；无底色；提示“翻译已关” |
| 翻译按钮打开态 | 高 30px、全圆角胶囊、左右内边距 8px；淡蓝底加 1px 内描边；11px / 500 的“中→英” |
| 输入框卡片 | 圆角 20px；上内边距 8px、下内边距 12px、工具栏上间距 8px；编辑区最小高度 40px |

新增的中英文文案同步写入 `src/renderer/src/i18n/locales/en.json` 与 `zh.json`：`chatTranslation.outgoingPair` 分别为 `ZH → EN` 与 `中→英`，`components.native-chat.contextUsage.metricLabel` 分别为 `Context {{percent}}%` 与 `上下文 {{percent}}%`。

所有新控件都提供不透明的 2px `focus-visible:ring-ring`。关键文字组合在两种主题下的对比度均高于 4.5:1：翻译打开态浅色 5.08:1、深色 7.67:1；次要文字与关闭态图标浅色 5.49:1、深色 6.70:1；完全访问提示文字浅色 4.8:1、深色 7.43:1。

### 测试与夹具

新增与更新的单元测试覆盖以下要求：

- `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx`：紧凑行的类名、上下文圆环进入微指标行与占比文案。
- `src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx`：有微指标行时 6px 底部留白，无微指标行时保留 12px。
- `src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx`：翻译关闭与打开两态、语言微标、`setFlag` 入参与关闭态提示。
- `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx`：模型仍在右侧工具组且顺序为模型、权限、翻译、麦克风；权限徽章文案、图标与菜单选择；30px 发送与停止切换；空闲禁用态。
- `src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx`：模型触发按钮单行结构、下拉微标与隐藏详情文本。

同时更新了 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerPermissions.fixture.tsx` 的断言，并新增 `NativeChatComposerLayout.fixture.tsx` 用真实组件在浏览器中测量间距与控件尺寸。

## 3. 没做完什么

没有在真实 Electron 窗口中做人工点击验收。本轮按任务要求在组件夹具与无头浏览器里完成了浅色、深色与窄窗渲染和交互断言，但没有启动完整应用或查看真实会话界面；原因是本轮要求不改安装包、不打包，开发版启动留给后续人工复核。

“仅计划”没有并入权限下拉成为新的权限值。应用当前的权限模式枚举只有请求批准、接受编辑、替我批准与完全访问四种，规划模式是独立的状态与芯片；强行合并会改变权限逻辑，所以保留了原有边界。若需要在下拉里直接出现“仅计划”，应单独立项调整权限模型。

按要求没有推送、没有打包，也没有修改 `/Applications/Tavro.app`。

## 4. 证据

### 自动化检查

以下命令均在本隔离工作区执行并全部通过。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx
```

结果为 5 个测试文件、10 项用例全部通过。`npm run tc:web` 退出码为 0。本机 pnpm 12 的默认启动脚本因解释器问题报 ENOEXEC，本轮用指向已安装 pnpm 12.18.0 JS 入口的临时 PATH 包装执行同一条 `npm run tc:web`，没有改动仓库脚本与锁文件。

所有改动文件通过 `npx oxfmt --check`，`npx oxlint --deny-warnings` 退出码为 0；修改过的输入框控件还通过了 `oxlint-design-system` 规则检查。

### 组件夹具与离屏渲染

用真实组件渲染并在无头 Chromium 中执行夹具内断言：权限夹具 31 个状态与布局夹具 3 个状态在明暗两主题下共 68 张截图全部通过；工作区底栏夹具 12 个状态在英文环境下全部通过。布局夹具直接实测了微指标行上距 4px、行高 26px、底距 6px，发送、权限、麦克风、模型按钮均为 30px，翻译关闭态 30px、打开后自动变宽，窄窗进入紧凑模式且没有横向溢出。夹具服务已停止，浏览器进程已退出。

![浅色关闭态](assets/2026-12-16-composer-and-bottom-bar-implementation/composer-closed-light.png)

![浅色打开态](assets/2026-12-16-composer-and-bottom-bar-implementation/composer-open-light.png)

![深色关闭态](assets/2026-12-16-composer-and-bottom-bar-implementation/composer-closed-dark.png)

![深色打开态](assets/2026-12-16-composer-and-bottom-bar-implementation/composer-open-dark.png)

![浅色窄窗降级](assets/2026-12-16-composer-and-bottom-bar-implementation/composer-narrow-light.png)

这些截图证明的是真实组件在组件夹具中的渲染与交互结果，不等同于完整 Electron 应用的人工验收。

## 5. 需要用户决定的问题

1. 是否接受当前权限徽章继续使用现有四种权限模式，“仅计划”留在独立的模式芯片里；如果希望它出现在权限下拉中，需要另行调整权限模型。
2. 审阅截图与本地提交后，是否进入后续的远端推送、合入与打包流程；在得到明确指示前不会执行这些操作。

## 6. 用户怎么自己复核

在仓库根目录执行以下命令即可复跑检查与截图，截图输出到 `.cache/fixtures/composer-review/`。如果本机 `pnpm` 报 ENOEXEC，可以先使用上一节说明的临时包装或直接运行 `run-vitest.mjs`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx
npm run tc:web
git show --pretty='' --name-only HEAD -- src | grep -E '\.(tsx?|css|json)$' | xargs npx oxfmt --check
git show --pretty='' --name-only HEAD -- src | grep -E '\.tsx?$' | xargs npx oxlint --deny-warnings
TAVRO_FIXTURES_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node config/scripts/component-fixtures/fixtures-shot.mjs 'native-chat/composer/controls/NativeChatComposerLayout' --theme both --scale 2 --out .cache/fixtures/composer-review
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
open docs/reports/assets/2026-12-16-composer-and-bottom-bar-implementation/composer-open-light.png
```

## 7. 参考

确认草图与规格见 `docs/reports/2026-12-16-composer-and-bottom-bar-sketch.md` 及 `docs/reports/assets/2026-12-16-composer-and-bottom-bar-sketch/preview.html`。实现依据 `docs/STYLEGUIDE.md`、`docs/styleguide/native-chat.md` 与 `docs/AGENTS.md` 中的原生聊天规则；相关源码主要位于 `src/renderer/src/components/native-chat/composer/`、`src/renderer/src/components/native-chat/translation/`、`src/renderer/src/components/native-chat/session/options/controls/`、`src/renderer/src/components/native-chat/usage/`、`src/renderer/src/components/ui/button.tsx` 与 `src/renderer/src/assets/main.css`。上一轮底栏融合实现见 `docs/reports/2026-12-15-bottom-bar-harmony-implementation.md`。
