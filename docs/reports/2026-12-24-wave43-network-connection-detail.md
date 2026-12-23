# 第四十三批 网络连接详情合入、门禁、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-24
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 合入 `cDragonFly69/feat-network-connection-detail-and-region`（HEAD `4f88819a1`），把版本升到 `1.4.223` 并补大白话更新日志，跑类型检查、改动文件 lint 与格式检查、网络面板相关 Vitest、构建前后四视图真实渲染冒烟、签名 arm64 打包，再用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：合入提交为 `6745d7b8d`，更新日志与版本提交为 `4c7ed5fc0`；`tc:node`、`tc:web` 退出 0，12 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；2 个相关测试文件 52 项全绿，`workbench-render-smoke` 构建前 4/4、构建后 4/4；签名 arm64 产物 `1.4.223-local.1798042892182.4c7ed5fc088c` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，运行中的 Tavro 主进程 PID 49623 全程未被动过，也没有执行 `git push`。

## 1. 一句话结论

这一轮把右侧网络面板「点击最新连接展开完整详情、地区改成中文名称」合入集成分支，补齐用户看得懂的更新说明，跑完静态门禁与相关单测，构建前后四视图冒烟都是 4/4，签名 arm64 新版本已经装到 `/Applications/Tavro.app`。用户当前开着的进程没有被退出或重启，继续正常在用；重启或点更新横幅后就会用上 `1.4.223`。

## 2. 做完了什么

**最新连接可以点开看完整详情。** 合入 `4f88819a1` 后，右侧「网络」面板里点任意一条最新连接，会在该行下面展开完整域名、归属、走代理还是直连、出口地区、请求次数、真实流量和最近连接时间。再点一次收起，点另一行会切过去。完整域名可以一键复制。行尾不再显示两位字母代码，而显示「西班牙」这类中文地区名。改动落在 `NetworkRecentConnectionList.tsx`、`NetworkConnectionDetail.tsx`、`network-monitor-format.ts`、`network-telemetry.ts` 和新建的 `network-connection-ledger.ts`。合并无冲突，合入提交是 `6745d7b8d`。

**更新日志与版本号。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.223-network-connection-detail` 批次，三条只说用户能看到的变化。为了守住单文件 300 行上限，把最老的 `1.4.217-rust-gateway-lan-tls` 原样移进 `local-changelog-archive.ts`；归档因此也会超过 300 行，于是再把归档里最老的 `1.4.217-wave22` 原样移进 `local-changelog-archive-earlier.ts`。`DEFAULT_LOCAL_CHANGELOG_VERSION` 回退值改为 `1.4.223`，`package.json` 升到 `1.4.223`。合入后活动日志 286 行，归档 269 行，更早归档 197 行。

**合入脚本补上 lint。** 随分支进来的 `docs/reports/assets/network-connection-detail/harness-run.mjs` 有未使用导入、未使用变量和几处缺大括号，改动文件的 `oxlint --deny-warnings` 会失败。只修了这几处，并用 `oxfmt` 排过格式，没有改它的点击和断言流程。

## 3. 没做完什么

**第一次签名打包被中途打断。** 第一次 `pnpm run build:mac` 停在 Electron 生产构建的 chunk 输出，进程已经不在。日志留在 `build-mac-interrupted.txt`。随后用同一套环境变量从 `4c7ed5fc0` 重新打了一遍，退出 0。没有重跑已经通过的类型检查、lint 和构建前冒烟。

**更早的一份安装备份被换掉了。** 原子替换时，原先的 `/Applications/.Tavro.app.old.prev`（`1.4.220-local.1798019169007.4dfccb7ae303`）被移除，腾出位置后把上一份 `.Tavro.app.old` 改名进去。现在可回滚的上一版是 `/Applications/.Tavro.app.old` 的 `1.4.222-local.1798042038104.e91cd27b0786`，再上一份是 `.Tavro.app.old.prev` 的 `1.4.221-local.1798030806095.f0cd8a717baa`。

## 4. 证据

### 门禁

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0。12 个改动与新增的 `.ts/.tsx/.mjs` 文件用 `./node_modules/.bin/oxlint --deny-warnings` 得到 0 错 0 警，`oxfmt --check` 通过。打包过程里的桌面类型检查也打印了 `No type errors in 5,286 files`。

```sh
pnpm run tc:node
pnpm run tc:web
./node_modules/.bin/oxlint --deny-warnings $(git diff --name-only 5a54c4c7e | grep -E '\.(ts|tsx|mjs)$')
./node_modules/.bin/oxfmt --check $(git diff --name-only 5a54c4c7e | grep -E '\.(ts|tsx|mjs)$')
```

### 测试

相关 2 个测试文件共 52 项全绿：`network-monitor.test.ts` 40/40，`NetworkMonitorPanel.test.tsx` 12/12。`workbench-render-smoke.test.tsx` 构建前 4/4、构建后 4/4。冒烟日志里有模型目录和 bot 读取的 stderr，用例本身全部通过，断言零 ErrorBoundary、零 React #185。

```sh
pnpm test src/main/security/network-monitor/__tests__/network-monitor.test.ts \
  src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx --maxWorkers=2
pnpm test src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

- [node 类型检查](assets/2026-12-24-wave43-network-connection-detail/tc-node.txt)
- [web 类型检查](assets/2026-12-24-wave43-network-connection-detail/tc-web.txt)
- [lint](assets/2026-12-24-wave43-network-connection-detail/oxlint.txt)
- [格式检查](assets/2026-12-24-wave43-network-connection-detail/oxfmt.txt)
- [两文件相关测试](assets/2026-12-24-wave43-network-connection-detail/related-tests.txt)：2 个文件 52 项全绿
- [构建前四视图冒烟](assets/2026-12-24-wave43-network-connection-detail/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-24-wave43-network-connection-detail/smoke-post.txt)：4/4

### 构建

用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 执行 `pnpm run build:mac`，第二次退出 0，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.223-local.1798042892182.4c7ed5fc088c`，主程序与 `tavro-rust` 均为 arm64，`codesign --verify --deep --strict` 通过，签名身份为 `Apple Development: 8615085084938 (AMS33SRKPH)`，`app.asar` SHA-256 为 `05b610a556386a9112ea8f9f9aed28da6bdded06d7d68a4b73f063548d1ab4ce`。

- [构建日志结尾](assets/2026-12-24-wave43-network-connection-detail/build-mac-tail.txt)
- [完整构建日志](assets/2026-12-24-wave43-network-connection-detail/build-mac.txt)
- [被打断的第一次构建](assets/2026-12-24-wave43-network-connection-detail/build-mac-interrupted.txt)
- [产物校验](assets/2026-12-24-wave43-network-connection-detail/package-verification.txt)

### 热部署

`ditto` 把 `dist/mac-arm64/Tavro.app` 复制到 `/Applications/.Tavro.app.new`，校验签名、版本与 `app.asar` 哈希一致后，移除更早的 `.Tavro.app.old.prev`，把原来的 `.Tavro.app.old` 改名为 `.Tavro.app.old.prev`，再把 `/Applications/Tavro.app` 改名为 `.Tavro.app.old`，最后把 `.Tavro.app.new` 改名到 `/Applications/Tavro.app`。替换后再次校验签名退出 0，版本与哈希均与构建产物一致。

部署前后核对进程表：用户正在运行的主进程 PID 49623 启动于 `Thu Dec 24 00:20:02 2026`，替换完成后仍在。`lsof` 显示它的可执行文件现在位于 `/Applications/.Tavro.app.old/Contents/MacOS/Tavro`，inode `384027022`，也就是替换前的 `1.4.222`。新安装包 inode 是 `384149565`。全程没有发出任何 kill、退出或重启指令。

- [安装过程](assets/2026-12-24-wave43-network-connection-detail/install.txt)

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
lsof -a -p 49623 -d txt
```

提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`6745d7b8d` 合入、`4c7ed5fc0` 更新日志与版本号、本报告），未执行 `git push`。
