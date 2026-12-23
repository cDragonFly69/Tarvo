# 2026-12-23 Tavro Shield「完全隔离」真实发消息失败修复（BUG-082）

这一轮查清了上一轮体检通过但用户真实聊天发不出去的原因：启动门禁和体检口径不一致，且沙箱镜像里没有 Agent CLI。修复后，在本机用真实代理节点、真实隔离 sidecar 与真实账号目录跑通了 `withShieldLaunch`，并在隔离容器内验证了 `claude` / `codex` / `agy` 与经 TUN 的 HTTPS 出口。

## 1. 实机证据

本机运行中的版本是 `1.4.217-local.1797958472860.7b55b71fe77e`（含 BUG-080 / BUG-081）。`~/Library/Application Support/Tavro/logs/main.trace.ndjson` 里，`agentSession.provider-start` 在 2026-12-22T20:22:06Z 与 2026-12-23T09:57:07Z 两次记录 `TavroShieldBlockedError: DNS 防泄漏检查未通过。系统 DNS 仍指向路由器或运营商 [SHIELD_DNS_LEAK]`。本机 `scutil --dns` 解析器是 `fe80::…%en0`、`2400:3200::1`、`192.168.1.1`、`192.168.0.1`，`checkSystemDns()` 返回 `warn`；`checkGlobalIpv6()` 也返回 `warn`。

本机 `tavro-shield:3.5.0` 镜像（2026-12-22 23:21 构建）`docker image history` 只有两层 RUN，没有 `locales` 与 `npm install` 层；容器内 `command -v claude codex agy` 三者全部缺失。

```text
2026-12-22T20:22:06Z TavroShieldBlockedError: DNS 防泄漏检查未通过。系统 DNS 仍指向路由器或运营商 [SHIELD_DNS_LEAK]
2026-12-23T09:57:07Z TavroShieldBlockedError: DNS 防泄漏检查未通过。系统 DNS 仍指向路由器或运营商 [SHIELD_DNS_LEAK]
```

## 2. 根因与修复

根因有三条，都在真实发消息的启动链路上。第一条是 `src/main/security/shield/shield-launch.ts` 在 `vm-isolation` 下仍拿宿主的 `probeShieldExit()` DNS/IPv6 结果当启动门禁，而完全隔离沙箱没有宿主网卡（只有 `lo` + `tun0`），宿主解析器和公网 IPv6 根本进不去；BUG-081 只改了体检里的 `dnsLeak/ipv6Leak` 归零，没改启动门禁，所以“面板绿灯、发消息被拦”。修复为 vm 档跳过宿主 DNS/IPv6 门禁，保留出口可达性、出口漂移、时区校验。

第二条是镜像没有按当前配方重建。`probeShieldVmRuntime` 只检查镜像是否存在，旧或残缺镜像也算 `available`，`bootstrapShieldVm` 不会重建，容器里自然没有 `claude` / `codex`。修复为在镜像上加 `LABEL tavro.shield.recipe`，`probeShieldVmRuntime` 要求标签等于当前 `imageRecipe`（本轮 `shield-image-4`）才可用；`ensureShieldVmReady` 在引擎运行但镜像未就绪时先重建一次。

第三条完全隔离镜像压根没装 Antigravity CLI。用户的 Shield 绑定是 `antigravity`（`shield-settings.json:19`），Antigravity 聊天走 `agy acp`，而 `shieldDockerfile` 只装了 Codex 和 Claude Code。修复为镜像配方按 `dpkg --print-architecture` 安装 `agy` 1.6.2（linux-arm64 / linux-x64，sha512 校验后解出到 `/usr/local/bin/agy`）。

改动文件：`shield-launch.ts`、`vm/shield-vm-runtime-probe.ts`、`vm/shield-vm-orchestrator.ts`、`__tests__/shield-vm-launch.test.ts`、`__tests__/shield-vm-runtime-probe.test.ts`。

## 3. 验证结果

在本机用真实 `NetworkService.withShieldSession({ isolationTier: 'vm-isolation', … })`、真实 socks5 节点 `127.0.0.1:7890`、真实隔离 sidecar 与真实账号目录跑了启动链路。修复前会抛 `SHIELD_DNS_LEAK`，修复后打印 `LAUNCH OK`（容器 `tavro-…` 正常拉起）。真实 `bootstrapShieldVm()` 重建镜像成功（证据 `rebuild-verify.txt` 记录 127 秒），配方标签为 `shield-image-4`，容器内 `claude 2.1.63`、`codex-cli 0.110.0`、`agy 1.6.2` 均可执行；容器内经 TUN 访问 `https://api.anthropic.com/` 返回 404，访问用户配置的 `https://turborouter.net` 可达（该中转站当时返回 “TurboRouter is asleep” 页面，属上游状态）。隔离容器内 `claude -p` 因隔离账号目录为空提示 `Not logged in · Please run /login`，这是隔离账号要单独登录的设计，不是断链。

门禁：`tc:node`、`tc:web` 均退出 0；改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；Shield Vitest 96 passed / 6 failed（6 项均为宿主机 `sandbox-exec` 基线限制的 Seatbelt 用例，与本轮加固无关）；`workbench-render-smoke.test.tsx` 4/4 通过。

## 4. 证据

- [宿主主进程日志摘录](assets/2026-12-23-shield-vm-real-send/host-evidence.txt)
- [镜像重建与二进制核验](assets/2026-12-23-shield-vm-real-send/rebuild-verify.txt)
- [真实隔离启动端到端输出](assets/2026-12-23-shield-vm-real-send/e2e-vm-send.txt)
- [node 类型检查](assets/2026-12-23-shield-vm-real-send/tc-node.txt)
- [web 类型检查](assets/2026-12-23-shield-vm-real-send/tc-web.txt)
- [lint](assets/2026-12-23-shield-vm-real-send/oxlint.txt)
- [格式检查](assets/2026-12-23-shield-vm-real-send/oxfmt-check.txt)
- [Shield 全量单测](assets/2026-12-23-shield-vm-real-send/shield-tests.txt)
- [四视图渲染冒烟](assets/2026-12-23-shield-vm-real-send/workbench-render-smoke.txt)

## 5. 没做完什么

隔离账号目录是空的，Antigravity / Claude 在完全隔离下的首次登录仍需用户在隔离账号里走一次登录流程（属设计行为）。6 项 Seatbelt 单测受宿主 `sandbox-exec` 基线限制未通过，与改动前一致。按要求未执行 `git push`。

## 6. 审查加固（2026-12-23 复核后）

独立审查给出 0 P0 / 3 P1 / 2 P2，本轮全部收紧，未改变既有行为对外契约。

`bootstrapShieldVm` 与 `ensureShieldVmReady` 都加了模块级 single-flight，并发发消息或与一键配置重叠时只跑一份 `docker build`，并在 `finally` 里清理；同时导出测试用重置钩子。镜像重建不再 `.catch(() => undefined)` 静默吞错：重建前向一键配置的进度状态推送「正在自动更新隔离运行环境，请稍候…」，失败时技术诊断写入 trace 与主进程日志，调用方拿到的是超时、网络拉取失败或通用重试引导的大白话说明，最多重建一次、不会死循环。

镜像下载 `agy` 改用 `curl --proto '=https' --tlsv1.2` 并以 `install -m 0755 -o root -g root` 安装；`probeShieldVmRuntime` 把两次 `docker image inspect` 合并为一次 `{{.Id}}|{{index .Config.Labels "tavro.shield.recipe"}}` 读取，缺 ID 或配方不匹配都判未就绪（fail-closed）。本报告的耗时与测试数据已按 `rebuild-verify.txt`（127 秒）和最新 Shield Vitest（96 passed / 6 failed）对齐。

新增 `shield-vm-bootstrap-recovery.test.ts` 覆盖 5 个场景：旧配方触发一次重建并返回就绪、重建超时只尝试一次且保留大白话原因、重建后仍不匹配只重建一次并抛 `SHIELD_VM_UNAVAILABLE`、并发调用共享一次重建、失败后清理可重试。

## 7. 二轮定点加固（基于 848878de9）

独立复审确认其余问题闭环，仅剩 1 项 P1 与 3 项 P2，本轮精准收口。

P1 补齐发消息触发自动镜像重建时的面板进度同步：`withShieldLaunch` 在调用 `ensureShieldVmReady` 时接入 `onProgress` 与 `onSettled` 回调。`ensureShieldVmReady` 的 single-flight 改为把回调广播给当前在等的调用方，重建完成后调用 `onSettled`。主进程进度状态抽到 `shield-vm-setup-progress-state.ts`：当前为 `idle` 或终态时，自动重建开一个独立 run（`step: configuring-isolation`、`3/3`、文案「正在自动更新隔离运行环境，请稍候…」）；当前已有一键配置处于 `active` 时，不覆盖它的 runId、步骤与进度，只更新可见步骤文案；重建成功后收尾回 `idle`，失败后收尾为 `failed` 并写入固定大白话错误「自动更新隔离运行环境失败，请稍候点击重试。」。一键配置继续只在自己仍持有当前 runId 时写进度，避免陈旧手动流程覆盖自动 run。

P2-1 移除 `shield-vm-bootstrap-recovery.test.ts` 中第 101/136 行两处手动 `reset`，真实断言 `finally` 在成功与失败后自动清理 in-flight Promise 并允许再次触发；补充 2 条用例覆盖发消息路径的进度同步、失败收尾、再次重建以及一键配置 `active` 期间不抢占 runId。`shield-vm-launch.test.ts` 补 2 条 `withShieldLaunch` 接线断言（成功与失败收尾）。

P2-2 在 `shieldDockerfile` 安装 `/usr/local/bin/agy` 后执行 `rm -rf /tmp/antigravity`，并在 `shield-vm-runtime-probe.test.ts` 断言该清理。

P2-3 同步刷新 `assets/2026-12-23-shield-vm-real-send/shield-tests.txt` 为最新结果：Shield Vitest 96 passed / 6 failed（6 项仍为宿主 `sandbox-exec` 基线限制）；同目录 `tc-node`、`tc-web`、`oxlint`、`oxfmt-check`、`workbench-render-smoke` 一并刷新。
