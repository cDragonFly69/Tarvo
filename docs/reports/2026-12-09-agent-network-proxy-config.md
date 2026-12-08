# 设置「代理」页网络代理配置与连通性探测交付报告

日期：2026-12-09
分支：`tavro-main`（基线 `HEAD`：`4a2272d478`）

## 背景与目标

公司内网环境下需要手动指定 HTTP/SOCKS 代理地址才能正常使用编程代理与内置网络请求。此前 Tavro 仅在「设置 → 高级 → 网络」中提供折叠的文本框，缺乏当前生效路由展示、连通性检测、自动/手动快速切换与直连地址标签管理，在「设置 → 代理」页也没有直接入口。

参考 Muyu.app 的网络代理交互，本轮在「设置 → 代理」页新增了「网络代理」配置区块，并完全复用 Tavro 既有的单源代理配置（`GlobalSettings.httpProxyUrl`、`GlobalSettings.httpProxyBypassRules`）与加密持久化机制，不新增第二套代理权威。

## 设计与实现

整体实现分为共享解析层、主进程探测 IPC 与渲染端配置区块三部分。

- **共享输入解析与脱敏**（`src/shared/network/network-proxy.ts`）：新增 `parseManualProxyInput` 支持完整代理 URL（含可选 `user:pass@` 鉴权）与裸 `IP:端口` / `host:port` 输入（自动补全 `http://`）；新增 `parseProxyBypassList` / `formatProxyBypassList` 与 `ProxyProbeResult` 类型，所有展示路径统一经过 `redactProxyUrl` 脱敏。
- **主进程实时探测与自动识别**（`src/main/network/managed/proxy-probe-service.ts`、`network-settings-ipc.ts`、`settings-api.ts`、`settings-bridge.ts`）：新增受信任主窗口专用的 `settings:managed-network:probe-proxy` IPC，支持测试未保存的候选代理地址或探测当前生效路线；依次识别手动代理、系统代理（`scutil --proxy`）、环境变量代理及常见本机代理端口（`7890`、`7897`、`10808`、`6152`），返回 TCP 连通性与毫秒级延迟。
- **「设置 → 代理」页配置界面**（`AgentNetworkProxySection.tsx`、`AgentNetworkBypassRulesEditor.tsx`、`agent-network-proxy-presentation.ts`、`AgentsPane.tsx`、`agents-search.ts`）：
  - 顶部状态条展示当前生效路由（手动 / 系统 / 环境变量 / 本机代理 / 直连）与延迟，支持一键「重新检测」。
  - 提供「自动检测 / 手动代理」模式切换；切回自动检测时自动在本地记住上次填写的公司内网代理地址，切回手动模式即可一键恢复，无需重复输入。
  - 手动模式下支持「测试连接」与「使用此代理」分离操作，并支持一键填入自动检测到的本机/系统代理。
  - 提供 Muyu 风格的「直连地址（`NO_PROXY`）」标签增删列表，与「设置 → 高级 → 网络」双向同步。
  - 中英文文案已补齐至 `en.json` 与 `zh.json`，并纳入设置搜索索引。

## 验证结果

所有修改文件均通过格式化、Lint、类型检查、Ratchet 与单元测试。

- `oxfmt --write`：11 个变更文件格式通过。
- `oxlint`：11 个变更文件 0 警告、0 错误。
- `pnpm tc:node` 与 `pnpm tc:web`：均通过，0 类型错误。
- `pnpm test src/shared/network/network-proxy.test.ts --maxWorkers=2`：4/4 单元测试通过（覆盖完整 URL、裸 `host:port` 补全、非法协议拦截、凭据脱敏与 `NO_PROXY` 往返）。
- `host-list-render-ratchet` 与 `react-compiler-compat-ratchet`：针对新增 UI 文件校验通过。

说明：共享工作区内其他并行会话对 `NativeChatModelSourceList.tsx` / `statusBar.quotaPopover.*` 的未完成改动不在本次修改范围内，本轮未触碰这些文件。
