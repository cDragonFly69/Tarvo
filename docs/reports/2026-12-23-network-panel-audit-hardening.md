# 第四十一批 右侧「网络」面板审查缺陷加固报告

日期：2026-12-23
范围：独立只读审查在 `aee641460` 上发现的 1 项 P1（继承国家码连接的计数被覆盖清零）与 3 项 P2（隔离开关初始读取竞态、死代码 `bridgeRef.isolation`、`providerForHost` 冗余 bare 匹配），以及对应回归单测。
结论：四项问题均已在源码层修复并补齐回归用例，相关单测、类型检查、lint 与格式检查全部通过；改动仅限 5 个文件，提交保留在本地分支，未推送。

## 1. 一句话结论

审查指出的计数被清零、隔离开关可能被迟到读取回滚、两处冗余代码都已修正。新增的两条计数用例和一条竞态用例都能在旧代码上复现失败、在新代码上通过。改动已形成干净的本地提交。

## 2. 做完了什么

**继承国家码的连接计数不再被清零。** 此前 `upsertConnection` 在事件没带显式国家码时，只按空国家码去查找已有行，找不到就把 `count` 当成新行从 1 开始写回，导致同一域名 `1 -> 1 -> 1` 而不是累加。现在先算出该事件最终生效的国家码（显式值优先，否则走代理时继承当前出口国家码），再依次按显式、继承、空国家码三种 key 查找已有行，找到就基于它累加并把旧 key 合并删除。同一域名连续三次无显式国家码事件后传一次 `recordLiveBytes`，`count` 稳定累加到 3，字节数照常累加。落在 `src/main/security/network-monitor/network-telemetry.ts`。

**隔离开关不再被迟到的初始读取覆盖。** 面板新增一个用户操作代际号，每次手动拨开关都会 +1；初始读取发出时记下当前代际，返回时代际变了就丢弃结果。用户在初始读取还没回来前先点击，开关保持在新状态，迟到的旧值不会把它拨回去。落在 `src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.tsx`。

**两处冗余代码清理。** `NetworkMonitorPanel.tsx` 的 `bridgeRef` 只保留了实际会用到的 `monitor` 一个字段，去掉了未使用的 `bridgeRef.isolation`；`provider-domain.ts` 的 `providerForHost` 去掉了 `bare` 变量的冗余裸匹配，该值本就和 `normalizeHost` 结果相同。

## 3. 没做完什么

**未执行 `git push`。** 任务要求严禁推送，提交只保留在本地分支 `cDragonFly69/feat-network-monitor-panel`。需要推送时由协调者决定。

## 4. 证据

### 测试

新增 3 项回归用例：`network-monitor.test.ts` 增加两条（继承国家码下的 `count` 与 `recordLiveBytes` 累加、出口探测前记录的空国家码行合并到继承行），`NetworkMonitorPanel.test.tsx` 增加一条（初始读取迟到不覆盖用户点击态）。新增用例已用旧代码副本验证会失败：旧 `network-telemetry.ts` 上两条计数用例断言 `count: 3` 实际为 `1`；旧 `NetworkMonitorPanel.tsx` 上竞态用例断言 `checked` 为 `true` 实际为 `false`。

本轮 6 个相关测试文件 58 项全部通过（`network-monitor.test.ts` 34、`network-monitor-egress-probe.test.ts` 3、`network-monitor-proxy.e2e.test.ts` 5、`NetworkMonitorPanel.test.tsx` 7、`TavroShieldVmSetupRecovery.test.tsx` 5、`workbench-render-smoke.test.tsx` 4）。`tc:node`、`tc:web` 退出 0；改动 5 个文件的 `oxlint --deny-warnings` 为 0 错 0 警，`oxfmt --check` 通过。

```sh
pnpm run tc:node && pnpm run tc:web
pnpm exec vitest run --config config/vitest.config.ts src/main/security/network-monitor/__tests__/network-monitor.test.ts src/main/security/network-monitor/__tests__/network-monitor-egress-probe.test.ts src/main/security/network-monitor/__tests__/network-monitor-proxy.e2e.test.ts src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx
pnpm exec oxlint --deny-warnings src/main/security/network-monitor/network-telemetry.ts src/main/security/network-monitor/provider-domain.ts src/main/security/network-monitor/__tests__/network-monitor.test.ts src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.tsx src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx
pnpm exec oxfmt --check src/main/security/network-monitor/network-telemetry.ts src/main/security/network-monitor/provider-domain.ts src/main/security/network-monitor/__tests__/network-monitor.test.ts src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.tsx src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx
```

- [Node 类型检查](assets/2026-12-23-network-panel-audit-hardening/tc-node.txt)
- [Web 类型检查](assets/2026-12-23-network-panel-audit-hardening/tc-web.txt)
- [oxlint 与 oxfmt 检查](assets/2026-12-23-network-panel-audit-hardening/oxlint-oxfmt.txt)
- [6 个测试文件 58 项结果](assets/2026-12-23-network-panel-audit-hardening/vitest-network.txt)

## 5. 怎么自己复核

```sh
pnpm exec vitest run --config config/vitest.config.ts src/main/security/network-monitor/__tests__/network-monitor.test.ts src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx
pnpm run tc:node && pnpm run tc:web
```

本次提交保留在本地分支 `cDragonFly69/feat-network-monitor-panel`，未执行 `git push`。
