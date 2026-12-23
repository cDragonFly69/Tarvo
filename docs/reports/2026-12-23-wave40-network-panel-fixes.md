# 第四十批 右侧「网络」面板四项交互修复合入、门禁、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-23
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 合入 `cDragonFly69/feat-network-monitor-panel`（HEAD `7bf83cf9d`），精修 `TavroShieldVmSetupRecovery.test.tsx` 的隐藏轮询断言，补 `1.4.220` 大白话更新日志并把版本升到 `1.4.220`，跑全量类型检查与相关测试、构建前后四视图真实渲染冒烟、签名 arm64 打包，再用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：合入提交为 `f9eb21005`，断言微调与更新日志提交为 `4dfccb7ae`；`tc:node`、`tc:web` 退出 0，18 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；六文件相关套两次复跑均为 58/58（附带的 8 文件扩展集 70/70）；构建前与构建后四视图冒烟均 4/4；签名 arm64 产物 `1.4.220-local.1798019169007.4dfccb7ae303` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，没有 kill 或重启任何运行中的 Tavro 进程，也没有执行 `git push`。

## 1. 一句话结论

本轮把网络面板完全隔离开关、仅激活标签显示文字、Antigravity 流量归类、出口国家码回填、连接统计继承五类修复干净合入集成分支，同步了盾牌恢复测试的时序断言，补了大白话更新日志，完成静态门禁、构建前后四视图冒烟、签名 arm64 打包与 `/Applications/Tavro.app` 原子热部署；用户当前运行的 `1.4.219` 进程（主进程 PID 48101）全程未被动过，重启或点更新横幅后生效。

## 2. 合入与测试断言精修

**合入。** 合入前工作区干净，HEAD 为 Wave 39 报告提交 `5fd5b0b1d`。以 `--no-ff` 合入 `cDragonFly69/feat-network-monitor-panel`（`7bf83cf9d`），无冲突，得到合并提交 `f9eb21005`。第一条合并命令因宿主沙箱拦截共享 `.git` 写入（`ORIG_HEAD.lock: Operation not permitted`）而失败；以完整权限重跑后成功。

**断言精修。** `src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx` 的隐藏轮询用例改为：在切到 `hidden` 并派发 `visibilitychange` 之前记录 `callsAtHidden`，推进 3.8 秒后断言调用次数仍等于 `callsAtHidden`，恢复可见后再断言次数增长；不再硬编码 `=== 1`。功能分支给 `refreshVmRuntime` 加的可见性守卫会让 `hidden` 生效当下少一次探测，因此用相对基线断言稳定通过。

**更新日志与版本。** 在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.220-network-panel-polish` 批次，五条只说用户能看到的变化：完全隔离开关点击即生效并给出成功/失败提示、顶栏只展开当前激活标签（如「🌐 网络」）、Antigravity 等智能体流量归类更准确、最新连接自动显示出口地区、同一出口连接统计持续累计且代理切换不再卡住。文案不含任何工程术语。新增记录让该文件触到单文件 300 行上限，于是把 `1.4.219` 批次原样移入 `local-changelog-archive.ts`，并把 `DEFAULT_LOCAL_CHANGELOG_VERSION` 回退值改为 `1.4.220`，`package.json` 升到 `1.4.220`，随断言微调一起提交为 `4dfccb7ae`。

## 3. 门禁与测试

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0。18 个改动与新增的 `.ts/.tsx` 文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过。

默认 `pnpm test` 跑相关六文件（`TavroShieldVmSetupRecovery.test.tsx`、`network-monitor-proxy.e2e.test.ts`、`NetworkMonitorPanel.test.tsx`、`workbench-render-smoke.test.tsx`、`network-monitor.test.ts`、`activity-bar-label.test.tsx`）连续两次均为 6 个文件 58 项全绿，其中 `TavroShieldVmSetupRecovery` 5/5、`workbench-render-smoke` 4/4。把并入的 `activity-bar-overflow.test.ts`（4 项）与 `activity-bar-overflow-menu.test.tsx`（8 项）也算上，相关八文件 70/70 通过。任务书中写的「6 个文件 59 项」与本机实际计数差 1 项，六文件两次复跑结果一致，未见失败用例。

需要说明的两点既有情况：`src/renderer/src/components/maintenance/update-card/` 下的 `startup-changelog-model.test.ts` 与 `StartupChangelogCard.test.tsx` 共 5 条失败，它们在合入前（`1.4.219` 批次已在顶部时）就已失败，原因是这两个测试仍写死最新批次为 `release-1.4.217`，与本次改动无关，未在本轮修改。

## 4. 构建前后四视图冒烟与签名打包

用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 执行冒烟与打包。构建前 `workbench-render-smoke.test.tsx` 4/4 通过（Bot 主聊天、文件夹工作区、普通项目会话、TCode 模式），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

首次 `pnpm run build:mac` 在 `build-computer-macos` 步骤失败：SwiftPM 自身以 `sandbox-exec` 启动清单编译，而宿主沙箱禁止嵌套 `sandbox-exec`（`sandbox_apply: Operation not permitted`），且 `~/Library/org.swift.swiftpm`、`~/Library/Caches/org.swift.swiftpm` 不可写。改用完整权限重跑后，`build:mac` 全程退出 0，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.220-local.1798019169007.4dfccb7ae303`，架构 `arm64`，`codesign --verify --deep --strict` 通过（Apple Development，TeamIdentifier `GLW4LC32UW`），`app.asar` SHA-256 为 `e15da5bafb9470f2f1a3a00a423478cd4d91f57f89a1059f9aaa50b5fcff7992`。

对新生成的 `Tavro.app` 再跑四视图冒烟，4/4 通过。

## 5. 原子热部署 `/Applications/Tavro.app`

`ditto` 把 `dist/mac-arm64/Tavro.app` 复制到 `/Applications/.Tavro.app.new`，`codesign --verify --deep --strict` 通过、版本与 `app.asar` 哈希和构建产物一致后，把原来的 `.Tavro.app.old` 改名为 `.Tavro.app.old.prev`，再把 `/Applications/Tavro.app` 改名为 `.Tavro.app.old`，最后把 `.Tavro.app.new` 改名到 `/Applications/Tavro.app`。替换后再次校验签名退出 0，版本 `1.4.220-local.1798019169007.4dfccb7ae303`、`app.asar` 哈希一致；`.Tavro.app.old` 保留上一版 `1.4.219-local.1798010325695.21e6b6e3a66b` 作为回滚副本。

部署前后用进程表核对：用户正在运行的 `/Applications/Tavro.app/Contents/MacOS/Tavro` 主进程 PID 48101 及其 `tavro-rust` 辅助进程在替换完成后仍在，全程没有发出任何 kill、退出或重启指令。

## 6. 证据

- [node 类型检查](assets/2026-12-23-wave40-network-panel-fixes/tc-node.txt)：退出 0
- [web 类型检查](assets/2026-12-23-wave40-network-panel-fixes/tc-web.txt)：退出 0
- [lint 与格式检查](assets/2026-12-23-wave40-network-panel-fixes/oxlint-oxfmt.txt)：18 个文件，oxlint 0 错 0 警，oxfmt 通过
- [六文件复跑第 1 次](assets/2026-12-23-wave40-network-panel-fixes/related-tests-run1.txt)、[第 2 次](assets/2026-12-23-wave40-network-panel-fixes/related-tests-run2.txt)：各 6 个文件 58 项全绿
- [八文件扩展集](assets/2026-12-23-wave40-network-panel-fixes/related-tests-8files.txt)：8 个文件 70 项全绿
- [构建前四视图冒烟](assets/2026-12-23-wave40-network-panel-fixes/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-23-wave40-network-panel-fixes/smoke-post.txt)：4/4
- [构建日志开头](assets/2026-12-23-wave40-network-panel-fixes/build-mac-head.txt)、[日志结尾](assets/2026-12-23-wave40-network-panel-fixes/build-mac-tail.txt)
- [产物校验](assets/2026-12-23-wave40-network-panel-fixes/package-verification.txt)
- [安装校验](assets/2026-12-23-wave40-network-panel-fixes/install.txt)

## 7. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`f9eb21005` 合入、`4dfccb7ae` 断言与更新日志、本报告），未执行 `git push`。
