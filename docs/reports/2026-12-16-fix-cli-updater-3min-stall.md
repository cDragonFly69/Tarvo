# CLI 更新三分钟卡死修复报告

日期：2026-12-16
范围：`src/main/agent-cli-update/` 用户 CLI 更新器链路
结论：代码修复与本地提交完成，定向测试和类型、格式、lint 门禁通过，等待后续打包安装验证

## 1. 一句话结论

修复已落在本地分支 `cDragonFly69/fix-cli-updater-3min-stall`，提交为 `ebfe09473`。更新器现在会把代理转发的下载字节算作活动并推进进度，不会再在静默下载时被三分钟看门狗误杀；stdin、代理环境和中转环境也已整理。没有运行真实用户 CLI 更新，也没有打包或触碰 `/Applications/Tavro.app`。

## 2. 做完了什么

**让静默下载不再被误判为卡死。** 此前只有严格代理模式会跟踪更新器下载字节，默认捕获模式或普通代理模式下，CLI 下载大文件时没有 stdout/stderr 输出，三分钟空闲计时会停止仍在传输的进程。现在只要受管网络已配置且捕获路由可用，所有 CLI 更新器都走带下载活动回调的临时执行器端口，代理收到数据就刷新活动时间并按秒推进进度心跳；捕获代理启动失败会回退直接运行。改动在 `src/main/agent-cli-update/agent-cli-updater-process.ts`。

**整理更新器子进程的输入与环境。** 子进程现在使用 `stdio: ['ignore', 'pipe', 'pipe']`，stdin 直接指向空设备，不再等待交互输入。代理环境会保留 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及其大小写变体，并清洗 CC Switch 和第三方中转变量（如 `ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`、`OPENAI_BASE_URL`）以及 `DISABLE_AUTOUPDATER`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` 等禁用更新开关；受管路由下会把 `CLAUDE_CODE_HTTPS_PROXY` 覆盖到受管端点。改动在 `src/main/agent-cli-update/agent-cli-updater-environment.ts`。

**兼容 stderr 与回车进度，并改善失败提示。** stdout 和 stderr 的原始数据块都会刷新空闲计时，进度解析支持 `\r` 刷新和跨 chunk 拆分的百分比。超时信息会提示检查网络或代理，并提示可以在终端运行更新命令。Antigravity 直连下载也新增两分钟无数据停顿超时，失败后重试或回退到 `agy update`，解压命令同样忽略 stdin。改动在 `src/main/agent-cli-update/agent-cli-updater-process.ts` 和 `src/main/agent-cli-update/agent-cli-antigravity-update.ts`。

## 3. 没做完什么

**没有执行真实 Claude/Codex CLI 更新。** 真机更新会改写本机已安装的 CLI，本轮只用隔离脚本和受管代理替身验证进程生命周期、环境变量、stderr 进度与下载活动，没有向真实更新源发起下载。需要后续在隔离工位或获准的测试机上进行一次真实版本升级验证。

**没有打包或在安装包内复验。** 按任务要求没有 push、没有打包，也没有触碰 `/Applications/Tavro.app`，因此安装包内仍待协调者安排复审后验证。

**没有在 Node 24 下复跑。** 本机只有 Node v26.12.1，且 `pnpm` 启动器出现环境问题；门禁按任务说明使用 Node 直接运行 `run-vitest.mjs`、`npx tsc`、`npm run tc:web` 和本地 `oxfmt`/`oxlint`，未在 Node 24.22.3 下重复执行。

## 4. 证据

### 测试

定向更新器测试 6 个文件 20 项全部通过，耗时约 6.36 秒；其中新增测试覆盖 stdin 忽略、中转与禁用更新变量清洗、代理变量保留、受管端点覆盖、stderr `\r` 和拆分百分比解析、捕获模式下载心跳、静默下载跨过三分钟空闲上限以及真实超时中止和命令提示。关联代理与更新器测试 9 个文件 39 项全部通过。完整输出在 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/agent-cli-update-tests.txt` 和 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/related-proxy-tests.txt`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/network/managed/capture-proxy-environment.test.ts src/main/network/managed/network-protection.test.ts src/main/network/configured-proxy-child-env.test.ts src/main/agent-cli-update
```

### 类型检查、格式与 lint

Node 类型检查、Web 类型检查、改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0，输出分别在 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/typecheck-node.txt`、`docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/typecheck-web.txt` 和 `docs/reports/assets/2026-12-16-fix-cli-updater-3min-stall/format-lint.txt`。

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npm run tc:web
./node_modules/.bin/oxfmt --check src/main/agent-cli-update/agent-cli-updater-process.ts src/main/agent-cli-update/agent-cli-updater-environment.ts src/main/agent-cli-update/agent-cli-updater-environment.test.ts src/main/agent-cli-update/agent-cli-updater-process.test.ts src/main/agent-cli-update/agent-cli-antigravity-update.ts src/main/agent-cli-update/agent-cli-update-timeout.test.ts
./node_modules/.bin/oxlint --deny-warnings src/main/agent-cli-update/agent-cli-updater-process.ts src/main/agent-cli-update/agent-cli-updater-environment.ts src/main/agent-cli-update/agent-cli-updater-environment.test.ts src/main/agent-cli-update/agent-cli-updater-process.test.ts src/main/agent-cli-update/agent-cli-antigravity-update.ts src/main/agent-cli-update/agent-cli-update-timeout.test.ts
```

### 提交

代码与测试提交为 `ebfe09473`，位于 `cDragonFly69/fix-cli-updater-3min-stall`，未 push。问题登记和本报告随后提交在同一分支。

## 5. 怎么自己复核

在仓库根目录先确认工作区干净，再运行定向测试和新增回归用例。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-cli-updater-3min-stall
git status --short
git show --stat ebfe09473
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update
```

测试中的假更新脚本会分别验证：不提供 stdin 管道、清洗中转变量、stderr 上的 `\r` 进度推进、捕获模式下代理下载心跳让静默进程跨过三分钟虚拟时间，以及没有任何输出和下载活动时仍会在三分钟后中止并清理子进程树。

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的「BUG-044」
- 相关旧问题：`docs/bug-checklist.md` 的「BUG-032」「BUG-035」
- 源码：`src/main/agent-cli-update/agent-cli-updater-process.ts`、`src/main/agent-cli-update/agent-cli-updater-environment.ts`、`src/main/agent-cli-update/agent-cli-antigravity-update.ts`
- 回归测试：`src/main/agent-cli-update/agent-cli-updater-process.test.ts`、`src/main/agent-cli-update/agent-cli-updater-environment.test.ts`、`src/main/agent-cli-update/agent-cli-update-timeout.test.ts`
