# OT 代理与远程服务器连接验证报告

本轮对应 R97 桌面网络与更新能力，验证日期为 2026 年 12 月 15 日。

## 1. 一句话结论

内网 SSH 密码登录和加密配对均已实测。限制直连后，Tavro 能经代理访问 GitHub、升级隔离目录中的 CLI，并读取应用更新资源。真实应用的整包下载和安装尚未验证。

## 2. 做完了什么

**代理设置** 两个入口都接受主机加端口，拒绝零端口和空端口，无效输入不会清空原设置。保存失败保留草稿，旧探测结果不会覆盖新输入。本机候选明确标注未应用，端口测试只报告 TCP 可达性。代理地址记忆会清理包含认证信息的旧值。

**下载与更新** Git 使用显式地址和绕过列表，GitHub CLI 沿用已有 Go 工具的环境优先级。严格模式令这些进程和 CLI 更新器统一通过受管端口。验证范围包括 Electron 更新专用会话、HTTP 转发、CONNECT 隧道及 WebSocket 升级。

**慢速下载** 受限网络复测时，npm 已接收 23096637 字节，仍因三分钟无输出而被停止。严格模式现在单独跟踪每次升级收到的数据。连续三分钟无输出且无下载进展才会中止，十分钟总上限保持不变。

**添加主机** 侧栏和设置页共用 SSH 保存逻辑，不再截断错误端口。Rust 和共享层统一了配对地址、回环识别和协议版本判断。连接验证失败会留在表单，保存成功后列表刷新失败会单独提示。

## 3. 没做完什么

**远端部署** 指定内网服务器的登录主目录 `/home/fnos` 缺失且当前用户无法创建。系统 SSH 和 Tavro 的 `runSsh2Handshake` 都通过已知主机校验和密码认证，远端返回了预期账号。未改动远端。要验证组件部署和远端工作区，需要服务器管理员提供可写的主目录。

**应用安装** GitHub 发布源的 `latest-mac.yml` 返回 404。Windows 整包和大分段下载超时，完整下载校验改用本地样本。真实安装需要对应平台的发布包、稳定下载链路及独立安装环境。本次没有打包，也没有修改系统安装版。

**仓库门禁** 增量检查发现已有的阻塞调用、同步文件访问、焦点、布局、翻译及导入边界等问题。未改动无关业务或放宽基线。详细结果见下文。

## 4. 证据

测试仅使用临时目录、公开下载资源和获准的局域网主机。凭据未写入报告或脚本，没有调用付费模型。

| 场景                                                                                                                         | 实测结果                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [本地回环](assets/2026-12-15-proxy-and-server-connection-hardening/network-loopback-result.json)                             | 四路隔离，切换上游关闭旧隧道，上游失败返回 502，DNS 查询和直连重试均为零                                                                     |
| [受限网络脚本](assets/2026-12-15-proxy-and-server-connection-hardening/restricted-network.cjs)                               | Git 直连失败，经代理读取公开仓库 HEAD。临时 npm 前缀中 Codex CLI 从 0.156.0 升至 0.177.4                                                     |
| Electron 真实发布源                                                                                                          | 直连 DNS 被拒。代理取得 Windows 1.4.217 清单和 435315 字节差分索引，安装包总计 431319518 字节，首 64 KiB 返回 HTTP 206，范围和 MZ 文件头正确 |
| Electron 本地发布源                                                                                                          | 真实更新执行器通过代理跟随重定向，完整下载 1 MiB 样本，逐字节比对成功，错误 SHA-512 被拒绝并返回 `ERR_CHECKSUM_MISMATCH`                     |
| [配对集成测试](../../src/main/ipc/runtime-environments/pairing/runtime-environment-pairing-verification.integration.test.ts) | 加密 WebSocket 实测回环确认、协议拒绝、首次持久化、中断后保留旧记录、重配及模拟运行时重启后的去重                                            |
| 自动化回归                                                                                                                   | Rust 62 项通过。Vitest 合跑触及 60 秒上限，按模块拆为三组，28 个文件共 103 项通过，另有 3 项仅适用于 Windows                                 |
| 重连与隔离                                                                                                                   | 实际 Rust 二进制验证 SSH 退避、稳定后重置、休眠恢复与错误分类。两个并发下载的活动互相隔离，成功和失败端口都能回收                            |
| 静态检查                                                                                                                     | 修改的 Rust 文件通过 rustfmt。增量检查中格式、lint、四个类型项目及相关测试通过，42 项中 16 项仓库级检查失败                                  |

以下截图来自组件离屏渲染，仅证明样式和提示可见性。代理页有[浅色](assets/2026-12-15-proxy-and-server-connection-hardening/settings__agents__ProxyServerReview--proxy.light.png)与[深色](assets/2026-12-15-proxy-and-server-connection-hardening/settings__agents__ProxyServerReview--proxy.dark.png)两种状态，添加服务器失败提示有[浅色](assets/2026-12-15-proxy-and-server-connection-hardening/settings__agents__ProxyServerReview--server.light.png)与[深色](assets/2026-12-15-proxy-and-server-connection-hardening/settings__agents__ProxyServerReview--server.dark.png)两种状态。

## 5. 怎么自己复核

在仓库根目录使用 Node 24、pnpm 12.18.0 和 Rust 工具链，安装锁定依赖并构建工作区依赖及调试版运行时。以下命令按组运行，单组测试限时 60 秒。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
export TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/debug/tavro-rust"
timeout 60 cargo test --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-remote
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 src/main/network/managed src/main/network/configured-proxy-child-env.test.ts src/main/network/macos-system-proxy-environment.test.ts src/shared/network/network-proxy.test.ts src/shared/remote-runtime/pairing src/main/ipc/runtime-environments/pairing src/main/runtime/rpc/methods/ssh/ssh-target-management.test.ts src/main/ssh/targets src/renderer/src/components/ssh-host-form src/renderer/src/components/settings/agents/network src/renderer/src/components/settings/runtime-environments/pairing src/renderer/src/web/pairing/web-pairing.test.ts src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts src/main/runtime/rpc/server/pairing
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 src/main/agent-cli-update
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 src/main/ssh/config/rust-remote-domain9-3.test.ts src/main/ssh/config/rust-remote-domain9-4.test.ts
```

在 macOS 上先运行离线更新测试。后两条命令需要可用的系统 HTTP 回环代理，且上游可以访问 GitHub 发布资源和 npm。Node 沙盒限制子进程只能连回环地址，Electron 使用严格模式的解析规则。命令只在临时前缀安装 CLI，发布渠道随时间可能变化。

```sh
script=docs/reports/assets/2026-12-15-proxy-and-server-connection-hardening/restricted-network.cjs
resolver='MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE [::1], EXCLUDE localhost, EXCLUDE *.localhost'
timeout 60 pnpm exec electron --host-resolver-rules="$resolver" "$script" --local-updater
timeout 900 /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))' "$(command -v node)" "$script"
timeout 900 pnpm exec electron --host-resolver-rules="$resolver" "$script"
```

## 7. 参考

需求与交付边界见 [R97](../requirements.md#r97-network-observation-brand-20261130)、[OT 完成记录](../milestones/OT-desktop.md#proxy-and-server-connection-20261215) 和 [BUG-025 至 BUG-029](../bug-checklist.md#八网络代理与远程主机)。回环验证复用[原有脚本](assets/2026-11-27-orca-migration/verification/network-loopback-smoke.ts)，本轮在当前工作区转为 ESM 运行。
