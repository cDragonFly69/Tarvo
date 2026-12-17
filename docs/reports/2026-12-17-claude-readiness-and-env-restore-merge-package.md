# 环境检测恢复备份、Claude 可用性检查与侧边栏账号修复合入和 macOS arm64 打包报告

日期：2026-12-17
范围：集成工作区 `cDragonFly69/rust-all-fixes-and-perf-integration` 合入三个已审查分支，完成冲突整合、全量门禁、四视图真实渲染冒烟与签名 macOS arm64 打包验证
结论：三个分支已按序 `--no-ff` 合入且功能全部保留，三端类型检查、格式与 lint、本地化校验、定向回归测试、四视图冒烟和打包校验均通过；打包产物保留在 `dist/mac-arm64/Tavro.app`，未覆盖 `/Applications/Tavro.app`，未推送。

## 1. 一句话结论

三个分支已经全部合入当前集成分支，环境检测面板同时保留了本机 Claude 可用性检查和一键修复前自动备份、单项与全部恢复原配置。三端 TypeScript 检查、改动文件格式与 lint、本地化目录校验、69 项定向测试、4 个视图的真实渲染冒烟以及 109 项 Rust 能力校验全部通过。带三目标 `tavrod-template`、`pg` 与 `mysql2`、NAS 云端配置的签名 macOS arm64 应用已构建并通过验签与包内校验，产物留在工作区等待你查验；本机已安装应用与远端分支均未改动。

## 2. 做完了什么

**三个已审查分支按顺序完整合入。** 合并提交依次为 `367097a27ecc8ff86ec206b27aaa4a3f816de788`（合入 `0c56d5c16cefdab0ef34d0e5b38e05cd0befddd2`，侧边栏账号按需显示不再误隐藏系统默认 Codex / Claude 账号）、`c59948cc312a582522c6fe05ddba3811120eaf31`（合入 `780c9e6c775641ae3441d5c86894d74991e2251e`，环境检测一键修复前自动持久化备份与单项/全部恢复）、`cf693890e54448463eb98658afa088f222ddcb6a`（合入 `86e36a376c2ec6e1ff32eb14bcb1bf397ee89e7b`，本机 Claude 版本与登录检查、账号与代理入口、确认后测试回复并新建对话）。前两次合并无文本冲突，第三次有三个前端文件冲突，已手工合并并额外提交 `78a094b912ea9aa6d5753f6e2208f5351c3d91ef` 同步受保护文案清单。

**环境检测同时保留两套能力，并统一到可还原的修复与恢复入口。** 面板继续通过 `fix()` 执行一键修复并在写入前备份，同时提供检测项旁的「恢复原配置」按钮和底部「一键恢复全部」二次确认；上方新增本机 Claude Code 卡片，显示版本、登录与回复状态，提供重新检查登录、选择模型后二次确认测试回复、验证通过后的「开始 Claude 对话」，以及未就绪时的账号入口与代理和 CLI 安装入口。冲突处理中保留了原有的一键修复按钮与恢复状态，没有引入第二套写入入口，也没有留下未使用的懒加载修复面板代码。相关界面在 `src/renderer/src/components/muyu-environment-check/MuyuEnvironmentCheckPanel.tsx`、`use-muyu-environment-check.ts`、`ClaudeReadinessCard.tsx` 与 `claude-actions.ts`。

**文案与不变量保持完整。** 两个环境检测分支新增的恢复文案与 23 个 Claude 文案键已合并进 11 个语种 locale 与 `en-runtime-required.json`，冲突合并后把一键修复相关说明改回与按钮一致的「一键修复 / One-click fix」措辞。`src/shared/product/tavro-cloud.json` 保持 `authOrigin: "https://auth.pipimoew.asia"` 和 `relayOrigin: "https://relay.pipimoew.asia"`；`config/packaged-runtime-node-modules.cjs` 保留 `pg` 与 `mysql2`；`docs/bug-checklist.md` 保留 `BUG-055` 及既有条目；改动过的前端状态读取只使用 `useAppStore.getState()` 原始读取或既有的原始值 selector，没有新增返回新对象或新数组的 selector。

**签名 macOS arm64 应用已构建并完成包内校验。** 先构建 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标 `tavrod-template`，再执行本地签名构建。产物为 `dist/mac-arm64/Tavro.app`，版本号 `1.4.217-local.1797512100716.78a094b912ea`，主程序、`tavro-rust` 和终端宿主均为 arm64；`codesign --verify --deep --strict` 退出 0，包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一，三目标模板全文件校验通过，`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`，`app.asar` 内云端配置为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。另保留 `dist/Tavro-1.4.217-local.1797512100716.78a094b912ea-arm64-mac.zip` 与 `dist/Tavro-macos-arm64.dmg`。

## 3. 没做完什么

**没有替换 `/Applications/Tavro.app`。** 按交办红线，本次只构建并保留 `dist/mac-arm64/Tavro.app`，没有复制或原子替换到 `/Applications`。已安装应用的 `Info.plist` 校验值保持为 `36a96d659c1993a23548d58dfc7d590e`，版本仍是 `1.4.217-local.1797506564549.91a3d09a88a2`。需要你用新产物验收后再决定是否安装。

**没有执行 `git push`。** 所有合并、清单同步与本报告只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，远端未改动。需要你确认后再推送。

**没有在真实系统上执行一键修复或恢复，也没有在打包后的应用窗口内逐项点击。** 一键修复与恢复的系统写入只通过注入执行器的单元测试验证界面与逻辑，避免修改本机时区、地区、语言和定位服务；四视图验证采用真实组件渲染测试而非打包应用内点击。若要在真实环境验收，需要在打包应用里手动打开环境检测并确认系统授权提示。

## 4. 证据

### 门禁与测试

改动范围共 66 个文件，其中 60 个文本文件（`oxfmt` 实际检查 56 个受支持文件）通过格式检查，39 个代码文件通过 `oxlint --deny-warnings`，均 0 错误 0 警告。Node、Web、CLI 三端类型检查全部退出 0；`en-runtime-required` 目录生成校验与受保护文案清单校验均退出 0，11 个语种均包含全部 136 个 `muyu` 运行时键和 23 个 Claude 键。完整输出见 [三端类型检查](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/typecheck.txt)、[格式与 lint](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/format-lint.txt) 与 [本地化校验](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/localization.txt)。

定向回归覆盖 9 个测试文件共 69 项全部通过，包含侧边栏系统默认账号显示与隐藏、环境检测备份与加固、Claude 可用性检查与模型确认，以及界面上的单项恢复、全部恢复二次确认、加载防重入和失败提示。`tavro-rust` 的 release 二进制、darwin-arm64 预构建二进制与预构建产物三处均输出 109 项能力且 109 项唯一。完整输出见 [定向测试](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/tests-targeted.txt) 与 [Rust 能力](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/rust-capabilities.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts \
  src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx \
  src/main/muyu/environment-check src/shared/muyu/environment-check \
  src/renderer/src/components/muyu-environment-check --maxWorkers=2
```

### 四视图真实渲染冒烟

`workbench-render-smoke.test.tsx` 的 4 项全部通过，覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式。每项都在 `RecoverableRenderErrorBoundary` 内渲染真实组件，并断言错误边界未回退、控制台错误为空、窗口错误与未处理 Promise 拒绝为空，未出现 React #185。完整输出见 [四视图烟雾](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/smoke.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1 --reporter=verbose
```

### 构建与打包校验

模板构建通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件校验，打包阶段以 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 完成本地签名。构建记录见 [模板构建](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/build-template.txt) 与 [macOS 打包](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/build-mac.txt)，签名、版本、架构、模板、依赖与云端配置记录见 [打包校验](assets/2026-12-17-claude-readiness-and-env-restore-merge-package/package-verification.txt)。

产物路径为 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration/dist/mac-arm64/Tavro.app`，版本号 `1.4.217-local.1797512100716.78a094b912ea`，构建对应提交 `78a094b912ea`。界面截图沿用两个分支原有报告中的证据：`docs/reports/2026-12-17-environment-check-one-click-restore.md` 与 `docs/reports/2026-12-17-claude-readiness.md`，本次未新增界面截图。

## 5. 需要你决定的问题

**是否安装本次打包产物。** 产物已验签并通过包内校验，但按红线没有替换已安装应用。选项是保持现状继续用旧版本，或由你用 `dist/mac-arm64/Tavro.app` 替换 `/Applications/Tavro.app` 后重启验收。倾向先在打包应用里手动点一遍环境检测和 Claude 测试回复再替换。

**是否推送本地分支。** 本地分支已有三个合并提交、清单同步提交和本报告提交，远端未改动。选项是推送到远端供 CI 或他人查看，或继续留在本地。倾向在你完成安装包验收后再推送。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、工作区状态、产物签名与版本、模板目标、包内云端配置以及已安装应用未改动。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges 0604803a8..HEAD
git status --short
```

```sh
APP="$PWD/dist/mac-arm64/Tavro.app"
codesign --verify --deep --strict "$APP" && echo codesign_ok
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
file "$APP/Contents/MacOS/Tavro" "$APP/Contents/MacOS/tavro-rust"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets(process.argv[1], ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])" "$APP/Contents/Resources"
node -e "const asar=require('@electron/asar'); const j=JSON.parse(asar.extractFile(process.argv[1],'out/shared/product/tavro-cloud.json').toString('utf8')); console.log(j.authOrigin,j.relayOrigin)" "$APP/Contents/Resources/app.asar"
md5 /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
```

## 7. 参考

- 侧边栏账号修复报告：`docs/reports/2026-12-17-fix-sidebar-account-show-system-codex-claude.md`
- 环境检测一键恢复报告：`docs/reports/2026-12-17-environment-check-one-click-restore.md`
- Claude 可用性检查报告：`docs/reports/2026-12-17-claude-readiness.md`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 环境检测面板：`src/renderer/src/components/muyu-environment-check/MuyuEnvironmentCheckPanel.tsx`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 上一批合入报告：`docs/reports/2026-12-17-wave12-chat-typography-install.md`
- 呈现规范：`docs/reporting.md`

---

全部合并、清单同步、测试证据与本报告已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支；打包产物保留在 `dist/mac-arm64/Tavro.app`，未执行 `git push`，未覆盖 `/Applications/Tavro.app`。
