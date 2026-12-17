# 第十一批（Wave 11）3 项分支统一合入、四视图烟雾验证与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 按顺序以 `--no-ff` 合入 3 项已审查分支，打通「网络与代理」一级入口与结构化代理表格，完成全部门禁、四视图真实渲染烟雾、三目标 `tavrod-template` 构建与签名 arm64 打包，并原子替换 `/Applications/Tavro.app`
结论：3 项分支全部合入，结构化代理表格已接入设置页「网络与代理」入口，「隐私与高级」不再渲染代理设置；三端类型检查、格式与 lint、89 个测试文件 474 项、四视图烟雾与 `tavro-rust` 109 项能力全部通过；带三目标模板与 NAS 云端地址的新签名应用已原子安装，旧进程未被强杀，也未推送。

## 1. 一句话结论

第十一批 3 项已审查分支已经全部以 `--no-ff` 合入主集成分支，合并过程无文本冲突。语义整合阶段把 SwitchyOmega 结构化代理表格接入新一级入口「开发与连接 → 网络与代理」，下方保留应用内走代理直下 CLI，并保留托管网络与 Node.js 下载镜像；「隐私与高级」页不再出现代理设置。三端类型检查、格式与 lint、89 个测试文件 474 项、四视图真实渲染烟雾 4 项和 `tavro-rust` 109/109 能力校验全部通过；新的签名 macOS arm64 应用已原子替换到 `/Applications/Tavro.app`，包内包含三个目标的远端服务模板，旧 Tavro 进程 PID 79196 仍在运行，需要你自行按 `Cmd + Q` 退出后重新打开才会生效。

## 2. 做完了什么

**3 项分支已按清单顺序合入。** 合并提交依次为 `3826a0e58`（网络代理配置升级为 SwitchyOmega 结构化表格，`5629b7b78`）、`fd453a62b`（设置页 5 组 15 核心入口与重新归类，`abd099680`）和 `439fa934c`（空载内存二期：GPU、Utility 堆上限与空闲 GC，`440bd5c72`）。完整记录见 [合并提交](assets/2026-12-17-wave11-3-branches-install/merge-commits.txt)。

**「网络与代理」入口已与结构化代理表格打通。** 新增集成提交 `79bd33ee6`，把 `NetworkProxySettingsPanel` 改为复用 `AgentNetworkProxySection`：页面现在按「网络代理」分组展示代理服务器表格、认证锁、可折叠高级设置与 SOCKS 远程 DNS、不代理的地址列表以及测试与应用按钮，紧接着在「CLI 工具」分组渲染 `ProxyCliInstallSection`，之后保留「受管网络」与 Node.js 下载镜像，未丢失 3 个分支的任何特性。`AgentNetworkProxySection` 增加 `embedded` 与 `showCliInstall` 可选属性以适配合并页，默认行为保持不变；代理草稿状态辅助移到 `structured-proxy-draft.ts` 以满足文件行数上限。设置搜索条目同步改为指向实际渲染的「网络代理」「Node.js 下载镜像」与「下载 CLI 工具」行。`AdvancedPane` 已不再引用任何网络代理组件，「隐私与高级」页只保留兼容性、卸载、环境检查与隐私项，不再重复渲染代理设置。

**冲突与不变量核查通过。** 三次合并无文本冲突，`src/shared/product/tavro-cloud.json` 保持 `authOrigin: "https://auth.pipimoew.asia"` 与 `relayOrigin: "https://relay.pipimoew.asia"`；`config/packaged-runtime-node-modules.cjs` 保留 Wave 10 补齐的 `mysql2` 与 `pg`；11 个语种 locale 与 `en-runtime-required.json` 经逐分支键值核对，3 个分支新增和改动的键全部保留，运行时英文目录校验退出 0（178 个分支补齐条目可视为多余但无害）；`main.css` 中 `prefers-reduced-motion` 仍位于 `data-task-step-dots` 与 `data-task-working-shimmer` 动画规则之后。全部 113 个改动代码文件的 Zustand 与 `useSyncExternalStore` selector 均为返回原始值或稳定函数的写法，没有返回新对象或新数组的选择器。

**全量门禁与四视图真实渲染烟雾在最终提交上通过。** Web、Node、CLI 三端类型检查全部退出 0；119 个改动文件通过 `oxfmt --check`，113 个改动代码文件通过 `oxlint --deny-warnings`（0 错误 0 警告）；`en-runtime-required` 校验退出 0；`focus-read` ratchet 通过（782 处读取）；覆盖 3 个分支相关目录与改动用例的 89 个 Vitest 文件共 474 项全部通过。四视图烟雾覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式，4 项全部通过，均断言 `RecoverableRenderErrorBoundary` 未触发、控制台错误为空、窗口错误与未决 Promise 拒绝为空，未出现 `React #185`。`tavro-rust` 的 release 二进制、darwin-arm64 预构建二进制、预构建产物和安装包内二进制均输出 109 项能力且 109 项唯一。

**签名版 macOS arm64 应用已构建、验证并原子安装。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三个目标构建 `tavrod-template` 并校验通过，随后将 `DEVELOPER_DIR` 指向 `/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac`。构建版本为 `1.4.217-local.1797504105520.79bd33ee6038`，构建目录与安装目录的 `codesign --verify --deep --strict` 均通过，主程序、`tavro-rust` 与终端宿主均为 arm64；安装包内三目标模板全文件哈希校验通过，`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`，`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。安装时用 `ditto` 复制到 `/Applications` 同卷暂存目录并验签，再通过重命名完成原子替换，新包复验通过后才删除旧备份。

**打包中间产物已清理，旧进程未被强杀。** 工作区 `dist/`、`out/tavrod-template`、`out/.tavrod-template-build` 与 `out/.tavrod-template-targets.json` 已删除，`/Applications` 下只保留一份 `/Applications/Tavro.app`。安装前后旧进程 PID 79196 一直在运行，未执行任何强杀操作；也未执行 `git push`。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 任务要求保留旧进程，安装时 PID 79196 仍运行旧版本。需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**没有在打包后的 Electron 窗口内逐项点击验收新功能。** 本轮验证包含 474 项定向单元测试、四视图真实渲染挂载烟雾、设置页组件 fixture 的真实渲染截图以及安装包静态校验，不包含在打包应用里实际点击设置页网络代理入口、填写代理或下载 CLI 的端到端操作，也未连接真实代理服务器。

**没有执行 `git push`。** 按任务要求仅在本地分支提交了 3 个合并提交、1 个集成修复提交与本报告。

## 4. 证据

### 门禁与测试

在最终合入与集成状态上，三端类型检查全部退出 0；119 个改动文件通过 `oxfmt --check`，113 个改动代码文件通过 `oxlint --deny-warnings`；89 个定向测试文件 474 项全部通过；四视图真实渲染烟雾 4 项全部通过；`en-runtime-required` 校验与 `focus-read` ratchet 通过；`tavro-rust` 的 release、darwin-arm64 预构建与预构建产物均为 109 项能力且 109 项唯一。完整输出见 [类型检查与静态门禁](assets/2026-12-17-wave11-3-branches-install/gates.txt)、[格式与 lint](assets/2026-12-17-wave11-3-branches-install/format-lint.txt)、[定向测试](assets/2026-12-17-wave11-3-branches-install/tests-branch.txt)、[四视图烟雾](assets/2026-12-17-wave11-3-branches-install/smoke.txt) 与 [Rust 能力](assets/2026-12-17-wave11-3-branches-install/rust-capabilities.txt)。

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

### 设置页网络代理入口渲染

以下截图由组件 fixture 在无头 Chromium 中渲染真实的 `SettingsSidebar`、`SettingsHeader` 与 `NetworkProxySettingsPanel` 得到，使用中文界面与 1152px 宽视口，分别截取浅色与深色主题。截图证明新一级入口「开发与连接 → 网络与代理」渲染结构化代理表格、认证锁、可折叠高级设置入口、不代理地址列表与下方「CLI 工具」分组；fixture 未提供代理探测 IPC 桩，因此状态条显示回退文案，不代表真实探测失败。

![网络与代理入口浅色主题](assets/2026-12-17-wave11-3-branches-install/settings__settings-ia--networkProxy.light.png)

![网络与代理入口深色主题](assets/2026-12-17-wave11-3-branches-install/settings__settings-ia--networkProxy.dark.png)

### 构建与安装

新包版本为 `1.4.217-local.1797504105520.79bd33ee6038`，构建源码提交为 `79bd33ee6038`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验；`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`。打包后的 `app.asar` 内 `tavro-cloud.json` 的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用；工作区 `dist/` 与模板构建产物已清理；旧进程 PID 79196 未被强杀。完整记录见 [安装与模板校验](assets/2026-12-17-wave11-3-branches-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave11-3-branches-install/build-template.txt) 与 [打包日志](assets/2026-12-17-wave11-3-branches-install/build-mac.txt)。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你自行重启应用让新版本生效。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址、打包依赖与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges 1dca4865b..HEAD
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

- 3 项分支交付报告：`docs/reports/2026-12-17-proxy-structured-table-ui.md`、`docs/reports/2026-12-17-settings-ia-consolidation.md`、`docs/reports/2026-12-17-perf-idle-memory-phase2-gpu-main-utility.md`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 上一批合入报告：`docs/reports/2026-12-17-wave10-8-branches-install.md`
- 问题清单：`docs/bug-checklist.md`
- 呈现规范：`docs/reporting.md`
- 源码来源：`docs/source-provenance.md`（本批由分支携带，未新增外部源码）

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
