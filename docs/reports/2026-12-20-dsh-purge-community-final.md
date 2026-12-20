# DSH Purge Community 接入与已解包宿主重装修复

## 一句话结论

已修复并重新安装。当前 `/Applications/Tavro.app` 版本为 `1.4.217-local.1797758130535.7f8dd14da956`，包含社区版 dsh-purge-community 1.8.16 的识别与安装插槽支持，以及已解包宿主重复应用清洗的守卫；运行中的旧进程需退出重开。

## 做完了什么

上一版安装的 `08d3348556dc` 由另一条工作线重新打包，覆盖掉了 `068a244b9` 之后新增的两项 DSH Purge 代码：已解包宿主守卫和社区包识别。本次把对应提交 `299f67d7b`、`7f8dd14da` cherry-pick 到当前安装基线分支 `cDragonFly69/feat-environment-check-muyu-1to1-parity`，在干净工作树重新打包并原子覆盖 `/Applications/Tavro.app`。

已解包守卫在 `src/main/dsh-purge/dsh-purge-host-apply.ts`：当 `Resources/app/dsh/node_modules/@deepseek-ai` 已存在且 `Resources/` 中已无 `app.asar` 时，直接复用该宿主根，不让社区插件退回读取 Tavro 自己的 `process.resourcesPath/app.asar`。社区包支持在 `src/main/dsh-purge/dsh-purge-gate.ts` 与 `dsh-purge-provision.ts`：优先探测 `dsh-purge-community`，并按源包名登记 bundle。

社区版 `dsh-purge-community 1.8.16` 已安装在 `~/.dsh/profiles/acp/node_modules/dsh-purge-community`，`~/.dsh/dsh-purge/offer.json` 指向社区包，版本和源路径已匹配。

## 没做完什么

没有强制退出正在运行的旧 Tavro 进程（PID 51356），需要按 `Cmd + Q` 退出并重新打开 `/Applications/Tavro.app` 后才会使用新构建。

没有自动应用宿主补丁；重开 Tavro 后在 DSH Purge 面板点「应用清洗」即可让社区版插件处理当前已解包的 DeepSeek Harness。

## 证据

单元测试 3 个文件 32 项全部通过，oxlint 0 警告。构建记录见 [build-mac.txt](assets/2026-12-20-dsh-purge-community-final/build-mac.txt)，签名与包内标记见 [package-verification.txt](assets/2026-12-20-dsh-purge-community-final/package-verification.txt)，安装记录见 [install.txt](assets/2026-12-20-dsh-purge-community-final/install.txt)，安装后校验见 [installed-verification.txt](assets/2026-12-20-dsh-purge-community-final/installed-verification.txt)。

安装后版本 `1.4.217-local.1797758130535.7f8dd14da956`，`codesign --verify --deep --strict` 通过，构建目录与安装目录的 `app.asar` SHA-256 均为 `465482dbe163b3cb59aa6ba22a82207b2ee4fad3b189f58cf5247cce0a676292`；主进程包含 `dsh-purge-community` 标记，`includes(app.asar)` 判定为 3 处。

## 用户怎么自己复核

按 `Cmd + Q` 退出当前 Tavro 后重新打开，进入 DeepSeek Harness 会话打开 DSH Purge 面板，先点「刷新状态」确认社区版 1.8.16 / 73 条补丁体系，再点「应用清洗」。也可以检查：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
```
