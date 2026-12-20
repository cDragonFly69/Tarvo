# DSH Purge 误报宿主修复与应用清洗修复，macOS arm64 重打包安装

## 一句话结论

已修复并重新打包安装。DSH Purge 的「刷新状态」不再误报「宿主不是 DeepSeek Harness」，「应用清洗」也能在封包宿主上完成解包、写补丁并挪走 app.asar；新签名版已覆盖 `/Applications/Tavro.app`，正在运行的旧进程需要手动退出并重开才会生效。

## 做完了什么

第一处修复在 `src/main/dsh-purge/dsh-purge-gate.ts`。Electron 给 `fs` 加了 asar 补丁，对 `Resources/app.asar` 这个文件本身执行 `access` 会返回 ENOENT；旧判定只靠这次检查确认封包存在，于是把真正的 DeepSeek Harness 判成「不是 Harness」。现在先看解包目录 `Resources/app`，不存在时读取 `Resources/` 目录项确认 `app.asar` 仍在，并用于宿主探测、封包状态判断和破甲前校验。

第二处修复在 `src/main/dsh-purge/dsh-purge-host-apply.ts`。应用清洗时插件根据 `DSH_SURFACE` 判断宿主面，在 Tavro 主进程里 `execPath` 和 `resourcesPath` 都是 Tavro 自己的，不显式设置桌面面时插件把宿主当 web，解包入口直接返回空宿主根，所以报「解包后仍拿不到宿主根」。现在调用插件期间同时设置 `DSH_SURFACE=desktop` 与 `DSH_DESKTOP_INSTALL`，调用结束还原；解包后写入解包标记，补丁写完后调用插件的 `scheduleSealedDesktopRestart` 把 `app.asar` 挪成 `app.asar.bak`，让 Electron 与 CLI 从已打补丁的 `resources/app` 启动。再次点应用清洗会复用已解开的目录，回滚还原也已在同一宿主上验证。

失败信息不再被当成正常状态渲染。以前「宿主不是 DeepSeek Harness。」会被解析成自相矛盾的「宿主：DeepSeek Harness。」；现在只有成功输出才解析字段，失败直接显示原始错误。改动在 `src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`。

修复已提交到集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 的本地提交 `160bde4f0` 与 `c32503cef`，并在该干净工作树完成三目标模板构建、签名 arm64 打包与原子覆盖安装。新版本为 `1.4.217-local.1797674650609.c32503cef53e`。

## 没做完什么

没有强制退出正在运行的旧版本 Tavro 主进程（PID 84721）和它派生的旧 daemon。需要你按 `Cmd + Q` 退出并重新打开 Tavro，再点「应用清洗」使修复生效。

没有在真实 `/Applications/DeepSeek Harness.app` 上执行解包和打补丁；应用清洗流程是在同版本的完整临时副本上验证的，真实宿主留给你在界面里点击应用清洗时再由插件处理。

没有执行 `git push`。本次提交与报告只保留在本地分支。

## 证据

单元测试 3 个文件 30 项全部通过，其中 `src/main/dsh-purge/dsh-purge-gate-electron-asar.test.ts` 模拟 Electron 下 `access('*.asar')` 报 ENOENT，回退修复即会失败；oxlint、oxfmt 与 Node 类型检查通过，见 [checks.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/checks.txt)。真实 Electron 主进程探针结果见 [electron-asar-probe.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/electron-asar-probe.txt)。

应用清洗在 `/Applications/DeepSeek Harness.app` 的临时副本上完整执行：第一次应用清洗 `FIRST_APPLY_OK=true`（applied=52，markersWritten=true，launcherExecutable=true，asarMoved=true），第二次 `SECOND_APPLY_OK=true`（already=59），回滚 `REVERT_OK=true`（reverted=36，failed=0）；运行后副本的 `app.asar` 已挪成 `app.asar.bak` 且 `Resources/app` 存在。完整输出见 [fixture-apply-check.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/fixture-apply-check.txt)。

打包与安装校验：签名 arm64 应用构建成功，`codesign --verify --deep --strict` 退出码 0，构建目录与安装目录的 `app.asar` SHA-256 均为 `7d40c24f368ba12c53c2bffebc199eb4a77b75efd67a81caf6a9528c48a760bd`，包内主进程包含新的 gate 与 apply 标记。记录见 [build-mac.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/build-mac.txt)、[package-verification.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/package-verification.txt)、[install.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/install.txt)、[installed-verification.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/installed-verification.txt)。

安装后的新包用临时 profile 隔离启动，10 秒存活并优雅退出，见 [installed-launch-isolated.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/installed-launch-isolated.txt)。这组证据证明包能启动且包含修复代码，没有在打包后的图形窗口里人工点击 DSH Purge 按钮。

## 用户怎么自己复核

先按 `Cmd + Q` 退出当前 Tavro 再重新打开。之后在 DeepSeek Harness 会话输入框打开 DSH Purge，点「刷新状态」应显示 `desktop` 宿主；再点「应用清洗」应显示补丁写入成功和 `asarMoved: true`。也可以在仓库根目录核对版本与签名：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
```

## 参考

源码位置：`src/main/dsh-purge/dsh-purge-gate.ts`、`src/main/dsh-purge/dsh-purge-host-apply.ts`、`src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`。相关记录见 `docs/reports/2026-12-05-dsh-purge-desktop-host.md`。
