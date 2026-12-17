# 活动流单行摘要与实时预览收起

非 Antigravity 的原生活动流现在只保留一行融合摘要。进行中在摘要下方露出最新 2–3 行预览，完成后预览用 340ms 纯 CSS 折叠收起并展示完整回复，点击摘要行可回看限高滚动明细。Google Antigravity 经典星光版保持原样。

## 行为

普通原生聊天进行中不再画顶部“● 已处理 Xs ────”整轮耗时线，也不再在底部重复“处理中…”状态行。工具运行、纯思考与完成态共用同一个摘要入口，状态切换如下。

| 状态                     | 摘要行                                                          | 下方区域                                                                             | 点击摘要行                                 |
| ------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------ |
| 工具运行中（已过 12 秒） | 单色图标 + `正在运行 2 条命令、读取 1 个文件 · 12s`，文字带微光 | 最新 3 条命令 / 读取文件 / 思考首句预览，上下边缘柔和渐隐                            | 展开完整明细，同时收起预览                 |
| 纯思考，无工具           | 单色思考图标 + `思考中 · 7s` 或思考首句摘要，文字带微光         | 最多 3 行思考摘要预览                                                                | 展开或收起流式思考正文                     |
| 完成后（已用时 12 秒）   | `已用时 12s · 运行 2 条命令、读取 1 个文件`，无多余图标         | 预览按 `grid-template-rows` 与 `opacity` 在 340ms 内收起；随后卸载，不保留微光或过渡 | 展开单层限高滚动明细（最大 20rem，带渐隐） |
| 运行中手动展开过明细     | 同上                                                            | 明细保持展开，完成后不强行收起                                                       | 自行收起                                   |

完成态不再把过程行整体折到顶部耗时栏后面，最后由工具运行摘要行承担整轮耗时与回看入口；这保证了“已用时”摘要与完整回复紧邻。Antigravity 仍走原有回合折叠、经典工具头与星光动效。

## 实现

摘要与预览集中在 `NativeChatToolRun.tsx` 与新增的 `NativeChatActivityPreview.tsx`。预览时间取现有可见性共享时钟，完成态取该轮已记录的用时；手动展开状态由既有 disclosure key 保留。`NativeChatTurnActivityLine.tsx` 的非 Gemini 分支改为融合思考摘要。`NativeChatTranscriptRow.tsx` 在非 Antigravity 普通会话隐藏旧状态栏；带 `turnBot` 的机器人对话保留原身份栏。`use-native-chat-transcript-slots.ts` 为非 Antigravity 关闭整轮折叠并判断是否隐藏底部状态行。

`main.css` 增加 `.native-chat-activity-preview` 样式，使用 `340ms cubic-bezier(0.22, 1, 0.36, 1)` 过渡 `grid-template-rows` 与 `opacity`；`prefers-reduced-motion: reduce` 下关闭过渡，预览立即卸载。收起动画结束后组件移除预览 DOM，完成态不渲染微光覆盖层。

国际化新增 `components.native-chat.status.workedForSummary`，同步全部 11 个语种目录；移除已无引用的 `tool.stepCount` 与 `tool.stepsCount_*`（原仅存在于英文和简体中文目录），并重新生成 `en-runtime-required.json`（3092 / 26337 条）。所有改动文件未新增或修改 Zustand、`useSyncExternalStore` 选择器，未新增返回新建数组或对象的选择器。

## 截图

同一组模拟对话在无头 Chromium 中按 760 CSS 像素宽渲染，覆盖 4 个状态与明暗两套主题。Antigravity 一列为改动后经典路径的对照记录。

| 状态                 | 浅色                                                                                                                                         | 深色                                                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 进行中 3 行预览      | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--livePreview.light.png)        | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--livePreview.dark.png)        |
| 完成收起与完整回复   | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--completedCollapsed.light.png) | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--completedCollapsed.dark.png) |
| 点击展开限高明细     | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--expandedDetails.light.png)    | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--expandedDetails.dark.png)    |
| Antigravity 经典路径 | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--antigravityClassic.light.png) | [查看](assets/2026-12-17-timeline-single-line-preview-auto-collapse/native-chat__tools__runs__ActivityPreview--antigravityClassic.dark.png) |

复现命令为 `TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/fixtures-shot.mjs 'native-chat/tools/runs/ActivityPreview:*' --theme both --out docs/reports/assets/2026-12-17-timeline-single-line-preview-auto-collapse`，完成后使用 `fixtures-shot.mjs --stop` 关闭夹具服务。

## 验证

Node 24.22.3、pnpm 12.18.0，所有检查在独立工作树完成。

- 相关 Vitest 共 12 个文件、47 项通过，其中新增 `native-chat-activity-preview.test.tsx` 10 项，覆盖三行复读消除、单一摘要头与最新 3 行预览、完成后自动收起与卸载、运行中手动展开后不强行收起、点击回看明细、纯思考摘要、减少动态效果，以及 Antigravity 经典路径不受影响。
- `tsc --noEmit --composite false --declaration false -p config/tsconfig.tc.web.json` 退出码 0。
- 改动源码与样式共 16 个文件通过 `oxfmt --check`；11 个语种目录与 `en-runtime-required.json` 格式化检查通过。
- 改动 TS/TSX 共 15 个文件通过 `oxlint --deny-warnings`，退出码 0。
- `generate-runtime-required-english-catalog.mjs` 无 `--fix` 校验退出码 0，报告 `3092 of 26337 English entries`。
- 8 张 PNG 截图均由无头 Chromium 渲染，存放于同名资源目录。

## 边界

本次只在独立分支 `cDragonFly69/feat-timeline-single-line-preview-collapse` 做本地提交，未推送、未打包，未修改 `/Applications/Tavro.app`。截图来自组件夹具与无头 Chromium，未启动已安装应用做真实服务对话验收；整仓 `pnpm check:changed` 全量门禁未运行。
