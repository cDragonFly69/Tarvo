# 第二十六批左下角额度「方案 B：品牌标内嵌 22px 极细三态进度环」集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `90c57c7dc5badd1b3a4ac7f2d45acd7a8274417b`（分支 `cDragonFly69/feat-sidebar-footer-plan-b-micro-rings`）、补充大白话本地更新日志、全量静态门禁、定向单测、构建前后四视图真实渲染冒烟、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：目标分支已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`，静态门禁、3 组定向单测（33/33）与构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将左下角额度「方案 B：品牌标内嵌 22px 极细三态进度环」干净合入集成分支，补充了大白话本地更新日志，并完成签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入与大白话本地更新日志已提交。** 以 `--no-ff` 无冲突合入 `90c57c7dc`（合入提交 `af9946413`），完整保留 Wave 15–25 全部改动；随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-sidebar-footer-micro-rings` 条目（提交 `0bc6ff78c`），仅包含大白话描述的「新增功能」。

**静态门禁、定向单测与构建前四视图冒烟全部通过。** 通过 `npm_config_manage_package_manager_versions=false` 与本地 `node` / `./node_modules/.bin/` 执行：`tc:node` 与 `tc:web` 均退出 0；10 个改动文件的 `oxfmt --check` 与 9 个 TS/TSX 改动文件的 `oxlint --deny-warnings` 均退出 0；`SidebarAccountSwitcher.test.tsx`（22/22）、`SidebarToolbar.layout.test.tsx`（6/6）与 `sidebar-account-system-default.test.tsx`（5/5）共 33/33 全部通过；构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx` 4/4 通过，零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成原生模块与 Rust 运行时构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，通过 `ditto` 复制到 `/Applications/.Tavro.app.new`、预校验 `codesign` 后原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### 静态门禁、定向单测与构建前冒烟

`tc:node` 与 `tc:web` 均退出 0；改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0；3 组定向 Vitest 单测（33/33）与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）全部通过。

- [Node 类型检查](assets/2026-12-22-wave26-plan-b-micro-rings-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave26-plan-b-micro-rings-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave26-plan-b-micro-rings-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave26-plan-b-micro-rings-install/oxlint.txt)
- [定向单测](assets/2026-12-22-wave26-plan-b-micro-rings-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-22-wave26-plan-b-micro-rings-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入 `out/`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）、`release-1.4.217-sidebar-footer-micro-rings` 与 `quota-ring` 标记均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `bcfe90db00e2b54b2ff0c39198753d67a5b1fa309cbcb378d92bdc3f1d49748a`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave26-profile.dzizv3` 启动 `/Applications/Tavro.app`（PID `28028`），存活 10 秒后优雅 TERM 退出并清理临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave26-plan-b-micro-rings-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave26-plan-b-micro-rings-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave26-plan-b-micro-rings-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave26-plan-b-micro-rings-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave26-plan-b-micro-rings-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave26-plan-b-micro-rings-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
