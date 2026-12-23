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

在本机用真实 `NetworkService.withShieldSession({ isolationTier: 'vm-isolation', … })`、真实 socks5 节点 `127.0.0.1:7890`、真实隔离 sidecar 与真实账号目录跑了启动链路。修复前会抛 `SHIELD_DNS_LEAK`，修复后打印 `LAUNCH OK`（容器 `tavro-…` 正常拉起）。真实 `bootstrapShieldVm()` 重建镜像成功（约 113 秒），配方标签为 `shield-image-4`，容器内 `claude 2.1.63`、`codex-cli 0.110.0`、`agy 1.6.2` 均可执行；容器内经 TUN 访问 `https://api.anthropic.com/` 返回 404，访问用户配置的 `https://turborouter.net` 可达（该中转站当时返回 “TurboRouter is asleep” 页面，属上游状态）。隔离容器内 `claude -p` 因隔离账号目录为空提示 `Not logged in · Please run /login`，这是隔离账号要单独登录的设计，不是断链。

门禁：`tc:node`、`tc:web` 均退出 0；改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；Shield Vitest 85 passed / 6 failed（6 项均为宿主机 `sandbox-exec` 基线限制的 Seatbelt 用例，与本轮改动无关）；`workbench-render-smoke.test.tsx` 4/4 通过。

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
