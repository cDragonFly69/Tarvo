# 第三十批 左下角重启轻卡与 Tavro Shield 存活代理探活/下载引导集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `b8ae2bd0c0dfbda66766a4923fe85e7517788da2`（`cDragonFly69/feat-restart-notice-bottom-left-card`）与 `eb5834d39c56ab4b4af243e15e43186f7fc68c0f`（`cDragonFly69/fix-shield-live-probe-and-vm-install-cta`）、补充大白话本地更新日志、全量静态门禁、7 组定向单测（71/71）、构建前后四视图真实渲染冒烟（4/4）、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：两个分支已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`，静态门禁、7 组定向单测（71/71）与构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将左下角新版本重启轻卡与 Tavro Shield 多源出口探活及虚拟环境下载引导修复干净合入集成分支，并补充大白话本地更新日志，随后完成签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入与大白话本地更新日志已提交。** 按顺序以 `--no-ff` 无冲突合入 `b8ae2bd0c`（合入提交 `34858a76b`）与 `eb5834d39`（合入提交 `a438722b5`），完整保留 Wave 15–29 全部改动与双方词条；随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-bottom-left-restart-and-shield-probe` 消费级大白话条目，提交为干净源码 commit `5d61fd9d9`。

**静态门禁、定向单测与构建前四视图冒烟全部通过。** 使用本地 `node` 脚本与 `./node_modules/.bin/` 执行：`tc:node` 与 `tc:web` 均退出 0；改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0（0 错误 0 警告）；7 组定向单测（`TavroShieldPopover.test.tsx` 16/16、`shield-auto-detect.test.ts` 8/8、`shield-exit.test.ts` 9/9、`shield-vm-runtime-probe.test.ts` 6/6、`AppBundleUpdatedBanner.test.tsx` 4/4、`SidebarToolbar.layout.test.tsx` 6/6、`SidebarAccountSwitcher.test.tsx` 22/22，共 71/71）与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）全部通过，零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成桌面资源、macOS 原生辅助组件、Rust 运行时与 Electron 原生模块构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，先通过 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验 `codesign`，再原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### 静态门禁、定向单测与构建前冒烟

`tc:node` 与 `tc:web` 均退出 0；改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0；7 组定向单测（71/71）与构建前四视图真实渲染冒烟（4/4）全部通过。

- [Node 类型检查](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/oxlint.txt)
- [定向单测](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入 `out/main/database-worker-entry.js`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）与 `release-1.4.217-bottom-left-restart-and-shield-probe` 均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `cc844aad178269bfe28081200175aa52c5f7c396e5ef72c524728805d3018bbd`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave30-profile.2cthG1` 启动 `/Applications/Tavro.app`（PID `20633`），存活 10 秒后优雅 TERM 退出并清理衍生进程与临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave30-bottom-left-restart-and-shield-probe-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
