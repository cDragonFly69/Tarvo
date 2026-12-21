# 第十九批（Wave 19）历史思考块活跃态收口与 Antigravity 透明文件胶囊合入、四视图渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 依次合入 2 个已通过独立只读审查的分支，整理 `docs/bug-checklist.md` 编号为 `BUG-067`，补齐 Wave 19 本地更新日志，完成门禁、定向测试、构建前后四视图真实渲染冒烟、签名 macOS arm64 打包、原子覆盖安装与隔离启动验证
结论：2 个分支已干净合入，Wave 18（`b955e1e31`）及更早改动完整保留；门禁、定向测试与构建前后四视图冒烟全部通过；新签名 arm64 应用已原子覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797844198086.fd6459ef53df`，隔离 profile 启动存活 10 秒后优雅退出，用户当前主进程 PID 8981 未被触碰，未执行 `git push`。

## 1. 一句话结论

历史思考块残留运行中动效与 Antigravity 文件胶囊两个修复已经合入、验证并覆盖安装，新版本可以正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**2 个已审查分支已依次合入，既有修复完整保留。** 集成主分支以 `--no-ff` 先合入 `34f644cbe`（合入提交 `7a21ecde8`），再合入 `9667726ef`（合入提交 `a9eb0f031`），两处合入均干净无冲突。`docs/bug-checklist.md` 中新增的历史思考块活跃态条目已位于 `BUG-066` 之后并编号为 `BUG-067`，全表无重复编号；`854651f3f`（`BUG-058`）、`c056f625e`（Wave 16）、`6fd6093fc`（Wave 17）与 `b955e1e31`（Wave 18）的祖先检查均返回 0。合入记录见[合并核对](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/merge-summary.txt)。

**Wave 19 更新日志已写入并同步测试。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `wave-19` 条目，覆盖「历史思考块活跃态收口（`BUG-067`）」与「Antigravity 文件胶囊方案 A 极简透明无底色」；`StartupChangelogCard.test.tsx` 与 `startup-changelog-model.test.ts` 的首条批次断言同步更新，提交为 `fd6459ef5`。合入后最终 HEAD 为 `fd6459ef53dfa7c4a2dac57a355b201e886c6cd4`，打包所用源码提交为 `fd6459ef53df`。

**静态门禁、定向测试与四视图真实渲染冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；19 个改动代码文件 `oxlint --deny-warnings` 退出 0；19 个改动文件 `oxfmt --check` 退出 0。定向 Vitest 共 15 个测试文件 117 项全部通过，包含 `antigravity-phase1.test.tsx`、`native-chat-history-activity.test.tsx`、`use-native-chat-work-run.performance.test.tsx`、`StartupChangelogCard.test.tsx`、`startup-changelog-model.test.ts`、`startup-changelog-policy.test.ts`、`NativeChatReasoningRow.performance.test.tsx`、`DeepSeekActivity.test.tsx`、`native-chat-thinking-style.test.tsx` 与 `workbench-render-smoke.test.tsx` 4/4 等。四视图真实渲染冒烟在构建前与构建后各执行一次，每次 4 项全部通过，均覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，断言零 `ErrorBoundary`、零 React `#185`、零未捕获 `pageerror`。输出见[类型检查](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/tc-node.txt)、[类型检查 web](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/tc-web.txt)、[lint](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/oxlint.txt)、[格式检查](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/oxfmt-check.txt)、[定向测试](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/smoke-pre.txt)与[构建后冒烟](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/smoke-post.txt)。

**签名 arm64 应用已完成构建与包内校验。** 使用 Node 24.22.3、pnpm 12.18.0 执行 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm run build:mac --dir --arm64 --publish never`，最终构建退出 0，产物版本为 `1.4.217-local.1797844198086.fd6459ef53df`。前两次构建因会话代理下载 Electron 45.4.1 归档超时或校验文件拉取失败而未完成，均未产出可用应用；第三次改用本机临时 HTTP 镜像提供 Wave 18 留下的同一份官方 Electron 归档（SHA-256 为 `d080c3b05a01bd16137f2c12ab9ebf083c577757fe846844ba325bafa8e8bdf4`，主程序与 Electron Framework 二进制哈希与 `node_modules/electron/dist` 完全一致）后构建通过，失败日志保留在[首次尝试](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/build-mac-attempt1-full.txt)与[二次尝试](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/build-mac-attempt2-full.txt)。构建产物 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109/109，三目标模板、`mysql2`/`pg` 均核对通过。`app.asar` SHA-256 为 `e7adb49d533cb3d8d3c457f668f8d3701561dea10774b7415339b98d6604b1b1`；包内 `App-ZbM4YfEM.js` 包含 `data-startup-changelog-card`、`Wave 19`、`wave-19` 与 `BUG-067`，`integration-status-pill-C7WVe1zX.js` 包含 `data-native-chat-reasoning-state`、`data-native-chat-reasoning-id`、`data-native-chat-turn-activity` 与 `data-native-chat-provider-failure`，`NativeChatCodeBlock-D-PvqwJz.js` 与样式文件包含 `data-antigravity-file-pill`，`App-ZbM4YfEM.js` 仍包含 `data-sidebar-bot-provider-icon`；云端地址 `https://auth.pipimoew.asia`、`https://relay.pipimoew.asia` 均在包内。记录见[打包摘要](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/build-mac.txt)、[完整构建日志](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/build-mac-full.txt)、[构建产物校验](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/package-verification.txt)与[包内标记](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/asar-markers.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave19`，验签并核对 `app.asar` SHA-256 与源构建一致后，通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arm64、109/109 Rust 能力、三目标模板、`mysql2`/`pg` 与 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出，派生 daemon（PID 56880）已清理，临时 profile 已删除；用户既有主进程 PID 8981 全程保持运行，未发送任何终止信号。记录见[安装过程](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/install.txt)、[安装后校验](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 8981 仍在运行旧版本 `1.4.217-local.1797840335368.93370d9ef5ed`；为避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、包内标记与 `app.asar` SHA-256 完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合入提交、本地更新日志、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

合入提交为 `7a21ecde8` 与 `a9eb0f031`，补齐 Wave 19 更新日志的源码提交为 `fd6459ef5`，即打包所用提交。`tc:node` 与 `tc:web` 均退出 0，19 个改动代码文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0；15 个定向测试文件 117 项全部通过，其中 `workbench-render-smoke.test.tsx` 4/4；四视图冒烟在构建前后各 4/4 通过。上述测试与冒烟属于进程内/测试运行时验证，不替代图形窗口人工点击。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

### 构建、安装与启动

最终安装版本为 `1.4.217-local.1797844198086.fd6459ef53df`，构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0，`app.asar` SHA-256 均为 `e7adb49d533cb3d8d3c457f668f8d3701561dea10774b7415339b98d6604b1b1`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户主进程 PID 8981 未被触碰。签名与包内标记校验证明安装包内容，隔离启动只证明进程能够启动并干净退出。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-21-wave18-eight-features-and-fixes-install.md`
- 修复分支报告：`docs/reports/2026-12-21-fix-historical-reasoning-row-liveness.md`、`docs/reports/2026-12-21-agy-transparent-file-chips-plan-a.md`
- 防回归清单：`docs/bug-checklist.md`
- 内置本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
