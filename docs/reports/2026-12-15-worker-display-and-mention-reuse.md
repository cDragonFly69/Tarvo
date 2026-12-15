# OT 子工作者路由显示与 Bot 提及复用

2026-12-15 完成桌面端实现。范围对应 [R97](../requirements.md)、[OT 桌面阶段](../milestones/OT-desktop.md) 与 [BUG-025](../bug-checklist.md)。

## 如何使用

在 Bot 聊天输入框键入 `@`，从 Workers 区选择历史工作者并写明任务。列表按最近派发时间排序，同一会话只列一次。可以搜索工作者编号、任务标题、客户端、提供商或模型。

单行显示短编号、提供商、模型、思考等级和可用的剩余额度。官方账号优先使用对应账号的首个额度窗口。没有读数时省略百分比。暂停工作者并切换配置后，重新打开菜单或发送已有草稿都会读取新配置。

![浅色主题下的工作者列表](assets/2026-12-15-worker-display-and-mention-reuse/native-chat__composer__pickers__NativeChatMentionAgents--workerRoutes.light.png)
![深色主题下的工作者列表](assets/2026-12-15-worker-display-and-mention-reuse/native-chat__composer__pickers__NativeChatMentionAgents--workerRoutes.dark.png)

## 根因和改动

工作者启动时可以只指定 CLI 别名。原有选择器缺少账号目录中的模型映射，可能把全局当前账号当成实际来源。现在 `native-cli-route.ts` 读取 Claude 和 Codex 的本机配置，结合显式绑定、启动账号和会话选项解析显示信息。端点唯一匹配时使用 CC Switch 名称，否则只显示安全来源。

`bot-worker-routes.ts` 复用聊天树中的直接派发及当前会话记录。草稿只保存引用。发送时由主机补充路由和会话信息，Bot 可以用 `worker-start --reuse-route <dispatch_id>` 新建同配置工作者，或向原派发续办。未提及时沿用原有逻辑。

派发前按调用会话核实 Bot 和工作者归属。显式绑定重新核对来源，原生 API 保留 CLI 配置并核对账号目录。不会在草稿或 Bot 上下文中写入 API 密钥、配置路径或原始端点。

## 验证和边界

定向 Vitest 的 6 个文件共 26 项全部通过，覆盖原生映射、提及引用、切换后重读、无提及路径、启动校验和账号额度。Node 和 Web 类型检查、46 个文本文件的格式检查与 43 个源码文件的 lint 均通过。截图来自 480 像素宽的离屏组件，使用合成数据，服务已关闭。

首次 `pnpm check:changed --base=HEAD` 通过 26 项，失败 16 项。关联单测、四个类型项目、格式和 lint 通过。失败集中于仓库阻塞调用、布局与焦点读取、国际化、React 编译和导入边界等检查。派发模块命中的 `createWorkerWorktree` 来自原有工作区创建逻辑，未修改检查基线。

最终门禁通过 25 项，失败 17 项。除上述 16 项外，`structured-worker-slow-start.test.ts:70` 在并发检查时读到 `pending`，预期为 `starting`。单独复跑该文件的 5 项全部通过。未确认这次状态差异的原因，整体门禁仍未通过。

本次覆盖当前 Bot 在执行主机直接派发、可解析模型的 Claude、Codex 和 Antigravity 结构化会话。原生配置反映主机可读取的设置，无法确认上游服务内部再次转发的模型。额度来自本机已有的用量读数，远端或未知读数不借用本机账号。未调用真实付费模型，未执行完整 Electron 端到端派发，未打包或更新安装版。

以下命令可在 Node 24、pnpm 12.18.0 环境复核核心路径。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test src/main/cc-switch/native-cli-route.test.ts src/main/bots/bot-worker-mention.test.ts src/renderer/src/components/bots/use-bot-worker-mentions.test.ts src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts src/main/cc-switch/cc-switch-provider.test.ts src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts --maxWorkers=2
npm run tc:web
tsc -p config/tsconfig.node.json --noEmit
pnpm fixtures:shot native-chat/composer/pickers/NativeChatMentionAgents:workerRoutes --theme both --out docs/reports/assets/2026-12-15-worker-display-and-mention-reuse
pnpm fixtures:shot --stop
```
