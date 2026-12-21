# 第二十批（Wave 20）更新日志大白话、界面轻量化减负合入、四视图渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 依次合入 3 个已通过独立只读审查的分支，补充 Wave 20 大白话更新日志，完成门禁、定向单测、构建前后四视图真实渲染冒烟、签名 macOS arm64 打包、原子覆盖安装与隔离启动验证
结论：3 个分支已干净合入，Wave 19（`7069cf7c7`）及之前全部改动完整保留；门禁、定向单测与构建前后四视图冒烟全部通过；新签名 arm64 应用已原子覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797847675996.809e8f628687`，隔离 profile 启动存活 10 秒后优雅退出，用户当前主进程 PID 66638 未被触碰，未执行 `git push`。

## 1. 一句话结论

更新日志大白话改版与默认仅更新时提示一次、子会话顶栏与底栏精简、右侧文件树默认折叠隐藏目录三项改动已经合入、验证并覆盖安装，新版本可以正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**3 个已审查分支已依次干净合入，既有改动完整保留。** 集成主分支以 `--no-ff` 依次合入 `f5ca971de`（合入提交 `68aec9d72`）、`abac8c960`（合入提交 `4e6145e81`）与 `6570af12e`（合入提交 `5225f4bcf`），三处合入均无冲突。`en.json`、`zh.json` 与 `zh-Hant.json` 均为干净自动合并，`hiddenEntries`、`expandHiddenEntries`、`cacheHitShort`、`hostTitle`、`moreActions` 等双方新增翻译键全部保留，三个本地化 JSON 均可正常解析。Wave 19 提交 `7069cf7c7` 与三个功能分支提交的祖先检查均返回 0。合入记录见[合并核对](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/merge-summary.txt)。

**Wave 20 更新日志已按大白话规范补齐。** `src/renderer/src/data/local-changelog.ts` 保持新的「新增功能」+「问题修复」分组格式，在最新版本的「新增功能」顶部加入「界面更清爽」与「更新提示更贴心」两条大白话说明，分别覆盖精简子会话顶栏/输入框底栏与右侧文件树默认折叠隐藏目录，以及更新日志大白话改版并默认仅在更新时提示一次；未引入 `WAVE xx`、`BUG-xxx`、commit SHA、`Lightbox`、`Worker 句柄` 等内部术语。`worker-dock-footer-slot.tsx` 的空槽位 `span` 补加 `empty:hidden`，无活跃工作者时不占位。本地提交为 `809e8f628`，即最终 HEAD 与打包所用源码提交 `809e8f628687`。

**静态门禁、定向测试与四视图真实渲染冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；43 个改动代码文件 `oxlint --deny-warnings` 退出 0、`oxfmt --check` 退出 0。定向 Vitest 共 8 个测试文件 44 项全部通过，包含 `StartupChangelogCard.test.tsx`、`startup-changelog-model.test.ts`、`startup-changelog-policy.test.ts`、`BotSubsessionUnifiedHeader.test.tsx`、`NativeChatComposerWorkspace.test.tsx`、`NativeChatComposerField.layout.test.tsx`、`file-explorer-hidden-root-entries.test.tsx` 与 `workbench-render-smoke.test.tsx` 4/4。四视图真实渲染冒烟在构建前与构建后各执行一次，每次 4 项全部通过，均覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，断言零 `ErrorBoundary`、零 React `#185`、零未捕获 `window` 错误与未处理拒绝。输出见[类型检查 node](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/tc-node.txt)、[类型检查 web](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/tc-web.txt)、[lint](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/oxlint.txt)、[格式检查](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/oxfmt-check.txt)、[定向测试](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/smoke-pre.txt)与[构建后冒烟](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/smoke-post.txt)。

**签名 arm64 应用已完成构建与包内校验。** 使用 Node 24.22.3、pnpm 12.18.0 执行 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm run build:mac --dir --arm64 --publish never`，并通过本地 HTTP 镜像提供本机缓存的官方 Electron 45.4.1 归档（SHA-256 为 `d080c3b05a01bd16137f2c12ab9ebf083c577757fe846844ba325bafa8e8bdf4`），一次构建即退出 0，产物版本为 `1.4.217-local.1797847675996.809e8f628687`。构建产物 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust`、Electron Framework 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109/109，三目标模板与 `mysql2`/`pg` 均核对通过。`app.asar` SHA-256 为 `8cd689dc4166ad43079fb9699d6afc97ad0a0296ee954dcb0d9af77caa4812d1`；包内包含大白话更新日志标记「新增功能」「问题修复」「界面更清爽」「更新提示更贴心」（位于 `App-1NemNifO.js`）、`expandExplorerHiddenEntries`、`data-startup-changelog-card`、`data-composer-workers-slot`、`data-antigravity-file-pill`、`data-sidebar-bot-provider-icon`、`data-native-chat-reasoning-state`、`data-native-chat-provider-failure` 与 `data-native-chat-turn-activity`，云端地址 `https://auth.pipimoew.asia`、`https://relay.pipimoew.asia` 均在包内，更新日志片段不含 `Wave 19`、`Wave 20` 或 `BUG-067` 等内部术语。记录见[打包摘要](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/build-mac.txt)、[完整构建日志](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/build-mac-full.txt)、[构建产物校验](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/package-verification.txt)与[包内标记](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/asar-markers.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave20`，验签并核对 `app.asar` SHA-256 与源构建一致后，通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arm64、109/109 Rust 能力、三目标模板、`mysql2`/`pg` 与 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出；隔离 profile 派生的 daemon 进程（PID 15253）在脚本退出后补发 `TERM`/`KILL` 清理完毕，临时 profile 已删除。用户既有主进程 PID 66638 全程保持运行，未发送任何终止信号。记录见[安装过程](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/install.txt)、[安装后校验](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave20-plain-changelog-and-ui-declutter-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 66638 仍在运行旧版本 `1.4.217-local.1797844198086.fd6459ef53df`；为避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、包内标记与 `app.asar` SHA-256 完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合入提交、本地更新日志、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

三个合入提交为 `68aec9d72`、`4e6145e81` 与 `5225f4bcf`，补充 Wave 20 更新日志的源码提交为 `809e8f628`，即最终 HEAD 与打包所用提交。`tc:node` 与 `tc:web` 均退出 0，43 个改动代码文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0；8 个定向测试文件 44 项全部通过，其中 `workbench-render-smoke.test.tsx` 4/4；四视图冒烟在构建前后各 4/4 通过。上述测试与冒烟属于进程内/测试运行时验证，不替代图形窗口人工点击。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

### 构建、安装与启动

最终安装版本为 `1.4.217-local.1797847675996.809e8f628687`，构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0，`app.asar` SHA-256 均为 `8cd689dc4166ad43079fb9699d6afc97ad0a0296ee954dcb0d9af77caa4812d1`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户主进程 PID 66638 未被触碰。签名与包内标记校验证明安装包内容，隔离启动只证明进程能够启动并干净退出。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-21-wave19-reasoning-liveness-and-agy-transparent-chips-install.md`
- 三个功能分支报告：`docs/reports/2026-12-21-changelog-plain-zh-and-once-default.md`、`docs/reports/2026-12-21-ui-declutter-subsession-and-composer.md`、`docs/reports/2026-12-21-ui-declutter-right-filetree-hidden.md`
- 内置本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
