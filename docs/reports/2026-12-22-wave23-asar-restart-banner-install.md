# 第二十三批 应用更新一键重启横幅与安全安装脚本交付报告

日期：2026-12-22
范围：合入 `38de47ec0`（`cDragonFly69/feat-hot-overwrite-and-asar-restart-guard`）、大白话本地更新日志、静态门禁、四视图真实渲染冒烟、签名 arm64 打包、原子覆盖安装与隔离启动
结论：`38de47ec0` 已以 `--no-ff` 合入集成分支，更新日志、静态门禁、定向单测、构建前后四视图冒烟、签名 arm64 打包与原子覆盖安装均已完成；新包通过隔离启动 10 秒存活与优雅退出检查，未执行 `git push`。

## 1. 一句话结论

本轮将应用热覆盖保护、顶部一键重启横幅与安全安装脚本合入集成分支并完成本机签名安装。构建前后四个真实组件视图均通过渲染断言，安装包签名、架构、Rust 能力、模板与包内更新标记全部核验通过，隔离启动 10 秒后优雅退出并清理了派生进程与临时目录。

## 2. 做完了什么

**应用更新后顶部一键重启提示已合入。** 当本地应用文件被覆盖更新时，主进程完整性守卫会检测 `app.asar` 变化并通知渲染层在顶部显示温和提示，支持用户点击「立即重启」或关闭提示。实现位于 `src/main/app-bundle/app-asar-integrity.ts`、`src/renderer/src/app-shell/AppBundleUpdatedBanner.tsx`、`src/renderer/src/app-shell/AppWorkspaceShell.tsx` 及对应预加载与语言包文件。

**安全覆盖安装脚本已合入。** 新增 `scripts/install-macos-app-safely.mjs` 与配套单测 `scripts/install-macos-app-safely.test.mjs`，用于在替换 macOS 应用包前识别运行中主进程并支持暂存或原子替换。

**本地更新日志已补齐。** 在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-app-restart-banner` 条目，仅保留「问题修复」分组，以普通用户可读的大白话说明应用更新后顶部一键重启提示功能，并单独提交为源码提交 `29ce5372f`。

## 3. 没做完什么

**没有做图形窗口逐项人工点击。** 四视图冒烟通过真实组件渲染测试完成，测试夹具会输出模拟 RPC 与模型目录错误日志，但全部断言通过；本轮未另做人工点击录屏。

**没有公证发布。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名校验，未进行 Apple 公证，仅适用于本机验证。

**没有执行 `git push`。** 所有提交与报告均保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入、静态门禁与构建前冒烟

`38de47ec0` 已通过 `--no-ff` 合入为 `290a42f9a`，完整保留 Wave 15–22 全部改动。宿主机 `pnpm` 触发 `ENOEXEC` 切换失败，按约定直接使用项目 Node 24 与 `./node_modules/.bin/` 执行门禁：Node 与 Web 类型检查、变更文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0；定向单测 `install-macos-app-safely.test.mjs`（6/6）、`app-asar-integrity.test.ts`（3/3）、`AppBundleUpdatedBanner.test.tsx`（2/2）及构建前 `workbench-render-smoke.test.tsx`（4/4）全部通过。

- [合入摘要](assets/2026-12-22-wave23-asar-restart-banner-install/merge-summary.txt)
- [Node 类型检查](assets/2026-12-22-wave23-asar-restart-banner-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave23-asar-restart-banner-install/tc-web.txt)
- [lint](assets/2026-12-22-wave23-asar-restart-banner-install/oxlint.txt)
- [格式检查](assets/2026-12-22-wave23-asar-restart-banner-install/oxfmt-check.txt)
- [安全安装单测](assets/2026-12-22-wave23-asar-restart-banner-install/test-installer.txt)
- [定向单测](assets/2026-12-22-wave23-asar-restart-banner-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-22-wave23-asar-restart-banner-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子安装

使用本机缓存的官方 Electron 45.4.1 arm64 分发包完成离线打包，构建版本为 `1.4.217-local.1797904745278.29ce5372fc03`。构建目录与 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；主程序、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；三目标 `tavrod-template`、`mysql2`/`pg` 与云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）均核验通过。

`app.asar` SHA-256 为 `5d7c8ff2417a2d095f78dbd6c67fc99d84825e3de27c646817969f3eaaf908fd`，安装前后一致，且已确认包内包含 `release-1.4.217-app-restart-banner`、`onAppBundleUpdated`、`auto.App.appBundleUpdated` 与 `relaunchForUpdatedBundle` 标记。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。原子替换 `/Applications/Tavro.app` 后，使用临时目录 `/tmp/tavro-wave23-profile.GnrgDg` 隔离启动新应用（PID `16448`），存活 10 秒后优雅 TERM 退出，派生进程 `16626` 与临时目录已清理。

- [构建全量日志](assets/2026-12-22-wave23-asar-restart-banner-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave23-asar-restart-banner-install/build-mac-mirror-retry.txt)
- [产物校验](assets/2026-12-22-wave23-asar-restart-banner-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave23-asar-restart-banner-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave23-asar-restart-banner-install/smoke-post.txt)
- [安装与隔离启动记录](assets/2026-12-22-wave23-asar-restart-banner-install/install.txt)

## 5. 怎么自己复核

在仓库根目录执行以下命令可复核已安装的 `/Applications/Tavro.app`：

```sh
APP=/Applications/Tavro.app
codesign --verify --deep --strict "$APP"
file "$APP/Contents/MacOS/Tavro" "$APP/Contents/MacOS/tavro-rust"
"$APP/Contents/MacOS/tavro-rust" capabilities
shasum -a 256 "$APP/Contents/Resources/app.asar"
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
