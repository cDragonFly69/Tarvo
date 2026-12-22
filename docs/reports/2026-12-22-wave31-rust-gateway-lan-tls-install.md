# 第三十一批 Rust 网关局域网直连与系统根证书加载集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `ccdd813df`（`cDragonFly69/fix-rust-gateway-system-native-root-certs`，`BUG-072`）、补充大白话本地更新日志 `4710a4a96`、Rust 单测与工作区检查、全量静态门禁、构建前后四视图真实渲染冒烟（4/4）、Rust release 重编、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：分支 `ccdd813df` 已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`（合入提交 `f975a03ae`），Rust 单测（`tavro-models` 20/20、`tavro-rust` 14/14）、`cargo check --workspace`、静态门禁与构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将 Rust 网关绕过系统代理直连局域网目标并加载系统根证书及额外 CA PEM 的修复（`BUG-072`）干净合入集成分支，并补充大白话本地更新日志，随后完成 Rust release 重编、签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入与大白话本地更新日志已提交。** 以 `--no-ff` 无冲突合入 `ccdd813df`（合入提交 `f975a03ae`），随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-rust-gateway-lan-tls` 消费级大白话条目，提交为干净源码 commit `4710a4a96`。

**Rust 校验、静态门禁与构建前四视图冒烟全部通过。** Rust 单测（`tavro-models` 20/20、`tavro-rust` 14/14）与 `cargo check --workspace` 均通过；`tc:node` 与 `tc:web` 均退出 0；改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0；构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）全部通过，零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成桌面资源、macOS 原生辅助组件、Rust 运行时（`native/tavro-rust/.build/darwin-arm64/tavro-rust`）与 Electron 原生模块构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包（版本 `1.4.217-local.1797930253826.4710a4a96175`）；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，先通过 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验 `codesign`，再原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### Rust 校验、静态门禁与构建前冒烟

`tavro-models`（20/20）、`tavro-rust`（14/14）、`cargo check --workspace`、`tc:node`、`tc:web`、`oxfmt --check`、`oxlint --deny-warnings` 与构建前四视图真实渲染冒烟（4/4）全部通过。

- [Rust 单测与工作区检查](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/rust-tests-and-check.txt)
- [Rust 运行时 release 构建](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/build-rust-runtime.txt)
- [Node 类型检查](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/oxlint.txt)
- [构建前冒烟](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入 `out/main/database-worker-entry.js` 与 `app.asar`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）与 `release-1.4.217-rust-gateway-lan-tls` 均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `be3cec9c353ee50874f6d6064ff19534fc0427c4018105311ca84e21ffe53d7b`，`Info.plist` 版本号为 `1.4.217-local.1797930253826.4710a4a96175`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave31-profile.LejAon` 启动 `/Applications/Tavro.app`（PID `58458`），存活 10 秒后优雅 TERM 退出并清理衍生进程与临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave31-rust-gateway-lan-tls-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名、`Info.plist` 版本、`tavro-rust` 能力与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
