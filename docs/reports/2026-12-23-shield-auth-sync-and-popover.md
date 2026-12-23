# 完全隔离已登录账号态同步、盾牌快捷引导弹窗与网络面板体验修复

日期：2026-12-23
范围：`src/main/security/shield/vm/`、`src/renderer/src/components/native-chat/composer/shield/`、`src/main/security/network-monitor/` 与右侧网络面板
结论：新增隔离环境凭据同步（`shield-vm-credential-sync.ts`），恢复盾牌点击快捷引导弹窗并修复盾牌状态误报，过滤「最新连接」裸 IP 噪声，修正完全隔离开关副标题；`tc:node`、`tc:web` 退出 0，改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过，7 个相关测试文件 77/77 全绿，`workbench-render-smoke` 4/4 通过，隐藏 Electron + CDP 实机截图 2 张，OrbStack 真实隔离容器内 `agy` 已识别登录并返回模型列表。

## 1. 完全隔离自动同步当前已登录账号（BUG-084）

宿主机已登录的账号态此前不会进入 `vm-isolation` 容器：`prepareShieldLaunch` 创建的空 `shield-profiles/<agent>/<accountKey>` 目录被整体绑定到容器 `/shield-profile`，里面没有任何登录凭据，`agy` / `claude` / `codex` 只能报「尚未登录」。新增 `src/main/security/shield/vm/shield-vm-credential-sync.ts`，每次 `withShieldVm` 启动前把**当前激活账号**的最小认证文件复制进隔离 profile（0700 目录、0600 文件，缺失项记入 `skipped`，不复制其他账号或无关文件）。

Antigravity 同步 `~/.gemini/antigravity-cli/antigravity-oauth-token`（含 unified 备选与 session 标记）、`antigravity-cli/settings.json` 和 `~/.gemini/settings.json` 到 `<profile>/.gemini/…`，因为容器内 `HOME=/shield-profile`，`agy` 直接从这里读登录；Claude 同步 `.credentials.json` 与 `.claude.json`，宿主机无凭据文件时从 macOS Keychain 的 `Claude Code-credentials` 读出写入；Codex 只同步 `auth.json`（不复制 `config.toml`，避免宿主机 `service_tier = "default"` 让容器内 Codex 配置解析失败）。

`prepareShieldLaunch` 的 Claude/Codex 调用方本来就把解析后的账号目录（`CLAUDE_CONFIG_DIR`/`CODEX_HOME`）作为 `accountKey` 传入，因此 `ShieldSessionLaunchInput` 派生 `credentialHome`（绝对路径时）并经 `ShieldRequest` → `ShieldLaunch` 传到 `withShieldVm`，同步时作为 `sourceHome`，保证托管账号复制的是**当前激活账号**而不是默认 `~/.claude` / `~/.codex`。

实机验证用本机 OrbStack + 真实 `tavro-shield:3.5.0` 镜像，按 `withShieldVm` 等价参数（`--read-only`、`--cap-drop=ALL`、`--user uid:gid`、`profile:/shield-profile`、`HOME=/shield-profile`）启动容器：`agy models` 输出真实模型列表并 `EXIT=0`；Codex 仅带 `auth.json` 启动 `codex exec` 正常进入会话并输出 session id。本机 Claude Keychain 条目自带空 token（`expiresAt=0`，自 2026-11-22 未更新），宿主 `claude -p` 也同样 `Not logged in`，因此容器内与宿主一致，不是同步失败。

## 2. 盾牌快捷引导弹窗（Popover）

`TavroShieldChip` 点击后不再静默打开右侧栏，而是用 Radix `Popover` 弹出 `TavroShieldGuide`：顶部显示当前状态与出口摘要，中部是「透明观测（推荐）」与「完全隔离」两张模式卡片（切换调用 `updateSettings({ tier })`），未就绪时给出配置提示或进度，底部「查看实时网络流量与连接 →」才关闭弹窗并 `setRightSidebarTab('network')` + `setRightSidebarOpen(true)`。相关文案新增到 `zh.json` / `en.json`，均为用户可见的大白话。

## 3. 盾牌状态对齐

根因在 `shield-panel-backend-adapter.ts`：完全隔离就绪时宿主机侧 `killSwitchReady` 在沙箱探测未通过/过期时为 false，`proxyConnected` 与 `killSwitch` 检查因此被标成 error，盾牌就亮成黄色告警。适配器在 `tier === 'container' && vmRuntime.available` 时把 `proxyConnected` 与 `killSwitch` 检查按就绪判定为正常，使「出口评分 A、0 拦截 0 直连、完全隔离已开启」时盾牌保持正常安全色；`deriveShieldChipState` 本身保持 `off` / 过期 / 阻断三态逻辑不变。

## 4.「最新连接」过滤裸 IP 噪声

`network-telemetry.ts` 新增 `isBareAddressDomain`，`record` 与 `recordLiveBytes` 丢弃纯 IPv4/IPv6 字面量连接（`1.1.1.1`、`8.8.8.8`、`172.217.*` 等），只保留域名连接；`network-monitor.test.ts` 增加对应回归用例。

## 5. 完全隔离开关副标题

`NetworkEgressCard` 开启后副标题从「已开启，下次对话生效」改为「已开启，当前及后续对话均在独立隔离环境中运行」，`NetworkMonitorPanel.test.tsx` 同步断言。

## 6. 门禁与证据

- `tc:node`、`tc:web`：均退出 0（`assets/shield-popover-and-auth-verify/tc-node.txt`、`tc-web.txt`）
- 改动文件 `oxlint --deny-warnings`：0 错 0 警（`oxlint.txt`）
- `oxfmt --check`：通过（`oxfmt-check.txt`）
- 相关 7 个 Vitest 文件：77/77 通过（`related-tests.txt`）
- `workbench-render-smoke.test.tsx`：4/4 通过（`workbench-render-smoke.txt`）
- 隐藏 Electron + CDP 交互截图：`assets/shield-popover-and-auth-verify/01-shield-popover-guide.png`（点击盾牌弹窗、盾牌正常安全色、右侧栏未乱开）、`02-network-panel-opened.png`（点击入口后弹窗收起、右侧网络标签展开、最新连接无裸 IP、隔离开关副标题准确）；断言报告 `harness-report.json`
- OrbStack 真实容器验证：`e2e-antigravity-container.txt`（`agy models` 成功）、`e2e-codex-container.txt`（`codex exec` 进入会话）、`e2e-claude-codex.txt`（Claude Keychain 空 token 说明）
- 回归测试：`shield-vm-credential-sync.test.ts`（仅复制激活账号最小文件、不复制其他账号；codex/claude 文件）、`shield-vm-credential-wiring.test.ts`（`withShieldVm` 启动前调用同步，去掉调用即失败）

## 7. 怎么自己复核

```sh
pnpm test src/main/security/shield/__tests__/shield-vm-credential-sync.test.ts \
  src/main/security/shield/__tests__/shield-vm-credential-wiring.test.ts \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx \
  src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx \
  src/main/security/network-monitor/__tests__/network-monitor.test.ts --maxWorkers=2
env -u ELECTRON_RUN_AS_NODE TAVRO_BACKGROUND_LAUNCH=1 node tests/tools/shield-popover-rendered/run.mjs
```

未执行 `git push`。
