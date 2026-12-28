# 压缩完成后只留一条分隔线

手动和自动压缩的显示已在本地完成，等待独立审查。仓库检查仍有失败，尚未合入或部署。

## 做完了什么

普通聊天、工作区、Bot 主聊天和 TCode 使用同一套消息列表。手动命令包含参数或从历史恢复时，不再显示用户气泡、导航标记或空白用时。自动压缩有真实回执时保留「上下文已压缩」，没有回执时不伪造成功提示。

群聊独立绘制成员标题，现在也读取同一判定。执行时保留停止操作和进度，结束后保留真实正文、工具、任务、变更及错误。命令仍保存在原记录中，失败和重试沿用原有处理。

## 没做完什么

扩展单测 792 项通过 748 项。其余 44 项在基线 `c13ca4cf1` 的相同七个文件上全部复现，涉及问答卡、子代理面板、会话状态、Shield 和暂停恢复。基线由 Git 归档源码复跑，临时 Vite 配置只增加了读取工作区资源和 pnpm 依赖的路径。两次失败名称逐条相同。

增量门禁 42 项通过 29 项。其余 13 项涉及阻塞调用、链接、计时器、Zod、本地化、测试收集、导入边界和 React Compiler。报错输出未指向本次修改文件。没有改动无关模块或放宽仓库规则。

未连接真实账号发送命令，未重启生产应用，也未实际点击重试。按验收约定使用模拟回执和历史输入，未验证各提供方是否每次都上报自动压缩进度。当前环境无项目指定的 Electron 技能，改用仓库组件夹具和 Playwright CDP。无需用户操作，由协调者安排独立审查。

## 证据

[验证摘录、变更文件及失败清单](assets/2026-12-28-compact-silent-ui/verification.txt)记录了 14 个源码和测试文件。Node 与 Web 类型检查、格式、严格 lint 和增量关联单测通过。专项 12 项、现有群聊 2 项及四视图 4 项均通过。另用临时群聊样本验证运行中和两种完成状态，3 项通过。

四视图覆盖 Bot 主聊天、文件夹、普通项目、TCode 的挂载，使用了消息列表替身。Electron 单独挂载真实回合钩子、消息行和进度组件，输入命令后切换模拟状态。Antigravity、Codex、Claude、Grok、DeepSeek Harness 各验证两种主题、六种状态，共 60 项。页面异常、错误边界和 React #185 均为零。调试实例已关闭。

| Codex 截图 | 浅色                                                                             | 深色                                                                            |
| ---------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 压缩中     | [查看](assets/2026-12-28-compact-silent-ui/01-compacting-in-progress-light.png)  | [查看](assets/2026-12-28-compact-silent-ui/01-compacting-in-progress-dark.png)  |
| 完成       | [查看](assets/2026-12-28-compact-silent-ui/02-compacted-clean-divider-light.png) | [查看](assets/2026-12-28-compact-silent-ui/02-compacted-clean-divider-dark.png) |

## 如何复核

在仓库根目录使用 Node 24.24.0 和 pnpm 12.18.0。提交后以本次基线作为增量检查的起点。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test native-chat-compact-turn BotGroupTurn workbench-render-smoke.test.tsx --maxWorkers=2
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 900 pnpm test src/shared/native-chat/ src/renderer/src/components/native-chat/ agent-session-conversation-outline provider-frame-activity compaction workbench-render-smoke --maxWorkers=2
timeout 900 pnpm check:changed --base=c13ca4cf1
```

本机临时目录 `/tmp/tavro-compact-silent-ui/` 保留了截图、夹具和检查输出。Electron 使用独立用户目录、基础密码存储和模拟钥匙串，未改动 HOME。

## 参考

见 [R97 阶段记录](../milestones/OT-desktop.md)、[压缩识别规则](../../src/shared/native-chat/transcript/turns/native-chat-compact-turn.ts) 和 [群聊回合](../../src/renderer/src/components/bots/BotGroupTurn.tsx)。与 #329 在核对时没有同名源码改动，沿用 `NativeChatTurnActivityLine` 的 `activityText` 和 `compacting` 阶段。截图来自本分支，未包含 #329 新动效。
