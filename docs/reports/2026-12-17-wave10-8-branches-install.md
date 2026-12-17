# 第十批（Wave 10）8 项分支统一合入、四视图烟雾验证与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 按顺序以 `--no-ff` 合入 8 项已审查分支，解决冲突并补齐打包依赖，完成全部门禁、四视图真实渲染烟雾、三目标 `tavrod-template` 构建与签名 arm64 打包，并原子替换 `/Applications/Tavro.app`
结论：8 项分支全部合入，冲突按不变量解决，三端类型检查、格式与 lint、52 个测试文件共 293 项、四视图烟雾与 `tavro-rust` 109 项能力全部通过；带三目标模板与 NAS 云端地址的新签名应用已原子安装，旧进程未被强杀，也未推送。

## 1. 一句话结论

第十批 8 项已审查分支已经全部以 `--no-ff` 合入主集成分支，NAS 云端认证与中继地址保持不变。合入过程中解决了 9 个语种 JSON、`NativeChatTurnActivityLine.tsx` 和 `docs/bug-checklist.md` 的冲突，并修复了 TCode 数据库工作线程打包时 `pg`/`mysql2` 未随包复制的问题。三端类型检查、格式与 lint、52 个测试文件 293 项、四视图真实渲染烟雾 4 项和 `tavro-rust` 109/109 能力校验全部通过；新的签名 macOS arm64 应用已原子替换到 `/Applications/Tavro.app`，包内包含三个目标的远端服务模板，旧 Tavro 进程 PID 28819 仍在运行，需要你自行按 `Cmd + Q` 退出后重新打开才会生效。

## 2. 做完了什么

**8 项分支已按清单顺序合入。** 合并提交依次为 `f90c9e3e7`（Muyu 环境检测 1:1 还原）、`4276ab9cd`（TCode 深度还原 OpenIDEA，含数据库查看器与 10 套代码主题）、`ce786246a`（Bot 巡视默认关闭与额度提示 `BUG-053`）、`50673a56e`（空载内存与 Renderer/GPU 性能优化）、`2446233c7`（活动流单行融合与 340ms 收起）、`ffac52da9`（Codex 会话隔离方案 A `BUG-054`）、`c80d76994`（侧边栏账号卡片按需显示）和 `8d9f23a05`（代理配置与 14 个目标 CLI 应用内下载安装）。完整记录见 [合并提交](assets/2026-12-17-wave10-8-branches-install/merge-commits.txt)。

**冲突按审查不变量解决。** 第二个分支与第一个分支在 9 个语种 locale 文件上冲突，采用结构化深度合并保留双方全部键，并用脚本逐分支核对所有新增键和改动值全部存在；`NativeChatTurnActivityLine.tsx` 冲突保留第五个分支的融合摘要与实时预览结构，同时把第四个分支的 `native-chat-thinking-pulse` 与 `motion-reduce:animate-none` 应用到 Gemini 图标；`docs/bug-checklist.md` 冲突同时保留 `BUG-053` 与 `BUG-054`，将后者顺延为“十八”节，未丢失或重复条目。`SidebarTavroAccountMenu.tsx` 与 `SidebarAccountMenuContent.tsx` 同时保留环境检测入口和添加账号入口。`main.css` 中 `prefers-reduced-motion` 规则仍位于 `data-task-step-dots` 与 `data-task-working-shimmer` 规则之后。

**英文运行时目录与依赖安装已补齐。** 合并后运行同步发现自动合并结果缺少新增代码需要的 `sidebar.accountMenu.fallbackLabel`，而完全按同步脚本裁剪会删掉 123 个分支新增的运行时条目并导致代理下载本地化测试失败；最终提交 `feeed1893` 保留全部分支新增键并补上缺失键，校验命令退出 0（提示 123 个条目当前可视为多余但无害）。第二个分支新增了 `@codemirror/merge`、`@lezer/common`、`mysql2`、`pg` 与 `@types/pg`，已执行 `pnpm install --frozen-lockfile` 安装。

**打包依赖缺口已修复。** 首次 `build:mac` 在打包校验阶段失败，原因是 TCode 数据库工作线程入口中的动态导入让主包出现未复制的 `pg`、`mysql2` 裸模块引用。已在 `config/packaged-runtime-node-modules.cjs` 的运行时复制清单中加入 `mysql2` 与 `pg`（提交 `19a6306af`），随后重新执行 `build:mac` 完整通过；安装包内 `Contents/Resources/node_modules` 已确认包含这两个包。

**全量门禁与四视图真实渲染烟雾在最终提交上通过。** Web、Node、CLI 三端类型检查全部退出 0；211 个改动文件通过 `oxfmt --check`，184 个改动代码文件通过 `oxlint --deny-warnings`（0 错误 0 警告）；`en-runtime-required` 校验退出 0；`focus-read` ratchet 通过（783 处读取）；8 个分支相关的 52 个 Vitest 文件共 293 项全部通过。四视图烟雾覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式，4 项全部通过，均断言错误边界未出现、控制台错误为空、窗口错误与未决 Promise 拒绝为空，未出现 `React #185`。`tavro-rust` 的 release 二进制、darwin-arm64 预构建二进制和安装包内二进制均输出 109 项能力且 109 项唯一。

**签名版 macOS arm64 应用已构建、验证并原子安装。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三个目标构建 `tavrod-template` 并校验通过；随后将 `DEVELOPER_DIR` 指向 `/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac`。构建版本为 `1.4.217-local.1797497891525.19a6306af4b6`，构建目录与安装目录的 `codesign --verify --deep --strict` 均通过，主程序、`tavro-rust` 与终端宿主均为 arm64；安装包内三目标模板全文件哈希校验通过，`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。安装时用 `ditto` 复制到 `/Applications` 同卷暂存目录并验签，再通过重命名完成原子替换，新包复验通过后才删除旧备份。

**打包中间产物已清理，旧进程未被强杀。** 工作区 `dist/`、`out/tavrod-template`、`out/.tavrod-template-build` 与 `out/.tavrod-template-targets.json` 已删除，`/Applications` 下只保留一份 `/Applications/Tavro.app`。安装前后旧进程 PID 28819 一直在运行，未执行任何强杀操作；也未执行 `git push`。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 任务要求保留旧进程，安装时 PID 28819 仍运行旧版本。需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**没有在打包后的 Electron 窗口内逐项点击验收新功能。** 本轮验证包含 293 项定向单元测试、四视图真实渲染挂载烟雾、各分支的组件/脚本验证以及安装包静态校验，不包含在打包应用里实际打开环境检测、数据库查看器、代理下载、账号卡片等界面的端到端点击，也未连接真实 PostgreSQL/MySQL 服务器测试数据库查看器。建议在重启后的新应用里按需快速点一遍这些入口。

**没有执行 `git push`。** 按任务要求仅在本地分支提交了 8 个合并提交、3 个修复提交与本报告。

## 4. 证据

### 门禁与测试

在最终合入状态上，三端类型检查全部退出 0；211 个改动文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`；52 个定向测试文件 293 项全部通过；四视图真实渲染烟雾 4 项全部通过；`en-runtime-required` 校验与 `focus-read` ratchet 通过；`tavro-rust` release、darwin-arm64 预构建与安装包内二进制均为 109 项能力且 109 项唯一。完整输出见 [类型检查](assets/2026-12-17-wave10-8-branches-install/gates.txt)、[格式、lint、目录与 ratchet](assets/2026-12-17-wave10-8-branches-install/format-lint.txt)、[定向测试](assets/2026-12-17-wave10-8-branches-install/tests-branch.txt)、[四视图烟雾](assets/2026-12-17-wave10-8-branches-install/smoke.txt) 与 [Rust 能力](assets/2026-12-17-wave10-8-branches-install/rust-capabilities.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/static-analysis/ratchets/renderer-state/check-focus-read-ratchet.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 四视图烟雾覆盖范围

四项真实挂载用例分别为 Bot 主聊天（`folder:fw-bot-home`）、文件夹工作区聊天（`folder:fw-rust`）、普通项目聊天（`wt-project`）与 TCode 模式（`CodeModeHost`），全部挂载在 `RecoverableRenderErrorBoundary` 内并检查控制台错误、窗口错误和未决 Promise 拒绝为空。

### 构建与安装

新包版本为 `1.4.217-local.1797497891525.19a6306af4b6`，构建源码提交为 `19a6306af4b6`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验。打包后的 `app.asar` 内 `tavro-cloud.json` 的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用；工作区 `dist/` 与模板构建产物已清理；旧进程 PID 28819 未被强杀。完整记录见 [安装与模板校验](assets/2026-12-17-wave10-8-branches-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave10-8-branches-install/build-template.txt) 与 [打包日志](assets/2026-12-17-wave10-8-branches-install/build-mac.txt)。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你自行重启应用让新版本生效。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges 5760257c7..HEAD
pgrep -fl "/Applications/Tavro.app/Contents/MacOS/Tavro"
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
node -e "const m=require('/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json'); console.log(Object.keys(m.targets))"
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('/Applications/Tavro.app/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const asar=require('@electron/asar'); const j=JSON.parse(asar.extractFile('/Applications/Tavro.app/Contents/Resources/app.asar','out/shared/product/tavro-cloud.json').toString('utf8')); console.log(j.authOrigin,j.relayOrigin)"
```

## 7. 参考

- 8 项分支交付报告：`docs/reports/2026-12-17-environment-check-muyu-parity.md`、`docs/reports/2026-12-17-tcode-openidea-1to1-deep-parity.md`、`docs/reports/2026-12-17-fix-look-around-default-off.md`、`docs/reports/2026-12-17-perf-idle-memory-and-cpu-optimization.md`、`docs/reports/2026-12-17-timeline-single-line-preview-auto-collapse.md`、`docs/reports/2026-12-17-isolate-tavro-codex-sessions.md`、`docs/reports/2026-12-17-sidebar-account-card-conditional-display.md`、`docs/reports/2026-12-17-proxy-in-app-cli-download.md`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 上一批合入报告：`docs/reports/2026-12-17-wave9-account-popover-expand-all-install.md`
- 问题清单：`docs/bug-checklist.md`
- 呈现规范：`docs/reporting.md`
- 源码来源：`docs/source-provenance.md`（本批由分支携带，未新增外部源码）

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
