# 修复 `ccSwitch:list` 触发 `previous worker still exiting` 错误

2026-12-10，针对用户反馈的模型来源报错 `Error invoking remote method 'ccSwitch:list': Error: CC Switch route reader unavailable: previous worker still exiting`（且在 UI 中重复拼接两次）完成根因定位与修复。

## 根因分析

`CcSwitchRouteWorkerClient` 使用 `WorkerThreadRequestQueue` 并启用了 `awaitRetirement: true`（防止两个 SQLite 读取 worker 重叠）与 30 秒空闲回收（`IDLE_TEARDOWN_MS = 30_000`）。当空闲回收定时器触发、或前一次请求超时/出错销毁旧 worker 时，`LazyWorkerThreadHost.destroy()` 会将 `retiring` 置为非空直到异步 `worker.terminate()` 完成；而 `WorkerThreadRequestQueue.pump()` 在此期间调用 `this.host.ensure()` 返回 `null` 后，没有等待 `this.host.retired()`，而是直接调用 `failQueuedAsUnavailable()` 立即拒绝所有排队请求并抛出 `previous worker still exiting`。

同时，`NativeChatModelSources.tsx` 并发查询 `props.control` 与 `props.alternate` 的模型来源，两者同时撞上回收窗口并收到相同错误，未去重拼接导致 UI 连续展示两遍相同报错。

## 修改内容

- [worker-thread-request-queue.ts](../../src/main/worker-threads/worker-thread-request-queue.ts)：在 `pump()` 中检测到 `this.host.isRetiring` 时改为调用 `waitForRetirement()` 等待 `this.host.retired()` 完成后再继续派发并拉起新 worker；同时以队首请求的 `timeoutMs` 设限，若旧 worker 确实卡死超时仍按原语义返回 `previous worker still exiting`，不无限阻塞。
- [worker-thread-request-queue-types.ts](../../src/main/worker-threads/worker-thread-request-queue-types.ts)：拆分队列选项与内部状态类型（由 `worker-thread-request-queue.ts` 重新导出），保持单文件不超过 300 行约束。
- [NativeChatModelSources.tsx](../../src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx)：对 `props.control.error` 与 `props.alternate.error` 去重，避免相同来源错误重复展示。
- [worker-thread-request-queue.test.ts](../../src/main/worker-threads/worker-thread-request-queue.test.ts)：新增状态机回归测试，覆盖“空闲回收期间并发请求等待旧 worker 退出后自动在新 worker 上成功”及“旧 worker 永不退出时按 `timeoutMs` 明确失败”两个不变量。

## 验证结果

- `oxfmt --write` 与 `oxlint`：4 个改动文件 0 错误、0 警告。
- `pnpm test src/main/worker-threads/worker-thread-request-queue.test.ts src/main/cc-switch/cc-switch-route-worker-client.test.ts --maxWorkers=2`：2 文件 / 3 项测试全部通过。
- `pnpm tc:node` 与 `pnpm tc:web`：通过。
