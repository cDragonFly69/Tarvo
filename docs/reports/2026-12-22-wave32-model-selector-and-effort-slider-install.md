# 第三十二批 模型选择器可选性与思考等级滑动条实时预览修复集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `cc560111e`（`cDragonFly69/fix-model-selector-and-effort-slider`，`BUG-073`、`BUG-074`）、补充大白话本地更新日志 `e770e407c`、复用校验 `tavro-rust` 109/109 能力、全量静态门禁、相关单测（3 个测试文件）、构建前后四视图真实渲染冒烟（4/4）、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：分支 `cc560111e` 已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`（合入提交 `5513ac97f`），静态门禁、相关单测（10/10 含构建前四视图冒烟）与构建后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将模型列表可选模型点选与思考等级滑动条拖动实时预览修复（`BUG-073`、`BUG-074`）干净合入集成分支，并补充大白话本地更新日志，随后复用已就绪的 `tavro-rust`（109/109）完成桌面资源与 macOS 原生辅助组件构建、签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入与大白话本地更新日志已提交。** 以 `--no-ff` 无冲突合入 `cc560111e`（合入提交 `5513ac97f`），完整保留 Wave 15–31 全部改动；随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-model-selector-and-effort-slider` 消费级大白话条目，提交为干净源码 commit `e770e407c`。

**`tavro-rust` 能力核验、静态门禁、相关单测与构建前四视图冒烟全部通过。** 本次未修改 Rust 源码，直接复用 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 并核验能力为 `109 implemented, 109 unique`；`tc:node` 与 `tc:web` 均退出 0；改动 TS/TSX 文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0；`effort-slider.drag.test.tsx`、`NativeChatSessionOptionPopover.effective-route.test.tsx`、`native-chat-session-option-set.test.ts` 与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）全部通过（4 文件 10/10 用例），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成桌面资源、macOS 原生辅助组件与 Electron 原生模块构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包（版本 `1.4.217-local.1797932095614.e770e407c784`）；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，先通过 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验 `codesign`，再原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### Rust 能力核验、静态门禁、单测与构建前冒烟

`tavro-rust` 能力（109/109）、`tc:node`、`tc:web`、`oxfmt --check`、`oxlint --deny-warnings`、3 组相关单测与构建前四视图真实渲染冒烟（4/4）全部通过。

- [Rust 能力核验](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/rust-capabilities.txt)
- [Node 类型检查](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/oxlint.txt)
- [相关单测与构建前冒烟](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/tests-and-smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`out/tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入 `out/main/database-worker-entry.js` 与 `app.asar`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）与 `release-1.4.217-model-selector-and-effort-slider` 均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `f7327e071fdfeac6e78dac0aaf6422f583242c6351dd768825356f117a3ac6e6`，`Info.plist` 版本号为 `1.4.217-local.1797932095614.e770e407c784`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave32-profile.Z6mkfR` 启动 `/Applications/Tavro.app`（PID `38019`），存活 10 秒后优雅 TERM 退出并清理衍生进程与临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave32-model-selector-and-effort-slider-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名、`Info.plist` 版本、`tavro-rust` 能力与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
