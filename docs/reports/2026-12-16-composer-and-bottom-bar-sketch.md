# 输入框控件与底部微指标行交互草图

2026 年 12 月 16 日 · 基于 `cDragonFly69/rust-all-fixes-and-perf-integration`（`8d209a5f1b73`）· 仅设计草图，待确认

## 1. 一句话结论

交互草图已经完成，可直接在浏览器打开审阅新版控件、底部微指标行的紧凑方案、翻译开关两态与权限模式切换。`src/` 应用源码未改动，未打包、未推送，也未触碰 `/Applications/Tavro.app`。

## 2. 做完了什么

草图按“完整应用窗口加底部控件对照条”的方式呈现，顶部控制栏可一键切换明暗、新版与图 1 现状、微指标行三档留白、模型位置、会话状态与标尺。底部对照条同时展示微指标行占位对比、翻译关闭与打开两态、发送按钮空闲与可发送与生成中三态，方便直接审阅而不必逐项点击。

微指标行默认收紧为 26px 行高，紧贴输入框底边 4px，底部保留 6px，合计占位 36px；对照态按图 1 复刻了 62px 的宽松占位。行内依次为主机、工作区、分支、缓存读取与命中率、tok/s，以及上下文圆环。上下文圆环从工具栏移入此行尾部，用 13px 环形进度配合“上下文 38%”文字表示。

输入框工具栏按图 2 重做。左侧保留“+”附件按钮，默认仍把模型放在右侧，按钮样式改为图 2 的 18px 模型图标、14px 半粗模型名、13px 思考等级和下拉微标；右侧依次为模型、权限徽章、翻译、麦克风、发送。切换到“图 2 左侧位置”后，模型移到“+”右侧，右侧只保留权限、翻译、麦克风与发送。旧版工具栏里的竖分隔线在新版中取消。

翻译按钮固定在权限徽章右侧、麦克风左侧。关闭时是低对比的 18px 单色“文A”图标，悬停显示“翻译已关”；点击后变成 30px 高的淡彩胶囊，显示“文A”图标和 11px 的“中→英”微标，提示为“翻译已开 · 中文 → English”。再点一次恢复关闭态，控件宽度平滑收回到 30px。

权限徽章点击后弹出权限模式菜单，包含默认权限、完全权限、仅计划三项，分别切换盾牌勾选、盾牌警示和计划图标，并显示对应说明。完全权限使用琥珀色图标、文字与 11% 淡底，仅计划使用蓝色图标、文字与 9% 淡底；默认权限保持图 2 的无底色中性样式。

发送按钮是 30px 实心圆。输入内容后为深色实心圆配白色上箭头；清空后变为浅灰底与浅灰箭头，点击会把焦点送回输入框；生成中变为深色圆配 10px 圆角方块，再次点击停止并回到空闲态。直接输入文字、按回车发送、预置状态按钮三种操作保持一致。

顶部标尺模式可叠放虚线测量框，实时标出输入框卡片、模型、权限、翻译、发送与微指标行的尺寸及当前上下留白，标签会自动错行避免重叠。

### 精确规格

| 区域 | 参数 | 数值 |
| --- | --- | --- |
| 输入框卡片 | 宽度、圆角、内边距、描边 | 最大 780px；圆角 20px；上 16px、左右 16px、下 14px；1px 描边配双层柔和阴影；实测卡片高 102px |
| 输入文本 | 字号、行高、占位色 | 15px / 24px，行高固定；占位文字使用较淡的次要文字色；最小高度 24px，最多增长到 132px |
| 工具栏 | 高度、上距、排列 | 高 30px；与输入区间距 16px；左右两端对齐；左侧按钮间距 4px，右侧控件间距 3px |
| 发送按钮 | 尺寸、线宽、停止符号 | 30×30px 圆形；箭头 15px、约 1.95 线宽；停止方块 10px、圆角 2.5px；按钮左边距 4px |
| 附件与麦克风 | 命中区、图标 | 均为 30×30px、圆角 9px；“+”图标 18px、1.7 线宽；麦克风图标 17px、1.65 线宽；无竖线 |
| 模型按钮 | 图标、名称、思考等级、微标 | 图标 18px；名称 14px / 600 / -0.01em；思考等级 13px / 400 / 次要色；下拉微标 13px；按钮高 30px、圆角 9px、元素间距 6px |
| 权限徽章 | 文字、图标、微标、状态 | 文字 13px / 500；盾牌图标 16px、1.6 线宽；下拉微标 13px；默认权限中性无底色，完全权限琥珀淡底，仅计划蓝色淡底 |
| 翻译按钮（关） | 尺寸、图标、提示 | 30×30px、圆角 9px；图标 18px、1.65 线宽；无底色；提示文字“翻译已关” |
| 翻译按钮（开） | 尺寸、颜色、文字 | 高 30px、全圆角胶囊、左右内边距 9px / 7px；淡蓝底与描边；图标 18px 加 11px / 500 的“中→英”；实测宽 71.5px；提示“翻译已开 · 中文 → English” |
| 微指标行 | 文字、图标、间距、内容 | 11px / 16px；文字图标 12px；项内边距 5px、项间距 10px；上下文环 13px、半径 5.4、描边 1.7px、38% 进度；六项内容横向居中 |
| 紧凑方案 | 上距、行高、底距、占位 | 4px、26px、6px，合计 36px；相比草图图 1 对照态的 62px 减少 26px（约 42%） |
| 标准方案 | 上距、行高、底距、占位 | 8px、30px、10px，合计 48px |
| 旧版留白 | 上距、行高、底距、占位 | 18px、32px、16px，合计 66px |
| 图 1 对照态 | 上距、行高、底距、占位 | 18px、30px、14px，合计 62px |

补充说明：图 1 对照态按参考截图复刻，用来呈现留白偏大的现状；当前源码里微指标行使用 `mt-1.5`、`min-h-5.5` 与容器 `pb-3`，正式实现时会先按当前源码实测再校准旧态数值。打开态胶囊的“中→英”是示意目标语种，接入时应绑定现有翻译设置。

## 3. 没做完什么

本轮只交付设计草图、对比截图与规格说明，没有修改应用代码。输入框控件仍停留在静态草图逻辑，模型按钮点击只给出示例提示，权限菜单说明与文档数据为示例内容，不代表最终接入后的真实服务状态。

翻译目标语种暂以“中→英”占位，尚未与现有翻译设置项逐一核对。底部旧版对照按参考图复刻，正式开发前需要用当前分支的组件夹具重新量一次实际尺寸。

## 4. 证据

草图文件为单文件自包含 HTML，大小约 110 KB，不引用外部资源，也没有使用 `100vh`。两张对照图由无头 Chrome 在 1440×920 视口、2 倍像素密度下渲染为 2880×1840 PNG；渲染进程已退出，本任务没有留下浏览器进程。

![浅色新版草图](assets/2026-12-16-composer-and-bottom-bar-sketch/light.png)

![深色新版草图](assets/2026-12-16-composer-and-bottom-bar-sketch/dark.png)

在无头 Chrome 里通过 CDP 执行了 15 组交互与布局检查，全部通过。检查覆盖翻译开关宽度与提示、权限三项切换、输入与会话三态、图 1 对照态与恢复、三档微指标行尺寸、模型左右位置、标尺标签无重叠、明暗切换、悬停提示，以及 1100px、760px、390px 三个宽度下无横向溢出与控件不越界；页面无脚本报错。布局实测：紧凑态上距 4px、行高 26px、底距 6px；图 1 对照态为 18px、30px、14px；发送按钮 30×30px；翻译关 30px、开 71.5px。这些结果证明草图自身可交互、尺寸符合规格，不等同于真实 Electron 应用的验收。

## 5. 需要你决定的问题

1. 是否按默认推荐落地：微指标行采用“紧凑 26px”，模型默认留在右侧（保持当前使用习惯），翻译默认关闭并以“中→英”淡彩胶囊表示打开态。
2. 翻译打开态希望显示“中→英”语种微标，还是显示“翻译已开”四个字；前者更短、更贴近图 2 的紧凑程度，后者更直白但按钮会再宽约 20px。
3. 模型默认位置确认放在右侧，还是改回图 2 的左侧“+”旁边；两者的样式和字号完全一致，只差位置。

## 6. 用户怎么自己复核

在仓库根目录打开草图即可，不需要启动服务或安装依赖：

```sh
open docs/reports/assets/2026-12-16-composer-and-bottom-bar-sketch/preview.html
```

在页面顶部切换“新版 / 图 1 现状”“浅色 / 深色”“微指标行高度”“模型位置”“会话状态”，点击输入框右侧的权限徽章与“文A”按钮，再打开“标尺”查看实时尺寸。也可以直接用带参数的地址打开指定状态，例如：

```sh
open "docs/reports/assets/2026-12-16-composer-and-bottom-bar-sketch/preview.html?theme=dark&trans=on&perm=full&state=working&model=left&metrics=loose&rulers=on"
```

## 7. 参考

基线提交为 `8d209a5f1b73`。样式与暗色变量参照 `src/renderer/src/assets/main.css`、`docs/STYLEGUIDE.md` 与 `docs/styleguide/native-chat.md`；现有输入框结构参照 `src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerToolbar.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerPrimaryButton.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatDictationButton.tsx`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`、`src/renderer/src/components/native-chat/translation/NativeChatTranslationToggle.tsx` 与 `src/renderer/src/components/native-chat/session/options/controls/NativeChatPermissionModePicker.tsx`。呈现规范参照 `docs/reporting.md`，上一轮底栏草图见 `docs/reports/2026-12-15-bottom-bar-sketch-v2.md`。
