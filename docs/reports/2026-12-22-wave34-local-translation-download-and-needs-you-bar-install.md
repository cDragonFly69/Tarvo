# 第三十四批 本机翻译下载与代理修复及需你确认横条避让小宠物集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `78de6d268`（`cDragonFly69/fix-needs-you-banner-pet-overlap`）与 `18e6854bc`（`cDragonFly69/fix-local-translation-download`）、补充大白话本地更新日志 `05079552f`、复用校验 `tavro-rust` 109/109 能力、全量静态门禁、相关单测（4 个测试文件）、构建前后四视图真实渲染冒烟（4/4）、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：两项已过审修复分支已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`（合入提交 `a412bf4f3`、`8fcb380c8`），静态门禁、相关单测与构建前四视图冒烟（5 文件 25/25）以及构建后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将需你确认横条对齐避让小宠物修复（`BUG-075`）与本机翻译下载及代理修复（`BUG-076`）干净合入集成分支，并补充大白话本地更新日志，随后复用已就绪的 `tavro-rust`（109/109）完成桌面资源与 macOS 原生辅助组件构建、签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入与大白话本地更新日志已提交。** 依次以 `--no-ff` 合入 `78de6d268`（合入提交 `a412bf4f3`）与 `18e6854bc`（合入提交 `8fcb380c8`），解决 `docs/bug-checklist.md` 末尾冲突并完整保留 `BUG-075` 与 `BUG-076` 及 Wave 15–33 全部改动；随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-local-translation-download-and-needs-you-bar` 消费级大白话条目（并将 `release-1.4.217-app-restart-banner` 归档至 `local-changelog-archive.ts` 以满足单文件行数约束），提交为干净源码 commit `05079552f`。

**`tavro-rust` 能力核验、静态门禁、相关单测与构建前四视图冒烟全部通过。** 本次未修改 Rust 源码，直接复用 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 并核验能力为 `109 implemented, 109 unique`；`tc:node` 与 `tc:web` 均退出 0；改动 TS/TSX 文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0；`BotComposerNeedsYouBar.test.tsx`（1/1）、`native-chat-mascot-roof.test.ts`（4/4）、`local-translation-manager.test.ts`（13/13）、`ChatTranslationSetting.test.tsx`（3/3）与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）全部通过（5 文件 25/25 用例），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成桌面资源、macOS 原生辅助组件与 Electron 原生模块构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包（版本 `1.4.217-local.1797936214834.05079552f286`）；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，先通过 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验 `codesign`，再原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### Rust 能力核验、静态门禁、单测与构建前冒烟

`tavro-rust` 能力（109/109）、`tc:node`、`tc:web`、`oxfmt --check`、`oxlint --deny-warnings`、4 组相关单测与构建前四视图真实渲染冒烟（4/4）全部通过。

- [Rust 能力核验](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/rust-capabilities.txt)
- [Node 类型检查](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/oxlint.txt)
- [相关单测与构建前冒烟](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/tests-and-smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`out/tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入 `out/main/database-worker-entry.js` 与 `app.asar`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）与 `release-1.4.217-local-translation-download-and-needs-you-bar` 均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `2c1446c85615bfd9566d2b684fc9521b9f91f9533710a4bb7bff31e0ae291942`，`Info.plist` 版本号为 `1.4.217-local.1797936214834.05079552f286`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave34-profile.DIrdPJ` 启动 `/Applications/Tavro.app`（PID `11434`），存活 10 秒后优雅 TERM 退出并清理衍生进程与临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave34-local-translation-download-and-needs-you-bar-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名、`Info.plist` 版本、`tavro-rust` 能力与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
