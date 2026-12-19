# 第十四批（Wave 14）3 批分支合入、四视图真实渲染冒烟与 macOS arm64 打包重装报告

日期：2026-12-19
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 依次合入思考动效与统一 WorkLog、思考等级切换修复、TCode 全工作台主题同步三批已审查分支，完成冲突核对、类型检查、格式与 lint、定向回归测试、四视图真实渲染冒烟、签名 macOS arm64 打包与覆盖安装 `/Applications/Tavro.app`
结论：三批分支均已合入且冲突解决保留双方有效改动，主样式表未回退任何平滑动效；类型检查、格式与 lint、13 个定向测试文件 97 项、四视图冒烟 4 项与 TCode 主题切换 10 项全部通过；新签名 arm64 应用已覆盖安装并复验，未执行 `git push`。

## 1. 一句话结论

三个分支分别通过合并提交 `8917832de`、`10a4a34a3` 与 `32088ca76` 合入当前集成分支，最终 HEAD 为 `61f70bb56`。合并第一支时出现 7 处冲突，其中 `docs/milestones/OT-desktop.md` 保留双方全部条目，6 个聊天渲染文件采用分支的新实现并保留主样式表的平滑动效，`main.css` 在该合并提交上与合并前完全一致，最终改动中没有新增任何 `steps(...)` 降帧动画。全部门禁、四视图真实渲染挂载冒烟与 TCode 主题切换测试通过后，新构建的签名应用（版本 `1.4.217-local.1797693190887.61f70bb560a8`）已原子覆盖 `/Applications/Tavro.app`，`app.asar` SHA-256 为 `9561b2a176952e618cd6daca0af48984a92d5b8c5dccaa27a446e6525fbdb644`，包内已核对包含三批改动标记。

## 2. 做完了什么

**三批分支已完整合入。** 第一批 `cDragonFly69/feat-environment-check-muyu-1to1-parity` 以 `--no-ff` 合入为 `8917832de`，带入 `c36ecc3b4`、`2066e0ecc`、`fb986271b`、`e1a4f33c2`，其前置已在本分支的 `16dc1bb66` 与 `bb14d058e` 也随完整历史合入（与已有 `74e8f8b1a`、`357a70cd7` 内容一致），没有遗漏 `2066e0ecc`。第二批 `fix-provider-model-switch-thinking-effort`（`1d2896efc`）以 `--no-ff` 合入为 `10a4a34a3`，无冲突。第三批 `cDragonFly69/feat-tcode-full-workbench-theme-sync`（`f33587eb5`、`2dbd025d7`）以 `--no-ff` 合入为 `32088ca76`，无冲突。合入后另有一个小提交 `61f70bb56`，移除统一 WorkLog 后遗留的多余 `isAntigravity` memo 依赖并修正 `docs/bug-checklist.md` 空行格式。

**第一支的 7 处冲突按保留双方有效修复的原则解决。** `docs/milestones/OT-desktop.md` 双方新增里程碑段落全部保留；`NativeChatThinkingGlyph.tsx` 采用分支的分阶段 Claude 三点轨道与 Codex Thinking Orbs 实现；`NativeChatThinkingMotion.tsx` 采用分支的阶段感知图标并保留 `ActivityShimmerOverlay`；`NativeChatTurnActivityLine.tsx` 与 `NativeChatToolRun.tsx` 采用分支的统一 WorkLog 摘要行与阶段图标；`NativeChatTypography.fixture.tsx` 与 `NativeChatAssistantMessageRow.tsx` 采用分支已审查的 T3 Code 400 正文排版。`src/renderer/src/assets/main.css` 在合并第一支时自动合并结果与合并前 `06d9aa19c` 零差异，完整保留了 `aeb17229d` 恢复的连续平滑动效；最终 `main.css` 仅额外包含第三支的 TCode 工作台主题规则，全文件 `steps(...)` 仍只有原有的代理旋转与 CLI 光标闪烁四处，新增行中没有 `steps(`。核对记录见[合并与样式核对](assets/2026-12-19-wave14-3-branches-merge-smoke-install/merge-summary.txt)。

**新依赖已按锁文件安装。** `@yogesharc/thinking-orbs@0.1.2` 已通过 `pnpm install --frozen-lockfile` 安装，锁文件与 `package.json` 均随第一批分支带入。

**静态门禁与定向回归通过。** `pnpm tc:web` 退出 0；`build:mac` 内的完整 `pnpm run typecheck` 输出 5,229 个文件无类型错误；56 个改动文本文件通过 `oxfmt --check`；改动代码文件通过 `oxlint --deny-warnings`，0 错误 0 警告。13 个关联 Vitest 文件 97 项全部通过，覆盖思考动效样式、WorkLog/ToolRun 摘要、聊天活动预览、Markdown 文件芯片、混合历史回归、动效预算、TCode 主题色板，以及思考等级归一化、路由模型选择、会话选项、模型供应商同步与滑块选择。完整输出见[静态检查](assets/2026-12-19-wave14-3-branches-merge-smoke-install/static-checks.txt)与[定向测试](assets/2026-12-19-wave14-3-branches-merge-smoke-install/tests-targeted.txt)。

**四视图真实渲染挂载冒烟在构建前后各通过一次。** `workbench-render-smoke.test.tsx` 的 4 项全部通过，覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式；每项均在 `RecoverableRenderErrorBoundary` 内渲染真实组件，断言错误边界未回退、控制台错误为空、窗口 `error` 与未处理 Promise 拒绝为空，未出现 `React #185`。TCode 主题切换抽检运行 `tcode-theme-container.test.tsx` 与 `editor-themes.test.ts` 共 2 个文件 10 项全部通过，验证切换主题时容器变量整体更新、Portal 继承以及应用根节点不受影响且无报错。证据见[构建前冒烟](assets/2026-12-19-wave14-3-branches-merge-smoke-install/smoke-pre.txt)、[构建后冒烟](assets/2026-12-19-wave14-3-branches-merge-smoke-install/smoke-post.txt)与[TCode 主题切换抽检](assets/2026-12-19-wave14-3-branches-merge-smoke-install/tcode-theme-tests.txt)。

**新的签名 macOS arm64 应用已构建并校验。** 复制本机已校验的 `tavrod-prebuilds` 三目标槽位到 `out/`，先执行 `pnpm run build:mobile-web` 生成模板所需移动端包，再执行 `pnpm run build:tavrod-template --targets linux-x64-glibc,linux-arm64-glibc,darwin-arm64` 与 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm run build:mac`。产物版本为 `1.4.217-local.1797693190887.61f70bb560a8`，构建源码提交为 `61f70bb560a8`。构建目录 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64 Mach-O；`tavro-rust capabilities` 为 109 项且 109 项唯一；三目标模板哈希校验通过；`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`；`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。完整记录见[模板构建](assets/2026-12-19-wave14-3-branches-merge-smoke-install/build-template.txt)、[移动端包构建](assets/2026-12-19-wave14-3-branches-merge-smoke-install/build-mobile-web.txt)、[打包日志](assets/2026-12-19-wave14-3-branches-merge-smoke-install/build-mac.txt)与[构建产物校验](assets/2026-12-19-wave14-3-branches-merge-smoke-install/package-verification.txt)。

**冒烟全部通过后才覆盖安装，并完成安装后复验。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging` 先验签并核对版本一致，再通过两次重命名原子替换 `/Applications/Tavro.app`，旧备份与暂存目录已清理。安装后签名、版本、109/109 Rust 能力、三目标模板、`mysql2`/`pg` 与云端地址复验一致，构建目录与安装目录的 `app.asar` SHA-256 均为 `9561b2a176952e618cd6daca0af48984a92d5b8c5dccaa27a446e6525fbdb644`。包内渲染代码已核对包含第一批的 `data-thinking-orbit`/`data-thinking-orb`、第二批的 `source:\`requested\``/`source:\`stepped\``/`source:\`fallback\``归一化逻辑，以及第三批的`--tcode-surface`/`data-tcode-theme-kind`。安装后的新包以临时 `--user-data-dir`隔离配置启动，进程存活 10 秒后`TERM` 优雅退出，临时 profile 与派生 daemon 已清理。证据见[安装过程](assets/2026-12-19-wave14-3-branches-merge-smoke-install/install.txt)、[安装后校验](assets/2026-12-19-wave14-3-branches-merge-smoke-install/installed-verification.txt)、[包内标记](assets/2026-12-19-wave14-3-branches-merge-smoke-install/asar-markers.txt)与[隔离配置启动](assets/2026-12-19-wave14-3-branches-merge-smoke-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出本机此前启动的 Tavro 主进程。** 安装后观察到一个 08:16 启动的 `/Applications/Tavro.app/Contents/MacOS/Tavro` 主进程仍在运行，本次未执行任何强杀；需要你按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会实际生效。

**没有在打包后的 Electron 图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、版本、模板、`app.asar` SHA 与三类新代码标记完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合并提交、补充修复、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

三批合入提交为 `8917832de`、`10a4a34a3`、`32088ca76`，最终 HEAD 为 `61f70bb56`。`pnpm tc:web` 退出 0；56 个改动文本文件格式检查通过；改动代码文件 `oxlint --deny-warnings` 通过；13 个定向测试文件 97 项通过；四视图冒烟 4 项在构建前后各通过一次；TCode 主题切换 2 个文件 10 项通过。完整输出见[静态检查](assets/2026-12-19-wave14-3-branches-merge-smoke-install/static-checks.txt)、[定向测试](assets/2026-12-19-wave14-3-branches-merge-smoke-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-19-wave14-3-branches-merge-smoke-install/smoke-pre.txt)、[构建后冒烟](assets/2026-12-19-wave14-3-branches-merge-smoke-install/smoke-post.txt)、[TCode 主题切换](assets/2026-12-19-wave14-3-branches-merge-smoke-install/tcode-theme-tests.txt)与[合并核对](assets/2026-12-19-wave14-3-branches-merge-smoke-install/merge-summary.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm tc:web
pnpm exec oxfmt --check $(cat /tmp/changed-text.txt)
pnpm exec oxlint --deny-warnings $(cat /tmp/changed-code.txt)
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1 --reporter=verbose
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/code-mode/tcode-theme-container.test.tsx \
  src/renderer/src/components/code-mode/editor-themes.test.ts --maxWorkers=1 --reporter=verbose
```

### 构建、安装与启动校验

模板与安装包均构建成功，版本与构建源码提交为 `1.4.217-local.1797693190887.61f70bb560a8` / `61f70bb560a8`。构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0；三目标模板、`tavro-rust` 109/109、`mysql2`/`pg`、云端地址、三类新代码标记与 `app.asar` SHA-256 全部核对一致。安装采用同卷暂存目录验签后两次重命名原子替换，`/Applications` 下只保留 `/Applications/Tavro.app`。完整记录见[模板构建](assets/2026-12-19-wave14-3-branches-merge-smoke-install/build-template.txt)、[打包日志](assets/2026-12-19-wave14-3-branches-merge-smoke-install/build-mac.txt)、[构建产物校验](assets/2026-12-19-wave14-3-branches-merge-smoke-install/package-verification.txt)、[安装过程](assets/2026-12-19-wave14-3-branches-merge-smoke-install/install.txt)、[安装后校验](assets/2026-12-19-wave14-3-branches-merge-smoke-install/installed-verification.txt)、[包内标记](assets/2026-12-19-wave14-3-branches-merge-smoke-install/asar-markers.txt)与[隔离配置启动](assets/2026-12-19-wave14-3-branches-merge-smoke-install/installed-launch-isolated.txt)。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你退出正在运行的旧版本 Tavro 进程并重新打开，即可使用新安装的构建。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合入提交、工作树状态、安装版本、签名、`app.asar` SHA 与包内三批改动标记。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
git log --oneline --merges 06d9aa19c..HEAD
git status --short
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
node -e "const asar=require('@electron/asar'); const p='/Applications/Tavro.app/Contents/Resources/app.asar'; const t=asar.extractFile(p,'out/renderer/assets/CodeModeHost-CbjMLflP.js').toString('utf8'); const o=asar.extractFile(p,'out/renderer/assets/integration-status-pill--K8mdLyz.js').toString('utf8'); const e=asar.extractFile(p,'out/renderer/assets/agent-session-history-modal-Di2KL3ly.js').toString('utf8'); console.log('tcode',t.includes('--tcode-surface'),'orbs',o.includes('data-thinking-orbit'),'effort',e.includes('source:\`stepped\`'))"
```

## 7. 参考

- 思考动效与统一 WorkLog 分支报告：`docs/reports/2026-12-18-agent-orbs.md`、`docs/reports/2026-12-18-t3-markdown-and-worklog-plan-b.md`
- 思考等级切换修复报告：`docs/reports/2026-12-19-provider-model-switch-thinking-effort.md`
- TCode 全工作台主题同步报告：`docs/reports/2026-12-19-tcode-full-workbench-theme-sync.md`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一轮打包与重装报告：`docs/reports/2026-12-18-antigravity-agentrouter-package-smoke-install.md`、`docs/reports/2026-12-19-dsh-purge-host-gate-electron-asar.md`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 呈现规范：`docs/reporting.md`

---

合并、验证、安装与报告均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
