# 将 dsh-purge Community 1.8.16 接入 Tavro

## 一句话结论

已把 `https://github.com/kingcharleslzy-ai/dsh-purge` 的社区版 dsh-purge Community 1.8.16 安装到 Tavro 使用的 DeepSeek Harness `acp` profile，并让 Tavro 的 DSH Purge 入口优先识别和使用这个社区包；新打包的 Tavro 已安装，运行中的旧进程重开后生效。

## 做完了什么

**社区插件已装进 Tavro 的 DSH profile。** 从官方 Release `v1.8.16` 下载并校验 `dsh-purge-community-1.8.16.tgz`（SHA-256 `21ed02cc72810224fa9e1125d350d44d0e3d77f16fc23eb38a8cee41d021cebf`），用社区自带安装器的备份迁移流程装入 `~/.dsh/profiles/acp`，版本和入口已由安装器核对，原旧版插件保留用于回滚。

**Tavro 已支持社区包名。** `src/main/dsh-purge/dsh-purge-gate.ts` 的包根探测改为跨 profile 优先找 `dsh-purge-community`，再回落旧 `dsh-purge`；`src/main/dsh-purge/dsh-purge-provision.ts` 按 offer 源包 `package.json` 的包名决定安装目录和 bundle 登记名，社区包登记为 `dsh-purge-community`，并仍能识别旧包状态。

**本机 offer 已切到社区版。** `~/.dsh/dsh-purge/offer.json` 更新为 `DSH Purge Community 1.8.16`，源指向 `~/.dsh/dsh-purge/community-source/dsh-purge-community`，profile 为 `acp`。在 DSH Purge 面板里现在读取的是社区包，刷新状态应显示 73 条补丁体系。

**新包已重新打包安装。** 版本 `1.4.217-local.1797754202044.068a244b9ee2`，提交 `068a244b9`（分支 `cDragonFly69/feat-dsh-purge-community`），已覆盖 `/Applications/Tavro.app`。

## 没做完什么

没有自动应用宿主补丁，也没有重启 DSH 或 Tavro 应用；按社区插件约定，安装后需要你退出重开 Tavro，并在 DSH Purge 面板里点「应用清洗」写入社区版补丁。

`desktop` profile 的迁移安装失败，安装器已自动恢复原状，那里仍是旧版 1.1.71；Tavro 使用的 `acp` profile 已成功使用社区版。需要时可以在桌面端单独处理 `desktop` profile。

没有执行 `git push`。

## 证据

安装日志见 [community-install.log](assets/2026-12-20-dsh-purge-community/community-install.log)（`acp` exit=0，`backup_id` 已保留；`desktop` 失败后恢复原文）。Tavro 本机探测确认包根为 `~/.dsh/profiles/acp/node_modules/dsh-purge-community`、状态 `installed=true`、`registered=true`、offer 版本 `1.8.16`，见 [community-detection.txt](assets/2026-12-20-dsh-purge-community/community-detection.txt)。

社区版插件与 Tavro 的单宿主应用/回滚流程在 DeepSeek Harness 临时副本上验证通过：首次应用 `FIRST_APPLY_OK=true`（applied=52，disabled=2，na=2），第二次 `SECOND_APPLY_OK=true`（already=61），回滚 `REVERT_OK=true`（reverted=47，failed=0），见 [community-fixture-apply.txt](assets/2026-12-20-dsh-purge-community/community-fixture-apply.txt)。

新增/更新单元测试 3 个文件 32 项全部通过（含社区包优先探测、社区包状态读取），oxlint 0 警告；构建与安装校验见 [build-mac.txt](assets/2026-12-20-dsh-purge-community/build-mac.txt)、[package-verification.txt](assets/2026-12-20-dsh-purge-community/package-verification.txt)、[install.txt](assets/2026-12-20-dsh-purge-community/install.txt)、[installed-verification.txt](assets/2026-12-20-dsh-purge-community/installed-verification.txt)。包内主进程包含 `dsh-purge-community` 标记，`codesign --verify --deep --strict` 通过，安装目录与构建目录 `app.asar` SHA-256 均为 `1868c8751189ea6f937df29207a6bfd508a730c52a930391505ee49291813736`。

## 用户怎么自己复核

按 `Cmd + Q` 退出当前 Tavro 再重新打开，在 DeepSeek Harness 会话里打开 DSH Purge 面板点「刷新状态」，应显示社区版 1.8.16 的 73 条补丁体系；再点「应用清洗」即可写入社区版宿主补丁。也可以运行：

```sh
cat ~/.dsh/profiles/acp/package.json | grep dsh-purge-community
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
```

## 参考

源码位置：`src/main/dsh-purge/dsh-purge-gate.ts`、`src/main/dsh-purge/dsh-purge-provision.ts`。社区项目：`https://github.com/kingcharleslzy-ai/dsh-purge`。
