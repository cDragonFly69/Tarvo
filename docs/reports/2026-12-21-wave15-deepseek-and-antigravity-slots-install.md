# 第十五批（Wave 15）统一合入、四视图真实渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 合入已审查分支 `cDragonFly69/feat-environment-check-muyu-1to1-parity`，完成构建前门禁、四视图真实渲染冒烟、签名 macOS arm64 打包、构建后复验、原子覆盖安装与隔离 profile 启动验证
结论：分支已无冲突 fast-forward 合入，门禁、定向测试和构建前后四视图冒烟全部通过；新签名 arm64 应用已覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797824303767.854651f3f545`，未强杀用户正在运行的旧进程，未执行 `git push`。

## 1. 一句话结论

合入、验证、打包和覆盖安装都已经完成，新版本能够正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**已审查分支已无冲突合入。** 集成主分支从 `19274483f` 直接 fast-forward 到 `854651f3f54552ae287ab4562afdd08768793510`，`git merge-base --is-ancestor` 对 `1a1280117` 和 `854651f3f` 均返回 0，带入 DeepSeek 运行状态栏修复、Antigravity 凭据槽位加固以及该分支其余 21 项提交。核对记录见[合并核对](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/merge-summary.txt)。

**两项核心修复已进入签名安装包。** DeepSeek 中性色以 `--chat-thinking-deepseek:#18181b` 出现在 `app.asar` 的渲染器样式表中；Antigravity 凭据槽位以 `antigravity-oauth-token-unified-session` 与 `antigravity-unified-session` 两个运行期标记出现在主进程打包分块中。源码模块 `src/main/antigravity/native-credential-slot.ts` 存在，模块名本身在压缩打包时被去掉，因此 `app.asar` 内不保留 `native-credential-slot` 字面量。核对记录见[包内标记](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/asar-markers.txt)。

**静态门禁、定向测试与四视图冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；定向测试共 25 个文件 175 项全部通过，覆盖 `DeepSeekActivity.test.tsx`、`native-chat-activity-preview.test.tsx`、`src/main/antigravity` 和 `src/main/rate-limits/providers/antigravity`；四视图真实渲染冒烟在构建前和构建后各通过一次，4 项全部覆盖 Bot 主聊天、文件夹工作区、普通项目会话和 TCode 模式，均无 `ErrorBoundary`、无 React `#185`、无未捕获 `pageerror`。输出见[定向测试](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/smoke-pre.txt)与[构建后冒烟](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/smoke-post.txt)。

**签名 arm64 应用已完成构建与校验。** 使用 Node 24.22.3、pnpm 12.18.0 和 Xcode 执行 `pnpm run build:mac --dir --arm64 --publish never`，产物版本为 `1.4.217-local.1797824303767.854651f3f545`，构建源码提交为 `854651f3f545`。构建目录 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109 项且 109 项唯一，三目标模板、`mysql2`/`pg`、云端地址 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia` 均核对通过，`app.asar` SHA-256 为 `d1116d74503538db3b1b24b521139e5baecfb270d715c2a106e274cb1ec848c4`。新工作树缺少的三目标模板、`out/ripgrep` 与 `.dravion/code-server-runtime` 均已从同分支同 HEAD 的已校验工作树复制并在构建前验证通过。记录见[打包日志](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/build-mac.txt)、[构建产物校验](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/package-verification.txt)与[包内标记](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/asar-markers.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave15`，先验签并核对 `app.asar` SHA-256 与源构建一致，再通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arch、109/109 Rust 能力、三目标模板、`mysql2`/`pg`、云端地址、包内标记与 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出，派生 daemon 以 `TERM` 清理，临时 profile 已删除，用户既有主进程 PID 44409 全程保持运行。记录见[安装过程](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/install.txt)、[安装后校验](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave15-deepseek-and-antigravity-slots-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 44409 仍在运行旧版本 `1.4.217-local.1797818688563.60af26189dfe`；因为需要避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、`app.asar` SHA-256 与包内标记完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合入提交、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

合入后 HEAD 为 `854651f3f54552ae287ab4562afdd08768793510`，祖先检查 `1a1280117` 与 `854651f3f` 均为 0。`pnpm tc:node` 与 `pnpm tc:web` 均退出 0；25 个定向测试文件 175 项通过；四视图冒烟 4 项在构建前后各通过一次。构建前因新工作树缺少 `out/ripgrep` 和 `.dravion/code-server-runtime`，两次构建在模板校验和 code-server 运行时检查处停止，补充同分支已校验缓存后第三次构建退出 0。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx \
  src/main/antigravity src/main/rate-limits/providers/antigravity --maxWorkers=2 --reporter=verbose
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1 --reporter=verbose
```

### 构建与安装

最终构建版本为 `1.4.217-local.1797824303767.854651f3f545`，构建源码提交为 `854651f3f545`。构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0；三目标模板、`tavro-rust` 109/109、`mysql2`/`pg`、云端地址、包内标记与 `app.asar` SHA-256 全部核对一致。安装采用同卷暂存目录验签后两次重命名原子替换，`/Applications` 下只保留 `/Applications/Tavro.app`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，旧主进程 PID 44409 未被触碰。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你按 `Cmd + Q` 退出正在运行的旧 Tavro 进程并重新打开，即可使用新安装的构建。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合入提交、工作树状态、安装版本、签名、`app.asar` SHA-256 与两项核心修复标记。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
git rev-parse HEAD
git status --short
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
node -e "const asar=require('@electron/asar'); const p='/Applications/Tavro.app/Contents/Resources/app.asar'; const css=asar.extractFile(p,'out/renderer/assets/client-iuIJ_7pf.css').toString('utf8'); const main=asar.extractFile(p,'out/main/chunks/native-chat-edit-patch-files-BepL9HTy.js').toString('utf8'); console.log('deepseek',css.includes('--chat-thinking-deepseek:#18181b'),'antigravity',main.includes('antigravity-oauth-token-unified-session')&&main.includes('antigravity-unified-session'))"
```

## 7. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-19-wave14-3-branches-merge-smoke-install.md`
- 上一轮侧栏覆盖安装报告：`docs/reports/2026-12-21-sidebar-install.md`
- DeepSeek 运行状态栏修复：`docs/reports/2026-12-20-deepseek-activity.md`、`docs/reports/2026-12-20-deepseek-activity-black-live-preview.md`
- Antigravity 凭据槽位加固：`docs/reports/2026-12-21-antigravity-credential-slots.md`、`src/main/antigravity/native-credential-slot.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
