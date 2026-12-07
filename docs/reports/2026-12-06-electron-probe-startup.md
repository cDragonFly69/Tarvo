# OT 临时头像验证脚本启动报错修复

日期：2026-12-06。范围：R97 桌面验证工具与本次截图中的启动故障。

## 1. 一句话结论

临时头像验证脚本的依赖遗漏已修复，真实 Electron 启动和错误退出检查均已通过。原弹窗来自验证脚本加载失败，本次自检没有读取账号或请求 Google。

## 2. 做完了什么

**定位原因。** 截图中的临时脚本保留了 `require('@tavro/process-host')`，却被放在仓库外的临时目录，Node 无法从该目录找到工作区依赖。只做模块解析就复现了相同错误，没有执行原脚本。

**修复打包入口。** [启动脚本](assets/2026-12-06-google-account-avatar/run-live-profile.mjs)复用仓库现有 esbuild 方式，打包工作区源码，只保留 Electron 和 Node 内置模块为外部依赖。启动前检查构建清单；遗漏其他依赖会明确失败。进程复用 `@tavro/process-host` 的超时与退出处理，子进程结束后清理临时构建和独立 profile。

**保留错误并避免原生报错框。** [引导脚本](assets/2026-12-06-google-account-avatar/live-profile-bootstrap.cjs)在加载模块前设置后台策略，捕获模块加载或异步入口失败，将原始错误写到 stderr 并返回非零状态。没有把失败转成成功。

**提供无账号自检。** [验证源码](assets/2026-12-06-google-account-avatar/verify-live-profile.ts)新增显式依赖检查模式，在真实模块加载和 Electron 就绪后退出。它不进入凭据读取、Google 请求或头像下载分支。

## 3. 验证范围与限制

本轮验证运行于 macOS，范围是临时验证工具的打包与启动；没有执行真实账号头像请求，也没有重新打包安装版 Tavro。Windows、Linux 和远程主机未实机验证。

全仓增量门禁尚未通过：当前工作区共 4,024 个变化文件，49 项检查中 27 项失败，用时 83.899 秒。桌面类型检查通过；失败包括其他产品文件的格式、文案、导入边界，以及一项 Bots 测试的句末标点预期差异。本轮专项检查通过，没有扩改这些产品文件；本次启动修复不需要用户补充操作。

## 4. 证据

原截图与模块解析结果共同确认了来源。[诊断回执](assets/2026-12-06-electron-probe-startup/original-diagnosis.json)记录原临时脚本的 SHA-256，以及 `MODULE_NOT_FOUND` 和 `executedOldScript: false`。

![用户提供的原始依赖加载错误](assets/2026-12-06-electron-probe-startup/reported-error.png)

真实启动检查在 60 秒硬超时内完成，用时 0.653 秒，受检源码哈希保持一致。[完整检查输出](assets/2026-12-06-electron-probe-startup/startup-smoke.txt)与[两条运行结果](assets/2026-12-06-electron-probe-startup/startup-results.json)保留成功和失败路径。

- 完整打包的脚本退出码为 0；[自检回执](assets/2026-12-06-electron-probe-startup/dependency-check.json)确认窗口数为 0、凭据读取为 false、Google 请求为 false。
- 故意保留缺失依赖的脚本通过同一引导入口运行，退出码为 1，stderr 保留原始模块错误，没有等待用户处理弹窗或超时。
- [进程检查](assets/2026-12-06-electron-probe-startup/process-check.json)确认原报错脚本和本轮自检均无残留进程；临时目录清理结果记录在运行回执中。

四个受改脚本的[格式化](assets/2026-12-06-electron-probe-startup/format.txt)与[定向 lint](assets/2026-12-06-electron-probe-startup/lint.txt)通过。首次在受限沙箱内运行时 Electron 被 SIGABRT 中止，失败记录保留在[沙箱回执](assets/2026-12-06-electron-probe-startup/sandbox-startup-smoke.txt)，随后在本机授权环境中完成上述真实启动验证。

增量门禁使用 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2`，实际退出码为 1，没有超时，受检四文件哈希保持一致。[门禁输出](assets/2026-12-06-electron-probe-startup/changed-gate.txt)和[命令回执](assets/2026-12-06-electron-probe-startup/changed-gate.result.json)保留失败详情；未将全仓状态记为通过。

## 6. 怎么自己复核

前置条件是本机仓库依赖已安装，使用 Node 24、pnpm 12.18.0，并有可启动 Electron 的桌面会话。以下命令只执行依赖自检，不读取账号；两条命令分别验证单次启动与故障退出。

```sh
cd /Users/dragonfly/codeproject/Tavro
python3 docs/reports/assets/2026-12-06-electron-probe-startup/run-check.py \
  --name dependency-recheck --timeout 60 -- \
  node docs/reports/assets/2026-12-06-google-account-avatar/run-live-profile.mjs \
  docs/reports/assets/2026-12-06-electron-probe-startup/dependency-recheck.json \
  --check-dependencies

python3 docs/reports/assets/2026-12-06-electron-probe-startup/run-check.py \
  --name startup-recheck --timeout 60 -- \
  node docs/reports/assets/2026-12-06-electron-probe-startup/verify-startup.mjs
```

## 7. 参考

本次复用已有验证脚本的打包方式和证据记录器，没有引入第三方源码。

- [OT 完成记录](../milestones/OT-desktop.md#electron-probe-startup-20261206)、[R97 需求](../requirements.md)、[交付规范](../reporting.md)。
- 打包方式参考 [Code 信任验证](assets/2026-12-05-code-workspace-trust/verify-trust.mjs)；命令记录复用 [既有验证器](assets/2026-11-28-bots-workbuddy/verify-command.py)。

改动保留在当前 `tavro-main` 工作区，未提交或推送。
