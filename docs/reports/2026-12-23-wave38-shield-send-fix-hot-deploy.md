# 第三十八批 Tavro Shield「完全隔离」发消息修复合入、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-23
范围：`--no-ff` 合入 `cDragonFly69/fix-shield-real-send-failure`（`BUG-082`，HEAD `3eec220d3`），追加面向用户的大白话更新日志并把本地版本升到 `1.4.218`，跑全量静态门禁、Shield 全量单测、构建前后四视图冒烟（均 4/4），用带签名的 arm64 产物原子覆盖 `/Applications/Tavro.app`。
结论：修复分支已干净合入（`7310ae75f`），更新日志提交 `e923455a1`；`tc:node`、`tc:web`、`oxlint --deny-warnings`、`oxfmt --check` 均退出 0；四视图冒烟构建前 4/4、构建后 4/4；新签名 arm64 应用 `1.4.218-local.1797995355413.e923455a16b7` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，没有触碰任何运行中的 Tavro 进程，也没有执行 `git push`。

## 1. 一句话结论

本轮把「完全隔离」下发消息被误拦、旧运行环境不会自动重装、缺少常用 AI 工具这三件事的修复合进集成分支，补了一条大白话更新日志，完成静态门禁和构建前后四视图真实渲染冒烟验证，最后把签名 arm64 包热部署到 `/Applications/Tavro.app` 等待用户重启生效。

## 2. 做完了什么

**合入与更新日志。** 集成分支合并前是干净的，以 `--no-ff` 生成合并提交 `7310ae75f`，合并过程没有冲突。随后在 `src/renderer/src/data/local-changelog.ts` 顶部加了一条 `release-1.4.218-shield-isolation-send-fix` 记录，文案只讲用户能看到的变化（自动升级隔离运行环境并补全常用 AI 工具、发消息不再被误拦、准备过程中可看实时进度），不出现任何内部工程术语。因为 `local-changelog.ts` 触发了单文件 300 行的 lint 上限，我把最旧的一条 `release-1.4.217-sidebar-footer-micro-rings` 挪进 `local-changelog-archive.ts`，并把 `package.json` 版本从 `1.4.217` 升到 `1.4.218`，三者一起提交为 `e923455a1`。

**门禁与构建前冒烟。** `pnpm run tc:node`、`pnpm run tc:web` 退出 0；改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；Shield 全部 18 个测试文件 96 通过、6 失败；构建前 `workbench-render-smoke.test.tsx` 4/4 通过（Bot 主聊天、文件夹工作区、普通项目会话、TCode 模式），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名打包、构建后冒烟与原子热部署。** 用 `ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 和 Xcode 的 `DEVELOPER_DIR` 跑了 `pnpm run build:mac`，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.218-local.1797995355413.e923455a16b7`，`lipo` 显示 `arm64`，`codesign --verify --deep --strict` 通过（Apple Development，TeamIdentifier `GLW4LC32UW`）。对新产物再跑一次同样的四视图冒烟，4/4 通过。随后 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验签名，再把旧应用改名成 `/Applications/.Tavro.app.old`、新应用改名到 `/Applications/Tavro.app`，两步同处一个目录的原子改名完成替换，替换后安装位置再次通过签名校验。

## 3. 没做完什么

**6 项 Seatbelt 单测受宿主基线限制未通过。** `shield.test.ts` 里 6 条 Seatbelt 用例因宿主 `sandbox-exec: sandbox_apply: Operation not permitted` 报错，与来源分支和第三十七批记录的基线一致，属于环境限制而非本次合入回归，其余 96 项全绿。未做 Apple 公证，按要求没有执行 `git push`，也没有启动、重启或退出任何 Tavro 进程；替换后核对进程表，原先运行中的旧版本辅助进程（PID 57417、57420、57441 等，版本标注 `1.4.217-local.1797958472860.7b55b71fe77e`）仍在，没有发出任何终止或启动指令。旧应用副本留在 `/Applications/.Tavro.app.old` 供回滚。

## 4. 证据

### 合入与门禁

- [node 类型检查](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/tc-node.txt)：退出 0
- [web 类型检查](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/tc-web.txt)：退出 0
- [lint](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/oxlint.txt)：0 警告 0 错误
- [格式检查](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/oxfmt-check.txt)：通过
- [Shield 全量单测](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/shield-tests.txt)：96 passed / 6 failed（宿主席 Seatbelt 基线）
- [构建前四视图冒烟](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/smoke-post.txt)：4/4

### 打包、产物校验与热部署

- [构建日志开头](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/build-mac-head.txt)、[日志结尾](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/build-mac-tail.txt)（完整日志被 `.gitignore` 的 `*.log` 规则排除，未入库）
- [产物校验](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/package-verification.txt)
- [安装校验](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/install.txt)
- [包内标记核对](assets/2026-12-23-wave38-shield-send-fix-hot-deploy/asar-markers.txt)

`app.asar` 的 SHA-256 是 `fd1d2d33a2dbaccac05f90fa6c9aaae2d5ecbfe5411a74b5e720e95c6e3f6265`，安装后的 `/Applications/Tavro.app` 与构建产物一致；新更新日志的标记与三段文案在包内渲染入口 `App-gI528UPM.js` 中可直接查到；`setupShieldVmIsolation` 与 `getShieldVmSetupProgress` 均在包内主进程代码里，`Antigravity` 相关条目 109 处。

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`7310ae75f` 合入、`e923455a1` 更新日志），未执行 `git push`。
