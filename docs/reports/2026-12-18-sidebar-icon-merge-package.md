# 侧边栏透明会话图标合入、四视图冒烟与 macOS arm64 打包重装报告

日期：2026-12-18
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 以 `--no-ff` 合入已审查的 `cDragonFly69/feat-sidebar-agent-icon-t3code-transparent`（提交 `efc92e12c`、`68772d74c`），完成门禁复核、四视图真实渲染冒烟、三目标模板与签名 macOS arm64 打包，并原子覆盖安装 `/Applications/Tavro.app`
结论：分支无冲突合入，单测、Web 类型检查、格式与 lint、四视图冒烟全部通过；新签名应用版本 `1.4.217-local.1797576272881.6d007f527eca` 已安装并完成包内与启动验证，正在运行的旧版本进程未被强杀，未执行 `git push`。

## 1. 一句话结论

侧边栏会话行与紧凑摘要的 T3 Code 风格纯透明品牌图标已合入集成分支，合并提交为 `6d007f527`。改动涉及的头像与图标栈测试、Web 类型检查、`oxfmt` 与 `oxlint` 全部通过，四视图真实渲染冒烟 4 项全部通过且没有 `ErrorBoundary`、`React #185` 或未捕获 `pageerror`。新构建的签名 macOS arm64 应用已替换 `/Applications/Tavro.app`，版本与构建一致，包内代码确认包含 18px 透明槽位与 14px 图标，并在隔离配置下成功启动运行 10 秒后优雅退出。

## 2. 做完了什么

**透明图标分支已无冲突合入。** 当前分支原处于 `26eac1928` 且工作树干净，待合入分支正好基于该提交，合并过程没有文本冲突，也没有额外改写。合并提交 `6d007f527` 同时带入 `efc92e12c` 的源码改动与测试夹具，以及 `68772d74c` 的报告和截图证据。

**门禁与定向回归全部通过。** 3 个相关测试文件共 7 项测试全部通过，覆盖 `CompactAgentBrandAvatar.test.tsx`、`IconStack.test.tsx` 与 `worktree-card-compact-agents.test.tsx`。Web TypeScript 类型检查退出 0；6 个改动源文件通过 `oxfmt --check`，并通过 `oxlint --deny-warnings`（0 错误 0 警告）。

**四视图真实渲染冒烟通过。** `workbench-render-smoke.test.tsx` 的 4 项全部通过，覆盖 Bot 主聊天、文件夹工作区、普通项目会话和 TCode 模式；每项均在 `RecoverableRenderErrorBoundary` 内渲染真实组件，断言错误边界未回退、控制台错误为空、窗口 `error` 与未处理 Promise 拒绝为空，未出现 React #185。冒烟在构建前与构建后各执行一次，均 4/4 通过。

**新签名 macOS arm64 应用已构建并校验。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标重建 `tavrod-template`，再执行 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm run build:mac`。产物版本为 `1.4.217-local.1797576272881.6d007f527eca`，构建源码提交 `6d007f527eca`。构建目录 `codesign --verify --deep --strict` 退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64；`tavro-rust capabilities` 为 109 项且 109 项唯一；三目标模板校验通过；`Contents/Resources/node_modules` 含 `mysql2` 与 `pg`；`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。包内渲染 bundle `worktree-card-compact-agent-row-DXICCa7U.js` 已核对包含 `size-[18px]` 与 `bg-transparent`，不再包含旧的 `border-border/60 bg-card/85 shadow-2xs` 头像卡片类。

**覆盖安装与安装后验证完成。** 四视图冒烟通过后，用 `ditto` 复制到 `/Applications` 同卷暂存目录并先验签，再通过两次重命名原子替换 `/Applications/Tavro.app`。安装后 `codesign`、版本号、三目标模板、`tavro-rust` 109/109、`mysql2`/`pg`、云端地址与包内透明图标类均已复验一致，旧备份已清理。安装前已有一个旧版本主进程 PID 59408（13:38 启动，旧包 `1.4.217-local.1797517751177.aeb17229d930`），替换过程中未被强杀且仍在运行。首次尝试启动新包时因单实例锁交接给该旧进程而退出；随后使用临时 `--user-data-dir` 隔离配置并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动新包，进程存活 10 秒，日志显示正常初始化，`TERM` 后干净退出，临时目录与派生 daemon 已清理。

## 3. 没做完什么

**没有强制退出正在运行的旧版本 Tavro 进程。** PID 59408 仍是安装前的旧版本进程，需要你自行按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行；本次未执行任何强杀操作。

**没有在打包后的 Electron 窗口里人工点击四视图。** 四视图冒烟使用仓库内的真实组件渲染测试，包内验证通过签名、版本、模板与 `app.asar` 代码标记完成，没有在图形窗口里逐项点击侧边栏图标做人工目视验收。

**没有执行 `git push`。** 合并提交、报告与证据仅提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，远端未改动。

## 4. 证据

### 合入与门禁

合并提交为 `6d007f527`，其父提交为 `26eac1928` 与 `68772d74c`。单测 3 文件 7 项通过；Web 类型检查退出 0；格式与 lint 退出 0；四视图冒烟 4 项通过。完整输出见 [Web 类型检查](assets/2026-12-18-sidebar-icon-merge-package/typecheck.txt)、[格式与 lint](assets/2026-12-18-sidebar-icon-merge-package/format-lint.txt)、[定向测试](assets/2026-12-18-sidebar-icon-merge-package/tests-targeted.txt) 与 [四视图冒烟](assets/2026-12-18-sidebar-icon-merge-package/smoke.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/sidebar/workspace-card/activity/CompactAgentBrandAvatar.test.tsx \
  src/renderer/src/components/IconStack.test.tsx \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx \
  --maxWorkers=2
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1 --reporter=verbose
```

### 构建、安装与启动校验

新包版本与构建源码提交均为 `1.4.217-local.1797576272881.6d007f527eca` / `6d007f527eca`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；三目标模板、`tavro-rust` 109/109、`mysql2`/`pg`、云端地址与包内透明图标类全部核对通过。安装采用同卷暂存目录验签后两次重命名原子替换，`/Applications` 下只保留 `/Applications/Tavro.app`。完整记录见 [模板构建记录](assets/2026-12-18-sidebar-icon-merge-package/build-template.txt)、[打包日志](assets/2026-12-18-sidebar-icon-merge-package/build-mac.txt)、[打包与安装校验](assets/2026-12-18-sidebar-icon-merge-package/package-verification.txt) 与 [隔离配置启动校验](assets/2026-12-18-sidebar-icon-merge-package/installed-launch-isolated.txt)。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

### 截图

透明图标改造前后的品牌矩阵与真实卡片截图由原交付分支生成并随本次合并带入，保存在 `docs/reports/assets/2026-12-18-sidebar-agent-icon-t3code-transparent/`；详见 `docs/reports/2026-12-18-sidebar-agent-icon-t3code-transparent.md`。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你退出正在运行的旧版本 Tavro 进程并重新打开，即可使用新安装的构建。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、安装版本、签名、模板目标、Rust 能力与包内透明图标标记。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
git log --oneline --merges -1
git status --short
ps -axo pid,etime,command | grep "/Applications/Tavro.app/Contents/MacOS/Tavro"
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const asar=require('@electron/asar'); const files=asar.listPackage('/Applications/Tavro.app/Contents/Resources/app.asar').filter(f=>f.includes('renderer/assets/worktree-card-compact-agent-row-')); const s=asar.extractFile('/Applications/Tavro.app/Contents/Resources/app.asar', files[0].replace(/^\//,'')).toString('utf8'); console.log('size18='+s.includes('size-[18px]'),'transparent='+s.includes('bg-transparent'),'oldCard='+s.includes('border-border/60 bg-card/85 shadow-2xs'))"
```

## 7. 参考

- 图标改造交付报告：`docs/reports/2026-12-18-sidebar-agent-icon-t3code-transparent.md`
- 上一批合入与打包报告：`docs/reports/2026-12-17-chat-motion-contrast-merge-package.md`、`docs/reports/2026-12-17-wave13-4-branches-install.md`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 呈现规范：`docs/reporting.md`

---

合并、验证、安装与报告均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
