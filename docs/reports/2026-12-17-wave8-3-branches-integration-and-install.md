# 第八批（Wave 8）3 项分支合入、四视图烟雾验证与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 按顺序合入 3 项已审查分支，完成全部门禁、四视图真实渲染烟雾、三目标模板构建与签名 arm64 打包，并原子替换 `/Applications/Tavro.app`
结论：3 项分支已全部合入且无冲突，75 项定向测试与四视图烟雾全部通过，带三目标 `tavrod-template` 和 NAS 云端地址的新签名应用已安装到 `/Applications/Tavro.app`；未强杀旧进程，也未推送。

## 1. 一句话结论

第八批三项已审查分支已经统一进入主集成分支，合入过程没有冲突，NAS 云端认证与中继地址保持原样。三端类型检查、格式与 lint、75 项定向测试和四视图真实渲染烟雾全部通过，没有出现错误边界、React #185 或未捕获窗口错误。新的签名 macOS arm64 应用已原子替换到 `/Applications/Tavro.app`，安装包内包含三个目标的远端服务模板；旧 Tavro 进程仍在运行，需要你自己按 `Cmd + Q` 退出后重新打开，新版本才会真正生效。

## 2. 做完了什么

**三项分支已按顺序以 `--no-ff` 合入且没有冲突。** `57f6a481c` 为 fnOS 等 Linux SSH 主机补齐了 `$HOME` 不可用时的持久化优先回退链（`/var/tmp` 优先，其次 `/tmp`，最后 `/run/user/<uid>`），并拒绝带扩展 ACL 标记的候选、在解析前关闭路径名展开（`BUG-052`）。`7b01b5121` 把更新中心从全屏暗幕居中弹窗改为左下角原地锚定非模态卡片，并在设置页改为原地内联卡片，同时去掉重复标题。`d3cac7c11` 将活动流工具行文件名改为静默中性灰无底色纯文字，仅最终回复正文中的文件链接保持深蓝色且无下划线。合并提交为 `0d556bb38`、`bae117fde`、`d8972b0f7`，完整列表见 [合并提交](assets/2026-12-17-wave8-3-branches-integration-and-install/merge-commits.txt)。

**两条保护红线已核对。** `src/shared/product/tavro-cloud.json` 中的 `authOrigin` 与 `relayOrigin` 仍为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`，打包后的 `app.asar` 内同一文件已确认地址一致。对所有改动源码与脚本检索 `useStore(`、`useSyncExternalStore`、`zustand`、`useShallow` 均无命中，更新中心共享面板只通过 `useAppStore.getState()` 在事件处理中读取状态，未新增或修改任何 selector；四视图真实渲染烟雾同时断言 0 个 `React #185`。

**全部门禁与四视图真实渲染烟雾在最终合入提交上通过。** Web、Node、CLI 三端类型检查全部退出 0；本轮改动涉及的 26 个源码、测试、fixture 与脚本文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`（0 错误 0 警告）；三个分支相关的 15 个定向测试文件共 75 项全部通过。四视图烟雾覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式，4 项全部通过且断言 0 个 `ErrorBoundary`、0 个 `React #185`、0 个未捕获窗口错误或未决 Promise 拒绝。`tavro-rust` release 二进制与 darwin 预构建二进制都输出 109 项能力且 109 项唯一。

**签名版 macOS arm64 应用已构建、验证并原子安装。** 先按三个目标重建 `tavrod-template`（`linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64`）。首次打包在 `build:keyboard-layout-macos` 的 x86_64 切片处失败，原因是本机默认 `swiftc` 指向的 CommandLineTools 缺少 x86_64 Swift 兼容库；将 `DEVELOPER_DIR` 指向 `/Applications/Xcode.app/Contents/Developer` 后重新执行 `pnpm run build:mac`，完整构建与签名通过。构建版本为 `1.4.217-local.1797479191238.d8972b0f7840`，`codesign --verify --deep --strict` 通过，主程序、`tavro-rust` 与终端宿主均为 arm64；安装包内三目标模板全文件哈希校验通过，云端地址正确，`tavro-rust capabilities` 为 109/109 唯一。随后在同卷暂存并校验新包，用重命名完成与 `/Applications/Tavro.app` 的原子替换，新包复验通过后才删除旧备份。

**打包中间产物已清理，旧进程未被强杀。** 工作区 `dist/`、组装好的 `out/tavrod-template`、目标标记文件与临时校验目录均已删除，`/Applications` 下只保留一份 `/Applications/Tavro.app`。安装时旧进程 PID 91459 仍在运行，没有执行任何强杀操作。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 任务要求保留旧进程，安装时 PID 91459 仍运行旧版本。需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**没有在打包后的 Electron 窗口内逐项点击验收新功能。** 本轮验证包括真实组件树挂载烟雾、75 项定向单元测试与包内静态校验，不包含在打包应用里实际连接 fnOS 主机、点击更新中心或打开文件链接的端到端操作。三项改动各自的隔离分支报告已记录其等价的组件级与无头 Chromium 验证，安装后仍建议在重启的新应用里快速点一遍。

**没有做 fnOS 实机重连验证。** `BUG-052` 的回退链仅通过真实 `/bin/sh` 夹具和单元测试验证，未连接目标 fnOS 主机确认其 `/var/tmp` 实际属性。需要在包含本次修复的应用上重连该主机，确认成功或取得新的脱敏候选诊断。

## 4. 证据

### 门禁与测试

在最终合入提交 `d8972b0f7` 上，Web、Node、CLI 三端类型检查全部退出 0；26 个改动文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`（0 输出）；15 个定向测试文件 75 项全部通过；四视图真实渲染烟雾 4 项全部通过；`tavro-rust` release 与 darwin 预构建二进制均为 109 项能力且 109 项唯一。完整输出见 [类型检查](assets/2026-12-17-wave8-3-branches-integration-and-install/gates.txt)、[格式与 lint](assets/2026-12-17-wave8-3-branches-integration-and-install/format-lint.txt)、[定向测试](assets/2026-12-17-wave8-3-branches-integration-and-install/tests-branch.txt)、[四视图烟雾](assets/2026-12-17-wave8-3-branches-integration-and-install/smoke.txt) 与 [Rust 能力](assets/2026-12-17-wave8-3-branches-integration-and-install/rust-capabilities.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 四视图烟雾覆盖范围

四项真实挂载用例分别为 Bot 主聊天（`folder:fw-bot-home`）、文件夹工作区聊天（`folder:fw-rust`）、普通项目聊天（`wt-project`）与 TCode 模式（`CodeModeHost`），全部挂载在 `RecoverableRenderErrorBoundary` 内并检查控制台错误、窗口错误和未决 Promise 拒绝为空。

### 构建与安装

新包版本为 `1.4.217-local.1797479191238.d8972b0f7840`，构建源码提交为 `d8972b0f7`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验。打包后的 `app.asar` 内 `tavro-cloud.json` 的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用；工作区 `dist/` 与模板构建产物已清理；旧进程 PID 91459 未被强杀。完整记录见 [安装与模板校验](assets/2026-12-17-wave8-3-branches-integration-and-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave8-3-branches-integration-and-install/build-template.txt) 与 [打包日志](assets/2026-12-17-wave8-3-branches-integration-and-install/build-mac.txt)。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你自行重启应用让新版本生效。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges 00ac59b5a..HEAD
pgrep -fl "/Applications/Tavro.app/Contents/MacOS/Tavro"
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
node -e "const m=require('/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json'); console.log(Object.keys(m.targets))"
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('/Applications/Tavro.app/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
mkdir -p /tmp/tavro-asar-check && (cd /tmp/tavro-asar-check && npx --yes asar extract-file /Applications/Tavro.app/Contents/Resources/app.asar out/shared/product/tavro-cloud.json && cat tavro-cloud.json)
```

## 7. 参考

- 三项分支交付报告：`docs/reports/2026-12-17-fix-fnos-unsafe-var-tmp-fallback.md`、`docs/reports/2026-12-17-update-center-inline-popover.md`、`docs/reports/2026-12-17-tool-file-muted-vs-markdown-blue.md`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一批合入报告：`docs/reports/2026-12-17-wave7-10-branches-and-nas-cloud-install.md`
- 问题清单：`docs/bug-checklist.md`
- 呈现规范：`docs/reporting.md`
- 源码来源：`docs/source-provenance.md`（本轮未引入外部源码）

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
