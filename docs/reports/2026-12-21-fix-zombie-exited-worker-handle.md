# BUG-062 已退出 Worker 句柄与侧边栏计数

基于 `6fd6093fc` 修复了重启和提供商退出后遗留的聊天 Worker。已确认退出的尝试现在结算为失败，资源变为可回收，聊天仍可查阅和续接。

## 修复范围

运行时在租约释放和失败通知结束后核对退出代次。启动恢复也检查没有本轮中断记录的旧 Dispatch。存活、退出证据不足、正在启动或等待自动续跑、用户保留和归属变化均不会触发清理。

工作区状态摘要清除退出进程残留的工作标记。聊天树、Bot 活动和派发列表排除已退出记录。没有改动订阅选择器或动画。

## 验证证据

Node 24.24.0 和 pnpm 12.18.0 下，宿主启动器报 ENOEXEC，改用 Node 执行 pnpm.mjs。首次测试在构建 Rust 依赖时超时，单独完成依赖构建后再限时运行测试。

- `timeout 60 pnpm test … --maxWorkers=2 --reporter=verbose` 通过 9 个文件 66 项，含 `workbench-render-smoke.test.tsx` 4/4。
- `retained-worker-follow-up.test.ts` 验证恢复和运行时退出后 active 库存为 0，原记录可通过 send 续接。旧代通知、存活、保留和续跑场景仍为 ready。
- `bot-sidebar-older-chats-claims.test.ts` 验证两个 working 记录中一个已退出时只计 1。另复跑 worker-turn-stop-report、worker-terminal-auto-release、bot-worker-activity、BotActivityIndicator 和 bot-dispatches-interaction。
- `BotItemWorkers.test.tsx` 中两个存活样例原先沿用了退出状态，现显式声明 live。失效状态组合由聊天树测试覆盖。
- `pnpm tc:node`、`pnpm tc:web`、`oxfmt --check` 和 `oxlint --deny-warnings` 通过。

## 增量门禁

`timeout 900 pnpm check:changed --base=HEAD` 未全绿。首次检查发现的新增同步事务已合并进 failDispatch 现有事务，保留锁内资源校验。

基线中的 Rust 桥接同步调用触发 daemon-blocking-call-ratchet 和 main-sync-spawn-ratchet。启动更新日志、更新中心与语言目录的差异触发 localization coverage、catalogs 和 extraction。相关文件均未修改，未放宽门禁。

未推送、打包或安装。四视图应用实测留待集成审查后执行。
