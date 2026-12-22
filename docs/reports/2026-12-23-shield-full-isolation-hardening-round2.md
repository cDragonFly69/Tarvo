# Tavro Shield「完全隔离」二轮定点加固（基于 5ac8efa67）

日期：2026-12-23
范围：`shield-vm-proxy.ts`、`shield-health-probe.ts`、`shield-vm-bridge-proxy.ts` 与对应回归单测
结论：一轮复审留下的 1 个 P1 与 2 个 P2 全部修复，新增 7 项回归断言；门禁全部通过（6 项 Seatbelt 单测仍为宿主 `sandbox_apply: Operation not permitted` 基线限制）。

## 1. 修复内容

**P1 `attachProxy` ready 后误删运行期监听器。** 启动等待用的 `fail`/`startupClosed` 在 `ready` 后移除，但 `child.stdin` 的 `drain`/`error` 与 `child` 的 `error`/`close` 全部保留为持续的运行期监听。`drain` 继续恢复背压暂停的通道；`stdin` 断管触发 `error` 时销毁所有通道、取消 readline 并解绑监听，不抛出未捕获异常；子进程退出或关闭时同样回收全部通道并解绑，不再泄漏。

**P2-1 未传 `agent` 时 `identityHostname!` 为 `undefined`。** 去掉非空断言，新增 `!identityHostname` 分支：直接 `sandboxEgressOk = false` 并给出「隔离环境尚未就绪，无法确认能正常上网」，不会把 `undefined` 传给 `probeSandboxEgress`，也不会误报 `killSwitchReady`。

**P2-2 `hostBridgeForwarder` 未监听 stdin EOF。** 对 `process.stdin` 调用 `resume()` 使其处于流动模式，并监听 `end`/`close`；收到宿主机侧 EOF 后立即关闭活跃通道、关停 server 并 `process.exit(0)`，`stopShieldVm` 不再等 3 秒 `SIGKILL`，异常退出也不会留下孤儿转发进程。

## 2. 回归单测

新增 `shield-vm-proxy.test.ts`（5 项：ready 后监听器保留、stdin `error` 不崩溃且解绑、子进程 `close` 回收资源、子进程 `close` 销毁活跃通道、`ready` 后 `drain` 恢复），并在 `shield-vm-bridge-proxy.test.ts` 增加 stdin EOF 立即退出用例、`shield-vm-health-egress.test.ts` 增加不传 `agent` 的 fail-closed 用例。已验证修复前 `shield-vm-proxy` 新用例 3 项失败、`hostBridgeForwarder` EOF 用例超时失败。

## 3. 门禁

- `tc:node` 退出 0，`tc:web` 退出 0
- 改动 6 文件 `oxlint --deny-warnings` 0 warning/0 error，`oxfmt --check` 通过
- 目标 4 个测试文件 17/17 通过；完整 Shield 套件 74 passed / 6 failed（均为 `sandbox_apply: Operation not permitted` 基线）
- `workbench-render-smoke` 4/4 通过

证据：[tc-node](assets/2026-12-23-shield-full-isolation-hardening-round2/tc-node.txt)、[tc-web](assets/2026-12-23-shield-full-isolation-hardening-round2/tc-web.txt)、[oxlint](assets/2026-12-23-shield-full-isolation-hardening-round2/oxlint.txt)、[oxfmt](assets/2026-12-23-shield-full-isolation-hardening-round2/oxfmt-check.txt)、[目标单测](assets/2026-12-23-shield-full-isolation-hardening-round2/shield-targeted-tests.txt)、[完整 Shield 单测](assets/2026-12-23-shield-full-isolation-hardening-round2/shield-full-tests.txt)、[渲染冒烟](assets/2026-12-23-shield-full-isolation-hardening-round2/workbench-render-smoke.txt)
