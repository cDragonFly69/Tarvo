# 活动流命令行与状态文案

基于 `f4524b0c8`，Antigravity 和 WorkLog 共用透明命令行。默认只显示终端图标、单行命令和可展开提示，耗时与退出码按需显示。失败时图标标红，悬停时轻微提亮或加深。

## 明暗对照

同一组模拟数据在无头 Chromium 中渲染，组件宽 680 CSS 像素。点击两条命令均能展开并显示 ready，按钮计算样式为透明背景、零边框。

| 主题 | 修改前                                                                      | 修改后                                                                     | 展开输出                                                                      |
| ---- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 浅色 | [查看](assets/2026-12-17-polish-timeline-command-and-copy/before-light.png) | [查看](assets/2026-12-17-polish-timeline-command-and-copy/after-light.png) | [查看](assets/2026-12-17-polish-timeline-command-and-copy/expanded-light.png) |
| 深色 | [查看](assets/2026-12-17-polish-timeline-command-and-copy/before-dark.png)  | [查看](assets/2026-12-17-polish-timeline-command-and-copy/after-dark.png)  | [查看](assets/2026-12-17-polish-timeline-command-and-copy/expanded-dark.png)  |

## 文案与参考风格

参考 Codex 与 Claude Code 的短状态写法，区分思考和工具组耗时。Codex 思考行从 Working、Worked for 4s 改为 Thinking、Thought for 4s，工具组保留 Worked for 4s。中文按语义表达，不混入额外英文。

已结束的思考优先展示 Markdown 标题或首句，保留每条原文的展开入口。没有可读摘要时使用耗时或“思考过程”。内容相同的摘要仍各自保留。组合状态从“正在运行 3 条命令 和 正在读取 10 个文件”改为“正在运行 3 条命令、读取 10 个文件”，三项以上同样只保留首个时态标记。

下表覆盖简体中文目录中全部 43 处变化。失败动词对应工具已报告失败的分支。

| 键尾                     | 原文                              | 新文案                       |
| ------------------------ | --------------------------------- | ---------------------------- |
| `reasoning`              | 推理                              | 思考过程                     |
| `failedCount`            | {{value0}} 个失败                 | {{value0}} 次失败            |
| `interruptedCount`       | {{value0}} 已中断                 | {{value0}} 次中断            |
| `fullOutputPartial`      | 正在显示 {{total}} 中的 {{shown}} | 已显示 {{shown}} / {{total}} |
| `listed`                 | 列出了                            | 已列出                       |
| `ran`                    | 运行了                            | 已运行                       |
| `read`                   | 读取了                            | 已读取                       |
| `edited`                 | 编辑了                            | 已编辑                       |
| `searched`               | 搜索了                            | 已搜索                       |
| `searchedWeb`            | 搜索了网页                        | 已搜索网页                   |
| `fetched`                | 获取了                            | 已获取                       |
| `added`                  | 添加了                            | 已添加                       |
| `deleted`                | 删除了                            | 已删除                       |
| `renamed`                | 重命名了                          | 已重命名                     |
| `subagent`               | 子代理                            | 子智能体                     |
| `triedRead`              | 尝试读取                          | 读取失败                     |
| `triedEdit`              | 尝试编辑                          | 编辑失败                     |
| `triedSearch`            | 尝试搜索                          | 搜索失败                     |
| `triedList`              | 尝试列出                          | 列出失败                     |
| `triedFetch`             | 尝试获取                          | 获取失败                     |
| `triedSearchWeb`         | 尝试搜索网页                      | 网页搜索失败                 |
| `runBrowserOne`          | 使用了浏览器                      | 已使用浏览器                 |
| `runPlanOne`             | 更新了计划                        | 已更新计划                   |
| `runPair`                | {{value0}} 和 {{value1}}          | {{value0}}、{{value1}}       |
| `runLivePlanOne`         | 更新计划                          | 正在更新计划                 |
| `runLiveSearch_other`    | 正在进行 {{count}} 次搜索         | 正在搜索（{{count}} 次）     |
| `runLiveWebSearch_other` | 正在进行 {{count}} 次网页搜索     | 正在搜索网页（{{count}} 次） |
| `runLivePlan_other`      | 正在进行 {{count}} 次计划更新     | 正在更新计划（{{count}} 次） |
| `responding`             | 代理正在回复                      | 正在回复                     |
| `thinking`               | 思考中                            | 思考中…                      |
| `timelineWorking`        | 工作中                            | 处理中                       |
| `worked`                 | 已工作                            | 已完成                       |
| `reasoning`              | 推理中                            | 思考中…                      |
| `reasoned`               | 已推理                            | 思考过程                     |
| `reasonedFor`            | 推理了 {{duration}}               | 已思考 {{duration}}          |
| `workingFor`             | 已工作 {{value0}}                 | 已处理 {{value0}}            |
| `workedFor`              | 工作了 {{value0}}                 | 用时 {{value0}}              |
| `toggleDetails`          | 切换回合详情                      | 展开或收起本轮详情           |
| `draftingResponse`       | 正在起草回复                      | 正在回复                     |
| `reviewingToolResults`   | 正在检查工具结果                  | 正在查看工具输出             |
| `coordinatingAgent`      | 正在协同其他智能体                | 正在与其他智能体协作         |
| `thought`                | 已思考                            | 思考过程                     |
| `thoughtForDuration`     | 思考了 {{duration}}               | 已思考 {{duration}}          |

## 验证

Node 24.24.0、pnpm 12.18.0。所有改动均未新增或修改 Zustand 或 useSyncExternalStore 选择器。比对基线确认中文键与插值参数一致，未改英文键、其他语言目录或 en-runtime-required.json。

- Vitest 使用 config/vitest.config.ts 运行思考样式、工具分句、行视图与分类测试，19 项通过。使用 config/vitest.performance.config.ts 运行流式思考性能测试，1 项通过。
- `pnpm tc:web` 按 config/tsconfig.tc.web.json 通过。单独运行原生 tsc 默认开启 composite，在未修改的 vendor/openidea/editor/core/cm/gutterDrag.ts 报 TS4094，仓库 Web 入口按约定关闭 composite。
- 改动源码的 `npx oxfmt --check` 和 `npx oxlint --deny-warnings` 均通过。
- 复现折叠态可运行 `TAVRO_BACKGROUND_LAUNCH=1 pnpm fixtures:shot native-chat/tools/runs/TimelinePolish:timeline --theme both`，完成后运行 `pnpm fixtures:shot --stop`。仅验证桌面组件，未启动已安装的应用。

## 仓库门禁

`pnpm check:changed --base=HEAD` 用时 222.7 秒，40 项中 25 项通过，包括关联单测、类型检查、格式和 lint。15 项失败的诊断未指向本次改动的文件，未放宽基线。

失败项涉及焦点和布局、主进程阻塞调用、计时器、渲染时翻译、仓库与工作区读取、React 编译器、导入边界，以及本地化覆盖、目录与提取。例如 GitHubCliSignIn.tsx 的焦点读取、office-pdf-converter.ts 的进程导入，以及 appRail.updates.availableHint 的多处默认值冲突。
