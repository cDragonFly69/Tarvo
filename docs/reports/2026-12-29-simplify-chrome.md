# Tavro 极简顶栏与侧栏

极简模式把聊天工具和标签合到一行，深浅主题都已在桌面应用中验证。集成版已在本机替换，运行中的 Tavro 未重启。

## 集成与安装

合并提交 `580f579fb` 后，`01c025329` 修复了两处细节。点击项目筛选器里的“查看活动”会切换视图并关闭弹窗，窄分栏中的 Bot 返回按钮允许收缩。回归测试同时检查了视图和弹窗状态。

以 `e332ce55e` 为基线，增量检查 40 项全部通过。Node 与 Web 类型检查、翻译覆盖、严格 lint 和格式检查均通过。11 个变更测试文件共 42 项通过，工作台渲染在打包前后各通过 4 项。

Apple Development 签名的 arm64 构建、同卷暂存副本及安装后的应用均通过 `codesign --verify --deep --strict`。本地构建未公证。安装版两个版本字段均为 `1.4.265-local.1798605129638.01c0253298f7`。安装与构建的 ASAR 逐字节一致，包含 `data-bot-subsession-return-button` 和 `sidebar.proxyStatus`，未检出 `CompactWorkspaceTools`。

[隔离启动截图](assets/2026-12-29-simplify-chrome/packaged.png)记录了 1280 × 800 的首次启动界面。保留 HOME，使用临时用户目录和模拟钥匙串，pageerror、ErrorBoundary 和 React #185 均为零。替换前后原进程 PID 均为 95872，启动时间均为本机 2026-12-29 18:46:51。

## 改了什么

点标题切换会话，点加号新建。更多菜单提供对话宽度、快捷命令、工作区文件夹和键盘快捷键等操作。Bot 子会话可从标题左侧直接返回。外观设置保留多标签模式。

左栏保留 Tavro、搜索、新建、Bots、项目和额度环。项目筛选器提供未读和进行中选项，沿用未读圆点和运行中动画。左下角的代理入口可直接打开网络面板。

新配置默认收起右栏，已有开关状态继续生效。常规项目显示文件和变更，关联评审时显示检查。极简顶栏显示时钟，空闲的端口、远程主机和防休眠控件让出空间。

消息操作、输入框翻译和麦克风保持原位。分支名称只显示一次，仍可打开 Git 面板或复制工作区路径。Bot 主页沿用单一设置入口，历史任务先显示五条，同一轮的文件变更按路径汇总，展开后仍可查看各次编辑。

## 验证范围

使用 macOS 隐藏 Electron 窗口和 Playwright，视口为 1280 × 800。测试项目使用 Claude 模拟回复，子会话通过工作区的 Bot 标记建立归属。未连接真实模型，未执行真实任务派发或远程主机故障演练。

## 证据

两轮均实点了顶栏菜单、切换器、新建、右栏、时钟、项目筛选、代理、Bot 返回、后台任务和设置，并在外观中切换两种顶栏。两轮均未捕获页面异常、ErrorBoundary 或 React #185。

| 场景       | 深色                                                               | 浅色                                                                |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| 聊天       | [深色](assets/2026-12-29-simplify-chrome/dark-chat.png)            | [浅色](assets/2026-12-29-simplify-chrome/light-chat.png)            |
| 切换会话   | [深色](assets/2026-12-29-simplify-chrome/dark-switch.png)          | [浅色](assets/2026-12-29-simplify-chrome/light-switch.png)          |
| 更多       | [深色](assets/2026-12-29-simplify-chrome/dark-more.png)            | [浅色](assets/2026-12-29-simplify-chrome/light-more.png)            |
| 搜索       | [深色](assets/2026-12-29-simplify-chrome/dark-search.png)          | [浅色](assets/2026-12-29-simplify-chrome/light-search.png)          |
| 筛选       | [深色](assets/2026-12-29-simplify-chrome/dark-filter.png)          | [浅色](assets/2026-12-29-simplify-chrome/light-filter.png)          |
| 文件       | [深色](assets/2026-12-29-simplify-chrome/dark-files.png)           | [浅色](assets/2026-12-29-simplify-chrome/light-files.png)           |
| 变更       | [深色](assets/2026-12-29-simplify-chrome/dark-changes.png)         | [浅色](assets/2026-12-29-simplify-chrome/light-changes.png)         |
| 时钟与时区 | [深色](assets/2026-12-29-simplify-chrome/dark-clock.png)           | [浅色](assets/2026-12-29-simplify-chrome/light-clock.png)           |
| 代理与网络 | [深色](assets/2026-12-29-simplify-chrome/dark-proxy.png)           | [浅色](assets/2026-12-29-simplify-chrome/light-proxy.png)           |
| 子会话     | [深色](assets/2026-12-29-simplify-chrome/dark-subsession.png)      | [浅色](assets/2026-12-29-simplify-chrome/light-subsession.png)      |
| 子会话菜单 | [深色](assets/2026-12-29-simplify-chrome/dark-subsession-more.png) | [浅色](assets/2026-12-29-simplify-chrome/light-subsession-more.png) |
| Bot 主页   | [深色](assets/2026-12-29-simplify-chrome/dark-bot.png)             | [浅色](assets/2026-12-29-simplify-chrome/light-bot.png)             |
| 后台任务   | [深色](assets/2026-12-29-simplify-chrome/dark-tasks.png)           | [浅色](assets/2026-12-29-simplify-chrome/light-tasks.png)           |
| Bot 设置   | [深色](assets/2026-12-29-simplify-chrome/dark-bot-settings.png)    | [浅色](assets/2026-12-29-simplify-chrome/light-bot-settings.png)    |
| 多标签模式 | [深色](assets/2026-12-29-simplify-chrome/dark-tabs.png)            | [浅色](assets/2026-12-29-simplify-chrome/light-tabs.png)            |

## 如何复核

使用 Node 24、pnpm 12.18.0 和本工作树已有依赖。类型检查、翻译覆盖、格式与静态检查均通过。针对性测试覆盖 40 个文件、175 个用例，含工作台四个视图。增量检查在 macOS 上按平台跳过四个 Windows PowerShell 用例。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm test WorkspaceBar.test.tsx BotSubsessionUnifiedHeader quiet-activity-items workbench-render-smoke --maxWorkers=2
```

## 参考

本次沿用 [R97](../requirements.md) 和 [OT 桌面基线](../milestones/OT-desktop.md)。可查看[顶栏菜单](../../src/renderer/src/components/tab-bar/workspace-bar/WorkspaceBarMenu.tsx)、[右栏路由](../../src/renderer/src/components/right-sidebar/RightSidebar.tsx)和[文件汇总](../../src/shared/native-chat/tools/native-chat-turn-diffs.ts)。
