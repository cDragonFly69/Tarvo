# Antigravity AgentRouter 修复分支打包、四视图冒烟与覆盖安装报告

日期：2026-12-18
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（HEAD `478d44794`，已含 `7e2976cee` / `478d44794` 合入的 Antigravity AgentRouter 直连修复）完成三目标模板构建、签名 macOS arm64 打包、构建前后四视图真实渲染冒烟，并在冒烟全部通过后原子覆盖安装 `/Applications/Tavro.app`
结论：模板与安装包构建成功，签名、Rust 能力、模板、依赖与云端配置校验全部通过；四视图冒烟构建前后各 4/4 通过，零 `ErrorBoundary`、零 React #185、零未捕获 `pageerror`；新版本 `1.4.217-local.1797577796380.478d44794634` 已安装并在隔离配置下成功启动，旧版本主进程未被强杀，未执行 `git push`。

## 1. 一句话结论

集成分支当前 HEAD 已打包为新的签名 macOS arm64 应用并覆盖 `/Applications/Tavro.app`。四视图真实渲染冒烟覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，四项全部通过后才执行安装；安装后版本号、签名、109 项 Rust 能力、三目标模板、`mysql2`/`pg` 依赖、云端地址与包内 Antigravity 网关标记均已复验一致，隔离配置启动 10 秒存活并优雅退出。

## 2. 做完了什么

**三目标模板与签名 arm64 应用已构建。** 先执行 `pnpm run build:tavrod-template --targets linux-x64-glibc,linux-arm64-glibc,darwin-arm64`，三个目标全部构建并通过模板校验；随后以 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac`，产物为 `dist/mac-arm64/Tavro.app`，版本号 `1.4.217-local.1797577796380.478d44794634`。

**构建产物校验全部通过。** 构建目录 `codesign --verify --deep --strict` 退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64；`tavro-rust capabilities` 输出 109 项且 109 项唯一；三目标模板校验通过；`Contents/Resources/node_modules` 含 `mysql2` 与 `pg`；`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。主进程打包块 `out/main/chunks/native-chat-edit-patch-files-wZ9cUyPE.js` 已核对包含 `agentrouter.org` 与 `ps.air-outer.com` 网关标记，渲染包 `worktree-card-compact-agent-row-DXICCa7U.js` 仍保留 `size-[18px]` 与 `bg-transparent`。

**四视图冒烟构建前后各通过一次。** `workbench-render-smoke.test.tsx` 在构建前与构建后分别运行，两次均 4/4 通过，覆盖 Bot 主聊天、文件夹工作区、普通项目会话和 TCode 模式。每项都在错误边界内渲染真实组件，断言未回退到 `ErrorBoundary`、未出现 React #185、控制台错误为空、窗口 `error` 与未处理 Promise 拒绝为空，满足安装前硬性门槛。

**冒烟通过后完成原子覆盖安装。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging` 并先验签、核对暂存版本与构建版本一致，再通过两次重命名原子替换 `/Applications/Tavro.app`，旧备份与暂存目录已清理，`/Applications` 下无残留临时目录。

**安装后校验与隔离启动完成。** 安装目录 `codesign`、版本号、109/109 能力、三目标模板、`mysql2`/`pg`、云端地址、Antigravity 网关标记与透明图标类均已复验一致。以临时 `--user-data-dir` 隔离配置并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动新包，主进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 与临时 profile 已清理。

## 3. 没做完什么

**没有强制退出正在运行的旧版本 Tavro 主进程。** 安装前已存在旧版本主进程 PID 53656 与旧 daemon PID 53536（旧包 `1.4.217-local.1797576272881.6d007f527eca`），覆盖安装未影响其运行。需要你自行按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会实际生效。

**没有在打包后的 Electron 图形窗口内人工点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试完成，包内验证通过签名、版本、模板与 `app.asar` 代码标记核对，未做人工目视逐项验收。

**没有执行 `git push`。** 本次报告与证据仅提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未改动远端。

## 4. 证据

### 四视图冒烟

构建前与构建后两次运行均为 1 个测试文件、4 项全部通过。完整输出见 [构建前冒烟](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/smoke-pre.txt) 与 [构建后冒烟](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/smoke-post.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1 --reporter=verbose
```

### 构建与安装校验

模板构建三目标通过，安装包版本为 `1.4.217-local.1797577796380.478d44794634`。构建目录与安装目录校验结果一致，安装采用同卷暂存验签后两次重命名原子替换。完整记录见 [模板构建记录](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/build-template.txt)、[打包日志](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/build-mac.txt)、[构建产物校验](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/package-verification.txt)、[安装过程](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/install.txt)、[安装后校验](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/installed-verification.txt) 与 [隔离配置启动校验](assets/2026-12-18-antigravity-agentrouter-package-smoke-install/installed-launch-isolated.txt)。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你退出正在运行的旧版本 Tavro 进程并重新打开，即可使用新安装的构建。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核安装版本、签名、模板目标、Rust 能力、旧进程与包内 Antigravity 网关标记。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
git log --oneline -3
git status --short
ps -axo pid,etime,command | grep "/Applications/Tavro.app/Contents/MacOS/Tavro" | grep -v grep
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const asar=require('@electron/asar'); const p='/Applications/Tavro.app/Contents/Resources/app.asar'; const files=asar.listPackage(p).filter(f=>f.startsWith('/out/main/')&&f.endsWith('.js')); const hits=[]; for(const f of files){const s=asar.extractFile(p,f.slice(1)).toString('utf8'); if(s.includes('agentrouter.org')&&s.includes('ps.air-outer.com')) hits.push(f);} console.log(hits)"
```

## 7. 参考

- 上一个打包与重装报告：`docs/reports/2026-12-18-sidebar-icon-merge-package.md`
- AgentRouter 直连修复与合入报告：`docs/reports/2026-12-18-antigravity-agentrouter-direct.md`、`docs/reports/2026-12-18-antigravity-agentrouter-merge-gates.md`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 呈现规范：`docs/reporting.md`

---

打包、冒烟、覆盖安装与报告均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
