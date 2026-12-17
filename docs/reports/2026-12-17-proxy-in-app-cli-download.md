# 代理配置与 CLI 应用内走代理直下 报告

日期：2026-12-17
范围：在 `cDragonFly69/rust-all-fixes-and-perf-integration` 基线上，补齐代理配置区的应用内 CLI 下载安装能力，并替换代理配置、设置页与引导页中的外部 CLI 安装跳转。
结论：已完成并通过相关测试、类型检查、格式与 lint；无头 Chromium 明暗截图校验通过；本地提交在独立分支，未 push、未打包、未修改 `/Applications/Tavro.app`。

## 1. 一句话结论

现在在设置里的网络代理区域下方，可以直接看到 Claude Code、Codex CLI、Antigravity CLI 等 Agent CLI，并在应用内一键下载安装、取消或重试，不再跳转到外部网页。配置了手动代理时，下载请求和安装子进程都会走该代理；没有配置手动代理时，仍按系统网络直连或走系统默认代理环境。安装过程的阶段、进度、版本刷新和失败原因都会在应用内实时显示，日志与界面中的代理凭据会做脱敏处理。

## 2. 做完了什么

**代理配置区内直接下载安装 CLI。** 在「设置 › Agents › 网络代理」卡片下方新增了「下载 CLI 工具」区域，列出本平台可用的 Claude Code、Codex CLI、Antigravity CLI、OpenCode、GitHub Copilot CLI、Kimi Code、Cursor CLI、Qwen Code、MiMo Code、Devin CLI、Goose CLI、Kilo CLI、Auggie 与 CodeBuddy。每项都会显示命令名、当前安装状态与已安装版本，支持安装、重新安装、取消、失败后一键重试；下载时显示经过代理下载的提示与进度条，完成后自动刷新该 CLI 的状态和版本号，同时触发应用内 Agent 检测刷新。主要落在 `src/renderer/src/components/settings/agents/network/ProxyCliInstallSection.tsx` 和 `src/main/agent-cli-install/proxy-cli-install-service.ts`。

**下载与安装完整透传代理。** 主进程统一校验代理 URL，只接受 `http://`、`https://`、`socks5://` 与 `socks5h://`，并拒绝空白、控制字符与可能用于命令注入的字符。配置了代理时，脚本与 Antigravity 发布包通过现有的代理感知下载层获取，安装子进程环境会注入 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY` 及对应小写变量，并补充 `npm_config_proxy` 与 `npm_config_https_proxy`，同时按配置写入 `NO_PROXY`；没有配置代理时保留继承环境不变。官方安装脚本先在应用内取回再执行，npm 类 CLI 用带代理环境的 npm 子进程安装，Antigravity 则下载带 SHA-512 校验的原生二进制并解压安装。超时、取消、失败都会给出脱敏后的错误，并支持重试。相关代码位于 `src/shared/network/proxy-cli-install.ts` 与 `src/main/agent-cli-install/`。

**去掉外部网页安装跳转。** Agent 设置列表里未检测到的本机 Agent 改为在行内显示「安装」控制，并在行菜单提供「应用内安装」；Agent 启动选择器的缺失提示与引导页 Agent 步骤里的「安装说明」外链都换成了同一个应用内下载控制。检测到已安装的 Agent 仍保留「文档」外链，但不再作为安装入口。改动在 `src/renderer/src/components/settings/agents/launch/AgentCatalogRow.tsx`、`src/renderer/src/components/agent/AgentLaunchInstallPrompt.tsx`、`src/renderer/src/components/onboarding/AgentStep.tsx` 与 `src/renderer/src/components/agent-cli-install/AgentInAppCliInstallControl.tsx`。

**状态稳定与全语种文案。** 新增的渲染层状态用模块级不可变快照配合 `useSyncExternalStore`，每次订阅拿到的都是稳定引用，不会在渲染过程中新建对象或数组。新增文案已同步到全部 11 个 locale 文件与 `en-runtime-required.json`，并新增了专门的本地化一致性测试保护。

## 3. 没做完什么

**全量 localization-catalog 校验仍被基线中的旧问题阻塞。** 运行 `node config/scripts/localization/catalog-validation/verify-localization-catalog.mjs` 时，校验在检查新增文案之前就因为仓库里已有的 4 个复用 fallback 的 key 失败：`appRail.updates.availableHint`、`sidebar.cardSlot.needsYou`、`bots.chats.unread`、`t3Usage.openOverview`。这些 key 位于本次未改动的组件里，需要基线维护者拆分 key 或统一默认文案。本次新增的文案已经通过 `en-runtime-required.json` 生成校验，以及新增的 11 语种键名与占位符一致性测试。

**没有在真实打包后的 Electron 窗口里点击验收。** 任务要求不打包、不修改 `/Applications/Tavro.app`，因此本次只做了单元测试与组件 fixture 的离屏渲染校验。真实窗口里的焦点、滚动与实际网络下载表现，需要后续获准打包安装后再点击复核。

**引导页的 GitHub CLI（gh）安装按钮没有纳入本次直下目录。** 该按钮仍指向 `https://cli.github.com` 文档页；本次的代理直下目录面向 Agent CLI，`gh` 属于 Git 集成 CLI，未在本次改动范围内。如果后续也要应用内直下 `gh`，可以复用本次的下载执行器扩展安装配方。

## 4. 证据

### 测试

本次新增 6 个测试文件共 22 项测试，覆盖代理 URL 校验与凭据脱敏、代理环境变量构造、本地 HTTP 代理转发、脚本/npm/原生二进制安装流程、失败重试、无代理直连回退、组件状态与失败重试、不调用外部打开接口，以及 11 语种文案一致性。连同相关的 13 个既有代理与 Agent CLI 更新测试文件，共 19 个文件 99 项测试全部通过，耗时约 15 秒。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/network/proxy-cli-install.test.ts \
  src/main/agent-cli-install \
  src/main/agent-cli-update \
  src/main/network/http-client.test.ts \
  src/main/network/configured-proxy-child-env.test.ts \
  src/renderer/src/components/settings/agents/network/ProxyCliInstallSection.test.tsx \
  src/renderer/src/components/settings/agents/network/proxy-cli-install-localization.test.ts \
  src/renderer/src/components/settings/agents/network/agent-network-proxy-presentation.test.ts \
  --maxWorkers=2
```

Node 与 Web TypeScript 检查均无错误，退出码为 0；改动过的源码、测试、fixture、截图校验脚本以及 12 个文案 JSON 文件均通过 `oxfmt --check`；改动过的源码均通过 `oxlint --deny-warnings`。

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check <本次改动文件>
npx oxlint --deny-warnings <本次改动源码>
```

### 截图

以下截图来自组件 fixture 的无头 Chromium 离屏渲染，证明网络代理区域与新建的应用内 CLI 下载区域在浅色和深色主题下的布局、状态文案、进度条、失败原因与按钮状态。它们不证明完整 Electron 窗口行为、真实网络请求或真实 CLI 安装结果；无头校验同时确认页面没有渲染错误、没有泄露 `secret` 字样，并输出了 `docs/reports/assets/2026-12-17-proxy-in-app-cli-download/verification.json`。

已配置代理时的下载中、已安装与失败状态，浅色与深色：

![已配置代理时的 CLI 下载状态，浅色](assets/2026-12-17-proxy-in-app-cli-download/cli-install-progress.light.png)
![已配置代理时的 CLI 下载状态，深色](assets/2026-12-17-proxy-in-app-cli-download/cli-install-progress.dark.png)

未配置手动代理时仍可直连或走系统网络，浅色与深色：

![未配置代理时的 CLI 下载入口，浅色](assets/2026-12-17-proxy-in-app-cli-download/cli-install-direct.light.png)
![未配置代理时的 CLI 下载入口，深色](assets/2026-12-17-proxy-in-app-cli-download/cli-install-direct.dark.png)

复现截图与断言：

```sh
node config/scripts/component-fixtures/verify-proxy-in-app-cli-download.mjs
```

### 代码盘点与安全核对

代理配置与下载链路复用了现有的 `normalizeProxyUrl`、`buildConfiguredProxyEnv`、`nodeProxyFetch`、`fetchNodeHttpClientProxied`、`downloadVerifiedArchive`、`extractRuntimeArchive`、`findOwnAgentCli` 与 `readCachedAgentCliVersion`。安装器与界面不调用 `shell.openExternal` 或 `window.api.shell.openUrl`，组件测试也断言了安装/重试操作不会调用外部打开接口。代理凭据在新增的日志、错误文本与界面提示中都经过脱敏；卸载与更新流没有被改动。

## 5. 需要你决定的问题

本次没有需要你决定的问题。

## 6. 怎么自己复核

先进入工作树并确保依赖可用：

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-proxy-in-app-cli-download
```

然后运行新增测试与关联测试：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/network/proxy-cli-install.test.ts \
  src/main/agent-cli-install \
  src/main/agent-cli-update \
  src/main/network/http-client.test.ts \
  src/main/network/configured-proxy-child-env.test.ts \
  src/renderer/src/components/settings/agents/network/ProxyCliInstallSection.test.tsx \
  src/renderer/src/components/settings/agents/network/proxy-cli-install-localization.test.ts \
  src/renderer/src/components/settings/agents/network/agent-network-proxy-presentation.test.ts \
  --maxWorkers=2
```

再运行类型检查、截图校验与文案 runtime 目录校验：

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
node config/scripts/component-fixtures/verify-proxy-in-app-cli-download.mjs
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
```

## 7. 参考

- 需求与约定：`docs/requirements.md`、`docs/development-guidelines.md`、`docs/architecture.md`
- 呈现规范：`docs/reporting.md`
- 源码来源：`docs/source-provenance.md`（本次没有引入外部源码片段，复用均为仓库内现有实现）
- 截图与断言原始结果：`docs/reports/assets/2026-12-17-proxy-in-app-cli-download/verification.json`

---

本次改动已本地提交到分支 `cDragonFly69/feat-proxy-in-app-cli-download`，未 push、未打包，也没有修改 `/Applications/Tavro.app`。
