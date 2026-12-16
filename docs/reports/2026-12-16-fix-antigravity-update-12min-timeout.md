# 修复 Antigravity CLI 更新 12 分钟超时报告

日期：2026-12-16
范围：`src/main/agent-cli-update/`、`src/main/network/http-client.ts`、更新进度相关渲染层
结论：已定位并修复超时预算叠加、半开流检测不足、Node 主机代理直连与下载进度缺失问题，定向测试、关联测试、类型检查、格式与 lint 均通过

## 1. 一句话结论

报错 `The update did not finish within 12 minutes.` 来自渲染层 `agent-cli-updates.ts` 的固定 12 分钟兜底，而主机端 Antigravity 更新链路原先可以叠加到 16 分钟直连下载或 8 分钟下载加重试后再加 10 分钟 `agy update` 回退，且连接卡死、响应提前结束与代理绕行会让界面长时间停在低进度。修复已落在本地分支 `cDragonFly69/fix-antigravity-update-12min-timeout` 的提交 `8e1bf5a69`；现在直连下载有 30 秒连接超时、60 秒无数据停顿超时、8 分钟连续下载预算与剩余预算重试，整个 Antigravity 更新总预算为 9 分钟，并实时上报已下载字节数，Node 主机也会遵循环境变量与 Tavro 配置的代理，失败信息会脱敏代理凭据。

## 2. 做完了什么

**把超时预算压回渲染层兜底之内。** 直连下载不再允许两次完整 8 分钟重试，而是让最多两次尝试共享 8 分钟连续预算并扣减已耗时。下载失败会返回带原因与网络/代理提示的明确错误，不再静默回退到另一段最长 10 分钟的 `agy update`；只有直连方式确实不适用时才回退，并且回退只拿到 Antigravity 9 分钟总预算的剩余时间，剩余不足 15 秒会直接报超时。`runAgentCliUpdater` 新增 `maxMs` 参数并按实际预算生成超时提示。改动在 `src/main/agent-cli-update/agent-cli-antigravity-update.ts`、`agent-cli-update-service.ts` 与 `agent-cli-updater-process.ts`。

**让卡死、半开流与提前结束在短时间内暴露。** 新增 `src/main/agent-cli-update/agent-cli-antigravity-download.ts`：连接与响应头 30 秒超时，接收数据后 60 秒无数据停顿超时，单次尝试总超时取剩余额度；`fetch` 与 `reader.read()` 都用 AbortSignal 竞速兜底，即使底层请求或阅读器忽略中止也能退出并取消响应体。响应实际收到的字节少于 `Content-Length` 时按可重试错误上报，不再误报成不可重试的 SHA-512 校验失败。错误消息会脱敏 URL 中的用户名与密码，并在末尾提示检查网络或代理或运行 `agy update`。

**补齐 Node 主机代理与字节进度。** `src/main/network/http-client.ts` 为 Node HTTP 客户端归一化 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY` 及大小写变体，并叠加 Tavro 已配置的代理设置，再通过 `http.setGlobalProxyFromEnv` 应用；配置变化时恢复旧 dispatcher，运行时不支持时给出不含代理地址或凭据的警告。桌面端继续使用 Electron 默认会话代理。进度事件新增 `downloadedBytes` 与 `totalBytes`，下载中按百分比、1 MiB 增量或 1 秒间隔上报，未知 `Content-Length` 时也能看到字节推进；更新列表现在显示类似 `Downloading 42% · 12.3 / 29.4 MB` 的进度。改动在 `src/main/agent-cli-update/agent-cli-update-progress.ts`、`src/renderer/src/store/slices/runtime-host-updates/` 与 `AgentCliUpdateList.tsx`。

**登记了防回归条目。** `docs/bug-checklist.md` 新增 BUG-048，记录现象、根因、修复、测试与重构注意事项，明确后续 CLI 更新器总预算必须低于 12 分钟、直连与回退共享截止时间、流读取必须外层竞速 abort、Node 代理必须处理 `ALL_PROXY`。

## 3. 没做完什么

**没有执行真实 Google 下载与真机安装。** 本轮用本地真实 `tar.gz` 夹具与替身 `fetch` 验证正常安装、重试、停顿、连接超时、半开响应、慢速流总预算与代理凭据脱敏，没有向 Antigravity 发布地址发真实请求，也没有替换本机已安装的 `agy`。需要在隔离工位或测试机上做一次真实版本升级验收。

**没有打包、推送或触碰安装包。** 按任务要求没有 push、没有打包，也没有触碰 `/Applications/Tavro.app`。

**部分检查受本机 pnpm 故障影响。** 本机 `pnpm` 切换到 12.18.0 时出现 `ENOEXEC`，`npm run tc:web` 会先调用 `build-workspace-packages.mjs` 并因 pnpm 失败；因此改用同一 web 类型检查脚本 `run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json` 直接验证通过。本工作区原本没有 `node_modules`，验证时借用了同仓库兄弟工作区的现有依赖目录，未提交该链接。

## 4. 证据

### 测试

定向更新器与代理客户端测试 8 个文件 44 项全部通过，耗时约 8.12 秒；关联的渲染层 store、更新列表组件、代理子进程环境与 macOS 系统代理测试 4 个文件 23 项全部通过，耗时约 3.08 秒。覆盖场景包括：一分钟无数据停顿检测与重试后成功安装、下载中字节与百分比实时上报、首次尝试正常完成、连接无响应且忽略 abort 的 30 秒快速失败、响应提前结束按可重试错误处理、代理凭据脱敏、持续慢速流达到 8 分钟直连预算后不再重试、超时取消响应体、反压不累积监听器、真实本地代理下的 `HTTP_PROXY` / `ALL_PROXY` 路由与 Tavro 代理设置解析、调用方自定义总预算中止，以及进度事件字节取整。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update src/main/network/http-client.test.ts
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx src/main/network/configured-proxy-child-env.test.ts src/main/network/macos-system-proxy-environment.test.ts
```

原始输出见 [定向测试](assets/2026-12-16-fix-antigravity-update-12min-timeout/targeted-tests.txt) 与 [关联测试](assets/2026-12-16-fix-antigravity-update-12min-timeout/related-tests.txt)。

### 类型检查、格式与 lint

Node 类型检查 `npx tsc -p config/tsconfig.node.json --noEmit`、Web 类型检查脚本、13 个改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0。输出分别是 [Node 类型检查](assets/2026-12-16-fix-antigravity-update-12min-timeout/typecheck-node.txt)、[Web 类型检查](assets/2026-12-16-fix-antigravity-update-12min-timeout/typecheck-web.txt) 与 [格式与 lint](assets/2026-12-16-fix-antigravity-update-12min-timeout/format-lint.txt)。

```sh
npx tsc -p config/tsconfig.node.json --noEmit
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
./node_modules/.bin/oxfmt --check <13 个改动文件>
./node_modules/.bin/oxlint --deny-warnings <13 个改动文件>
```

### 提交

代码与测试提交为 `8e1bf5a69`，位于 `cDragonFly69/fix-antigravity-update-12min-timeout`，未 push。问题登记 BUG-048、本报告与证据随后提交在同一分支。

## 5. 怎么自己复核

在仓库根目录确认工作区干净，然后查看提交并运行定向测试。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-antigravity-update-12min-timeout
git status --short
git show --stat 8e1bf5a69
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update src/main/network/http-client.test.ts
```

测试里的真实 `tar.gz` 夹具验证解压安装与落盘二进制；替身 `fetch` 分别模拟正常流、一分钟停顿、永不响应且忽略 abort 的连接、提前关闭的响应、持续慢速流与含凭据的代理错误。代理测试启动本地源站与本地代理服务器，确认请求确实经由代理转发，并检查 Tavro 配置代理设置会解析为 Node 可用的代理环境。

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的「BUG-048」
- 相关旧问题：`docs/bug-checklist.md` 的「BUG-035」「BUG-045」
- 源码：`src/main/agent-cli-update/agent-cli-antigravity-update.ts`、`src/main/agent-cli-update/agent-cli-antigravity-download.ts`、`src/main/agent-cli-update/agent-cli-update-service.ts`、`src/main/agent-cli-update/agent-cli-updater-process.ts`、`src/main/agent-cli-update/agent-cli-update-progress.ts`、`src/main/network/http-client.ts`、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.ts`、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-update-run-progress.ts`、`src/renderer/src/components/status-bar/updates/AgentCliUpdateList.tsx`
- 回归测试：`src/main/agent-cli-update/agent-cli-antigravity-update.test.ts`、`src/main/agent-cli-update/agent-cli-updater-process.test.ts`、`src/main/agent-cli-update/agent-cli-update-progress.test.ts`、`src/main/network/http-client.test.ts`、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts`
