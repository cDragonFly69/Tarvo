# Tavro Shield「完全隔离」审查加固报告（BUG-081）

日期：2026-12-23
范围：Tavro Shield `vm-isolation`（完全隔离）凭据注入、桥接转发、沙箱体检与去重（`src/main/security/shield/vm/`、`shield-health-probe.ts`、`shield-settings-store.ts`）
结论：独立审查提出的 4 个 P1 与 3 个 P2 问题已全部修复，新增 12 项真实运行时回归单测；本机 OrbStack 实机复验 AI 出口全部连通、死上游 fail-closed，且 `docker inspect`、容器 env 与进程 argv 均不含明文代理凭据。

## 1. 一句话结论

完全隔离的代理凭据不再以明文进入 `docker run` 参数或容器环境，改由宿主机侧转发器在 CONNECT 上注入；转发器、探针监听器和 `tun0` 启动等待都补上了异常与超时清理；首次启用不再因缺少 `vm-identity.json` 恒报未就绪；面向用户的原因全部换成大白话；体检并发去重；编号顺延为 BUG-081 并修正笔误。全量门禁通过（6 项 Seatbelt 单测仍是宿主 `sandbox_apply: Operation not permitted` 的基线环境限制）。

## 2. 逐项修复

**P1-1 凭据移到宿主机侧。** 容器内的 `guestBridge` 只做无鉴权字节转发；宿主机另起 `hostBridgeForwarder` 子进程（`shield-vm-host-bridge.ts`），凭据只经该子进程的私有环境变量传入并在读取后立刻 `delete`，在 CONNECT 上注入 `Proxy-Authorization` 后转发到受管监听。`buildSidecarArgs` 不再接收或携带任何凭据，`docker inspect`、容器 env、进程 argv 与日志均无明文。

**P1-2 转发器崩溃、丢包、半开泄漏与就绪竞态。** 宿主转发器与探针桥（`shield-vm-bridge-proxy.ts`）都先挂 `data` 监听再按需背压暂停，CONNECT 头经缓冲拼齐后连同首包后的分片一起排队给上游，不会丢包；双向 `error`/`close` 与空闲超时都会一次性销毁两条腿；只有 `server.listen` 回调里才打印 `ready:<port>`。

**P1-3 `tun0` 启动竞态与首次无 `vm-identity.json` 误报。** `egressProbe` 对 `tun0` 做短间隔轮询（100ms 间隔、总超时 8s）；`shield-health-probe.ts` 在首次启用且无历史身份时调用 `ensureVmIdentity` 生成身份后照常执行真实沙箱探测，不再恒定报「尚未就绪」。

**P1-4 探针监听器泄漏与工程术语透传。** `withProbeProxyListener` 追踪所有 socket、tunnel 与 AbortController，异常、提前关闭或回调抛错时都在 `finally` 里回收；体检里所有底层英文错误与错误码经 `toPlainBlockedReason` 统一映射为中文大白话，`lastBlockedReason` 不再出现 `tun0`、`gateway interface missing`、`ECONNREFUSED`、`407`、`sing-box`、`socket`、`sidecar` 等字样。

**P2-1 体检并发去重。** `ShieldSettingsStore.probeHealth` 增加按账号的 in-flight Promise 复用，同一账号并发触发只跑一轮探测；探测结束后才允许下一次真正重跑。

**P2-2 真实运行时单测。** 新增 `shield-vm-bridge-proxy.test.ts`（转发器注入/分片/异常清理/子进程 argv 无凭据）、`shield-vm-egress-tun-wait.test.ts`（真实探针脚本的 `tun0` 轮询与超时）、`shield-vm-probe-listener.test.ts`（407、隧道、abort 释放、回调抛错释放）；并补充首次无身份探测、大白话映射、体检去重用例。

**P2-3 编号与笔误。** `docs/bug-checklist.md` 中本条目由 BUG-080 顺延为 BUG-081，`shield-net-sidecar.ts` 笔误修正为 `shield-vm-net-sidecar.ts`；报告引用同步更新。

## 3. 实机复验（OrbStack + 本机 FlClash 7890）

通过真实 `withProbeProxyListener` → 宿主机转发器 → `probeSandboxEgress` 起 sidecar 容器并在共享网络命名空间内探测：`api.anthropic.com`、`api.openai.com`、`generativelanguage.googleapis.com` 均返回 `{ ok: true }`；死上游返回 `{ ok: false }`（fail-closed）；运行中容器的 `docker inspect`、容器内 env 与 PID 1 cmdline、`docker top` 均检索不到代理凭据，宿主机转发器 argv 也不含凭据。

证据：[OrbStack 复验](assets/2026-12-23-shield-full-isolation-hardening/orbstack-verification.txt)

## 4. 门禁

`tc:node`、`tc:web` 退出 0；改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 退出 0；Shield 测试 67 项通过（6 项 Seatbelt 为宿主 `sandbox_apply: Operation not permitted` 基线限制，与 HEAD 一致）；`workbench-render-smoke` 4/4 通过。

- [Node 类型检查](assets/2026-12-23-shield-full-isolation-hardening/tc-node.txt)
- [Web 类型检查](assets/2026-12-23-shield-full-isolation-hardening/tc-web.txt)
- [lint](assets/2026-12-23-shield-full-isolation-hardening/oxlint.txt)
- [格式检查](assets/2026-12-23-shield-full-isolation-hardening/oxfmt-check.txt)
- [Shield 单测](assets/2026-12-23-shield-full-isolation-hardening/shield-tests.txt)
- [渲染冒烟](assets/2026-12-23-shield-full-isolation-hardening/workbench-render-smoke.txt)
