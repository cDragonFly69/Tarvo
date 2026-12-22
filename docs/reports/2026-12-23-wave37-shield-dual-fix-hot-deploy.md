# 第三十七批 Tavro Shield「完全隔离」双修复合入与 arm64 热部署报告

日期：2026-12-23
范围：`--no-ff` 合入 `cDragonFly69/fix-shield-orbstack-autodetect`（`BUG-080`）与 `cDragonFly69/fix-shield-full-isolation-no-network`（`BUG-081`，HEAD `07a3af8f7`）、解决 `docs/bug-checklist.md` 冲突并补齐大白话本地更新日志、全量静态门禁、Shield 全量单测、构建前后四视图冒烟（4/4）、签名 arm64 打包与原子覆盖 `/Applications/Tavro.app`
结论：两个已过审分支均已 `--no-ff` 合入并追加一个大白话更新日志 commit；类型检查、lint/format、四视图冒烟（构建前后均 4/4）通过，Shield 单测除 6 项宿主 Seatbelt 基线限制外全绿；新签名 arm64 应用已原子覆盖 `/Applications/Tavro.app`，运行中的 Tavro 主进程（PID 1603）未被触碰，未执行 `git push`。

## 1. 一句话结论

本轮把 Tavro Shield「完全隔离」的两项修复（自动识别 OrbStack/Docker 并一键启动配置、修复开启完全隔离后断网无法与 AI 交互）干净合入集成分支，完整保留并顺延了 `BUG-080`/`BUG-081` 两条记录，随后完成静态门禁、构建前后四视图真实渲染冒烟（均 4/4）、签名 arm64 打包与 `/Applications/Tavro.app` 原子热部署。

## 2. 做完了什么

**双分支 `--no-ff` 合入与冲突已解决。** 先合入 `cDragonFly69/fix-shield-orbstack-autodetect`（`6fd4c8acc`），再合入 `cDragonFly69/fix-shield-full-isolation-no-network`（`e23785451`）。唯一的合并冲突在 `docs/bug-checklist.md`：两边都追加了「三十三」章节，已保留两条记录并顺延编号为「三十三 BUG-080」与「三十四 BUG-081」。随后提交了大白话本地更新日志 `7b55b71fe`（`release-1.4.217-shield-auto-setup`），与原有 `release-1.4.217-shield-full-isolation-network-fix` 两条面向用户记录并存，文案无任何内部工程术语。

**静态门禁与构建前四视图冒烟通过。** `pnpm run tc:node` 与 `pnpm run tc:web` 均退出 0；改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；构建前 `workbench-render-smoke.test.tsx` 4/4 通过（Bot 主聊天、文件夹工作区、普通项目会话、TCode 模式），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与原子热部署完成。** 以 `ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 与 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac` 生成签名产物 `dist/mac-arm64/Tavro.app`（版本 `1.4.217-local.1797958472860.7b55b71fe77e`）；构建后四视图冒烟再跑一次 4/4 通过；随后用 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验 `codesign`，再原子替换 `/Applications/Tavro.app`。

## 3. 没做完什么

**6 项 Seatbelt 单测受宿主基线限制未通过。** `src/main/security/shield/__tests__/shield.test.ts` 的 6 条 Seatbelt 用例因宿主 `sandbox-exec: sandbox_apply: Operation not permitted` 报错，属于环境基线而非本次合入回归（来源分支已记录同一基线），其余 110 项全部通过。另未做 Apple 公证，且按要求未执行 `git push`。

## 4. 证据

### 合入提交与门禁

合入提交：`6fd4c8acc`（BUG-080）、`e23785451`（BUG-081）、`7b55b71fe`（大白话更新日志）。`tc:node`、`tc:web`、`oxlint`、`oxfmt-check` 均退出 0；Shield 全量单测 110 passed / 6 failed（宿主席 Seatbelt 基线）；构建前/后四视图冒烟均 4/4。

- [node 类型检查](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/tc-node.txt)
- [web 类型检查](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/tc-web.txt)
- [lint](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/oxlint.txt)
- [格式检查](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/oxfmt-check.txt)
- [Shield 全量单测](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/shield-tests.txt)
- [构建后四视图冒烟](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/smoke-post.txt)（构建前 00:51 已跑同一测试 4/4，输出未单独存档）

### 签名 arm64 打包、产物校验与原子覆盖

产物与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro` 为 `arm64`；`tavro-rust capabilities` 为 109 implemented；`app.asar` SHA-256 为 `834a631a65aa64d399bd74c749a59338505a9548e7264a17f937108d618de8f9`，两条更新日志标记与 `setupShieldVmIsolation` / `getShieldVmSetupProgress` 均已核验在包内；运行中主进程 PID 1603（启动于 8:19PM）在新版本覆盖后仍存活未被触碰。

- [构建日志头](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/build-mac-head.txt)
- [构建日志尾](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/build-mac-tail.txt)
- [产物校验](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/package-verification.txt)
- [安装校验](assets/2026-12-23-wave37-shield-dual-fix-hot-deploy/install.txt)

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | head -c 120
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
