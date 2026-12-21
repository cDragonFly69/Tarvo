# 第十七批（Wave 17）合入、四视图真实渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 合入已通过审查的 `cDragonFly69/feat-restore-agy-phase1-and-fix-history`，补齐 Wave 17 本地更新日志，完成门禁、定向测试、构建前后四视图真实渲染冒烟、签名 macOS arm64 打包、原子覆盖安装与隔离启动验证
结论：分支已无冲突合入，反回归测试与构建前后四视图冒烟全部通过；新签名 arm64 应用已原子覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797834853482.d15c74d8d417`，隔离 profile 启动存活 10 秒后优雅退出，用户当前主进程 PID 11366 未被触碰，未执行 `git push`。

## 1. 一句话结论

合入、验证、签名打包和覆盖安装都已完成，新版可以正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**已审查分支已无冲突合入，既有修复完整保留。** 集成主分支从 `c056f625e` 以 `--no-ff` 合入 `9e64b5d1e`，合入提交为 `0fbc6c3aae6bcadf1550a6f79ab7f6fa93890b73`。合入后 `854651f3f`（`BUG-058` Antigravity 统一登录凭据槽位与过期头像保护）与 `9e64b5d1e` 的祖先检查均返回 0，Wave 16 的更新日志与全部改动未被回退。核对记录见[合并核对](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/merge-summary.txt)。

**Antigravity 初版界面与历史活动修复已进入源码与安装包。** 恢复了 2026-12-07 初版 Antigravity 聊天 UI，并把 `antigravity-cli`、`agy` 映射到同一经典界面；历史多段活动行改为各自显示独立耗时，只有活跃尾行保留运行中动画，修复 `BUG-061`。`src/renderer/src/data/local-changelog.ts` 顶部新增 Wave 17 条目，同步更新 `StartupChangelogCard.test.tsx` 与 `startup-changelog-model.test.ts` 的首条批次断言，本地提交为 `d15c74d8d417dedb1493e8eebc7ebcf08fbed63a`，也是本次打包所用源码提交。

**静态门禁、定向测试与四视图冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；29 个改动文件的 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0。定向 Vitest 共 31 个文件 217 项全部通过，覆盖 `src/main/antigravity` 与 `src/main/antigravity-usage` 下的 `BUG-058` 回归、8 个原生聊天核心测试文件、更新日志测试与 `workbench-render-smoke.test.tsx`；其中 `BUG-058` 相关用例验证统一槽位保存新登录并双向切换、账号切换与重启后头像持久化，`BUG-061` 相关用例验证 Claude/Codex/DeepSeek 历史分段各自显示 `2s`/`3s`/`4s` 且仅活跃尾行计时、残留 `running` 被清除、Antigravity 经典历史行保持 settled。四视图真实渲染冒烟在构建前和构建后各执行一次，4 项全部覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，均无 `ErrorBoundary`、无 React `#185`、无未捕获 `pageerror`。输出见[类型检查](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/static-checks-tc.txt)、[格式与 lint](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/static-checks-lint-fmt.txt)、[定向测试](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/smoke-pre.txt)与[构建后冒烟](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/smoke-post.txt)。

**签名 arm64 应用已完成构建与校验。** 使用 Node 24.22.3、pnpm 12.18.0 和 Xcode 执行 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm run build:mac --dir --arm64 --publish never`，构建退出 0，产物版本为 `1.4.217-local.1797834853482.d15c74d8d417`。构建产物 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109/109，三目标模板、`mysql2`/`pg` 与云端地址 `https://auth.pipimoew.asia`、`https://relay.pipimoew.asia` 均核对通过。`app.asar` 的渲染器分块 `out/renderer/assets/App-jkukYaA3.js` 包含 `data-startup-changelog-card` 以及 `Wave 17` / `wave-17` 本地日志标记；`out/renderer/assets/integration-status-pill-CoVSC9WU.js` 与共享样式包含 `data-antigravity-command-card`、`data-antigravity-file-pill`，`out/shared/native-chat/agent-runtime.js` 包含 `antigravity-cli` 映射。`app.asar` SHA-256 为 `12f87de5f6c51094e576a5657c127cce91ea3048c850f61abe48bc18e909f4b0`。记录见[打包摘要](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/build-mac.txt)、[完整构建日志](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/build-mac-full.txt)、[构建产物校验](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/package-verification.txt)与[包内标记](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/asar-markers.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave17`，验签并核对 `app.asar` SHA-256 与源构建一致后，通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arm64、109/109 Rust 能力、三目标模板、`mysql2`/`pg`、云端地址、包内 Antigravity 与 Wave 17 标记以及 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户既有主进程 PID 11366 全程保持运行。记录见[安装过程](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/install.txt)、[安装后校验](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 11366 仍在运行旧版本 `1.4.217-local.1797831507576.a01a5d07f84b`；为避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、云端地址、包内标记与 `app.asar` SHA-256 完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合入提交、本地更新日志、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

合入提交为 `0fbc6c3aae6bcadf1550a6f79ab7f6fa93890b73`，补齐 Wave 17 更新日志后的打包源码提交为 `d15c74d8d417dedb1493e8eebc7ebcf08fbed63a`。`tc:node` 与 `tc:web` 均退出 0，29 个改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 退出 0；31 个定向测试文件 217 项全部通过，其中包含 `workbench-render-smoke.test.tsx` 4/4；四视图冒烟在构建前后各 4/4 通过。上述测试与冒烟属于进程内/测试运行时验证，不替代图形窗口人工点击。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/antigravity \
  src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/p3-mixed-history-regression.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx \
  src/renderer/src/assets/idle-animation-budget.test.ts \
  src/renderer/src/components/native-chat/markdown/native-chat-markdown-file-links.test.tsx \
  src/renderer/src/components/maintenance/update-card/StartupChangelogCard.test.tsx \
  src/renderer/src/components/maintenance/update-card/startup-changelog-model.test.ts \
  src/renderer/src/components/maintenance/update-card/startup-changelog-policy.test.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

### 构建、安装与启动

最终安装版本为 `1.4.217-local.1797834853482.d15c74d8d417`，构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0，`app.asar` SHA-256 均为 `12f87de5f6c51094e576a5657c127cce91ea3048c850f61abe48bc18e909f4b0`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户主进程 PID 11366 未被触碰。签名与包内标记校验证明安装包内容，隔离启动只证明进程能够启动并干净退出。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install.md`
- Antigravity 初版界面与历史活动修复报告：`docs/reports/2026-12-21-restore-antigravity-phase1-and-fix-history-steps.md`
- 防回归清单：`docs/bug-checklist.md`
- 内置本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
