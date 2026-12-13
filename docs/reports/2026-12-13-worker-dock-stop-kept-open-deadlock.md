# 修复 Worker Dock 停止 Keep-open 工作者时的阻塞死锁

当用户此前对某个 Worker 标签页启用过「保持打开（Keep open）」后，如果在父会话底部的 Worker Dock 直接点停止按钮（`■`），系统仍会触发面向自动编排器的 `terminal_kept_open` 拦截并报错，同时删除该子聊天也会被「仍有编排在等待此聊天」挡住，导致用户两边都无法清理。

## 根因

`orchestration.workerDockStop` 已经通过 `requireOwner` 限定只能由桌面端/移动端用户本人触发（Agent 与 CLI 均被拒绝），但它在调用 `stopWorkerAndHelpers` 前没有解除该 Worker 的 `user_kept` 标记，导致用户自己的显式停止操作被自己早先的「保持打开」拦截。

## 修改内容

- [worker-dock-methods.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/main/runtime/rpc/methods/orchestration/worker-dock-methods.ts)：在 `orchestration.workerDockStop` 通过 `requireOwner` 与来源校验后，若目标派发处于 `user_kept` 状态，先调用 `db.allowWorkerTerminalAutoClose(keptResource.pane_key, () => null)` 解除保持标记，再执行 `stopWorkerAndHelpers`。`orchestration.workerStop` 对 Agent/CLI 的原有 `terminal_kept_open` 保护不变。
- [worker-dock-methods.test.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/main/runtime/rpc/methods/orchestration/worker-dock-methods.test.ts)：新增回归用例，验证用户本人通过 `orchestration.workerDockStop` 可以直接停止已被 `keepWorkerTerminalOpen` 标记的 Worker。

## 现场清理与验证

- 已对本机卡住的派发执行 `tavro orchestration worker-abandon --dispatch ctx_4d38f3b1ce5e`，返回 `state=abandoned`，当前聊天的阻塞已解除。
- `./node_modules/.bin/oxfmt` / `oxlint`：0 warnings, 0 errors。
- `./node_modules/.bin/vitest run src/main/runtime/rpc/methods/orchestration/worker-dock-methods.test.ts --maxWorkers=2`：7/7 通过。
- `npm run tc:node`：通过。
