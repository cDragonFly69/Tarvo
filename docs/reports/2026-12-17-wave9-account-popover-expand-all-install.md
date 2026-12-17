# 第九批（Wave 9）账号切换浮层全展开合入、四视图烟雾验证与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 以 `--no-ff` 合入「切换账号浮层默认全部展开且不挤压卡片」，完成全部门禁、四视图真实渲染烟雾、三目标模板构建与签名 arm64 打包，并原子替换 `/Applications/Tavro.app`
结论：合入无冲突，三端类型检查、格式与 lint、58 项定向测试和四视图烟雾全部通过，带三目标 `tavrod-template` 与云端地址的新签名应用已原子安装到 `/Applications/Tavro.app`；旧进程未被强杀，也未推送。

## 1. 一句话结论

「切换账号浮层默认全部展开且不挤压卡片」已按 `--no-ff` 合入主集成分支，没有冲突，云端认证与中继地址保持原样。三端类型检查、格式与 lint、5 个相关测试文件共 58 项、四视图真实渲染烟雾和 `tavro-rust` 109 项能力校验全部通过，没有出现错误边界、React #185 或未捕获页面错误。新的签名 macOS arm64 应用已原子替换到 `/Applications/Tavro.app`，包内含三个目标的远端服务模板；旧 Tavro 进程 PID 21717 仍在运行，需要你自行按 `Cmd + Q` 退出后重新打开才会生效。

## 2. 做完了什么

**目标分支已以 `--no-ff` 合入且无冲突。** 合并提交为 `1fe3cc3f2`（`Merge commit '1a09caccc' into cDragonFly69/rust-all-fixes-and-perf-integration`），引入了 `SidebarAccountSwitchView.tsx` 的默认全展开与 `shrink-0` 防挤压布局、更新后的单元测试、无头 Chromium 校验脚本及其分支报告与截图。`src/shared/product/tavro-cloud.json` 未被改动，`authOrigin` 与 `relayOrigin` 仍为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。

**Zustand 与 `useSyncExternalStore` selector 风险已排查为零。** 本轮改动源码文件内对 `useStore(`、`useSyncExternalStore`、`zustand`、`useShallow` 均无命中；`SidebarAccountSwitchView.tsx` 只使用组件本地 `useState` 记录手动折叠的提供商和当前添加账号目标，更新均为不可变数组替换，没有新增或修改任何外部 store selector。四视图真实渲染烟雾同时断言 0 个 `React #185`。

**全量门禁与四视图烟雾在合入提交上通过。** Web、Node、CLI 三端类型检查全部退出 0；3 个改动代码文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`（0 错误 0 警告）；5 个侧边栏与账号切换相关 Vitest 文件共 58 项全部通过；四视图真实渲染烟雾覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式，4 项全部通过，均断言未显示错误边界、控制台错误为空、窗口错误与未决 Promise 拒绝为空。`tavro-rust` release 二进制与 darwin 预构建二进制均输出 109 项能力且 109 项唯一。

**签名版 macOS arm64 应用已构建、验证并原子安装。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三个目标重建 `tavrod-template` 并校验通过；随后将 `DEVELOPER_DIR` 指向 `/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac`。构建版本为 `1.4.217-local.1797486683757.1fe3cc3f2c6c`，构建目录与安装目录的 `codesign --verify --deep --strict` 均通过，主程序、`tavro-rust` 与终端宿主均为 arm64；安装包内三目标模板全文件哈希校验通过，`app.asar` 内云端地址正确，`tavro-rust capabilities` 为 109/109 唯一。安装时用 `ditto` 先复制到 `/Applications` 同卷暂存目录并验签，再通过重命名完成原子替换，新包复验通过后才删除旧备份。

**打包中间产物已清理，旧进程未被强杀。** 工作区 `dist/`、`out/tavrod-template`、目标标记文件 `out/.tavrod-template-targets.json` 与临时校验目录均已删除，`/Applications` 下只保留一份 `/Applications/Tavro.app`。安装前后旧进程 PID 21717 一直在运行，未执行任何强杀操作。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 任务要求保留旧进程，安装时 PID 21717 仍运行旧版本。需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**没有在打包后的 Electron 窗口内逐项点击验收新功能。** 本轮验证包括 58 项相关单元测试、四视图真实渲染挂载烟雾、无头 Chromium 分支校验与安装包静态校验，不包含在打包应用中实际打开左下角「切换账号」浮层的端到端点击。建议在重启后的新应用里打开一次浮层，确认默认全展开、分组折叠与单一滚动条。

**没有执行 `git push`。** 按任务要求仅在本地分支提交了合入提交与本报告。

## 4. 证据

### 门禁与测试

在合入提交 `1fe3cc3f2` 上，Web、Node、CLI 三端类型检查全部退出 0；3 个改动代码文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`；5 个相关 Vitest 文件共 58 项全部通过；四视图真实渲染烟雾 4 项全部通过；`tavro-rust` release 与 darwin 预构建二进制均为 109 项能力且 109 项唯一。完整记录见 [合并提交](assets/2026-12-17-wave9-account-popover-expand-all-install/merge-commits.txt)、[类型检查](assets/2026-12-17-wave9-account-popover-expand-all-install/gates.txt)、[格式与 lint](assets/2026-12-17-wave9-account-popover-expand-all-install/format-lint.txt)、[定向测试](assets/2026-12-17-wave9-account-popover-expand-all-install/tests-branch.txt)、[四视图烟雾](assets/2026-12-17-wave9-account-popover-expand-all-install/smoke.txt) 与 [Rust 能力](assets/2026-12-17-wave9-account-popover-expand-all-install/rust-capabilities.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx \
  src/renderer/src/components/sidebar/chrome/sidebar-account-weekly-quota.test.ts \
  src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts \
  --maxWorkers=2
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 四视图烟雾覆盖范围

四项真实挂载用例分别为 Bot 主聊天（`folder:fw-bot-home`）、文件夹工作区聊天（`folder:fw-rust`）、普通项目聊天（`wt-project`）与 TCode 模式（`CodeModeHost`），全部挂载在 `RecoverableRenderErrorBoundary` 内并检查控制台错误、窗口错误和未决 Promise 拒绝为空。

### 构建与安装

新包版本为 `1.4.217-local.1797486683757.1fe3cc3f2c6c`，构建源码提交为 `1fe3cc3f2c6c`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序、`tavro-rust`、终端宿主均为 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验。打包后的 `app.asar` 内 `tavro-cloud.json` 的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用；工作区 `dist/`、模板构建产物与目标标记文件已清理；旧进程 PID 21717 未被强杀。完整记录见 [安装与模板校验](assets/2026-12-17-wave9-account-popover-expand-all-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave9-account-popover-expand-all-install/build-template.txt) 与 [打包日志](assets/2026-12-17-wave9-account-popover-expand-all-install/build-mac.txt)。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你自行重启应用让新版本生效。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges d2213f257..HEAD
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

- 分支交付报告：`docs/reports/2026-12-17-account-popover-expand-all-no-squash.md`
- 账号切换浮层源码：`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一批合入报告：`docs/reports/2026-12-17-wave8-3-branches-integration-and-install.md`
- 问题清单：`docs/bug-checklist.md`
- 呈现规范：`docs/reporting.md`
- 源码来源：`docs/source-provenance.md`（本轮未引入外部源码）

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
