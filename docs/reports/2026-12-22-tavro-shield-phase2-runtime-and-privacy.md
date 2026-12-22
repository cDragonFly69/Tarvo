# Tavro Shield 二期（后端与运行期）交付报告

日期：2026-12-22  
分支：`cDragonFly69/feat-tavro-shield-phase2-runtime-and-privacy`

## 完成内容概述

本次交付完成了 Tavro Shield 二期后端与运行期主干能力，涵盖四路会话接入、主线程同步 `realpathSync` 消除、环境指纹净化、隐私目录内核级硬锁、账号级配置目录隔离、多节点持久化存储与健康诊断缓存，以及主进程 IPC 与 Web 桩接口。

### 1. 全端业务会话接入与零主线程同步 `fs`

在 Claude、Codex、Antigravity、DeepSeek（`dsh`）四路会话与受管 PTY 子进程启动链路中，统一接入 `prepareShieldLaunch` / `withShieldSession`，在未启用 Shield 时保持零开销透传。同时将 `shield-seatbelt-profile.ts` 中的 `realpathSync.native` 路径规范化迁移至异步 `prepareSeatbeltPolicy`（基于 `node:fs/promises` 的 `realpath`），实现零主线程同步 `fs` 调用。

- `src/main/security/shield/shield-session-launch.ts`：提供 `prepareShieldLaunch` 与 `withShieldSession`，统一处理策略读取、三期 `vm-isolation` 提示、账号隔离目录创建、Seatbelt 异步预处理与长生命周期本地代理监听。
- `src/main/claude/child-process/claude-stream-json-session.ts`：Claude SDK 会话启动接入 `prepareShieldLaunch` 并在退出时释放监听。
- `src/main/codex/app-server/codex-app-server-session.ts` 与 `src/main/codex/app-server/codex-app-server-connection.ts`：Codex 会话与长连接接入 `withShieldSession` / `prepareShieldLaunch`。
- `src/main/acp/session/acp-structured-acquire.ts` 与 `src/main/antigravity/antigravity-chat-sign-in.ts`：Antigravity 与 DeepSeek（ACP）会话及登录流程接入 Shield。
- `src/main/ipc/pty/spawn/spawn-execute.ts`：受管代理终端会话按 agent 接入 `prepareShieldLaunch` 并绑定进程退出释放。

### 2. 环境指纹净化、隐私目录硬锁与账号目录隔离

- `src/main/security/shield/shield-environment-scrubber.ts`：实现环境变量白名单净化（剔除 `AWS_SECRET_ACCESS_KEY`、`GITHUB_TOKEN`、`SSH_AUTH_SOCK`、`HISTFILE` 等个人敏感变量），固定注入 `LANG=en_US.UTF-8` 与 `LC_ALL=en_US.UTF-8`，并根据出口节点或探测结果自动注入 `TZ=<timezone>`。
- `src/main/security/shield/shield-seatbelt-profile.ts`：新增默认开启的 `blockPersonalPrivacyPaths` 规则，内核级拒绝读写 `~/Desktop`、`~/Documents`、`~/Downloads`、`~/Library/Containers`、`~/.zsh_history`、`~/.bash_history`、`~/.lesshst`，并确保显式授权的当前工作区路径白名单优先，同时保持 `~/.ssh` 等敏感凭据目录拒绝优先。
- `src/main/security/shield/shield-account-isolation.ts`：按 `<userData>/shield-profiles/<agent>/<sanitizedAccountKey>` 分配并创建隔离配置根目录，映射到 `CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`ANTIGRAVITY_HOME`、`DSH_HOME`。

### 3. 多节点持久化、信任出口与脱敏诊断报告

- `src/shared/security/shield-types.ts`：定义供前后端复用的共享契约，包含 `ShieldIsolationTier`（含预留 `'vm-isolation'`）、`ShieldProxyNode`、`ShieldAccountBinding`、`ShieldSettings`、`ShieldHealthSnapshot`（30 分钟缓存窗口）与 `ShieldApi`。
- `src/main/security/shield/shield-settings-store.ts`：实现基于 `fs.promises` 的原子持久化读写、节点增删改查与连通性测试、账号绑定与信任出口锁定/清除、30 分钟诊断缓存、`vm-isolation` 提示（「三期极限隔离待启用」），以及自动脱敏密码、邮箱前缀与用户目录前缀的一键诊断报告 `exportRedactedReport()`。

### 4. 主进程 IPC、Preload 与 Web Stub

- `src/main/ipc/shield.ts` 与 `src/main/ipc/register-core-handlers/register-core-handlers.ts`：注册 9 个 `shield:*` IPC 处理器并绑定应用 profile 存储目录。
- `src/preload/api/security/shield-bridge.ts`、`src/preload/api-types.ts`、`src/preload/index.ts`：向渲染进程暴露 `window.api.shield`。
- `src/renderer/src/web/preload-api/security/web-shield-api.ts` 与 `src/renderer/src/web/web-preload-api.ts`：提供完整 Web 客户端桩实现，确保浏览器模式兼容。

## 验证结果

所有门禁检查均在最终修改后通过：

1. 定向 Vitest：
   - `src/main/security/shield/__tests__/shield-exit.test.ts`：7/7 通过
   - `src/main/security/shield/__tests__/shield-environment-scrubber.test.ts`：3/3 通过
   - `src/main/security/shield/__tests__/shield-settings-store.test.ts`：5/5 通过
   - `src/main/security/shield/__tests__/shield.test.ts`：9/9 通过（含 macOS `sandbox-exec` 实测拒绝 `~/Desktop` 与 `~/.zsh_history`、允许桌面内工作区读写、零同步 `fs` 校验）
   - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`：4/4 通过
2. 类型检查：
   - `tc:node`（`config/tsconfig.node.json`）：退出 0
   - `tc:web`（`config/tsconfig.tc.web.json`）：退出 0
3. 代码质量与格式化：
   - 改动文件的 `oxlint --deny-warnings`：退出 0
   - 改动文件的 `oxfmt --check`：退出 0

## 独立安全审查加固记录（针对 `69ccdef47`）

根据独立只读安全审查结论，已完成 2 项 P1 与 1 项 P2 加固并补充回归测试：

1. **P1-1 账号隔离目录加入 Seatbelt 白名单**：`src/main/security/shield/shield-session-launch.ts` 将 `ensureShieldAccountProfileDir` 生成的 `shield-profiles/<agent>/<sanitizedAccountKey>` 目录纳入 `allowedWorkspacePaths`，经 `prepareSeatbeltPolicy` 异步 `fs.promises.realpath` 规范化后注入 Seatbelt 显式可读写白名单，同时保持 `~/Desktop`、`~/.zsh_history` 与 `~/.ssh` 拒绝访问。
2. **P1-2 无代理节点严格 Fail-Closed**：`src/main/security/shield/shield-session-launch.ts` 在 Shield 启用且开启 `killSwitchEnabled` 或 `blockOnExitDrift` 时，若未解析到有效代理节点或受管网络未就绪，直接抛出 `TavroShieldBlockedError('SHIELD_PROXY_NOT_CONFIGURED', '已开启断网熔断/防泄漏保护，但尚未配置或绑定代理节点')` 或 `SHIELD_PROXY_UNREACHABLE`，不再静默关闭保护放行；仅当 `enabled === false` 或 `isolationTier === 'off'` 时零开销透传。
3. **P2-1 IPv6 字面量主机自动加括号**：`src/main/security/shield/shield-settings-store.ts` 的 `buildShieldNodeUrl` 自动为未加方括号的 IPv6 地址补充 `[host]`，避免 URL 构造异常。

本轮加固后全量复跑门禁：`shield-exit.test.ts`（7/7）、`shield-environment-scrubber.test.ts`（3/3）、`shield-settings-store.test.ts`（7/7）、`shield.test.ts`（10/10）、`workbench-render-smoke.test.tsx`（4/4）合计 31/31 通过；`tc:node`、`tc:web`、`oxfmt --check` 与新增/改动文件 `oxlint --deny-warnings` 均退出 0。
