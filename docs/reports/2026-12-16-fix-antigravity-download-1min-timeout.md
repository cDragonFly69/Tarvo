# 修复 Antigravity CLI 下载「1 分钟超时」报告

日期：2026-12-16
范围：`src/main/agent-cli-update/`、`src/main/network/`、`src/main/host/electron-http-client.ts`
结论：已定位并修复 Node 更新通道代理发现缺失、SOCKS5 被静默绕过、重试丢弃已下载数据与超时文案误报，并按独立审查完成 3 项 P1 与 6 项 P2 加固；桌面 Electron 路径显式固定到会话网络栈。定向测试在 Bun 与 Node 运行时均通过，类型检查、格式与 lint 全部通过。

## 1. 一句话结论

根因不在 Electron 会话代理本身，而在更新下载在无 shell 环境变量的 GUI/Node 通道里只读取 `process.env`：macOS 系统代理、登录 shell 代理与 `socks5://` 代理都未被真正应用；同时重试会从零重新下载并把第二次尝试剩余约 1 分钟的总预算超时格式化成“timed out after 1 minute”。修复后 Node 通道按显式设置/环境变量、系统代理、登录 shell 的顺序发现代理并支持 SOCKS5 与跨域名重定向，Antigravity 下载支持 `Range` 断点续传与准确的总耗时超时报告，桌面路径显式保留在 Electron 会话代理上。

## 2. 根因核查

**只读探测确认本机环境。** `scutil --proxy` 显示系统 HTTP/HTTPS/SOCKS 代理均为 `127.0.0.1:7890`；终端 shell 配置另将 `HTTP_PROXY`/`HTTPS_PROXY` 固定到同一地址；运行中的 `/Applications/Tavro.app` 默认会话把请求固定到本地捕获代理并沿系统代理上行。用独立 Electron 探针验证了经带 407 认证的本地代理转发到 7890 时，Antigravity manifest 与 102 MB 归档的 `net.request` 均可收到响应并持续流式传输，说明 Electron 原生网络栈与 302 跟随本身没有故障。

**Node 侧代理发现存在真实缺口。** 修改前的 `nodeFetchProxied` 仅调用 `resolveNodeProxyEnvironment(process.env)`，不读取 macOS 系统代理也不读取登录 shell 环境，从 Finder 启动、没有 shell 代理变量的进程会直接访问 Google 下载源。实测 Node 24/26 内置的 `http.Agent({ proxyEnv })` 对 `socks5://` 地址不会报错而是静默退回直连，因此配置或环境变量给出 SOCKS5 代理时下载同样会失效。

**重试与超时归因导致“1 分钟”误导。** `downloadAntigravityArchive` 每次尝试都以 `w` 截断归档并在失败后删除文件；当第一次尝试在慢速网络中消耗了大部分 8 分钟预算后（例如中途流断开），第二次尝试只剩约 1 分钟剩余额度，`formatAgentCliUpdateDuration(attemptTimeoutMs)` 就把总超时显示成 `timed out after 1 minute`，既丢失已下载字节，也隐藏了真实失败阶段与总等待时间。

**重定向链与桌面通道核查。** `nodeProxyFetch` 原先已为每次重定向使用同一代理环境，但对 SOCKS5 无效；新增了跨域名 302 经 HTTP 代理与经 Antigravity 下载端到端的回归测试。`electronHttpClient` 此前没有显式 `fetchProxied`，更新下载靠 `MainHttpClient` 缺省回退到 `fetch`；现在显式实现为走默认会话的 `fetchWithSessionProxyLogin` / `net.fetch`，避免被未来重构带回 Node 直连路径。

## 3. 做完了什么

**补齐 Node 更新通道代理发现。** `src/main/network/http-client.ts` 新增异步 `resolveNodeProxyEnvironmentForUrl` 与 `fetchNodeHttpClientProxied`：应用设置与显式环境变量优先，其次 macOS 系统代理，最后回退到缓存、单飞且带 3 秒探测超时的登录 shell 环境；仅对自动发现的代理补充 `localhost,127.0.0.1,::1` 回环绕过规则，回环测试与本地服务保持直连。

**支持 SOCKS5 与重定向链。** 新增 `src/main/network/node-socks5-proxy.ts` 实现 SOCKS5 CONNECT 握手、用户名/密码认证、IPv4/IPv6/域名地址编码与中止处理；把请求发送、TLS 封装与 `NO_PROXY` 匹配拆到 `node-proxy-request.ts`、`node-proxy-bypass-rules.ts`，HTTP/HTTPS 代理保留每请求独立 Agent，SOCKS5 目标在 HTTPS 时完成 TLS 握手，重定向每一跳重新解析代理，且 SOCKS5 遵守 `NO_PROXY` 的域名、通配符、端口、IP、CIDR 与 `<local>` 规则；不触碰 Node 全局 dispatcher。

**桌面通道显式走 Electron 原生网络栈。** `src/main/host/electron-http-client.ts` 的 `electronHttpClient` 新增显式 `fetchProxied`，与 `fetch` 一样经过默认会话与代理登录包装，由 Chromium 解析系统代理、PAC、SOCKS 与配置代理。

**Antigravity 下载支持断点续传并准确报告超时。** 下载请求带 `Accept-Encoding: identity`，重试携带 `Range: bytes=<已提交字节>-` 并延续 SHA-512 哈希状态；校验 `Content-Range` 起点与总长度，服务器忽略 Range 返回 200 时从零重置文件与哈希；每块成功写入后才提交检查点，重试前按检查点截断并以显式文件位置写入，重试失败不再删除归档。重试场景的总超时文案按整段下载已耗时格式化。原有 30 秒连接超时、60 秒停顿超时、1 秒有界取消、迟到响应取消、流中断重试、凭据脱敏与总预算约束全部保留。

**登记问题与回归测试。** `docs/bug-checklist.md` 追加 `BUG-050`，记录现象、四项根因、修复方案、测试与重构注意事项。

## 3.1 独立审查加固（3 P1 + 6 P2）

**重定向与请求头安全。** `nodeProxyFetch` 新增 `stripRedirectHeaders`：跨源重定向剥离 `Authorization`、`Proxy-Authorization`、`Cookie`、`Host`，同源重定向也清理旧 `Host` 后由 Node 按新 URL 生成；`init.redirect === 'error'` 收到 3xx 时取消响应体并抛出 TypeError，不再跟随或原样返回，`manual` 仍返回 3xx 响应。

**下载可恢复边界。** `agent-cli-antigravity-download-state.ts` 集中管理检查点、`Content-Range` 解析与响应校验器。带 Range 请求收到 416 时清空半截文件、重置检查点与续传偏移，并在同一尝试预算内重新发起无 Range 请求；206 响应强制要求有效的 `Content-Range`、起始偏移与 `total`，累计字节未达到 `total` 或超过 `total` 都会判为失败并交由重试续传或报错，避免子分片和提前 EOF 被当作完整归档解压。首段响应携带强 `ETag` 或 `Last-Modified` 时，后续 Range 请求附带 `If-Range`；远端文件变化返回 200 时自动重置文件、哈希与进度并全量重下。续传进度上报改为按已提交偏移计算百分比，更新层不再在重试前把字节与百分比重置为 0/8，只有 200 全量重下或 416 归零重启时才重置。

**SOCKS5 与系统代理边界。** macOS 系统代理解析在仅开启 `SOCKSEnable=1` 且无 HTTP/HTTPS 代理时返回 `ALL_PROXY=socks5://host:port`，捕获路由将其视为 unsupported 以保持 Electron 原生系统代理不被误判直连；登录 shell 发现保留 `socks5h://` 远程 DNS 方案，并合并进程级 `NO_PROXY` 与 shell 侧绕过规则。SOCKS5 代理凭据解码遇到非法 `%` 转义安全回退原文，不抛 `URIError`；`node-socks5-address.ts` 修正 IPv4-mapped IPv6（如 `::ffff:127.0.0.1`）的 16 字节编码；`connectTlsOverSocket` 监听底层 socket 与 TLSSocket 的 `close` 事件，握手完成前断开立即 reject。

## 4. 没做完什么

**没有执行真实 Google 网络升级或打包验收。** 按任务约束未 push、未打包、未修改 `/Applications/Tavro.app`，也没有替换本机 `agy`；测试通过真实本地 HTTP 代理、真实本地 SOCKS5 服务器、真实 TLS 套接字与 `tar.gz` 夹具覆盖代理、重定向、断点续传与中断路径，真实外网升级仍建议在正式版本安装后验证一次。

**Web 类型检查命令需要保留仓库现有的 `--composite false`。** `config/tsconfig.web.json` 开启了 `composite`，直接执行 `npx tsc -p config/tsconfig.web.json --noEmit` 会因仓库既有配置报 TS6307（与本改动无关，其他 `src/main/pi` 等文件未列入 include）。仓库 `typecheck:tsc:web` 脚本本身使用 `--composite false`；本轮按该等价口径验证退出码 0。

## 5. 证据

### 测试

定向 16 个测试文件 98 项在标准测试入口（Bun 运行时）与 Node 运行时均全部通过，耗时分别约 26.2 秒与 26.9 秒。新增与强化的覆盖包括：HTTP 代理跨域名 302 每一跳都经过代理、跨源重定向剥离敏感头与同源清理 Host、`redirect: 'error'` 拒绝重定向、带认证 SOCKS5 与 `socks5h://` 隧道、SOCKS5 下 `NO_PROXY` 直连、SOCKS5 握手可取消、IPv4-mapped IPv6 编码与非法百分号凭据容错、TLS socket 提前关闭及时 reject、无环境变量时发现 macOS 系统代理与纯 SOCKS 系统代理、系统代理缺失时回退登录 shell 并保留 `socks5h://` 与合并进程 `NO_PROXY`、发现代理不劫持回环请求、显式环境变量优先于系统代理、`fetchProxied` 主客户端优先、捕获路由不把纯 SOCKS 系统代理误判直连、Antigravity 经真实本地代理跨域名 302 下载安装、真实连接中途断开后带 `Range` 续传校验完整 SHA-512、带 `If-Range` 的 ETag/Last-Modified 续传与 200 全量重下、416 清空半截文件从头重下、206 子分片未达 total 判不完整并续传、续传进度单调不回退、重试总超时报告整段耗时而非“1 minute”。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=1 src/main/network/node-proxy-fetch.test.ts src/main/network/http-client.test.ts src/main/agent-cli-update src/main/network/macos-system-proxy-environment.test.ts src/main/host/electron-proxy-login-fetch.test.ts src/main/network/managed/capture-route.test.ts src/shared/network/network-proxy.test.ts
node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts --maxWorkers=1 src/main/network/node-proxy-fetch.test.ts src/main/network/http-client.test.ts src/main/agent-cli-update src/main/network/macos-system-proxy-environment.test.ts src/main/host/electron-proxy-login-fetch.test.ts src/main/network/managed/capture-route.test.ts src/shared/network/network-proxy.test.ts
```

原始输出见 [Bun 运行时定向测试](assets/2026-12-16-fix-antigravity-download-1min-timeout/targeted-tests-bun.txt) 与 [Node 运行时定向测试](assets/2026-12-16-fix-antigravity-download-1min-timeout/targeted-tests-node.txt)。

### 类型检查、格式与 lint

Node 类型检查 `npx tsc -p config/tsconfig.node.json --noEmit`、Web 类型检查 `npx tsc -p config/tsconfig.web.json --noEmit --composite false`、22 个改动与新增文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0。输出分别是 [Node 类型检查](assets/2026-12-16-fix-antigravity-download-1min-timeout/typecheck-node.txt)、[Web 类型检查](assets/2026-12-16-fix-antigravity-download-1min-timeout/typecheck-web.txt) 与 [格式与 lint](assets/2026-12-16-fix-antigravity-download-1min-timeout/format-lint.txt)。

### 本地只读探针

只读执行 `scutil --proxy` 确认系统代理为 `127.0.0.1:7890`；只读检查运行中的 `/Applications/Tavro.app` 环境与监听端口确认其存在本地捕获代理与会话代理；独立 Electron 探针确认经 407 认证代理的 `net.request` 可正常访问 Antigravity manifest、302 跟随与归档流；Node 探针确认 `http.Agent({ proxyEnv })` 对 `socks5://` 会静默直连。探针未修改系统配置、用户数据或应用包。

## 6. 怎么自己复核

在仓库根确认工作区干净后查看提交，并运行定向测试与检查。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-antigravity-download-1min-timeout
git status --short
git show --stat HEAD
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/network/node-proxy-fetch.test.ts src/main/network/http-client.test.ts src/main/agent-cli-update src/main/network/macos-system-proxy-environment.test.ts src/main/host/electron-proxy-login-fetch.test.ts
```

`node-proxy-fetch.test.ts` 启动本地代理与 SOCKS5 服务验证跨域名重定向、认证隧道与 `NO_PROXY`；`http-client.test.ts` 注入系统代理/登录 shell 读取器验证代理发现与优先级；`agent-cli-antigravity-http.test.ts` 启动真实本地 HTTP 服务器验证代理 302 下载与中途断流后的 Range 续传；`agent-cli-antigravity-update.test.ts` 验证续传哈希、重试总耗时文案以及原有停顿、取消、脱敏与预算测试。

## 7. 参考

- 问题登记：`docs/bug-checklist.md` 的「BUG-050」
- 相关旧问题：`docs/bug-checklist.md` 的「BUG-048」「BUG-045」「BUG-038」
- 源码：`src/main/network/http-client.ts`、`node-proxy-fetch.ts`、`node-proxy-request.ts`、`node-proxy-bypass-rules.ts`、`node-socks5-proxy.ts`、`node-socks5-address.ts`、`macos-system-proxy-environment.ts`、`managed/capture-route.ts`、`src/shared/network/network-proxy.ts`、`src/main/host/electron-http-client.ts`、`src/main/agent-cli-update/agent-cli-antigravity-download.ts`、`agent-cli-antigravity-download-state.ts`、`agent-cli-antigravity-download-cancel.ts`、`agent-cli-antigravity-download-errors.ts`、`agent-cli-antigravity-update.ts`
- 回归测试：`src/main/network/node-proxy-fetch.test.ts`、`src/main/network/http-client.test.ts`、`src/main/agent-cli-update/agent-cli-antigravity-update.test.ts`、`src/main/agent-cli-update/agent-cli-antigravity-resume.test.ts`、`src/main/agent-cli-update/agent-cli-antigravity-http.test.ts`、`src/main/agent-cli-update/agent-cli-antigravity-deadline.test.ts`、`src/main/host/electron-proxy-login-fetch.test.ts`、`src/main/network/macos-system-proxy-environment.test.ts`、`src/main/network/managed/capture-route.test.ts`、`src/shared/network/network-proxy.test.ts`
