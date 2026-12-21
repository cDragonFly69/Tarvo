# R97 Tavro Shield 内核与对抗验证

## 一句话结论

macOS 新建受保护会话能拒绝敏感文件访问与直连。启动耗时超过目标，仓库全局门禁仍有失败，暂不具备发布条件。

## 做完了什么

**进程隔离。** 主进程调用 `NetworkService.withShieldSession(request, run)`，传入策略、提供商和账号目录。回调需覆盖整个会话寿命，结束时关闭监听器。默认未调用时保持原启动方式。

内核用 AsyncLocalStorage 隔离并发启动，异步解析可写路径，按提供商筛选环境。Claude、Codex、ACP 和 JSONL 通过受管进程出口包装真实命令，另覆盖 Antigravity 登录、本地 PTY 与 daemon PTY。daemon 会校验序列化策略。

**代理与出口。** 未绑定账号可用旧默认节点，失效绑定直接拒绝。每个会话有独立回环端口与随机凭据。开启网络锁后只开放该 TCP 端口和 Unix socket。上游使用 HTTP CONNECT 或 SOCKS5，探活预算为 80 ms。

开启漂移检测会经上游请求 ipapi.co，超时 1.5 秒，同节点结果缓存 60 秒，并返回 DNS 与 IPv6 诊断。国家或 ASN 改变会阻止启动，调用方确认后可用 `trustShieldExit` 生成新的账号绑定。

## 没做完什么

本阶段交付主进程调用接口。业务会话尚未自动传入策略与所选账号，UI、信任确认落盘和真实四路客户端联调留待下一阶段。现有进程不会被重新沙箱化。非 macOS 硬锁及 container 档显式拒绝启动，避免无保护运行。

实测启动未达到 5 ms。交替执行 31 轮 `/usr/bin/true`，Node spawnSync 计时中位数为裸进程 1.26 ms、空 Seatbelt 7.82 ms、双锁 8.15 ms。没有创建 VM，未验证额外内存为零。允许 Unix socket 的策略不保证阻止经其他本地服务转发。

仓库增量门禁通过 27/31。已有 Rust 桥接同步调用触发 daemon 和主线程检查，更新日志翻译缺键及遗留键触发两项本地化检查。相关文件与基线一致，本次未扩大修改范围。

## 证据

[对抗测试](../../src/main/security/shield/shield.test.ts) 在 macOS 运行通过 6/6。[门禁摘要](assets/2026-12-21-tavro-shield-hard-kernel/verification.txt) 记录了 52 个文件共 304 项测试及工作台冒烟 4/4。节点、网页类型检查、24 个源码文件的严格 lint 与格式检查均通过，未改渲染 selector。

- 受管进程后代越界写入和工作区内模拟 SSH 目录读写得到 EPERM，授权文件读写成功。
- 清空 HTTP 和 HTTPS 代理后，外部 TCP、UDP 和非白名单本地 TCP 被拒，指定端口连接成功。
- 关闭端口在 100 ms 内抛出结构化错误，缺配置也阻断。
- 模拟 US/AS1234 切换到 SG/AS5678 触发漂移。两个账号并发通过真实本地 SOCKS5 握手得到不同回包，无凭据连接得到 407。未探测真实公网出口。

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
