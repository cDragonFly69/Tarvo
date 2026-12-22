# 第二十五批 Tavro Shield 三期极限隔离档与重启横幅误报根治集成交付报告

日期：2026-12-22
范围：按顺序 `--no-ff` 合入 `21b481ef3`（Tavro Shield 三期极限隔离档）与 `5aacb36ac`（`app.asar` 指纹误报根治）、前后端 `vmRuntime` 面板适配、大白话本地更新日志、全量静态门禁、定向单测、构建前后四视图真实渲染冒烟、签名 arm64 打包、直接原子覆盖 `/Applications/Tavro.app` 与 10 秒隔离启动验证
结论：两项分支已按顺序 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`，静态门禁、10 组定向单测（57/57）与构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已通过校验并直接原子覆盖安装至 `/Applications/Tavro.app`，在隔离临时 profile 下存活 10 秒并优雅退出，未触碰运行中的用户主进程，未执行 `git push`。

## 1. 一句话结论

本轮将 Tavro Shield 三期极限隔离档与重启后顶部横幅误报根治合入集成分支，补齐了 `TavroShieldPopover` / `use-tavro-shield-panel.ts` 对后端 `vmRuntime` 状态的适配与展示，补充了大白话本地更新日志，并完成签名 arm64 打包、构建前后四视图真实渲染冒烟及 `/Applications/Tavro.app` 原子覆盖安装。

## 2. 做完了什么

**两项分支已按顺序 `--no-ff` 合入并解决冲突。** 合入提交依次为 `caec31e97`（`21b481ef3eb6ebbb66920118375c53f8ee5f37d9`，Tavro Shield 三期极限隔离档）与 `d909e5cc0`（`5aacb36ac`，重启横幅误报根治）。合入 `21b481ef3` 时，在 `src/main/security/shield/shield-session-launch.ts` 保留 `vm-isolation` 的 `profile` 与 fail-closed `SHIELD_VM_UNAVAILABLE` 拦截，同时沿用 `028c4e844` 的 `./shield-seatbelt-profile.js` 动态导入以兼容 CLI `nodenext` 编译；合入 `5aacb36ac` 时，在 `docs/bug-checklist.md` 完整保留 `BUG-068` 与 `BUG-069`，并将新条目唯一编号为 `BUG-070`。

**前后端 `vmRuntime` 状态适配与大白话更新日志已落地。** 针对 `window.api.shield` 实际透出 `SharedShieldApi` 与面板本地模型字段差异的问题，在 `src/renderer/src/components/native-chat/composer/shield/` 新增 `shield-panel-backend-adapter.ts` 与 `shield-panel-api-dispatch.ts`，在不新增任何 Zustand selector 的前提下让 `use-tavro-shield-panel.ts` 与 `TavroShieldPopover.tsx` 正常消费并展示 `vmRuntime`（就绪态显示虚拟环境后端、版本与运行状态；未安装态显示 `installHint` 指引），同时将 `TavroShieldPopover.tsx` 中的任意字号替换为规范的 `text-2xs` / `text-3xs`。随后在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-shield-vm-isolation-and-restart-banner-fix` 条目（提交 `84a45e58d`），仅包含「新增功能」与「问题修复」两组大白话说明。

**签名 arm64 打包与直接原子覆盖 `/Applications/Tavro.app` 已完成。** 使用本机缓存 `/tmp/electron-v45.4.1-darwin-arm64` 完成签名 arm64 打包，随后经 `ditto` 复制到 `/Applications/.Tavro.app.new`、预校验 `codesign` 后原子替换 `/Applications/Tavro.app`，并清理了旧的 `~/Applications/Tavro-Staging.app` 暂存目录；整个过程未触碰用户当前运行中的 Tavro 主进程。

## 3. 没做完什么

**未做 Apple 公证与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也按要求严禁并跳过 `git push`。

## 4. 证据

### 静态门禁、定向单测与构建前冒烟

`tc:node` 与 `tc:web` 均退出 0；30 个改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0（0 errors、0 warnings）；10 组定向 Vitest 单测（57/57，含全部 `shield-vm-*`、`shield.test.ts`、`app-asar-integrity.test.ts`、`AppBundleUpdatedBanner.test.tsx` 与 `TavroShieldPopover.test.tsx` 11/11）全部通过；构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。

- [Node 类型检查](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/tc-web.txt)
- [格式检查](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/oxfmt-check.txt)
- [lint](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/oxlint.txt)
- [定向单测](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与原子覆盖安装

产物 `dist/mac-arm64/Tavro.app` 与安装后的 `/Applications/Tavro.app` 均通过 `codesign --verify --deep --strict`；`Tavro`、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；`tavrod-template/targets` 包含 `darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`；`mysql2` 与 `pg` 均已打入；云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）、`SHIELD_VM_UNAVAILABLE`、`lima-vz`、`orbstack`、`shield:probeVmRuntime`、`shield:bootstrapVm`、`original-fs` 与 Wave 25 更新日志 ID 均已核验存在于 `app.asar`；`app.asar` SHA-256 为 `b1ad8a8c1f73a14d9f83c20b2cc522148c00d8b317143c4115c41993d260ac96`。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。安装后在隔离临时 profile `/tmp/tavro-wave25-profile.e1N4Ev` 启动 `/Applications/Tavro.app`（PID `90658`），存活 10 秒后优雅 TERM 退出并清理临时目录。

- [资源与原生构建日志](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/smoke-post.txt)
- [原子覆盖与隔离启动记录](assets/2026-12-22-wave25-shield-p3-and-asar-fix-install/install.txt)

## 5. 怎么自己复核

可执行以下命令核对当前 `/Applications/Tavro.app` 签名与 `app.asar` 摘要：

```sh
codesign --verify --deep --strict /Applications/Tavro.app
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
