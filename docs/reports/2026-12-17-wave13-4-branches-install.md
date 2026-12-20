# 第十三批（Wave 13）Worker 额度智能切换合入、四视图渲染冒烟与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 以 `--no-ff` 合入 `191595c5b`（Worker 额度不足三档智能切换策略与交互式选择卡片），完成冲突与不变量核查、三端类型检查、格式与 lint、本地化与 RPC 目录校验、17 个关联测试文件 85 项、四视图真实渲染挂载冒烟、三目标 `tavrod-template` 构建与签名 arm64 打包，并原子替换 `/Applications/Tavro.app`
结论：目标分支无冲突合入，四个既有交付能力与全部不变量保持完整，全部门禁和四视图冒烟在覆盖安装前全部通过；带三目标模板、`pg`/`mysql2` 与 NAS 云端配置的新签名应用已原子安装并复验，旧进程未被强杀，临时产物已清理，未执行 `git push`。

## 1. 一句话结论

`cDragonFly69/feat-worker-quota-smart-switch-and-picker` 的两次提交（`8ae0be183` 与 `191595c5b`）已通过合并提交 `3a590e16f466798596cc31333c8fdbffa1c80db7` 以 `--no-ff` 合入当前集成分支，合并过程没有文本冲突。三端 TypeScript 检查、60 个改动文本文件格式检查、47 个改动代码文件 `oxlint --deny-warnings`、RPC 目录与本地化校验、17 个测试文件 85 项、四视图真实渲染冒烟 4 项以及 `tavro-rust` 109/109 能力核验全部通过。新的签名 macOS arm64 应用（版本 `1.4.217-local.1797512620923.3a590e16f466`）已原子替换到 `/Applications/Tavro.app`，正在运行的旧进程 PID 31668 未被强杀，需要你按 `Cmd + Q` 退出后重新打开才会运行新版本。

## 2. 做完了什么

**Worker 额度智能切换与自由选择卡片已完整合入。** 合并后主分支同时保留本次新增的三档切换策略（智能切换、总是自动切换、总是提醒我选）、设置页策略开关、后端 `bots.items.owner.quotaSwitch` 交接/等待/停止接口、交互式推荐与自由选择卡片及其在事项、子会话和工作者行的挂载，以及 11 个语种的 `bots.quotaFallback.*`、`bots.quotaSwitch.*` 与设置页文案。合并无文本冲突，未做额外语义改写。

**四类既有交付与红线不变量逐一核查通过。** `src/shared/product/tavro-cloud.json` 保持 `authOrigin: "https://auth.pipimoew.asia"` 与 `relayOrigin: "https://relay.pipimoew.asia"`；`config/packaged-runtime-node-modules.cjs` 保留 `pg` 与 `mysql2`；`docs/bug-checklist.md` 保留 `BUG-055`（系统默认 Codex / Claude 账号可见性）；环境检测一键恢复的备份、恢复与 `ClaudeReadinessCard` 可用性检查文件均仍在仓库中，未被本次合并移除。

**改动范围的选择器没有新增对象或数组返回。** 触及的 Zustand 读取只包括 `activeWorktreeId`、`settingsSearchQuery`、`settings` 与 `rateLimits` 原始引用、`agentStatusByPaneKey` 中的状态字符串，以及返回字符串联合类型的 `resolveWorkerQuotaSwitchPolicy(state.settings)`；没有新增返回每次渲染新建对象或数组的 selector，也没有新增 `useSyncExternalStore`，不存在 React #185 风险。

**全量门禁在合并提交上通过。** Node、Web、CLI 三端类型检查全部退出 0；60 个改动文本文件通过 `oxfmt --check`，47 个改动代码文件通过 `oxlint --deny-warnings`（0 错误 0 警告）；RPC 参数目录校验、受保护文案清单校验与 `en-runtime-required.json` 目录校验均退出 0。`en-runtime-required` 覆盖 3167 条英文条目，提示 214 条已随包发布但不再必需的既有冗余条目，属于无害提示。完整输出见 [三端类型检查](assets/2026-12-17-wave13-4-branches-install/typecheck.txt)、[格式与 lint](assets/2026-12-17-wave13-4-branches-install/format-lint.txt) 与 [RPC 与本地化校验](assets/2026-12-17-wave13-4-branches-install/localization.txt)。

**定向回归与 Rust 能力核验通过。** 17 个关联 Vitest 测试文件 85 项全部通过，覆盖策略决策、后端交接与并发互斥、等待续跑、卡片与目录交互、事项工作者行挂载和设置页策略开关。`tavro-rust` 的 release 二进制、darwin-arm64 预构建二进制与预构建产物三处均输出 109 项能力且 109 项唯一。完整输出见 [定向测试](assets/2026-12-17-wave13-4-branches-install/tests-targeted.txt) 与 [Rust 能力](assets/2026-12-17-wave13-4-branches-install/rust-capabilities.txt)。

**四视图真实渲染挂载冒烟在覆盖安装前通过。** `workbench-render-smoke.test.tsx` 的 4 项全部通过，覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式。每项都在 `RecoverableRenderErrorBoundary` 内渲染真实组件，断言错误边界未回退、控制台错误为空、窗口 `error` 与未处理 Promise 拒绝（`unhandledrejection`）为空，未出现 React #185。完整输出见 [四视图烟雾](assets/2026-12-17-wave13-4-branches-install/smoke.txt)。

**签名版 macOS arm64 应用已构建、验证并原子安装。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标构建 `tavrod-template` 并通过全文件哈希校验，再将 `DEVELOPER_DIR` 指向 `/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac`。构建版本为 `1.4.217-local.1797512620923.3a590e16f466`，构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64；安装包内三目标模板校验通过，`tavro-rust capabilities` 为 109/109，`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`，`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。安装时用 `ditto` 复制到 `/Applications` 同卷暂存目录并先验签，再通过两次重命名完成原子替换，新包复验通过后才删除旧备份。

**临时产物已清理，旧进程未被强杀。** 工作区 `dist/`、`out/tavrod-template`、`out/.tavrod-template-build` 与 `out/.tavrod-template-targets.json` 已删除，`/Applications` 下只保留一份 `/Applications/Tavro.app`。安装前后旧进程 PID 31668 一直在运行，未执行任何强杀操作；也未执行 `git push`。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 安装时 PID 31668 仍运行旧版本 `1.4.217-local.1797506564549.91a3d09a88a2`，需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**没有在打包后的 Electron 窗口内逐视图点击验收。** 本轮验证包含四视图挂载冒烟、85 项定向单元测试以及安装包静态校验，不包含在打包应用里逐项点击聊天视图或触发真实额度耗尽的端到端操作。

**没有执行 `git push`。** 按任务要求仅在本地分支提交了合并提交与本报告，远端未改动。

## 4. 证据

### 门禁与测试

三端类型检查全部退出 0；60 个改动文本文件通过 `oxfmt --check`，47 个改动代码文件通过 `oxlint --deny-warnings`；RPC 参数目录、受保护文案与运行时英文目录校验全部退出 0；17 个测试文件 85 项全部通过；四视图烟雾 4 项全部通过；`tavro-rust` 三处二进制均为 109 项能力且 109 项唯一。完整记录见 [类型检查](assets/2026-12-17-wave13-4-branches-install/typecheck.txt)、[格式与 lint](assets/2026-12-17-wave13-4-branches-install/format-lint.txt)、[RPC 与本地化](assets/2026-12-17-wave13-4-branches-install/localization.txt)、[定向测试](assets/2026-12-17-wave13-4-branches-install/tests-targeted.txt)、[四视图烟雾](assets/2026-12-17-wave13-4-branches-install/smoke.txt) 与 [Rust 能力](assets/2026-12-17-wave13-4-branches-install/rust-capabilities.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 构建与安装

新包版本为 `1.4.217-local.1797512620923.3a590e16f466`，构建源码提交为合并提交 `3a590e16f466`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验；`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`；`app.asar` 内 `tavro-cloud.json` 的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用；工作区 `dist/` 与模板构建产物已清理；旧进程 PID 31668 未被强杀。完整记录见 [打包与安装校验](assets/2026-12-17-wave13-4-branches-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave13-4-branches-install/build-template.txt) 与 [打包日志](assets/2026-12-17-wave13-4-branches-install/build-mac.txt)。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你自行重启应用让新版本生效。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址、打包依赖与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges 37088ae90..HEAD
git status --short
pgrep -fl "/Applications/Tavro.app/Contents/MacOS/Tavro"
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
node -e "const m=require('/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json'); console.log(Object.keys(m.targets))"
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('/Applications/Tavro.app/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
ls /Applications/Tavro.app/Contents/Resources/node_modules/mysql2/package.json /Applications/Tavro.app/Contents/Resources/node_modules/pg/package.json
node -e "const asar=require('@electron/asar'); const j=JSON.parse(asar.extractFile('/Applications/Tavro.app/Contents/Resources/app.asar','out/shared/product/tavro-cloud.json').toString('utf8')); console.log(j.authOrigin,j.relayOrigin)"
```

## 7. 参考

- 分支交付报告：`docs/reports/2026-12-17-worker-quota-smart-switch-and-picker.md`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 上一批合入报告：`docs/reports/2026-12-17-claude-readiness-and-env-restore-merge-package.md`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
