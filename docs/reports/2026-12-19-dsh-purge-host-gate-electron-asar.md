# DSH Purge 误报宿主修复与 macOS arm64 重打包安装

## 一句话结论

已修复并重新打包安装。DeepSeek Harness 官方桌面版以 app.asar 封包运行时，DSH Purge 不再误报「宿主不是 DeepSeek Harness」；新签名版已覆盖 `/Applications/Tavro.app`，正在运行的旧进程需要手动退出并重开才会生效。

## 做完了什么

问题出在主进程判断宿主是否还在时的文件检查方式。Electron 会给 `fs` 加 asar 补丁，导致对 `Resources/app.asar` 这个文件本身执行 `access` 时返回 ENOENT；旧代码只靠这次检查确认封包存在，于是把真正的 DeepSeek Harness 判成「不是 Harness」。现在改为先看解包目录 `Resources/app`，不存在时读取 `Resources/` 的目录项确认 `app.asar` 仍在，并同时用于宿主探测、封包状态判断和破甲前校验。改动在 `src/main/dsh-purge/dsh-purge-gate.ts`。

失败信息也不再被当成正常状态渲染。以前「宿主不是 DeepSeek Harness。」会被解析成一行自相矛盾的「宿主：DeepSeek Harness。」；现在只有成功输出才解析字段，失败直接显示原始错误。改动在 `src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`。

修复已提交到集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 的本地提交 `160bde4f0`，并在该干净工作树完成三目标模板构建、签名 arm64 打包与原子覆盖安装。新版本为 `1.4.217-local.1797674166707.160bde4f098f`，包含已安装版本的 SSH 修复与本次 DSH Purge 修复。

## 没做完什么

没有强制退出正在运行的旧版本 Tavro 主进程（PID 1183）和它派生的旧 daemon，因此旧界面仍显示旧逻辑。需要你按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会实际生效。

没有执行 `git push`。本次提交与报告只保留在本地分支。

## 证据

单元测试 3 个文件 30 项全部通过，其中新增的 `src/main/dsh-purge/dsh-purge-gate-electron-asar.test.ts` 模拟 Electron 下 `access('*.asar')` 报 ENOENT，回退修复即会失败；oxlint、oxfmt 与 Node、Web 类型检查通过，见 [checks.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/checks.txt)。

真实 Electron 主进程探针确认 `access(app.asar)` 失败而 `readdir(Resources)` 能看到 `app.asar`，旧判定拒绝宿主、新判定接受，见 [electron-asar-probe.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/electron-asar-probe.txt)。

打包结果：三目标模板与签名 arm64 应用构建成功，`codesign --verify --deep --strict` 退出码 0，`app.asar` 内新判定标记出现 2 次且不再直接 access `app.asar`。构建与校验见 [build-mac.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/build-mac.txt)、[package-verification.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/package-verification.txt)。

安装结果：暂存包验签与版本核对后两次重命名原子替换 `/Applications/Tavro.app`，构建目录与安装目录的 `app.asar` SHA-256 均为 `1e0889ef45e5ed9ad7494f2648aca3ff84b221599e9219905b375ea54422d823`。安装记录见 [install.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/install.txt) 与 [installed-verification.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/installed-verification.txt)。

安装后的新包用临时 profile 隔离启动，10 秒存活并优雅退出，见 [installed-launch-isolated.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/installed-launch-isolated.txt)。这组证据证明包能启动且包含修复代码，没有在打包后的图形窗口里人工点击 DSH Purge 按钮。

## 用户怎么自己复核

先按 `Cmd + Q` 退出当前 Tavro 再重新打开。之后在 DeepSeek Harness 会话输入框打开 DSH Purge 并点「刷新状态」，应显示 `desktop` 宿主，而不是「宿主不是 DeepSeek Harness」。也可以在仓库根目录核对版本与签名：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
```

## 参考

源码位置：`src/main/dsh-purge/dsh-purge-gate.ts`、`src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`。相关记录见 `docs/reports/2026-12-05-dsh-purge-desktop-host.md`。
