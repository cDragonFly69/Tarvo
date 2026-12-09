# 修复 Bot 绕过 Codex 官方账号 1% 额度锁的问题

2026-12-09

## 背景与根因

Tavro 已有针对 Codex 官方订阅账号的 1% 剩余额度保护（`CODEX_QUOTA_RESERVE_PERCENT = 1`，即 5 小时或每周窗口 `usedPercent >= 99` 时拒绝派发并暂停该账号下的活动任务）。但 Bot（包括 Look around、Tidy-up、自动化任务以及 Bot 发起的新会话/子 worker）在官方 Codex 账号仅剩 1% 额度时仍可能继续执行任务。

排查 `CodexQuotaProtection` 与 `CodexQuotaReserve` 后，确认存在三个叠加缺口：

- `CodexQuotaProtection` 仅把已观测到的 99% 额度快照广播给当时存活的会话，没有按 `CODEX_HOME` 持久化跨会话记忆；Bot 每次启动新会话时，`CodexQuotaReserve` 都从空白快照起步。
- `CodexQuotaProtection` 未接入 `RateLimitService` 已轮询缓存的 Codex 账号额度（包括当前激活账号与已托管的非激活账号），导致即使应用层已经明确知道该 `CODEX_HOME` 剩余 1%，新会话仍处于无感知状态。
- `CodexQuotaProtection.prepare` 对首次远程核验（`account/read` 与 `account/rateLimits/read`）仅等待 500ms 即超时放行；在冷启动或代理环境下，两次串行 RPC 超过 500ms 或失败时，新会话直接以未触发保护的状态派发了 `turn/start`。

## 修改内容

本次修复在主进程 Codex 额度保护层统一补齐跨会话记忆、宿主机缓存预热与冷启动核验等待窗口，覆盖所有通过 `CodexStructuredSessionAdapter` 执行的交互会话、Bot 会话与 Bot 派发的 worker：

- 新增 [codex-quota-reserve-seed.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/codex/structured/catalog/codex-quota-reserve-seed.ts)，将 `RateLimitService` 缓存的 `ProviderRateLimits`（毫秒级 `resetsAt`）转换为 `CodexRateLimitWindowsSnapshot`（秒级 `resetsAt`）及 `observedAt` 时间戳。
- 更新 [codex-quota-reserve.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/codex/structured/catalog/codex-quota-reserve.ts)，增加 `isAccountVerified()`、`lastCheckedAt()` 与 `observeSeed()`，允许用缓存快照预热 `heldLimit` 而不覆盖实时 RPC 的 `checkedAt` 时间戳。
- 更新 [codex-quota-protection.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/codex/structured/session-lifecycle/codex-quota-protection.ts)，新增按规范化 `CODEX_HOME` 存储的 `knownSnapshotByHome` 跨会话缓存，在 `prepare()` 时合并宿主机 `readCachedQuotaSnapshot` 与跨会话缓存中更新的一方进行预热；同时将未完成首次账号核验的冷会话等待预算提高到 `2500ms`（已核验热会话保持 `500ms`），并在收到 `account/updated` 时清理对应 `CODEX_HOME` 的缓存。
- 更新 [rate-limit-service.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/rate-limits/service/rate-limit-service.ts)，提供 `cachedCodexUsageForHome()` 同步读取当前激活或非激活托管 Codex 账号的已缓存额度。
- 更新 [codex-structured-session-state.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/codex/structured/session-lifecycle/codex-structured-session-state.ts)、[structured-agent-session-runtime-contract.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/runtime/agent-session/installation/structured-agent-session-runtime-contract.ts)、[runtime-structured-agent-host.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/runtime/agent-session/installation/runtime-structured-agent-host.ts) 与 [structured-agent-runtime-registrations.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/runtime/agent-session/installation/structured-agent-runtime-registrations.ts)，将 `RateLimitService.cachedCodexUsageForHome()` 透传至 `CodexStructuredSessionAdapter`。
- 更新 [codex-quota-protection.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts)，补充新 Bot 会话命中跨会话 99% 记忆、命中宿主机 `RateLimitService` 99% 缓存（即使实时 RPC 超时/失败仍拒绝派发），以及实时 RPC 确认额度恢复后旧缓存不反锁的不变量测试。

## 验证证据

全部针对本次改动的格式、静态检查与单元测试均已通过：

- `pnpm exec oxfmt --write`：9 个改动文件格式化通过。
- `pnpm exec oxlint`：9 个改动文件 0 warning、0 error。
- `pnpm test src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts src/main/codex/structured/catalog/codex-quota-reserve.test.ts --maxWorkers=2`：2 个测试文件、13 个用例全部通过。
- `pnpm tc:node`：本次改动的全部文件无类型错误（仓库内 `src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts:222` 存在两处无关既有错误，未改动）。
