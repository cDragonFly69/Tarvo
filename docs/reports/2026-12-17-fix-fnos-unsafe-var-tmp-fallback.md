# BUG-052　fnOS 连接 SSH 主机时报「Unsafe /var/tmp」

## 结论

已修复 Linux SSH 在 `$HOME` 不可用时只会检查 `/var/tmp` 的问题。现在会按持久化优先的顺序探测 `/var/tmp`、`/tmp` 与最后兜底的系统标准运行时目录 `/run/user/<uid>`（不依赖单次 SSH 会话的 `XDG_RUNTIME_DIR` 环境变量，确保各链路一致），全部候选都不安全时仍然 fail-closed 并输出脱敏原因。尚未在 fnOS 实机重连验证，未打包、未推送、未修改 `/Applications/Tavro.app`。

## 做完了什么

根因在 [Linux 目录选择](../../src/main/managed-server/host-state/tavrod-linux-home.ts)。原脚本只校验一个固定路径 `/var/tmp`，要求它必须是 `root` 所有的 `drwxrwxrwt` 真实目录；在 fnOS 或 Debian NAS 上，`/var/tmp` 可能是符号链接、指向其他挂载卷，或者权限/属主不符合这组严格条件，脚本就直接输出 `Tavro: Unsafe /var/tmp` 并以退出码 1 结束。它没有尝试用户私有的标准运行时目录 `/run/user/<uid>`（`XDG_RUNTIME_DIR`），也没有回退 `/tmp`，所以已经进入 BUG-051 回退分支的连接仍会被这一行挡住。

新的候选链按以下顺序选择基础目录，前一个不安全时继续检查下一个：

1. `/var/tmp`：真实目录、非符号链接、属主 `0`、粘滞位 `1777`。它跨 SSH 会话持久存在，继续作为首选基础目录。
2. `/tmp`：要求与 `/var/tmp` 相同。
3. `/run/user/<uid>`（systemd/fnOS 的标准 `XDG_RUNTIME_DIR` 路径）：真实目录、非符号链接、属主为当前 `id -u`、权限 `0700`。这里直接按当前 `id -u` 探测固定路径，不读取单次 SSH 会话的环境变量，避免部署、启动与 stdio 隧道因某条链路有 `XDG_RUNTIME_DIR` 而另一条没有就选中不同目录；该目录受 systemd-logind 会话生命周期影响，未开启 linger 时可能随退出被销毁，因此只在前两个持久化目录都不可用时才使用，避免影响 detached tavrod。

目录属性探测优先调用 `stat -c '%f %a %u'`，兼容 GNU coreutils 与 BusyBox 的十六进制 raw mode、八进制权限和数字属主，并兼容前导零与大小写差异。`stat` 不可用或输出格式无法识别时回退 `ls -ldn`，仅剥离末尾单个 `.`（SELinux）；带 `+` 的扩展 POSIX ACL 权限串会保留并被严格拒绝。解析 `stat`/`ls` 输出前先临时 `set -f` 关闭路径名展开，再把字段拆分回校验条件，避免元数据中的通配符被当前目录文件展开。

选中候选目录后仍在其中用 `umask 077` 创建 `tavro-<uid>`，并再次确认它是非符号链接、属主为当前 `uid`、权限为 `0700`。候选根下如果已存在被替换的符号链接或错误属主目录，直接 fail-closed，不会悄悄改用别的目录。所有候选都不安全时，错误信息附带 `/var/tmp`、`/tmp`、`XDG_RUNTIME_DIR` 各项的 `type`、`mode`、`owner` 检查结果，但不输出环境中的真实路径。

`tavrodFallbackHome` 已更新为仅识别 `/var/tmp/tavro-<uid>`、`/tmp/tavro-<uid>` 与 `/run/user/<uid>/tavro-<uid>`（运行时目录要求两处 uid 一致）及其 `.tavro`、`.tavro-<8位十六进制>` 状态后缀，同时拒绝 `/home/tavro-<uid>` 等普通路径、uid 不匹配和路径穿越。`tavrodMachineHomeProbeCommand` 增加可选的测试命令参数，生产默认值保持不变；`tavrod-remote-context.ts` 与 `tavrod-remote-launch.ts` 的调用规则不变。

文档方面，[BUG-052](../bug-checklist.md#bug-052fnos-连接-ssh-主机报错tavro-unsafe-vartmp) 已追加到 `docs/bug-checklist.md` 并关联 BUG-051。

## 证据

新增隔离 shell 夹具 [tavrod-linux-home-shell.fixture.ts](../../src/main/managed-server/testing/tavrod-linux-home-shell.fixture.ts)，使用真实 `/bin/sh` 执行生成脚本，并以可控的 GNU/BusyBox `stat` 与带 SELinux 后缀和 ACL 标记的 `ls -ldn` 输出驱动测试。新增回归用例位于 [tavrod-linux-home.test.ts](../../src/main/managed-server/host-state/tavrod-linux-home.test.ts)，覆盖持久化 `/var/tmp` 优先于 `/tmp` 与运行时目录、`/var/tmp` 为符号链接/非 `1777`/缺失时回退 `/tmp`、`/tmp` 优先于运行时目录、持久化候选都不可用时才使用标准 `/run/user/<uid>` 且不随 `XDG_RUNTIME_DIR` 导出与否变化、运行时目录权限或属主不符时 fail-closed、SELinux `.` 后缀、`ls -ldn` 的 ACL `+` 候选与私有目录拒绝、畸形 `stat` 元数据的防通配符展开、BusyBox `stat` 格式、全部候选不安全时退出码 1 与脱敏诊断，以及 `tavrodFallbackHome` 路径识别与拒绝规则。现有 [tavrod-machine-home.test.ts](../../src/main/managed-server/host-state/tavrod-machine-home.test.ts) 已改为使用隔离候选根，保留私有目录创建、机器声明、符号链接拒绝和只读 `$HOME` 已有状态拒绝的覆盖。

定向测试与检查结果如下。本工作树没有独立安装依赖，验证时使用了本地 `node_modules` 链接；工作树缺少预编译 Rust 桥，运行相关评测前临时链接了与本分支 `native/tavro-rust` 源码完全一致的兄弟工作树预编译产物，未改动产品代码或已安装应用。

```text
Test Files  2 passed (2)
Tests      16 passed (16)

Test Files  6 passed (6)
Tests      36 passed (36)

tc:node exit=0
tc:web exit=0
All matched files use the correct format.
oxlint exit=0
```

相关 6 个测试文件为 `tavrod-linux-home.test.ts`、`tavrod-machine-home.test.ts`、`tavrod-stdio-bridge.test.ts`、`ssh-host-server-setup-failure.test.ts`、`ssh-host-server-setup-remedy.test.ts` 与 `tavrod-artifact-materializer.test.ts`。5 个改动文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`。Node 与 Web 类型检查均退出 0。

## 未完成及限制

fnOS 上的 `/var/tmp` 实际属性来自代码路径推断和任务现象，本次没有该主机的只读访问，无法直接确认它是符号链接、非 `1777` 还是属主不同。需要在包含本次修复的版本上连接 `chlos@192.168.0.103` 重连，确认连接成功或获得新的脱敏候选诊断。

新回退链仍受主机临时清理策略影响；如果主机同时破坏 `/var/tmp` 与 `/tmp`，才会尝试标准 `/run/user/<uid>` 运行时目录，该目录在未开启 linger 时可能在会话退出后消失，因此不作为 detached tavrod 的首选。所有候选都不安全时连接会按设计失败，并在错误中列出各候选的模式、属主与类型。非标准路径的自定义 `XDG_RUNTIME_DIR` 不再参与选择，以免不同 SSH 会话因此产生路径错位。修复登录目录后仍优先使用正常 `$HOME`，不会自动迁移备用目录里的旧数据。`TAVRO_DISABLE_HOME_FALLBACK=1` 仍可关闭回退。

本次未执行打包、未推送分支、未写入目标主机，也未修改 `/Applications/Tavro.app`。

## 如何复核

在仓库根目录执行以下命令运行定向测试与格式、lint 检查。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 120 npx vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/managed-server/host-state/tavrod-linux-home.test.ts \
  src/main/managed-server/host-state/tavrod-machine-home.test.ts

npx oxfmt --check \
  src/main/managed-server/host-state/tavrod-linux-home.ts \
  src/main/managed-server/host-state/tavrod-linux-home.test.ts \
  src/main/managed-server/host-state/tavrod-machine-home.ts \
  src/main/managed-server/host-state/tavrod-machine-home.test.ts \
  src/main/managed-server/testing/tavrod-linux-home-shell.fixture.ts

npx oxlint --deny-warnings \
  src/main/managed-server/host-state/tavrod-linux-home.ts \
  src/main/managed-server/host-state/tavrod-linux-home.test.ts \
  src/main/managed-server/host-state/tavrod-machine-home.ts \
  src/main/managed-server/host-state/tavrod-machine-home.test.ts \
  src/main/managed-server/testing/tavrod-linux-home-shell.fixture.ts
```

类型检查使用 `node config/scripts/workspace-package-build/build-workspace-packages.mjs`（或已有构建产物）后执行 `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json` 与 `--project=config/tsconfig.tc.web.json`。

## 参考

本次修复对应 [R97 桌面基线](../milestones/OT-desktop.md)、[BUG-051](../bug-checklist.md#bug-051linux-ssh-登录目录缺失时-tavro-无法启动服务器) 与 [BUG-052](../bug-checklist.md#bug-052fnos-连接-ssh-主机报错tavro-unsafe-vartmp)。关键实现见 [Linux 目录选择](../../src/main/managed-server/host-state/tavrod-linux-home.ts)，回归用例见 [Linux 回退目录测试](../../src/main/managed-server/host-state/tavrod-linux-home.test.ts)。
