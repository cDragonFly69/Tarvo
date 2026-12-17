# BUG-051　Linux SSH 登录目录缺失时的服务器启动

## 结论

已修复登录目录不可用时的部署路径和错误提示。目标主机拒绝了本次只读认证，尚未验证实际重连。

## 做完了什么

Linux SSH 在机器归属探测前检查 HOME 的写入和遍历权限。登录目录不可用时，选择跨 SSH 会话稳定的 `/var/tmp/tavro-<uid>`。父目录必须属于 root 且模式为 1777，子目录必须属于当前 UID、模式为 0700，并且不能是符号链接。只读目录下若已有 Tavro 状态或无法检查，直接报错，避免另开数据目录。

安装槽、Node 运行时、机器声明和状态目录沿用同一远端上下文。启动时显式传入选定的 HOME，继续使用原有数据根、套接字、就绪文件和日志路径。SSH 标准输入输出隧道在查找 Node 前应用同一规则。Windows、WSL 和 macOS 保持原策略。

主进程在本地诊断开启时写入 `main.trace.ndjson`，事件名为 `ssh.managed-server.home-fallback` 和 `ssh.managed-server.setup`。失败详情包含可获得的命令退出码和脱敏输出，沿用已有的远端日志尾部采集。无错误码但有具体原因时，提示查看设置中的 SSH 主机详情。已知临时故障仍提示重试。

## 未完成及限制

协调方提供的 fnOS 登录记录证明登录目录缺失。原点击的主进程标准错误指向空设备，主进程跟踪、守护进程和系统日志未找到该次失败的堆栈。因此不能确认实际失败发生在哪条命令，也不能排除该机还有其他故障。需要使用已授权会话在含修复的版本上重连核实。

备用目录可能受主机定期清理或禁止执行策略影响。修复登录目录后，新连接优先使用正常 HOME，不自动迁移备用目录数据。远端环境设置 `TAVRO_DISABLE_HOME_FALLBACK=1` 可关闭备用目录。没有打包、改动已安装应用或写入目标主机。

## 证据

下列前两项分别来自协调方提供的登录终端和本次独立只读认证。它们不代表原点击的 stderr。后两项来自本次真实模板校验和回归测试。

```text
Could not chdir to home directory /home/fnos: No such file or directory
<user>@<host>: Permission denied (publickey,password).
[verify-packaged-tavrod-template] OK — verified 3 Node targets
Test Files  5 passed (5)   Tests  21 passed (21)
```

安装版本为 `1.4.217-local.1797445241468.1060f246a659`。三个目标均通过 `tavrod-template.json` 校验和临时目录实际物化。启动器嵌入的服务器摘要与文件一致。Node 24.22.3 由 `.runtime-node` 固定摘要并在部署时单独准备。Linux 的 rg 来自应用资源目录，清单未要求 better-sqlite3。

Linux x64 和 arm64 的 pty 与 watcher 分别是对应架构的 ELF 共享库，具备读取权限。辅助程序和 rg 具备执行权限。macOS arm64 两个模块在 Node 24.24.0 实际加载成功。未在 Linux 执行原生模块，不能据此判定 fnOS 动态链接兼容性。

修复前真实 shell 探测返回缺失的 login 路径，提示分类得到 retry。修复后测试在隔离目录创建并重读同一机器声明，拒绝预置链接和只读已有状态。启动命令另用短生命周期 Node 探针验证 HOME、TAVRO_USER_DATA 和 tavrod.log 重定向。诊断用例的退出码 13 为测试输入。

使用真实本地日志写入器在临时目录读回以下测试结果。主机详情与日志一致，均未包含命令正文和测试凭据。

```text
ssh.managed-server.setup SSH command failed (exit 13): Permission denied [redacted:labeled-kv]
```

Node 24.24.0 下独立执行 Node、Web 类型检查均退出 0。16 个改动文件通过 oxfmt，14 个 TypeScript 文件通过 oxlint 严格检查。系统 pnpm 启动报 ENOEXEC，改用 Node 调用 pnpm 12.18.0 的入口，离线安装独立依赖后复核。

`check:changed --base=HEAD` 通过 26/42 项，包括单元测试、四个工程的类型检查、格式和 lint。16 项失败包括 12 项存量规则检查、导入边界和 3 项本地化检查。失败输出未命中本次文件。基线提交 `f4524b0c8` 已含移动端 Rust 桥第 42 行的同步调用、GitHub 登录组件的焦点读取和启动阶段的布局写入。本次未修改这些模块或基线。

## 如何复核

在仓库根目录使用 Node 24、已安装依赖及匹配的 tavro-rust。执行以下命令验证目录、诊断、隧道和模板。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 npx vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/managed-server/host-state/tavrod-machine-home.test.ts \
  src/main/ssh/host-server/ssh-host-server-setup-failure.test.ts \
  src/shared/remote-runtime/ssh/ssh-host-server-setup-remedy.test.ts \
  src/main/managed-server/lifecycle/tavrod-stdio-bridge.test.ts \
  src/main/tavrod/artifact-slots/tavrod-artifact-materializer.test.ts
```

## 参考

本次修复对应 [R97 桌面基线](../milestones/OT-desktop.md) 和 [BUG-051](../bug-checklist.md)。关键实现见 [Linux 目录选择](../../src/main/managed-server/host-state/tavrod-linux-home.ts) 和 [SSH 诊断](../../src/main/ssh/host-server/ssh-host-server-setup-outcome.ts)。
