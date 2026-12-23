# 2026-12-23 Tavro Shield 标准防护 DNS 警告误拦发消息修复（BUG-083）

## 一句话结论

14:00 的实机发送失败不是「完全隔离」镜像问题，而是用户当时处于标准防护时，启动门禁把宿主 DNS/IPv6 的 `warn` 当成泄漏阻断；体检早已按「有 kill switch 时 warn 不报红」放行，导致面板绿灯但聊天发不出去。现已让启动门禁与体检同口径，并完成单测和真实宿主启动验证。

## 做完了什么

**定位真实失败点。** 读取本机 13:57–14:02 的 `main.trace.ndjson`，`13:59:02.549` 的 `agentSession.provider-start` 明确报 `TavroShieldBlockedError: DNS 防泄漏检查未通过。系统 DNS 仍指向路由器或运营商 [SHIELD_DNS_LEAK]`（trace 第 7597 行）；本机 `scutil --dns` 当时解析器是 `fe80::…%en0, 2400:3200::1, 192.168.1.1, 192.168.0.1`，`checkSystemDns()` 返回 warn，并存在公网 IPv6。

**确认真实发送链路。** 13:58:37 起消息进入 Antigravity Structured Chat 会话 `ce1a36cd-2b67-45c3-8433-587152f5992f`，经 `src/main/acp/session/acp-structured-acquire.ts:105` 的 `prepareShieldLaunch` 进入 `NetworkService.withShieldSession`；渲染进程 Composer 没有按 `shieldState.blocked` 置灰发送按钮。失败后 journal 只记录 `restartFailed`（`ownerVerdict: exited`），原始阻断原因在 `main.trace.ndjson`，因此前端表现为「点了发送没反应」。`docker ps -a` 仅有 10:21 退出的容器，排除 14:00 在跑完全隔离 VM；`shield-settings.json` 当前是 `enabled:false/isolationTier:off`，其 APFS 创建与修改时间都是 `13:59:08.639`，晚于 13:59:02 的报错 6 秒，属于用户随后切回关闭，不能用它解释当时失败（当时内存里生效的是标准档隐私盾）。

**修复口径不一致。** `src/main/security/shield/shield-launch.ts` 原来对非 VM 档使用 `dns.status !== 'ok'`、`ipv6.status !== 'ok'` 拦启动，而 `shield-health-probe.ts:252-253` 在 `killSwitchReady` 时允许 `warn`。这与 BUG-071 明确保留的「正常绿灯」互相矛盾。现改为：非 VM 且 kill switch 已启用时，只有 `status === 'error'` 才阻断，`warn` 放行；kill switch 未启用、或状态为 `error` 时仍阻断；出口漂移、上游不可达等 `result.ok` 校验不变。

**回归测试和真实启动验证。** `shield-exit.test.ts` 12 项通过，其中新增 kill switch 开启时 `warn/warn` 成功启动，以及 `error` 和无 kill switch 的 `warn` 仍阻断的边界。用本机真实配置调用 `withShieldLaunch`：修复前抛 `SHIELD_DNS_LEAK`，修复后 standard（`tier:'privacy-shield', killSwitchEnabled:true, socks5 127.0.0.1:7890`）得到 `LISTENER OK socks5h://127.0.0.1:7890`、`RESULT ok`；同一调用改为 `killSwitchEnabled:false` 仍得到 `ERR SHIELD_DNS_LEAK`。

## 没做完什么

未重启或触碰正在运行的 Tavro 主进程，也未替换 `/Applications/Tavro.app`，因此本机现有 1.4.218 进程要等用户重启后才能加载这版代码。没有做 UI 截图验证，因为本轮只改主进程门禁与已有 UI 文案，不涉动效；已运行渲染进程四视图冒烟并通过。`pnpm run check:changed` 全仓库门禁仍受工作树既有基线失败影响（19/54 项，含格式/lint/ratchet/本地化/单元测试），本轮改动文件的定向 lint、format、tc:node、tc:web 与相关 Vitest 均已单独通过。

## 证据

- 现场日志：`~/Library/Application Support/Tavro/logs/main.trace.ndjson:7597`（13:59:02.549，`SHIELD_DNS_LEAK`）；同文件 13:59:16 的下一条 `agentSession.startup` 表示用户随后切回关闭后重试成功。
- journal：`~/Library/Application Support/Tavro/agent-session-domain.db` 中 `tavro:1798005542023-…` 在 13:59:02 记录用户消息「现在」；`tavro:start-failure:1798005542023-…` 只含 `restartFailed / ownerVerdict exited`。
- 配置：`~/Library/Application Support/Tavro/profiles/local-default/shield-settings.json`，`enabled:false`、`isolationTier:"off"`、`nodes[0] = socks5://127.0.0.1:7890`，APFS birth/mtime `13:59:08.639`。
- 复现与修复实际输出：`pnpm exec tsx` 调用真实 `withShieldLaunch`，修复后日志 `LISTENER OK socks5h://127.0.0.1:7890 / RESULT ok`；关闭 kill switch 后 `ERR SHIELD_DNS_LEAK`。
- 单测：`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64 pnpm exec vitest run --config config/vitest.config.ts src/main/security/shield/__tests__/shield-exit.test.ts src/main/security/shield/__tests__/shield-vm-launch.test.ts src/main/security/shield/__tests__/shield-settings-store.test.ts` 28/28 通过；`TavroShieldPopover.test.tsx` 18/18 通过；`workbench-render-smoke.test.tsx` 4/4 通过；`tc:node`、`tc:web`、改动文件 `oxlint --deny-warnings`、`oxfmt --check` 全部退出 0。

## 怎么自己复核

```sh
pnpm exec vitest run src/main/security/shield/__tests__/shield-exit.test.ts --maxWorkers=2
pnpm run tc:node
pnpm run tc:web
pnpm exec oxlint --deny-warnings src/main/security/shield/shield-launch.ts src/main/security/shield/__tests__/shield-exit.test.ts src/renderer/src/data/local-changelog.ts
pnpm exec oxfmt --check src/main/security/shield/shield-launch.ts src/main/security/shield/__tests__/shield-exit.test.ts src/renderer/src/data/local-changelog.ts
```

复核现场时只读即可，不要向运行中的主进程发停止信号；当前磁盘的 off 配置是用户在失败后切回关闭留下的状态，不能当成失败当时生效的配置。
