# 修复 Antigravity CLI 更新 12 分钟超时报告

日期：2026-12-16
范围：`src/main/agent-cli-update/`、`src/main/network/http-client.ts`、Node 更新代理通道、更新进度相关渲染层
结论：已修复超时预算叠加、半开流/流重置检测、取消挂起、代理路由与进度缺失问题，并按独立审查完成 5 项加固；定向、关联与 Node 运行时测试、类型检查、格式与 lint 全部通过

## 1. 一句话结论

报错 `The update did not finish within 12 minutes.` 来自渲染层 `agent-cli-updates.ts` 的固定 12 分钟兜底，而主机端 Antigravity 更新链路原先没有共享截止时间，连接卡死、响应提前结束、取消不返回或代理绕行都可能让界面长时间停在低进度。修复与审查加固已落在本地分支 `cDragonFly69/fix-antigravity-update-12min-timeout` 的提交 `8e1bf5a69`、`b5cc44f5e` 与 `be8450bd8`；现在 9 分钟绝对 `deadlineMs` 贯穿代理准备、下载、解压、安装与 `agy update` 回退，30 秒连接超时、60 秒无数据停顿超时、1 秒有界取消和迟到响应取消都有测试覆盖，更新目标请求使用每请求独立 Node 代理 Agent 而不再修改全局 dispatcher，下载实时上报字节数，所有错误输出都会脱敏包括裸 `@` 密码在内的 URL 凭据。

## 2. 做完了什么

**把 9 分钟总截止时间贯穿整个更新生命周期。** `updateAntigravityOwnCli` 现在接收绝对 `deadlineMs`，刷新 pin、创建临时目录、直连下载及重试间隔、解压、检查与赋权、原子重命名以及临时目录清理每一步的超时都取 `Math.min(stepTimeout, remainingBudgetMs)`，解压进程即使挂起或忽略自身超时也会被外层截止时间结束。直连下载 8 分钟预算只是总预算的子集，回退 `agy update` 时 `agent-cli-update-service.ts` 传递同一个 `deadlineMs`，剩余不足 15 秒直接报超时；`agent-cli-updater-process.ts` 把受管代理启动、捕获路由检查、策略读取、`withExecutorDownload` 包装、子进程执行、空闲计时与退出后等待全部放进剩余预算内，预算到期会中止子进程并返回合成的超时结果。改动在 `agent-cli-update-deadline.ts`、`agent-cli-antigravity-update.ts`、`agent-cli-update-service.ts` 与 `agent-cli-updater-process.ts`。

**让流中断、取消挂起和迟到响应都能快速收口。** `agent-cli-antigravity-download.ts` 识别 `terminated`、`other side closed`、`premature close`、错误 `cause` 与错误码等流重置并按可重试处理，真实 HTTP 响应未收满 `Content-Length` 同样重试；`reader.cancel()` 与响应体 `cancel()` 统一用 1 秒有界超时，取消方法永不返回也不会挂住更新；`fetch` 在超时之后迟到返回的 response 会在 `.then` 分支中立即在有界时间内取消其响应体。下载落盘改用顺序 `FileHandle` 写入，避免流销毁与排队写入竞争带来的未捕获异常。改动在 `agent-cli-antigravity-download.ts` 与 `agent-cli-antigravity-update.ts`。

**把 Node 代理收窄到按请求仅服务更新目标。** 新增 `src/main/network/node-proxy-fetch.ts`，按请求创建 `http.Agent` / `https.Agent({ proxyEnv })` 实现支持重定向、流响应与中止的代理 fetch；`http-client.ts` 新增 `fetchMainHttpClientProxied`，Antigravity manifest 查询、大小探测与归档下载改用该通道，其他请求继续走原有直连 fetch，不再调用 `setGlobalProxyFromEnv` 修改 Node 全局 dispatcher。代理环境仍会归一化 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、大小写变体与 Tavro 配置代理设置，桌面端继续使用 Electron 会话代理。

**统一错误脱敏并补齐字节进度。** 新增 `agent-cli-update-redaction.ts`，匹配 URL 权威段中到最后一个 `@` 的全部 userinfo，裸 `@` 密码不会再泄露后半段；下载器、更新器、服务的回退异常原文以及更新器 stdout/stderr 输出都使用同一脱敏函数。进度事件新增 `downloadedBytes` 与 `totalBytes`，渲染层保存并在更新列表显示类似 `Downloading 42% · 12.3 / 29.4 MB` 的进度。改动在 `agent-cli-update-redaction.ts`、`agent-cli-update-progress.ts`、`agent-cli-update-service.ts`、`src/renderer/src/store/slices/runtime-host-updates/` 与 `AgentCliUpdateList.tsx`。

**登记了防回归条目。** `docs/bug-checklist.md` 的 BUG-048 已更新为最终实现，记录 `deadlineMs` 贯穿、取消有界、`terminated` 重试、裸 `@` 脱敏、按请求代理与新增测试路径。

## 3. 没做完什么

**没有执行真实 Google 下载与真机安装。** 本轮用真实 `tar.gz` 夹具、真实本地 HTTP 服务器截断断连与替身/本地代理验证正常安装、重试、停顿、连接超时、迟到响应取消、取消不返回与总预算，没有向 Antigravity 发布地址发真实请求，也没有替换本机已安装的 `agy`。需要在隔离工位或测试机上做一次真实版本升级验收。

**没有打包、推送或触碰安装包。** 按任务要求没有 push、没有打包，也没有触碰 `/Applications/Tavro.app`。

**部分检查受本机 pnpm 故障影响。** 本机 `pnpm` 切换到 12.18.0 时出现 `ENOEXEC`，`npm run tc:web` 会先调用 `build-workspace-packages.mjs` 并因 pnpm 失败；因此改用同一 web 类型检查脚本 `run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json` 直接验证通过。本工作区原本没有 `node_modules`，验证时借用了同仓库兄弟工作区的现有依赖目录，未提交该链接。

## 4. 证据

### 测试

定向更新器与代理客户端测试 10 个文件 54 项在标准测试入口（Bun 运行时）与直接 Node 运行时下均全部通过，耗时分别约 9.08 秒与 16.90 秒；关联的渲染层 store、更新列表组件、代理子进程环境与 macOS 系统代理测试 4 个文件 23 项全部通过，耗时约 3.57 秒。新增覆盖包括：真实本地 HTTP 服务器截断断连后的自动重试安装、`TypeError('terminated')` 可重试、读取器取消永不返回时有界退出、迟到 fetch 响应被取消、共享截止时间耗尽不启动请求、5 秒剩余预算封顶下载、解压挂起按剩余预算超时、代理准备与 `withExecutorDownload` 包装按截止时间结束、裸 `@` 密码与普通凭据在下载器/服务层异常与命令输出中的脱敏、真实本地代理下的 `HTTP_PROXY` / `ALL_PROXY` 路由、Node 运行时无关直连请求不受全局 dispatcher 影响，以及进度事件字节取整。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update src/main/network/http-client.test.ts
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx src/main/network/configured-proxy-child-env.test.ts src/main/network/macos-system-proxy-environment.test.ts
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts --maxWorkers=1 src/main/agent-cli-update src/main/network/http-client.test.ts
```

原始输出见 [定向测试](assets/2026-12-16-fix-antigravity-update-12min-timeout/targeted-tests.txt)、[关联测试](assets/2026-12-16-fix-antigravity-update-12min-timeout/related-tests.txt) 与 [Node 运行时定向测试](assets/2026-12-16-fix-antigravity-update-12min-timeout/targeted-tests-node-runtime.txt)。

### 类型检查、格式与 lint

Node 类型检查 `npx tsc -p config/tsconfig.node.json --noEmit`、Web 类型检查脚本、21 个改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0。输出分别是 [Node 类型检查](assets/2026-12-16-fix-antigravity-update-12min-timeout/typecheck-node.txt)、[Web 类型检查](assets/2026-12-16-fix-antigravity-update-12min-timeout/typecheck-web.txt) 与 [格式与 lint](assets/2026-12-16-fix-antigravity-update-12min-timeout/format-lint.txt)。

```sh
npx tsc -p config/tsconfig.node.json --noEmit
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
./node_modules/.bin/oxfmt --check <21 个改动文件>
./node_modules/.bin/oxlint --deny-warnings <21 个改动文件>
```

### 提交

代码与测试提交为 `8e1bf5a69`、审查加固提交 `b5cc44f5e` 与收尾提交 `be8450bd8`，位于 `cDragonFly69/fix-antigravity-update-12min-timeout`，未 push。问题登记 BUG-048、本报告与证据随后提交在同一分支。

## 5. 怎么自己复核

在仓库根目录确认工作区干净，然后查看提交并运行定向测试。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-antigravity-update-12min-timeout
git status --short
git show --stat 8e1bf5a69 b5cc44f5e be8450bd8
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update src/main/network/http-client.test.ts
```

`agent-cli-antigravity-http.test.ts` 启动真实本地 HTTP 服务器，首个响应写 3 字节后直接断开连接，第二次响应返回完整归档并验证落盘安装。`agent-cli-antigravity-deadline.test.ts` 让解压进程永不返回，验证传入的 `timeoutMs` 不超过 5 秒剩余预算并按时失败。`agent-cli-antigravity-update.test.ts` 覆盖停顿、连接超时、迟到响应取消、取消永不返回、`terminated` 重试与裸 `@` 脱敏。`http-client.test.ts` 启动本地源站与代理服务器验证目标请求经代理转发，并在 Node 运行时确认普通请求仍走直连。

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的「BUG-048」
- 相关旧问题：`docs/bug-checklist.md` 的「BUG-035」「BUG-045」
- 源码：`src/main/agent-cli-update/agent-cli-antigravity-download.ts`、`agent-cli-antigravity-update.ts`、`agent-cli-update-deadline.ts`、`agent-cli-update-redaction.ts`、`agent-cli-update-service.ts`、`agent-cli-updater-process.ts`、`agent-cli-update-progress.ts`、`src/main/network/http-client.ts`、`src/main/network/node-proxy-fetch.ts`、`src/main/antigravity/agy-managed-runtime.ts`、`src/main/node-runtime/runtime-download-size.ts`、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.ts`、`agent-cli-update-run-progress.ts`、`src/renderer/src/components/status-bar/updates/AgentCliUpdateList.tsx`
- 回归测试：`src/main/agent-cli-update/agent-cli-antigravity-update.test.ts`、`agent-cli-antigravity-http.test.ts`、`agent-cli-antigravity-deadline.test.ts`、`agent-cli-updater-process.test.ts`、`agent-cli-update-run.test.ts`、`agent-cli-update-progress.test.ts`、`src/main/network/http-client.test.ts`、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts`
