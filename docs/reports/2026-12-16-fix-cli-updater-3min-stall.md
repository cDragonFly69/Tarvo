# CLI 更新三分钟卡死修复报告

日期：2026-12-16
范围：`src/main/agent-cli-update/` 用户 CLI 更新器链路
结论：代码修复与审查加固已本地提交，定向测试和类型、格式、lint 门禁通过，等待后续打包安装验证

## 1. 一句话结论

修复已落在本地分支 `cDragonFly69/fix-cli-updater-3min-stall`，提交为 `ebfe09473` 与加固提交 `ac5e519f3`。更新器现在会把代理转发的下载字节算作活动并推进进度，不会再在静默下载时被三分钟看门狗误杀；stdin、代理环境、中转环境、跨流进度解析和异常清理也已补齐。没有运行真实用户 CLI 更新，也没有打包或触碰 `/Applications/Tavro.app`。

## 2. 做完了什么

**让静默下载不再被误判为卡死。** 此前只有严格代理模式会跟踪更新器下载字节，默认捕获模式或普通代理模式下，CLI 下载大文件时没有 stdout/stderr 输出，三分钟空闲计时会停止仍在传输的进程。现在只要受管网络已配置且 `captureRoutingSupported()` 确认捕获路由可用，所有 CLI 更新器都走带下载活动回调的临时执行器端口，代理收到数据就刷新活动时间并按秒推进进度心跳。非严格模式还会核对子进程代理与主进程捕获策略，遇到 PAC/SOCKS5 等不支持的系统代理、子进程独有代理或主策略未覆盖的代理时，保留原始代理环境直接运行；受管捕获端点被视为已覆盖。临时监听创建失败时非严格模式回退原始环境，严格模式保持失败关闭。改动在 `src/main/agent-cli-update/agent-cli-updater-process.ts`、`src/main/agent-cli-update/agent-cli-updater-environment.ts` 和 `src/main/network/managed/network-capture-controller.ts`。

**整理更新器子进程的输入与环境。** 子进程现在使用 `stdio: ['ignore', 'pipe', 'pipe']`，stdin 直接指向空设备，不再等待交互输入。代理环境会保留 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及其大小写变体，并清洗 CC Switch 和第三方中转变量（如 `ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`、`OPENAI_BASE_URL`）以及 `DISABLE_AUTOUPDATER`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` 等禁用更新开关。`CLAUDE_CODE_HTTPS_PROXY`、`CLAUDE_CODE_HTTP_PROXY`、`CLAUDE_CODE_ALL_PROXY`、`CLAUDE_CODE_NO_PROXY` 按大小写不敏感识别和清理，受管路由下统一改写为受管端点。改动在 `src/main/agent-cli-update/agent-cli-updater-environment.ts`。

**兼容 stderr 与回车进度，并改善失败提示。** stdout 和 stderr 的原始数据块都会刷新空闲计时，并各自维护独立的百分比分块缓冲，支持 `\r` 刷新、跨 chunk 拆分和小数拆分，避免 stdout/stderr 互相污染。超时信息会提示检查网络或代理，并提示可以在终端运行更新命令。Antigravity 直连下载新增两分钟无数据停顿超时，反压等待改用一次性监听器避免 error 监听器累积，异常或超时退出时取消 `response.body` 并释放 reader，失败后重试或回退到 `agy update`，解压命令同样忽略 stdin。改动在 `src/main/agent-cli-update/agent-cli-updater-process.ts`、`src/main/agent-cli-update/agent-cli-update-progress.ts` 和 `src/main/agent-cli-update/agent-cli-antigravity-update.ts`。

## 3. 没做完什么

**没有执行真实 Claude/Codex CLI 更新。** 真机更新会改写本机已安装的 CLI，本轮只用隔离脚本和受管代理替身验证进程生命周期、环境变量、stderr 进度与下载活动，没有向真实更新源发起下载。需要后续在隔离工位或获准的测试机上进行一次真实版本升级验证。

**没有打包或在安装包内复验。** 按任务要求没有 push、没有打包，也没有触碰 `/Applications/Tavro.app`，因此安装包内仍待协调者安排复审后验证。

**没有在 Node 24 下复跑。** 本机只有 Node v26.12.1，且 `pnpm` 启动器出现环境问题；门禁按任务说明使用 Node 直接运行 `run-vitest.mjs`、`npx tsc`、`npm run tc:web` 和本地 `oxfmt`/`oxlint`，未在 Node 24.22.3 下重复执行。

## 4. 证据

### 测试

定向更新器测试 7 个文件 34 项全部通过，耗时约 7.93 秒；关联代理与更新器测试 11 个文件 61 项全部通过，耗时约 7.63 秒。新增覆盖包括 stdin 忽略、中转与禁用更新变量清洗、大小写不敏感 Claude 代理变量清理、代理变量保留、受管端点覆盖、捕获路由不支持与独有代理回退、受管捕获端点识别、临时监听失败安全回退、严格模式失败关闭、stdout/stderr 独立分块与跨流隔离、`\r` 和拆分百分比解析、捕获模式下载心跳、静默下载跨过三分钟空闲上限、真实超时中止与命令提示，以及 Antigravity 超时取消响应体和反压 error 监听器不累积。完整输出在 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/agent-cli-update-tests.txt` 和 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/related-proxy-tests.txt`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/network/managed/capture-proxy-environment.test.ts src/main/network/managed/network-protection.test.ts src/main/network/managed/network-capture.test.ts src/main/network/configured-proxy-child-env.test.ts src/main/agent-cli-update
```

### 类型检查、格式与 lint

Node 类型检查、Web 类型检查、13 个改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0，输出分别在 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/typecheck-node.txt`、`docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/typecheck-web.txt` 和 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/format-lint.txt`。

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npm run tc:web
./node_modules/.bin/oxfmt --check src/main/agent-cli-update/agent-cli-updater-process.ts src/main/agent-cli-update/agent-cli-updater-environment.ts src/main/agent-cli-update/agent-cli-updater-environment.test.ts src/main/agent-cli-update/agent-cli-updater-process.test.ts src/main/agent-cli-update/agent-cli-antigravity-update.ts src/main/agent-cli-update/agent-cli-antigravity-update.test.ts src/main/agent-cli-update/agent-cli-update-progress.ts src/main/agent-cli-update/agent-cli-update-progress.test.ts src/main/agent-cli-update/agent-cli-update-timeout.test.ts src/main/network/managed/network-capture-controller.ts src/main/network/managed/network-service.ts src/main/network/managed/network-capture.test.ts src/main/network/managed/network-desktop.ts
./node_modules/.bin/oxlint --deny-warnings src/main/agent-cli-update/agent-cli-updater-process.ts src/main/agent-cli-update/agent-cli-updater-environment.ts src/main/agent-cli-update/agent-cli-updater-environment.test.ts src/main/agent-cli-update/agent-cli-updater-process.test.ts src/main/agent-cli-update/agent-cli-antigravity-update.ts src/main/agent-cli-update/agent-cli-antigravity-update.test.ts src/main/agent-cli-update/agent-cli-update-progress.ts src/main/agent-cli-update/agent-cli-update-progress.test.ts src/main/agent-cli-update/agent-cli-update-timeout.test.ts src/main/network/managed/network-capture-controller.ts src/main/network/managed/network-service.ts src/main/network/managed/network-capture.test.ts src/main/network/managed/network-desktop.ts
```

### 提交

代码与测试提交为 `ebfe09473` 和审查加固提交 `ac5e519f3`，位于 `cDragonFly69/fix-cli-updater-3min-stall`，未 push。问题登记、本报告与证据随后提交在同一分支。

## 5. 怎么自己复核

在仓库根目录先确认工作区干净，再运行定向测试和新增回归用例。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-cli-updater-3min-stall
git status --short
git show --stat ebfe09473 ac5e519f3
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update
```

测试中的假更新脚本和 Antigravity 替身会分别验证：不提供 stdin 管道、清洗中转变量与大小写不敏感 Claude 代理变量、stdout/stderr 独立百分比缓冲、stderr 上的 `\r` 进度推进、捕获模式下代理下载心跳让静默进程跨过三分钟虚拟时间、独有代理和临时监听失败时的原始环境回退、没有任何输出和下载活动时仍会在三分钟后中止并清理子进程树，以及下载超时后取消响应流且不累积写入监听器。

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的「BUG-044」
- 相关旧问题：`docs/bug-checklist.md` 的「BUG-032」「BUG-035」
- 源码：`src/main/agent-cli-update/agent-cli-updater-process.ts`、`src/main/agent-cli-update/agent-cli-updater-environment.ts`、`src/main/agent-cli-update/agent-cli-update-progress.ts`、`src/main/agent-cli-update/agent-cli-antigravity-update.ts`、`src/main/network/managed/network-capture-controller.ts`
- 回归测试：`src/main/agent-cli-update/agent-cli-updater-process.test.ts`、`src/main/agent-cli-update/agent-cli-updater-environment.test.ts`、`src/main/agent-cli-update/agent-cli-update-progress.test.ts`、`src/main/agent-cli-update/agent-cli-antigravity-update.test.ts`、`src/main/agent-cli-update/agent-cli-update-timeout.test.ts`、`src/main/network/managed/network-capture.test.ts`
