# 修复切换 Antigravity 提供商账号后仍复用旧订阅 Token 的问题

日期：2026-12-09
分支：`tavro-main`（基线 `HEAD`：`4a2272d478`）

## 根因分析

在已有 Antigravity 会话中切换提供商账号后，输入框预览已显示新账号（例如剩 98% 额度的账号），但实际发送消息仍触发旧账号的 `Individual quota reached`。排查确认存在三处叠加竞态。

1. **Antigravity 所有账号共用同一 `accountHome`（`~/.gemini`）**：`retireOutgrownStructuredAgentSessionChild` 原本只通过对比 `child.accountHome` 判断账号是否变化，Claude 因每个账号有独立目录而生效，但 Antigravity 通过系统钥匙串切号、`accountHome` 路径始终不变，导致发消息前永远不会把旧 `agy` 子进程识别为过期。
2. **`restartIdleAgyChats` 未等待即返回**：`accounts.antigravitySelect` 中 `void host.releaseIdleSession(id, true)` 为 fire-and-forget；若切号时会话仍忙或子进程尚未停掉，后续回合再无重试机会，会一直沿用旧进程内存里的旧 OAuth token。
3. **前端乐观切号与发送消息竞态**：`use-native-chat-model-browser.ts` 采用 0ms 乐观切号并在后台调用 `accounts.antigravitySelect`，用户在切号后立刻按回车发送时，消息请求可能早于钥匙串写入与旧进程回收发出。

## 修复内容

本次修复在主进程和渲染端形成双层兜底，既保留 0ms 切号响应，又杜绝任何旧 token 复用的可能。

- **主进程登录代次追踪与自动回收**（`antigravity-chat-route.ts`、`structured-agent-session-host-types.ts`、`structured-agent-session-attach-publish.ts`、`structured-agent-session-outgrown-child.ts`、`structured-agent-session-outgrown-retirement.ts`）：导出单调递增的 `currentAgyLoginGeneration()`；每次启动 `antigravity` 子进程时记录当时的 `agyLoginGeneration`；`accounts.antigravitySelect` 在 `selectAccount` 串行锁内递增该代次；每轮发送交接前若检测到运行中子进程的 `agyLoginGeneration` 已落后于当前代次，即自动回收旧 `agy` 进程并按新钥匙串凭据重启。
- **同步等待空闲会话回收**（`antigravity-chat-backend.ts`、`antigravity-accounts.ts`）：将 `restartIdleAgyChats` 改为 `Promise<void>` 并在 `accounts.antigravitySelect` 中 `await`，确保 RPC 返回时所有空闲的旧账号 `agy` 子进程已完成释放。
- **前端发送门闩**（`antigravity-account-switch-gate.ts`、`use-antigravity-provider-sources.ts`、`structured-agent-session-send-dispatch.ts`）：记录正在进行中的 Antigravity 切号 Promise；平时发送零等待，仅当切号请求仍在途时等待其落盘完成后再发出消息。

## 验证结果

- `oxfmt` 与 `oxlint`：11 个变更文件 0 警告、0 错误。
- `pnpm tc:node` 与 `pnpm tc:web`：均通过，0 类型错误。
- `pnpm test src/main/runtime/rpc/methods/accounts/antigravity-accounts.test.ts src/main/native-chat/agent-session-wire/host/testing/structured-agent-session-account-switch.test.ts --maxWorkers=2`：2 个测试文件、19/19 全部通过（含新增的 host 切号推进 `currentAgyLoginGeneration` 回归测试）。
