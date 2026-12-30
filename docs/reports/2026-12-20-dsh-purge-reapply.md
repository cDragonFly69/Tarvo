# DSH Purge 已解包宿主重复应用清洗修复与重装

## 一句话结论

已修复并重新打包安装。DeepSeek Harness 已经解开且 `app.asar` 已挪走后，再点「应用清洗」不会再误把 Tavro 自己的 `app.asar` 当宿主去解包；新签名版已覆盖 `/Applications/Tavro.app`，运行中的旧进程需要退出重开。

## 做完了什么

插件在找不到 Harness 的 `app.asar` 时会退回读取 `process.resourcesPath/app.asar`。在 Tavro 主进程里 `process.resourcesPath` 属于 Tavro 自己，于是插件把 `/Applications/Tavro.app/Contents/Resources/app.asar` 当成 DeepSeek Harness 去解包，解出来没有 `@deepseek-ai` 就抛出「已解开 … 但里面没有 @deepseek-ai」。真实 DeepSeek Harness 在 12 月 19 日已成功解开，当前正是这种已解包状态。

`src/main/dsh-purge/dsh-purge-host-apply.ts` 现在在调用插件前检查：当 `Resources/app/dsh/node_modules/@deepseek-ai` 存在且 `Resources/` 中没有 `app.asar` 时，直接复用这个已解开的宿主根，不再走插件的封包探测和 `resourcesPath` 回退。封包状态（存在 `app.asar`）仍交给插件解包，逻辑保持不变。

修复提交为集成分支基线 `c168d74db` 上的本地提交 `7e60804be`（分支 `cDragonFly69/fix-dsh-purge-reapply`），新版本为 `1.4.217-local.1797753162455.7e60804bed2c`，已原子覆盖安装到 `/Applications/Tavro.app`。

## 没做完什么

没有强制退出正在运行的旧 Tavro 主进程（PID 38612），需要手动 `Cmd + Q` 退出再打开才会使用新版本。

真实 `/Applications/DeepSeek Harness.app` 在本次验证中没有再被修改；应用清洗流程是在它的临时完整副本上验证的，覆盖了「封包 -> 首次应用 -> 已解包 -> 第二次应用」两次点击。

没有执行 `git push`。

## 证据

复现场景验证：把 DeepSeek Harness 副本恢复成封包状态，并模拟 Electron 主进程把 `process.resourcesPath` 指向 `/Applications/Tavro.app/Contents/Resources`。第一次应用清洗 `FIRST_APPLY_OK=true`（applied=52，asarMoved=true），第二次 `SECOND_APPLY_OK=true`（already=59，asarMoved=true），运行后副本保留 `Resources/app` 且 `app.asar` 已变为 `app.asar.bak`。输出见 [fixture-reapply-check.txt](assets/2026-12-20-dsh-purge-reapply/fixture-reapply-check.txt)。

打包与安装校验：签名 arm64 应用构建成功，`codesign --verify --deep --strict` 退出码 0，构建目录与安装目录的 `app.asar` SHA-256 均为 `d48d07579adc9989377c37c94681854e9ac72cf0ecdd346cc73780a8518e673b`，包内主进程的 `includes(app.asar)` 判定出现 3 处。记录见 [build-mac.txt](assets/2026-12-20-dsh-purge-reapply/build-mac.txt)、[package-verification.txt](assets/2026-12-20-dsh-purge-reapply/package-verification.txt)、[install.txt](assets/2026-12-20-dsh-purge-reapply/install.txt)、[installed-verification.txt](assets/2026-12-20-dsh-purge-reapply/installed-verification.txt)。

安装后的新包用临时 profile 隔离启动，10 秒存活并优雅退出，见 [installed-launch-isolated.txt](assets/2026-12-20-dsh-purge-reapply/installed-launch-isolated.txt)。这组证据证明包能启动且包含修复代码，没有在打包后的图形窗口里人工点击 DSH Purge 按钮。

## 用户怎么自己复核

按 `Cmd + Q` 退出当前 Tavro 后重新打开，在 DeepSeek Harness 会话的 DSH Purge 面板点「应用清洗」，应显示补丁写入成功和 `asarMoved: true`，不再是「已解开 … Tavro.app … 但里面没有 @deepseek-ai」。也可以核对：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
```

## 参考

源码位置：`src/main/dsh-purge/dsh-purge-host-apply.ts`。前两次修复报告见 `docs/reports/2026-12-19-dsh-purge-host-gate-electron-asar.md`。
