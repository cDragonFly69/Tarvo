# 聊天时间线与 Antigravity 经典版

同一轮连续的思考与工具调用现在默认折成一行。除 Antigravity 外，所有原生聊天 Agent 使用 T3 Code 工作日志。Antigravity 恢复 Wave 4 折叠条与星光。对应 [R97](../requirements.md) 和 [OT 完成记录](../milestones/OT-desktop.md)。

## 交互与兼容

原分组要求至少一次工具调用，导致连续纯思考逐条出现。现在纯思考也能组成工作日志，按轮次、子代理和审批边界分组。展开后可直接阅读思考正文，工具行仍可查看输出与差异。滚动区域上限为 20rem，长列表按内部滚动位置虚拟化。

工具失败时图标标红，进行中以文字微光提示。移除了按模型绘制的 Canvas 与 Wave 5 外壳。Antigravity 按真实 Agent 分流，继续使用经典自动展开策略。Gemini CLI 和旧别名 gemini 使用工作日志。

保留旧消息、工具块与来源字段，未改持久化协议。原有工具与思考之间的流式引用缓存继续生效。核对了浏览器工具行和可见性订阅，快照分别为字符串或空值、布尔值。未增加外部存储选择器。

## 上游与取舍

通过 GitHub API 获取两仓 main 的固定快照和近期提交。源码只取相关文件，保留 MIT 许可。

- [T3 Code 92101d640217c40f0f7f32e76836700deb173ac5](https://github.com/pingdotgg/t3code/tree/92101d640217c40f0f7f32e76836700deb173ac5/apps/web/src/components/chat) 的 WorkLog.tsx 中复用 WorkLogList、WorkLogLine 和 WorkLogButton，从 TimelineRowParts.tsx 取 ActivityShimmerOverlay，从 apps/web/src/index.css 取文字遮罩动画。适配 Tavro 色彩、焦点和离屏策略。见 [T3 许可](assets/2026-12-16-timeline-t3code-orca-and-antigravity-classic/t3code-LICENSE.txt)。
- 对照 TimelineWorkGroupRows、TimelineWorkEntryRow 和 TimelineToolActivityIcon，保留 Tavro 的工具配对、差异、文件操作和图标映射。展开区采用本地渐隐样式，不引入 T3 服务端协议。
- [Orca 7803a6c4e23f815aa872e7a849497baf8b45993c](https://github.com/stablyai/orca/tree/7803a6c4e23f815aa872e7a849497baf8b45993c/src) 的 native-chat-transcript-streamed-slots.ts 在复用流式行前核对 presentation。native-chat-work-run.ts 与 use-native-chat-work-run.tsx 的上游快照与本地改动前一致。见 [Orca 许可](assets/2026-12-16-timeline-t3code-orca-and-antigravity-classic/orca-LICENSE.txt)。
- 从上述 Orca 快照复用 native-chat-begin-patch.ts、native-chat-unified-patch.ts 和 native-chat-patch-parsing.test.ts，包含 [da4099d2 · #71171](https://github.com/stablyai/orca/pull/71171)，修复带转义文件名、重命名和正文引用结束标记时的编辑明细。
- 按本地 4ada65d0b 的 NativeChatToolRun 和 NativeChatTurnActivityLine 恢复 Antigravity 经典路径。其他候选见[独立清单](2026-12-16-upstream-orca-t3code-reusable-updates.md)。

## 证据

Node 24.24.0 下 18 个 Vitest 文件共 72 项通过。覆盖 52 条思考跨轮隔离、15 条历史思考的真实消息行展开、混合工具、四种运行时各 40 次流式渲染、旧别名、经典星光、纯文字微光及失败图标。未出现 React #185。

无头 Chromium 固定夹具宽度 760，两个主题 pageErrors 均为空。画面依次展示收起、展开且有错误、进行中、Gemini CLI 和 Antigravity。截图验证静态渲染，未连接真实服务或穷举所有历史记录。

![浅色时间线](assets/2026-12-16-timeline-t3code-orca-and-antigravity-classic/native-chat__tools__runs__AllAgentNativeTimelines--allAgentNativeTimelines.light.png)

![深色时间线](assets/2026-12-16-timeline-t3code-orca-and-antigravity-classic/native-chat__tools__runs__AllAgentNativeTimelines--allAgentNativeTimelines.dark.png)

## 复核

使用 Node 24 与仓库锁定的依赖，设置 `TAVRO_BACKGROUND_LAUNCH=1`，在仓库根运行以下命令。Web 默认 composite 检查在未改动的 vendor/openidea/editor/core/cm/gutterDrag.ts:32 遇到 TS4094，关闭声明生成后独立检查通过。Node 独立检查通过。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 npx vitest run --config config/vitest.config.ts NativeChatToolRun.test.tsx native-chat-thinking-style.test.tsx p3-mixed-history-regression.test.tsx native-chat-work-run native-chat-transcript-slots native-chat-transcript-streamed-slots native-chat-patch-parsing native-chat-tool-run native-chat-edit- runtime-adapters runtime-activity.test NativeChatReasoningRow.performance native-chat-tool-line-view native-chat-activity-row provider-timeline- --maxWorkers=2
timeout 900 npx tsc --noEmit -p config/tsconfig.node.json
timeout 900 npx tsc --noEmit --composite false --declaration false -p config/tsconfig.tc.web.json
node config/scripts/component-fixtures/fixtures-shot.mjs '*AllAgentNativeTimelines*' --theme both --out docs/reports/assets/2026-12-16-timeline-t3code-orca-and-antigravity-classic/
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 验证边界

本次仅做本地提交，未推送、打包或改动已安装应用。改动文件的 oxfmt、oxlint --deny-warnings 和代码质量检查均已通过。初次门禁指出上游焦点环对比度不足，已改为 Tavro 标准 ring-ring。仓库内置 Node、Web、CLI、Bot 类型检查及增量单测通过。

完整 check:changed 仍未通过。全仓检查报告焦点读取、布局写入、主进程阻塞、定时器、宿主读取、React 编译器、导入边界和本地化问题。例如 GitHubCliSignIn.tsx 存在额外焦点读取，office-pdf-converter.ts 直接导入 child_process。删除旧分类胶囊也使 categoryRead 等翻译键不再被引用，保留历史目录，未批量重写多语言资源。

首次执行 pnpm 发生 ENOEXEC，调用本机 12.18.0 的 JS 入口时自动安装因 node_modules 符号链接被拒。已恢复被自动安装改写的相邻工作区四个包链接，当前工作区改用独立离线依赖。可用 `timeout 900 pnpm check:changed --base=be61cbaee6` 复核。
