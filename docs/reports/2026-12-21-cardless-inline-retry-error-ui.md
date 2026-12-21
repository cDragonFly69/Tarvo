# 无卡片消息体报错与瞬态重试 UI

本次在原生聊天消息流中落地了无边框、无卡片的最终失败消息体，以及重试中的单行瞬态状态。最终失败直接融入画布，按 403 额度不足、429 限流、401 鉴权失效、网络中断和未知错误五类提炼主标题，并把剩余额度、自动重试次数合并到内联副信息中。瞬态重试行在重连成功或被后续消息取代时自动从消息流移除，最终失败时把重试次数合并进失败消息体，保证不会同时出现两条。

## 改动内容

- 新增 `NativeChatProviderFailureRow` 和 `NativeChatRetryNoticeRow`：前者提供 14px 柔红提醒图标、主标题、副信息、切换账号/模型、重试、查看技术详情（含原始错误、请求 ID、URL、CF-Ray、重试日志、复制诊断）；后者提供连续平滑旋转图标与 `正在重连 <Provider>（第 n/m 次）…` 单行状态。
- 扩展共享投影 `collapseProviderRetryRuns`：保留重试中的最新瞬态行；出现成功消息时移除瞬态行；出现最终失败消息时移除瞬态行并把重试次数与尝试记录写入 `providerRetry` 摘要。
- 通过现有会话发送与模型切换入口接入失败消息体的重试和切换账号/模型回调，没有新增 Zustand selector，保持 `useSyncExternalStore` 稳定。
- 新增中英文文案键，补充 `--chat-error-icon` 明暗色 token，并拆分过长的 notice 逻辑以通过行数检查。

## 验证结果

在隔离工作区执行了以下门禁，全部通过：

- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`：通过（无输出，退出码 0）。
- `./node_modules/.bin/oxlint --deny-warnings` 检查全部改动 TS/TSX 文件：通过。
- `./node_modules/.bin/oxfmt --check` 检查全部改动文件：通过。
- 新增与相关 Vitest：`native-chat-provider-retry-runs.test.ts`、`NativeChatProviderFailureRow.test.tsx` 共 20/20 通过。
- `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`：4/4 通过。

本机 `pnpm` 直接执行会因 pnpm 12.18.0 shim 的 `ENOEXEC` 失败，因此按任务约定改用底层 `node` 脚本与 `./node_modules/.bin/` 完成门禁；未执行 `git push`、打包或安装 `/Applications/Tavro.app`。
