# 第三十五批 Codex Token 消耗诊断与优化集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `20049280e`（`cDragonFly69/feat-codex-token-usage-audit-and-opt`，包含 `c070c9f77`、`ab6c5bc78`、`b7307187d`、`2e9594ab0`、`20049280e`）、补充大白话本地更新日志 `43fc58f4b`、重编 `tavro-rust` arm64 release 二进制（109/109 能力）、`cargo test -p tavro-usage` 与 `cargo check --workspace`、全量静态门禁、相关单测与构建前后四视图真实渲染冒烟（4/4）、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：已过审并完成 6 场景在线 A/B 实测的分支 `cDragonFly69/feat-codex-token-usage-audit-and-opt` 已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`（合入提交 `f1e665cef`），`tavro-rust` 原生二进制已重编并打入应用包，静态门禁、Cargo 测试、相关单测与构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过严格校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将 Codex Token 统计口径修复（`BUG-077`）与每轮 `developer_instructions` 去重优化（`BUG-078`）干净合入集成分支并补充大白话本地更新日志，随后重编 `tavro-rust`（109/109 能力）、完成桌面资源与 macOS 原生辅助组件构建、签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入与大白话本地更新日志已提交。** 以 `--no-ff` 合入 `20049280e`（合入提交 `f1e665cef`），解决 `docs/bug-checklist.md` 末尾冲突并完整保留主线 `BUG-071`/`BUG-072`/`BUG-075`/`BUG-076`、本分支 `BUG-077`/`BUG-078` 及 Wave 15–34 全部改动；随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-usage-accounting-and-context-opt` 消费级大白话条目（并将 `release-1.4.217-shield-skills-usage-quota` 归档至 `local-changelog-archive.ts` 以保持文件行数精简），提交为干净源码 commit `43fc58f4b`。

**Rust 重编、静态门禁、相关单测与构建前四视图冒烟全部通过。** 重编 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 并核验能力为 `109 implemented, 109 unique`；`cargo test -p tavro-usage` 全部测试组（38+3+2+2+4+3+2+2+2=58 个用例）与 `cargo check --workspace` 均通过；`tc:node` 与 `tc:web` 退出 0；改动 TS/TSX 文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0；`codex-turn-token-usage.test.ts`（3/3）、`codex-project-context-isolation.test.ts`（11/11）、`usage-event-log.test.ts`（4/4）与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）全部通过（4 文件 22/22 用例），零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成桌面资源、macOS 原生辅助组件、Rust 运行时与 Electron 原生模块构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包（版本 `1.4.217-local.1797938705602.43fc58f4b10f`）；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，先通过 `ditto` 复制到 `/Applications/.Tavro.app.new` 并校验 `codesign`，再原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### Rust 重编、Cargo 测试、静态门禁、单测与构建前冒烟

`tavro-rust` 重编与能力核验（109/109）、`cargo test -p tavro-usage`、`cargo check --workspace`、`tc:node`、`tc:web`、`oxfmt --check`、`oxlint --deny-warnings`、3 组相关单测与构建前四视图真实渲染冒烟（4/4）全部通过。

- [Rust 原生构建日志](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/rust-build.txt)
- [Rust 能力核验](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/rust-capabilities.txt)
- [Cargo 测试与工作区检查](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/cargo-test-and-check.txt)
- [Node 类型检查](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/oxlint.txt)
- [相关单测与构建前冒烟](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/tests-and-smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`out/tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2`（2 文件）与 `pg`（231 文件）已打入 `out/main/database-worker-entry.js` 与 `app.asar`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`，各 4 文件）与 `release-1.4.217-usage-accounting-and-context-opt`（1 文件）均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `abd9f24b7b720a0fadf76778e46ec7e744aa9450860fe969a422068ce26c3616`，`Info.plist` 版本号为 `1.4.217-local.1797938705602.43fc58f4b10f`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave35-profile.DIAehv` 启动 `/Applications/Tavro.app`（PID `44995`），存活 10 秒后优雅 TERM 退出并清理衍生进程与临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave35-codex-token-accounting-and-dedup-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名、`Info.plist` 版本、`tavro-rust` 能力与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
