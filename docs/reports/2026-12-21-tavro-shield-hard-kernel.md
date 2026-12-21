# R97 Tavro Shield 内核与对抗验证

## 一句话结论

macOS 新建受保护会话能拒绝敏感文件访问与直连。启动耗时超过目标，仓库全局门禁仍有失败，暂不具备发布条件。

## 做完了什么

**进程隔离。** 主进程调用 `NetworkService.withShieldSession(request, run)`，传入策略、提供商和账号目录。回调需覆盖整个会话寿命，结束时关闭监听器。默认未调用时保持原启动方式。

内核用 AsyncLocalStorage 隔离并发启动，生成策略时解析真实路径，按提供商筛选环境。Claude、Codex、ACP 和 JSONL 通过受管进程出口包装真实命令，另覆盖 Antigravity 登录、本地 PTY 与 daemon PTY。daemon 会校验序列化策略。

**代理与出口。** 未绑定账号可用旧默认节点，失效绑定直接拒绝。每个会话有独立回环端口与随机凭据。开启网络锁后只开放该 TCP 端口和显式授权的 Unix socket。上游使用 HTTP CONNECT 或 SOCKS5，探活预算为 80 ms。

开启漂移检测会经上游请求 ipapi.co，超时 1.5 秒，同节点结果缓存 60 秒，并返回 DNS 与 IPv6 诊断。国家或 ASN 改变会阻止启动，调用方确认后可用 `trustShieldExit` 生成新的账号绑定。

## 2026-12-21 独立审查加固

针对 `54f9a4bce` 的两项 P1 和四项 P2，本轮收紧了启动前校验和子进程访问范围。

**P1-1 本地通信。** 默认拒绝全部 Unix socket。合法临时 IPC 需要在 `allowedUnixSocketPaths` 逐个声明。只解析父目录，避免末端符号链接把授权转给其他服务。系统运行目录始终拒绝，实测显式列入的 mDNSResponder 也返回 EPERM。

**P1-2 出口诊断。** 开启 `driftGuardEnabled` 后，DNS 或 IPv6 诊断非正常时分别返回 `SHIELD_DNS_LEAK`、`SHIELD_IPV6_LEAK`。超时、HTTP 错误或无效 JSON 统一返回 `SHIELD_EXIT_PROBE_FAILED`。三类错误均在启动前阻断，错误信息不含代理凭据。

**P2-1 与 P2-2 文件。** 用 `realpathSync.native` 规范化目录，敏感项同时拒绝原路径和真实目标。缺失项从最近存在的父目录还原路径。macOS 隐私控制拒绝解析 Safari 等黑名单项时保留路径拒绝规则，白名单的权限错误继续抛出。补齐 netrc、npmrc、Docker、PyPI、Git、GitHub CLI，保留 Kubernetes。

**P2-3 与 P2-4 路由。** 强保护下通道未就绪、关闭或缺失上游会拒绝连接。出口缓存按提供商和账号隔离，比较节点及完整上游 URL 的摘要。切换节点或端口、设置 `forceRefresh` 都会重探。刷新失败清除对应记录，旧请求无法覆盖新结果。

## 没做完什么

本阶段交付主进程调用接口。业务会话尚未自动传入策略与所选账号，UI、信任确认落盘和真实四路客户端联调留待下一阶段。现有进程不会被重新沙箱化。非 macOS 硬锁及 container 档显式拒绝启动，避免无保护运行。

实测启动未达到 5 ms。交替执行 31 轮 `/usr/bin/true`，Node spawnSync 计时中位数为裸进程 1.26 ms、空 Seatbelt 7.82 ms、双锁 8.15 ms。没有创建 VM，未验证额外内存为零。允许 Unix socket 的策略不保证阻止经其他本地服务转发。

初版仓库增量门禁通过 27/31。已有 Rust 桥接同步调用触发 daemon 和主线程检查，更新日志翻译缺键及遗留键触发两项本地化检查。相关文件与基线一致，本次未扩大修改范围。

## 证据

初版[门禁摘要](assets/2026-12-21-tavro-shield-hard-kernel/verification.txt) 记录了 52 个文件共 304 项测试及工作台冒烟 4/4。本轮[内核对抗测试](../../src/main/security/shield/__tests__/shield.test.ts) 使用真实 macOS 子进程，[出口和路由测试](../../src/main/security/shield/__tests__/shield-exit.test.ts) 用本地 TCP 监听器及可控的探针响应，无需请求公网。

- 受管进程后代越界写入和工作区内模拟 SSH 目录读写得到 EPERM，授权文件读写成功。
- 清空 HTTP 和 HTTPS 代理后，外部 TCP、UDP 和非白名单本地 TCP 被拒，指定端口连接成功。
- 关闭端口在 100 ms 内抛出结构化错误，缺配置也阻断。
- 模拟 US/AS1234 切换到 SG/AS5678 触发漂移。两个账号并发通过真实本地 SOCKS5 握手得到不同回包，无凭据连接得到 407。未探测真实公网出口。

本轮[加固验证摘要](assets/2026-12-21-tavro-shield-hard-kernel/hardening.txt)记录了 Shield 14/14、Node 关联回归 312/312（含 Shield）、工作台冒烟 4/4。tc:node、tc:web 和分支全部 25 个源码文件的严格 lint、格式检查均退出 0。

额外的 `check:changed --base=HEAD` 通过 23/28。已有的 daemon 同步调用、主线程同步启动和本地化提取仍失败。本轮按审查要求使用同步 realpath，新增触发 main-sync-fs 和 main-blocking-helper 两项检查。生成配置时可能阻塞主线程，未修改门禁基线。

## 如何复核

使用 macOS 和已安装的工作区依赖。宿主 pnpm 启动器报 ENOEXEC，本次通过 pnpm 12.18.0 的 bin/pnpm.mjs 执行脚本。Rust 运行时复用相同源码树产物并经构建脚本确认。账号测试需先临时编译 trust worker，结束后清理。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/native-build/build-rust-runtime.mjs
worker=src/main/codex/trust/project-trust/codex-project-trust-worker-entry
test ! -e "$worker.js" || exit 1
node_modules/.bin/esbuild "$worker.ts" --platform=node --format=cjs --bundle --outfile="$worker.js"
trap 'unlink "$worker.js"' EXIT
timeout 60 node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 src/main/network/ src/shared/network/ src/main/claude-accounts/ src/main/codex-accounts/ src/main/antigravity/ src/shared/agent-accounts/ src/main/provider-process/ src/main/security/shield
timeout 60 node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/app-shell/workbench-render-smoke.test.tsx
```

## 参考

本次沿用 [OT 桌面基线](../milestones/OT-desktop.md)，策略入口见 [Shield 启动模块](../../src/main/security/shield/shield-launch.ts)，监听器生命周期见 [NetworkService](../../src/main/network/managed/network-service.ts)。
