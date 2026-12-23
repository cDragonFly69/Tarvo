# 第三十九批 右侧「网络」实时观测面板与标准防护发消息误拦修复合入、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-23
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 合入 `cDragonFly69/fix-shield-desktop-send-1400`（`BUG-083`，HEAD `7dcc73938`）与 `cDragonFly69/feat-network-monitor-panel`（HEAD `550328277`），补充面向用户的大白话更新日志并把应用版本升到 `1.4.219`，跑全量类型检查与相关单测、构建前四视图冒烟、签名 arm64 打包、构建后四视图冒烟，然后用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：两条分支已干净合入（`e757205d4`、`da6392042`），更新日志提交 `bf51252d4`，并为修复打包守卫追加了一次无 Electron 依赖的模块拆分提交 `21e6b6e3a`；`tc:node`、`tc:web`、改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 全部退出 0；新增与相关网络面板、托管网络、Shield 用例 32 个文件 181 项全部通过；四视图冒烟构建前 4/4、构建后 4/4；签名 arm64 产物 `1.4.219-local.1798010325695.21e6b6e3a66b` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，没有触碰或重启任何运行中的 Tavro 进程，也没有执行 `git push`。

## 1. 一句话结论

本轮把网络实时观测面板、标准防护下 DNS 提示误拦发送消息的修复合进集成分支，补了大白话更新日志，修掉合入后面板遥测代码拖入 Electron 导致守护进程打包守卫报错的问题，完成静态门禁、构建前后四视图真实渲染冒烟、签名 arm64 打包与 `/Applications/Tavro.app` 原子热部署，等待用户重启或点更新横幅生效。

## 2. 做完了什么

**合入与更新日志。** 合入前集成分支在 `9ca20ed2c` 且工作区干净。先以 `--no-ff` 合入 `fix-shield-desktop-send-1400` 得到 `e757205d4`，再以 `--no-ff` 合入 `feat-network-monitor-panel` 得到 `da6392042`，两次均无冲突，双方能力完整保留。随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.219-network-monitor-and-dns-send-fix` 记录，只写用户能看到的变化：全新右侧「网络」实时观测面板（代理软件与出口 IP 质量评分、分智能体累计流量与 10 格健康条、最新连接域名与出口地区）、网络保护默认改为不透明观测式的“不挡对话”模式且完全隔离收进高级设置、修复标准防护偶发误拦发消息。文案不含 `Wave`、一期/二期、内部代号等工程术语。因为新增记录触发了单文件 300 行上限，把两条旧批次移入归档，并把最早历史拆到 `local-changelog-archive-earlier.ts`，同时把 `package.json` 从 `1.4.218` 升到 `1.4.219`，一并提交为 `bf51252d4`。

**打包守卫修复。** 首次 `pnpm run build:mac` 在 electron-vite 阶段失败：新面板的 `src/main/network/managed/network-desktop.ts` 值导入了 `src/main/ipc/network-monitor.ts`，后者值导入 `electron` 的 `ipcMain`，而 `network-desktop.ts` 又被 `capture-proxy-environment.ts` 经 `provider-ownership-journal.ts` 带进纯 Node 的 `daemon-entry`，触发 `plain-node-entry-guard`。把遥测收集与托管连接观察者安装拆分到不依赖 Electron 的 `src/main/security/network-monitor/network-monitor-tap.ts`，让 IPC 外壳 `src/main/ipc/network-monitor.ts` 只做 Electron 绑定并转调该模块，`network-desktop.ts` 改为从新模块引入 tap，提交为 `21e6b6e3a`。随后 electron-vite 与完整 `build:mac` 均通过。

**门禁与构建前冒烟。** `pnpm run tc:node`、`pnpm run tc:web` 退出 0；合入与新增改动范围内的 45 个 `.ts/.tsx` 文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；网络监视与托管网络相关测试全部通过；构建前 `workbench-render-smoke.test.tsx` 4/4 通过（Bot 主聊天、文件夹工作区、普通项目会话、TCode 模式），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名打包、构建后冒烟与原子热部署。** 用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 跑 `pnpm run build:mac`，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.219-local.1798010325695.21e6b6e3a66b`，架构 `arm64`，`codesign --verify --deep --strict` 通过（Apple Development，TeamIdentifier `GLW4LC32UW`），`app.asar` SHA-256 为 `da303f0bca2f748e024f364e24aad203f2a50c39a66c9cc3144a7ef87a55e595`。对新产物再跑一次四视图冒烟，4/4 通过。随后 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验签名，将旧应用改名为 `/Applications/.Tavro.app.old`、新应用改名到 `/Applications/Tavro.app` 完成替换，替换后安装位置再次通过签名复核，版本与哈希同构建产物一致。

## 3. 没做完什么

**两类既有测试未全绿，与本次合入无关。** `src/main/security/shield/__tests__/shield.test.ts` 的 6 条 Seatbelt 用例仍因宿主 `sandbox-exec: sandbox_apply: Operation not permitted` 失败，与第三十七、三十八批基线一致。`src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx` 的 5 条用例在本次合入后失败：功能分支把 composer 盾牌芯片改为点击直接打开右侧网络面板，旧测试仍假设点击芯片会弹出原 popover；把该芯片临时还原到合入前实现验证过这 5 条可以通过，说明是行为变更后测试未同步，非运行时崩溃。相关用例总数 35 个文件 201 项中 190 项通过，失败只落在上述两个文件。

**未做 Apple 公证，按要求没有 `git push`。** 热部署后核对进程表，原 `1.4.217` 与 `1.4.218` 运行进程及其辅助进程仍在（例如 crashpad PID 1636、13828、57409），没有发出任何 kill、退出或重启指令；旧应用副本留在 `/Applications/.Tavro.app.old` 供回滚。验证打包路径时临时用于基线复现的 `/tmp` 工作树与 `/tmp` 副本已清理，过程中 pnpm 曾把 `node_modules` 的 `@tavro/*` 链接短暂指向临时工作树，已用 `pnpm install --frozen-lockfile --ignore-scripts` 修复回本仓库链接并复核。

## 4. 证据

### 合入与门禁

- [node 类型检查](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/tc-node.txt)：退出 0
- [web 类型检查](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/tc-web.txt)：退出 0
- [lint](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/oxlint.txt)：0 警告 0 错误
- [格式检查](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/oxfmt-check.txt)：通过
- [相关用例（不含两类既有失败文件）](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/related-tests-passing.txt)：32 个文件 181 项通过
- [相关用例全量](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/related-tests-all.txt)：35 个文件 201 项，190 通过 / 11 失败（6 条 Seatbelt 宿主基线 + 5 条旧芯片弹窗假设）
- [构建前四视图冒烟](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/smoke-post.txt)：4/4

### 打包、产物校验与热部署

- [构建日志开头](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/build-mac-head.txt)、[日志结尾](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/build-mac-tail.txt)（完整日志因 `*.log` 规则被 gitignore 排除，未入库）
- [产物校验](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/package-verification.txt)
- [安装校验](assets/2026-12-23-wave39-network-monitor-and-dns-send-fix/install.txt)

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`e757205d4` 与 `da6392042` 两次合入、`bf51252d4` 更新日志、`21e6b6e3a` 打包守卫修复），未执行 `git push`。
