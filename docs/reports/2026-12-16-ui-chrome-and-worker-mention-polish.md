# 顶栏与聊天细节调整

模式切换已移入窗口顶栏，窄栏能完整显示“返回”，聊天中的文件和 Worker 提及也更容易分辨。

## 做完了什么

顶栏将空心侧栏图标、前后导航和 24px 高的模式切换排在一起。侧栏第二行保留品牌和搜索。子会话的返回按钮显示短标签，悬停可看完整 Bot 名称，空间不足时任务标题先省略。

文件和命令使用中性图标与半透明底色。输入和已发送消息复用同一套提供商图标，先认提供商，再认模型，未知时显示通用图标。消息中的合法 Worker 标记保留原始地址，并按会话所属主机打开对应派发。

本次沿用模式切换的布尔值订阅，未新增 Zustand 或 useSyncExternalStore 选择器。没有成员列表的消息沿用模块级空数组。

## 验证边界

仓库增量检查未全绿。未改动的启动布局写入、定时器、主进程阻塞调用、进程导入、本地化目录及 React 编译器基线等检查仍报错。例如启动时间统计读取工作区记录，Office 转 PDF 模块直接导入子进程。此次未改动这些模块或放宽基线，无需用户操作。

本次按要求只做本地源码交付。无头 Chromium 能验证布局与拖动区域样式，不能验证 macOS 原生窗口拖拽。Worker 点击测试验证交给会话处理器的地址，未连接实际远端主机。输入框示例直接渲染共享芯片，未启动完整编辑器。

## 证据

以下为 Chromium 实际渲染的组件。顶栏采用 1000px 场景和 220px 窄侧栏，左端留白为系统红黄绿按钮预留位置。聊天区域宽 610px。

| 场景               | 浅色                                                                                                                                         | 深色                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 展开的侧栏         | ![展开的侧栏浅色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/app-shell__chrome__TitlebarSpacing--narrowSidebar.light.png)         | ![展开的侧栏深色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/app-shell__chrome__TitlebarSpacing--narrowSidebar.dark.png)         |
| 折叠的侧栏         | ![折叠的侧栏浅色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/app-shell__chrome__TitlebarSpacing--collapsed.light.png)             | ![折叠的侧栏深色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/app-shell__chrome__TitlebarSpacing--collapsed.dark.png)             |
| 480px 子会话       | ![480px 子会话浅色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/bots__dispatches__BotSubsessionHeader--narrow480Closing.light.png) | ![480px 子会话深色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/bots__dispatches__BotSubsessionHeader--narrow480Closing.dark.png) |
| 文件与 Worker 芯片 | ![文件与 Worker 芯片浅色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/native-chat__WorkerMentionChip--transcript.light.png)        | ![文件与 Worker 芯片深色](assets/2026-12-16-ui-chrome-and-worker-mention-polish/native-chat__WorkerMentionChip--transcript.dark.png)        |

Vitest 的 9 个文件共 35 项通过，覆盖开关位置、拖动排除、返回不收缩、文件跳转、品牌选择、非法地址和有效 Worker 地址透传。Web 类型检查、格式和静态检查通过。

## 如何复核

在仓库根目录使用 Node 24 和 pnpm 12.18.0，按锁文件安装依赖后执行以下命令。截图脚本使用 Playwright 的无头 Chromium。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 npx vitest run --config config/vitest.config.ts --maxWorkers=2 TitlebarLeftControls.test SidebarModeChrome.test WindowsActionBar.test WindowsTitleBar.test sidebar-nav-header-layout.test BotSubsessionUnifiedHeader.test WorkerMentionChip.test native-chat-prompt-document-text.test use-bot-worker-mentions.test
timeout 900 npm run tc:web
timeout 900 pnpm check:changed --base=HEAD^ --maxWorkers=2
pnpm fixtures:shot app-shell/chrome/TitlebarSpacing:narrowSidebar app-shell/chrome/TitlebarSpacing:collapsed bots/dispatches/BotSubsessionHeader:narrow480Closing native-chat/WorkerMentionChip:transcript --theme both
pnpm fixtures:shot --stop
```

## 参考

见 [OT 完成记录](../milestones/OT-desktop.md)、[窗口控件](../../src/renderer/src/app-shell/chrome/TitlebarLeftControls.tsx)、[子会话顶栏](../../src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.tsx)、[文件目标](../../src/renderer/src/components/native-chat/tools/lines/NativeChatToolFileTarget.tsx)和 [Worker 芯片](../../src/renderer/src/components/native-chat/WorkerMentionChip.tsx)。
