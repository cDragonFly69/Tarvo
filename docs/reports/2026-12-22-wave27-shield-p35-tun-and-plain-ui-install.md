# 第二十七批 Tavro Shield 三期终极加固与消费级大白话 UI 集成交付报告

日期：2026-12-22
范围：`--no-ff` 合入 `5d7598160cfed7f84f58e35d77663c5c987822c2`（分支 `cDragonFly69/feat-tavro-shield-phase3-tun-sidecar-and-identity`）、修复 `shield-vm-net-sidecar.ts` `curly` 告警、补充大白话本地更新日志、全量静态门禁、11 组定向单测（57/57）、构建前后四视图真实渲染冒烟、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：目标分支已干净 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`，静态门禁、11 组定向单测（57/57）与构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将 Tavro Shield 三期透明加密流量接管、每账号独立固定设备标识与消费级大白话 UI 干净合入集成分支，修复了 `curly` 告警并补充了大白话本地更新日志，随后完成签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**`--no-ff` 合入、`curly` 修复与大白话本地更新日志已提交。** 以 `--no-ff` 无冲突合入 `5d7598160`（合入提交 `460e11086`），完整保留前期全部集成改动；随后在 `src/main/security/shield/vm/shield-vm-net-sidecar.ts` 第 203 行补全 `if (child)` 大括号，在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-shield-isolation-plain-ui` 大白话条目，并将历史批次拆分至 `src/renderer/src/data/local-changelog-archive.ts` 以满足 300 行 `max-lines` 限制（提交 `23e1a7495`）。

**静态门禁、11 组定向单测与构建前四视图冒烟全部通过。** 使用本地 `node` 脚本与 `./node_modules/.bin/` 执行：`tc:node` 与 `tc:web` 均退出 0；21 个改动文件的 `oxfmt --check` 与 19 个 TS/TSX 改动文件的 `oxlint --deny-warnings` 均退出 0；10 组 Shield/Popover 单测（53/53）与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）共 57/57 全部通过，零 `ErrorBoundary`、零 `React #185`、零未捕获 `pageerror`。

**签名 arm64 打包、构建后冒烟与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 切换 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成桌面资源、macOS 原生辅助组件、Rust 运行时与 Electron 原生模块构建，并使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包；经 `workbench-render-smoke.test.tsx` 构建后 4/4 冒烟通过后，通过 `ditto` 复制到 `/Applications/.Tavro.app.new`、预校验 `codesign` 后原子替换 `/Applications/Tavro.app`，整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### 静态门禁、定向单测与构建前冒烟

`tc:node` 与 `tc:web` 均退出 0；改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0（0 错误 0 警告）；10 组 Shield/Popover 单测（53/53）与构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx`（4/4）合计 57/57 全部通过。

- [Node 类型检查](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/oxlint.txt)
- [定向单测](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入 `out/main/database-worker-entry.js`；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）、`release-1.4.217-shield-isolation-plain-ui` 与大白话盾牌文案（`标准防护`、`完全隔离`）均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `58f82d4afeed13ed262d557b9524a907c74dc2ad8cb3f9aac7524af1aa46303a`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave27-profile.nyjHsO` 启动 `/Applications/Tavro.app`（PID `60255`），存活 10 秒后优雅 TERM 退出并清理临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave27-shield-p35-tun-and-plain-ui-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
