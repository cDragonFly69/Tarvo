# Bot 主会话输入预算与事件投递

## 一句话结论

Bot 现在能在重启后沿用静态提示，合并短时间内的工作通知，并在安全空闲时主动缩短上下文。

## 做完了什么

本次对应 R97、OT 桌面阶段和 BUG-119。原排查窗口内，主会话上下文最高达到 479,950 tokens。相同 Scout 样本的无连接前缀从 29,103 降到 3,990 字符，减少 86.3%。协议升级只追加 267 字符，确认后下一轮追加为零。

Antigravity 和 Claude 恢复已有会话时沿用原前缀。连接说明按启动时的绑定裁剪，允许复用同批 worker。记忆随消息投递，离线变更只保留摘要指纹供比较，必要时重新发送有长度上限的索引。会话回执跨重启保存，事件不催问主人。

本地普通文本邮件按首封起算 15 秒合并，每封独立确认。主人无说明地完成计划中或等待中的任务时免唤醒。取消、说明以及进行中或待确认任务的关闭照常通知。图片、超长内容和不同外部路由保留独立投递。

主会话默认达到 120,000 tokens 后检查空闲状态，跳过待发送、阻塞问题和运行中的工具。优先压缩，仅支持清空时先保存活跃工作及近期对话摘录供下轮衔接。两种命令均缺失时保持原会话。冷却 30 分钟，环境变量 `TAVRO_BOT_CONTEXT_TOKENS=0` 可关闭。

历史 21 次整理失败中仅 8 次明确超时。整理现在使用独立草稿指令，减少输入，限制为 3 分钟清醒时间。连续失败按 24、48 小时退避，第三次停止自动尝试，手动入口保留。

## 没做完什么

没有调用付费服务复测 48 小时，字符降幅不能直接换算为账单降幅。历史失败记录不足以定位每次供应商中断的原因，整理成功率和真实缓存命中率仍待观察。

仓库增量门禁通过 19/29。失败涉及 daemon 阻塞、直接打开链接、同步文件与进程调用、周期定时器、Zod 延迟加载、阻塞辅助函数、测试收集、导入边界及本地化提取。测试收集缺少 macOS 安装脚本的运行器。逐路径核对发现 Claude 启动调用命中阻塞检查，基线 73bfa2a4e 已有该调用。本次未改动无关模块或放宽门禁。

## 证据

[测量与测试摘录](assets/2026-12-28-bot-token-budget/validation.txt)记录了各连接配置的长度。Wave 73 加固定向测试通过 146/146，受影响单测通过，四视图渲染通过 4/4。Node、Web 类型检查和改动源码的严格 lint、格式检查通过。

未连接 Google 时保留一行连接指引。工具文件损坏只影响扩展工具说明。回执缓存和磁盘 JSON 各保留最多 128 个会话，磁盘按修改时间淘汰，销毁会话时同步移除回执、暂存摘要和未触发的提醒。关闭运行环境也会取消待发提醒。

[预算测试](../../src/main/bots/bot-token-budget.test.ts)覆盖前缀、回执、水位和退避。[邮箱测试](../../src/main/runtime/orchestration/mailbox/structured-mail/structured-mail-batch.test.ts)使用 SQLite 验证批量投递和冲突回滚。

## 用户怎么自己复核

在仓库根目录执行以下命令。工作台测试位于当前分支的 app-shell 目录。前缀命令可在基线和本次提交分别运行。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
pnpm exec tsx -e "import {buildBotPreamble} from './src/main/bots/bot-preamble'; console.log(buildBotPreamble({name:'Scout',agent:'antigravity',soul:'test',memory:'test'}).length)"
timeout 60 pnpm vitest run --config config/vitest.config.ts --maxWorkers=2 src/main/bots/bot-token-budget.test.ts src/main/bots/bot-turn-receipts.test.ts src/main/bots/bot-memory*test.ts src/main/bots/{bot-active-work,bot-background-agents,bot-group-turn-body,bot-items-open-questions,bot-items-owner-cancel,rust-bot-projection-client}.test.ts src/main/acp/session/start/acp-structured-handshake-session-open.test.ts src/main/bots/bot-session-instructions*test.ts src/main/runtime/orchestration/mailbox/structured-mail/*test.ts src/main/runtime/rpc/methods/bots-items-*test.ts src/main/bots/bot-failure-codes.test.ts
timeout 60 pnpm vitest run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 900 pnpm check:changed --base=73bfa2a4e
```
