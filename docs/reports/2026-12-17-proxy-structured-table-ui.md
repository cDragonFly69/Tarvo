# 网络代理配置结构化表格 UI 交付报告

日期：2026-12-17
范围：在 `cDragonFly69/rust-all-fixes-and-perf-integration` 基线上，将网络代理配置 UI 与底层数据结构升级为 SwitchyOmega 风格的结构化代理表单，并与应用内 CLI 直下链路衔接
结论：已完成并通过相关单元测试、类型检查、格式与 lint；无头 Chromium 明暗截图校验通过；本地提交在独立分支，未 push、未打包、未修改 `/Applications/Tavro.app`。

## 1. 一句话结论

现在网络代理设置已经是图 2 那种结构化代理服务器表格，可以分别填写默认代理和按协议覆盖、勾选 SOCKS 远程 DNS、维护不代理地址列表，认证凭据默认掩码。旧版单条代理 URL 会自动解析回填到新表单，不会丢配置。保存后会同步影响 Electron 网络会话、子进程环境和下方应用内 CLI 下载安装卡片。真实打包后的 Electron 窗口没有点击验收，因为任务要求不打包、不修改已安装应用。

## 2. 做完了什么

**结构化代理服务器表格。** 网络代理区域现在按「代理服务器表格、折叠高级设置、不代理的地址列表、应用内直下 CLI」排列。默认行提供网址协议 `(默认)`、代理协议下拉（HTTP、HTTPS、SOCKS4、SOCKS5）、代理服务器、代理端口，以及认证锁按钮；点击认证锁可以展开用户名和密码输入，密码输入默认是掩码类型，配置后锁图标显示填充状态。折叠区域支持 `http://`、`https://`、`ftp://` 三行覆盖，留空继承默认代理，并提供「通过 SOCKS 代理远程解析 DNS」开关，开启后 SOCKS5 会合成 `socks5h://` 地址。主要组件在 `src/renderer/src/components/settings/agents/network/ProxyServerTable.tsx` 与 `src/renderer/src/components/settings/agents/network/AgentNetworkProxySection.tsx`。

**不代理的地址列表。** 该区域改为多行等宽文本框，标题和说明按要求显示，新配置及旧版未保存绕过列表时默认预填 `127.0.0.1`、`::1`、`localhost` 三行。保存时会规范化为分号分隔列表，生成下游环境变量时转成逗号分隔的 `NO_PROXY` / `no_proxy`，同时作为 Electron 的 `proxyBypassRules` 传入。编辑组件在 `src/renderer/src/components/settings/agents/network/AgentNetworkBypassRulesEditor.tsx`。

**结构化数据与旧配置兼容。** 新增 `httpProxyConfig` 持久化字段，用来保存默认服务器、按协议覆盖和远程 DNS 设置，并把凭据放进现有的受保护密钥槽加密存储。没有结构化配置时，会调用旧版代理 URL 解析器拆出协议、主机、端口和编解码后的用户名密码；旧版单独编辑 URL 的入口写入新 URL 时也会清掉过期的结构化配置。共享逻辑拆在 `src/shared/network/structured-proxy-types.ts`、`src/shared/network/structured-proxy-config.ts`、`src/shared/network/structured-proxy-storage.ts`、`src/shared/network/structured-proxy-migration.ts`、`src/shared/network/structured-proxy-routing.ts`，并由 `src/shared/network/network-proxy.ts` 统一导出。

**Electron 会话与应用内 CLI 直下链路。** 结构化配置会同时合成默认代理 URL（含 SOCKS5h 远程 DNS 与编码后的凭据）和协议级代理规则，主进程在 `src/main/network/configured-settings-proxy.ts` 解析后应用到默认会话、浏览器分区会话和更新会话；传递给 Electron `session.setProxy` 的代理规则统一把 `socks5h://` 归一化为 Chromium 能识别的 `socks5://`，而子进程环境变量仍按勾选状态保留 `socks5h://`，浏览器网络隧道也兼容接受 `socks5h:` 代理地址。子进程环境变量会按 HTTP/HTTPS 覆盖生成对应的 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`。下方「下载 CLI 工具」卡片保留在页面内，下载、安装和失败重试继续通过配置的代理执行，不跳转浏览器；CLI 下载校验会同时检查默认服务器和实际生效的 HTTP、HTTPS 协议覆盖规则，发现 `socks4://` 覆盖或非法结构化配置时在开始下载前直接拦截。代理测试请求会先去掉凭据再发往主进程，探测结果走统一的结构化代理快照；日志和 CLI 错误文本中的凭据会被脱敏，即使密码包含非法 `%` 序列也会继续替换原始用户名和密码。相关改动在 `src/shared/network/proxy-cli-install.ts`、`src/shared/network/proxy-cli-install-url.ts`、`src/main/agent-cli-install/proxy-cli-install-network.ts`、`src/main/agent-cli-install/proxy-cli-install-service.ts`、`src/main/network/managed/proxy-probe-service.ts` 和 `src/renderer/src/components/settings/agents/network/ProxyCliInstallSection.tsx`。

**校验与文案。** 主机名校验会拒绝空白、换行、控制字符、shell 元字符以及带协议的地址，端口限定为 1 到 65535，代理协议只允许白名单内的四种，凭据会拒绝控制字符并在构造 URL 时做安全百分号编码；主进程设置写入前会再次校验并重新合成 URL，错误信息不包含原始凭据。新增文案已同步到全部 11 个语种 locale 和 `src/renderer/src/i18n/en-runtime-required.json`，并有 11 语种键名与占位符一致性测试保护。

## 3. 没做完什么

**没有在真实打包后的 Electron 窗口里点击验收。** 任务要求不打包、不修改 `/Applications/Tavro.app`，所以本次只做了 Vitest 组件测试与无头 Chromium 的组件 fixture 离屏渲染。要在真实窗口验证焦点、滚动和实际网络请求，需要你允许打包或安装后，在设置里逐项点击复核。

**SOCKS4 仍不能用于应用内 CLI 下载。** 结构化表单支持 SOCKS4，保存后 Electron 会话和终端/Agent 子进程环境可以使用它；但应用内 CLI 下载网络层目前只实现 HTTP、HTTPS、SOCKS5 和 SOCKS5h，现有校验和测试明确拒绝 SOCKS4，CLI 卡片会显示无效代理提示。是否补上 SOCKS4 客户端见第 5 节。

**按协议覆盖行没有单独的认证锁。** 认证凭据目前只作用于默认行，覆盖行只提供协议、服务器和端口；这是按需求只给默认行认证锁实现的。如果覆盖行也需要独立用户名密码，需要扩展结构化配置、Electron 凭据挑战和脱敏逻辑。

## 4. 证据

### 测试

新增了结构化代理共享逻辑测试、主进程设置校验测试、会话代理测试、组件测试和本地化一致性测试，并复跑了相关既有代理、CLI 安装、持久化与设置 IPC 测试。下面是最终一轮的数据。

结构化与相关代理测试共 17 个文件 78 项通过，耗时约 6.9 秒：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/network \
  src/main/ipc/settings/network-settings-sanitization.test.ts \
  src/main/network/proxy-session-application.test.ts \
  src/main/network/configured-proxy-child-env.test.ts \
  src/main/network/http-client.test.ts \
  src/main/network/managed/proxy-probe-service.test.ts \
  src/main/browser/network/tunnels/browser-network-tunnel-proxy-selection.test.ts \
  src/main/agent-cli-install \
  src/renderer/src/components/settings/agents/network/ProxyCliInstallSection.test.tsx \
  src/renderer/src/components/settings/agents/network/proxy-cli-install-localization.test.ts \
  src/renderer/src/components/settings/agents/network/proxy-structured-ui-localization.test.ts \
  src/renderer/src/components/settings/agents/network/AgentNetworkProxySection.test.tsx \
  src/renderer/src/components/settings/agents/network/agent-network-proxy-presentation.test.ts \
  --maxWorkers=2
```

持久化、受保护密钥、设置 IPC、CC Switch 与网络管理相关回归测试共 35 个文件 146 项通过，耗时约 7.0 秒：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/credentials/protected-secret-persistence.test.ts \
  src/main/ipc/settings \
  src/main/persistence \
  src/cli/profiles/profile-state-recovery-admission.test.ts \
  src/main/cc-switch/cc-switch-bridge-network.test.ts \
  src/main/network/managed \
  src/main/network/proxy-session-application.test.ts \
  src/main/browser/network/tunnels/browser-network-tunnel-proxy-selection.test.ts \
  --maxWorkers=2
```

Node 与 Web 类型检查、全部改动文件的格式检查、改动源码与测试的 lint 均无报错，runtime 英文目录校验通过：

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
npx oxfmt --check <本次改动文件>
npx oxlint --deny-warnings <本次改动源码与测试>
```

### 截图

以下截图来自组件 fixture 的无头 Chromium 离屏渲染，覆盖浅色和深色主题下的默认态、展开高级设置态和展开认证锁态。校验同时确认表头没有裁切、表格没有横向溢出、认证密码输入为 `password` 类型、页面文本不包含 fixture 凭据，并输出 `docs/reports/assets/2026-12-17-proxy-structured-table-ui/verification.json`。这些截图证明组件布局和交互状态，不证明完整 Electron 窗口行为或真实网络连接。

默认态，浅色与深色：

![默认态，浅色](assets/2026-12-17-proxy-structured-table-ui/structured-default.light.png)
![默认态，深色](assets/2026-12-17-proxy-structured-table-ui/structured-default.dark.png)

展开高级设置态，浅色与深色：

![展开高级设置态，浅色](assets/2026-12-17-proxy-structured-table-ui/structured-advanced.light.png)
![展开高级设置态，深色](assets/2026-12-17-proxy-structured-table-ui/structured-advanced.dark.png)

展开认证锁态，浅色与深色：

![展开认证锁态，浅色](assets/2026-12-17-proxy-structured-table-ui/structured-auth.light.png)
![展开认证锁态，深色](assets/2026-12-17-proxy-structured-table-ui/structured-auth.dark.png)

复现截图与断言：

```sh
node config/scripts/component-fixtures/verify-proxy-structured-table-ui.mjs
```

## 5. 需要你决定的问题

**应用内 CLI 下载是否需要支持 SOCKS4？** 目前 SOCKS4 可以配置并用于 Electron 会话与子进程环境，但应用内 CLI 下载沿用现有实现会拒绝它。选项一是保持现状，CLI 卡片会明确提示 SOCKS4 代理不可用于下载；选项二是补一个 SOCKS4 客户端并放开 `src/shared/network/proxy-cli-install.ts` 的协议白名单与对应测试，这样可以覆盖 SOCKS4 下载但会扩大下载网络层改动面。倾向选项一，符合现有下载层能力和既有测试约定；如果确实有 SOCKS4 内网下载需求，再单独补下载层支持。

## 6. 怎么自己复核

先进入工作树：

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-proxy-structured-table-ui
```

运行结构化代理相关测试与回归测试：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/shared/network \
  src/main/ipc/settings/network-settings-sanitization.test.ts \
  src/main/network/proxy-session-application.test.ts \
  src/main/network/configured-proxy-child-env.test.ts \
  src/main/network/http-client.test.ts \
  src/main/network/managed/proxy-probe-service.test.ts \
  src/main/browser/network/tunnels/browser-network-tunnel-proxy-selection.test.ts \
  src/main/agent-cli-install \
  src/renderer/src/components/settings/agents/network/ProxyCliInstallSection.test.tsx \
  src/renderer/src/components/settings/agents/network/proxy-cli-install-localization.test.ts \
  src/renderer/src/components/settings/agents/network/proxy-structured-ui-localization.test.ts \
  src/renderer/src/components/settings/agents/network/AgentNetworkProxySection.test.tsx \
  src/renderer/src/components/settings/agents/network/agent-network-proxy-presentation.test.ts \
  --maxWorkers=2
```

再运行类型检查、文案校验与截图校验：

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/component-fixtures/verify-proxy-structured-table-ui.mjs
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 设计规范：`docs/STYLEGUIDE.md`
- 需求来源：`docs/requirements.md`
- 源码来源：本次没有引入外部源码片段，全部复用仓库内已有代理与 UI 实现；记录见 `docs/source-provenance.md`

---

本次改动已本地提交到分支 `cDragonFly69/feat-proxy-structured-table-ui`，未 push、未打包，也没有修改 `/Applications/Tavro.app`。
