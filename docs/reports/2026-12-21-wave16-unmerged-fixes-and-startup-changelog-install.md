# 第十六批（Wave 16）统一合入、四视图真实渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 合入 3 个已审查分支，补齐防回归清单与 Wave 16 本地更新日志，完成门禁、定向测试、构建前后四视图真实渲染冒烟、签名 macOS arm64 打包、原子覆盖安装与隔离启动验证
结论：3 个分支已无冲突合入，防回归条目与 Wave 16 本地更新日志已补齐，门禁、定向测试与构建前后四视图冒烟全部通过；新签名 arm64 应用已原子覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797831507576.a01a5d07f84b`，隔离 profile 启动存活 10 秒后优雅退出，用户当前主进程 PID 11366 未被触碰，未执行 `git push`。

## 1. 一句话结论

合入、验证、签名打包与覆盖安装都已完成，新版可以正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**3 个已审查分支已无冲突合入。** 集成主分支从 `e456a7acd` 依次 `--no-ff` 合入 `bd2d4672d`（保留 Claude 显式网络模式）、`708ace77d`（子会话关闭页绑定与 `retired` 布局处理）和 `4f6d56a16`（启动更新日志卡片），3 个分支提交的祖先检查均返回 0。合入提交分别为 `b75b2b74b`、`b6a00cf91` 与 `113bd23e7`；随后补齐清单与日志的本地提交为 `a01a5d07f84b81e8b42c0335a3ed3a4c5d7ab963`，也是本次打包所用源码提交，报告与证据在此之后单独本地提交。核对记录见[合并核对](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/merge-summary.txt)。

**防回归清单与内置更新日志已补齐。** `docs/bug-checklist.md` 末尾新增 `BUG-059`（Claude 显式网络模式启动被覆盖）与 `BUG-060`（子会话关闭页绑定与无布局处理），位于第二十二节；`src/renderer/src/data/local-changelog.ts` 顶部新增 Wave 16 条目，包含上述 2 个修复与启动更新日志卡片功能。同步更新 3 个测试文件中对最新日志批次的断言，使 Wave 16 成为内置日志第一条。

**启动更新日志卡片与网络模式修复已进入签名安装包。** `app.asar` 的渲染器分块 `out/renderer/assets/App-CIYBoOfX.js` 包含 `data-startup-changelog-card`、策略键 `tavro.startupChangelogPresentation.v1` 以及 `Wave 16` / `wave-16` 本地日志标记；主进程分块中旧的启动迁移日志 `[managed-network] failed to restore Claude proxy route` 出现 0 次，新的 `inherit` 降级日志出现 1 次。核对记录见[包内标记](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/asar-markers.txt)。

**静态门禁、定向测试与四视图冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；24 个改动文件的 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0；定向 Vitest 共 30 个文件 148 项全部通过，覆盖启动更新日志、网络模式、子会话关闭页、侧栏与设置页关联测试。四视图真实渲染冒烟在构建前和构建后各执行一次，4 项全部覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，均无 `ErrorBoundary`、无 React `#185`、无未捕获 `pageerror`。输出见[类型检查](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/static-checks-tc.txt)、[格式与 lint](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/static-checks-lint-fmt.txt)、[定向测试](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/smoke-pre.txt)与[构建后冒烟](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/smoke-post.txt)。

**签名 arm64 应用已完成构建与校验。** 使用 Node 24.22.3、pnpm 12.18.0 和 Xcode 执行 `pnpm run build:mac --dir --arm64 --publish never`。首次构建因 `xcode-select` 指向 CommandLineTools，缺少 x86_64 Swift 兼容库而在键盘布局辅助程序链接处失败；改用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 后构建退出 0，产物版本为 `1.4.217-local.1797831507576.a01a5d07f84b`。构建产物 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109/109，三目标模板、`mysql2`/`pg` 与云端地址 `https://auth.pipimoew.asia`、`https://relay.pipimoew.asia` 均核对通过，`app.asar` SHA-256 为 `0352c1aaa6a18b825010893858741d601d849d9b2834c31def680817885a180e`。记录见[打包摘要](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/build-mac.txt)、[完整构建日志](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/build-mac-full.txt)与[构建产物校验](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/package-verification.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave16`，验签并核对 `app.asar` SHA-256 与源构建一致后，通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arm64、109/109 Rust 能力、三目标模板、`mysql2`/`pg`、云端地址、包内标记与 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户既有主进程 PID 11366 全程保持运行。记录见[安装过程](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/install.txt)、[安装后校验](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave16-unmerged-fixes-and-startup-changelog-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 11366 仍在运行旧版本 `1.4.217-local.1797824303767.854651f3f545`；为避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、`app.asar` SHA-256 与包内标记完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合入提交、防回归清单、本地更新日志、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

合入后 3 个分支提交均为 HEAD 祖先，补齐清单与日志后的打包源码提交为 `a01a5d07f84b81e8b42c0335a3ed3a4c5d7ab963`。`tc:node` 与 `tc:web` 均退出 0，改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 退出 0；30 个定向测试文件 148 项通过，四视图冒烟在构建前后各 4/4 通过。上述测试与冒烟属于进程内/测试运行时验证，不替代图形窗口人工点击。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/maintenance/update-card/StartupChangelogCard.test.tsx \
  src/renderer/src/components/maintenance/update-card/startup-changelog-model.test.ts \
  src/renderer/src/components/maintenance/update-card/startup-changelog-policy.test.ts \
  src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx \
  src/main/startup/main-process-ready-network.test.ts \
  src/renderer/src/components/bots/dispatches/BotSubsessionClosedPage.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

### 构建、安装与启动

最终安装版本为 `1.4.217-local.1797831507576.a01a5d07f84b`，构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0，`app.asar` SHA-256 均为 `0352c1aaa6a18b825010893858741d601d849d9b2834c31def680817885a180e`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户主进程 PID 11366 未被触碰。签名与包内标记校验证明安装包内容，隔离启动只证明进程能够启动并干净退出。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-21-wave15-deepseek-and-antigravity-slots-install.md`
- Claude 网络模式修复报告：`docs/reports/2026-12-20-claude-network-mode-persistence.md`
- 子会话关闭页报告：`docs/reports/2026-12-17-subsession-closed-state-page.md`
- 启动更新日志卡片报告：`docs/reports/2026-12-21-startup-changelog-card.md`
- 防回归清单：`docs/bug-checklist.md`
- 内置本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
