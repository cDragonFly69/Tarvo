# 第七批（Wave 7）10 项分支合入、NAS 云端地址写入与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 按顺序合入 10 项已审查分支，写入自建 NAS 云端认证与中继地址，完成门禁、四视图真实渲染烟雾、带 `tavrod-template` 的签名打包与原子覆盖安装
结论：10 项分支已全部合入，冲突合并保留了双方全部功能与 i18n 键；NAS 云端地址已写入并通过测试；三端类型检查、格式与 lint、21 个定向测试文件 118 项测试、四视图真实渲染烟雾全部通过；新签名应用已原子替换到 `/Applications/Tavro.app`，未强杀正在运行的旧进程。

## 1. 一句话结论

第七批十项已审查分支已经统一进入主集成分支，子会话关闭页与工作者交接横幅这两处重叠改动合并后都完整可用，自建云端认证与中继地址也已写入发行配置。全部门禁与四视图真实渲染烟雾通过，新的 macOS arm64 应用已替换到 `/Applications/Tavro.app`，安装包内包含三个目标的远端服务模板；旧 Tavro 进程仍在运行，需要你自己按 `Cmd + Q` 退出后重新打开让新版本生效。

## 2. 做完了什么

**十项分支已按顺序合入。** 每一项都以 `--no-ff` 合并到主集成分支，提交清单记录在证据目录。唯一的内容冲突发生在 `BotSubsessionUnifiedHeader.tsx`：一边新增子会话关闭状态胶囊与 `SubsessionClosedPill`，另一边新增工作者交接横幅与 `useBotChatTree` 交接查找逻辑，合并结果同时保留了两种状态展示、关闭状态下的分隔线条件以及交接横幅挂载点。所有语种的 `locales/*.json` 与 `en-runtime-required.json` 已用本地脚本同步并通过校验，新增的账号、子会话关闭、交接横幅等键都在运行目录中。

**子会话自动关闭页、工作者交接与账号浮层等用户可见改动都已就位。** 包括账号切换浮层单滚动区域与完整「+ 添加账号」标签、Linux SSH 主机缺失可写 `$HOME` 时回退 `/var/tmp/tavro-<uid>` 并写脱敏诊断日志（`BUG-051`）、TCode 顶栏前进后退按钮、活动流命令行去灰底与思考摘要和中文文案优化、顶栏交通灯垂直居中、聊天可点击文件链接的无下划线深蓝色样式、子会话关闭页的 Token 与缓存统计及快捷操作、侧边栏项目浮层整合排序与多主机筛选、以及输入框底部微指标行与工作者交接 `schema v53`、`--supersede`/`--handover-from` 和 `WorkerHandoverBanner` 一键跳转。

**自建 NAS 云端地址已写入发行配置。** `src/shared/product/tavro-cloud.json` 的 `authOrigin` 改为 `https://auth.pipimoew.asia`，`relayOrigin` 改为 `https://relay.pipimoew.asia`，并作为独立提交保存。打包后的 `app.asar` 内 `out/shared/product/tavro-cloud.json` 已确认包含这两个地址，原有 `profile-cloud-auth-config` 等云端配置测试保持通过。

**打包前修复了一处模板构建阻塞。** 重新组装三目标 `out/tavrod-template` 时，`build-tavrod-entry` 的 ASCII 自检发现 `src/shared/bots/bot-worker-quota-detection.ts` 中两条中文额度匹配正则把非 ASCII 字符保留进了 19 MB 的服务端包。将这两条正则中的中文字符改为等价的 `\uXXXX` 转义后，行为不变，服务端包恢复纯 ASCII，模板构建与三目标校验通过。该修复单独提交，并重新构建了桌面资源与模板。

**签名应用已原子安装并完成清理。** 构建签名版 arm64 `Tavro.app` 后，先核对签名、版本、架构、模板清单和 Rust 能力，再用同卷重命名完成与 `/Applications/Tavro.app` 的替换，验证新包通过后才删除旧备份。工作区 `dist/` 与模板临时构建目录已清理，`/Applications` 下只保留一份 `Tavro.app`。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 安装时旧进程 PID 14930 仍在运行旧版本。任务禁止强杀，需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**模板清单文件名与任务描述有一字之差。** 应用内实际存在并被代码校验的清单是 `/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json`，没有名为 `manifest.json` 的文件。三目标校验已对 `tavrod-template.json` 全文件通过，如需读取清单请使用前者。

**没有做安装包内的真实端到端会话验证。** 四视图烟雾是在 `happy-dom` 中挂载合并后的真实组件，会话运行时与文件接口使用测试替身，能证明 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式渲染不崩溃，不证明真实模型会话、远端 SSH 部署或安装包内交互流程。

**额外排查到一条与本次合入无关的既有测试失败。** 运行云端地址相关测试时顺带执行了 `src/main/plugins/catalog/plugin-marketplace-team-policy.test.ts`，其中 1 项断言失败：社区源开关关闭时列表仍包含官方源。该目录本次没有任何改动，分支定向套件、四视图烟雾与打包均不受影响，需要另行处理。

## 4. 证据

### 门禁与测试

在最终提交 `b1f412887` 上，Web、Node、CLI 三端类型检查全部退出 0；125 个改动源码与脚本文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`（0 输出）；`en-runtime-required.json` 校验通过（3094/26339 条英文条目）；`check-focus-read-ratchet.mjs` 通过（783 次读取）；`tavro-rust` release 二进制与 darwin 预构建二进制都输出 109 项能力且 109 项唯一。完整结论见 [门禁记录](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/gates.txt)。

10 个分支改动涉及的 19 个定向测试文件，加上云端配置测试与额度正则回退测试，共 21 个文件 118 项全部通过；四视图真实渲染烟雾 4 项全部通过，均断言 0 个 `ErrorBoundary`、0 个 React #185、0 个未捕获窗口错误或未决 Promise 拒绝。完整输出见 [定向测试](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/tests-branch.txt) 与 [四视图烟雾](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/smoke.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/static-analysis/ratchets/renderer-state/check-focus-read-ratchet.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 四视图烟雾覆盖范围

四项真实挂载用例分别为 Bot Home Chat（`folder:fw-bot-home`）、文件夹工作区聊天（`folder:fw-rust`）、普通项目聊天（`wt-project`）与 TCode 模式（`CodeModeHost`），全部在真实组件树上挂载并检查控制台错误、窗口错误和未决 Promise 拒绝为空。

### 构建与安装

新包版本为 `1.4.217-local.1797475838463.b1f412887bfe`，构建源码提交为 `b1f412887`。安装目录与构建目录的 `codesign --verify --deep --strict` 均退出 0；主程序与 `tavro-rust` 都是 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验。打包后的 `app.asar` 内 `tavro-cloud.json` 读出的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用，工作区 `dist/` 已删除，旧进程 PID 14930 未被强杀。完整记录见 [安装与模板校验](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/build-template.txt)、[打包日志摘录](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/build-mac-excerpt.txt) 与 [合并提交列表](assets/2026-12-17-wave7-10-branches-and-nas-cloud-install/merge-commits.txt)。

## 5. 用户怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges f4524b0c8..HEAD
pgrep -fl "/Applications/Tavro.app/Contents/MacOS/Tavro"
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
node -e "const m=require('/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json'); console.log(Object.keys(m.targets))"
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('/Applications/Tavro.app/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
mkdir -p /tmp/tavro-asar-check && (cd /tmp/tavro-asar-check && npx --yes asar extract-file /Applications/Tavro.app/Contents/Resources/app.asar out/shared/product/tavro-cloud.json && cat tavro-cloud.json)
```

## 6. 参考

- 十项分支交付报告：`docs/reports/2026-12-17-fix-account-popover-single-scroll-and-header.md`、`docs/reports/2026-12-17-fix-tavrod-start-server-on-host.md`、`docs/reports/2026-12-17-tcode-header-back-forward-parity.md`、`docs/reports/2026-12-17-polish-timeline-command-and-copy.md`、`docs/reports/2026-12-17-titlebar-traffic-light-vertical-align.md`、`docs/reports/2026-12-17-clickable-file-link-deep-blue.md`、`docs/reports/2026-12-17-subsession-closed-state-page.md`、`docs/reports/2026-12-17-sidebar-project-popover-consolidate.md`、`docs/reports/2026-12-17-fix-composer-footer-metrics-strip.md`、`docs/reports/2026-12-17-worker-handover-banner-and-cleanup.md`
- 云端配置：`src/shared/product/tavro-cloud.json`、`src/main/tavro-profiles/cloud-auth/profile-cloud-auth-config.ts`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一批合入报告：`docs/reports/2026-12-17-wave6-6-branches-integration-and-install.md`
- 问题清单：`docs/bug-checklist.md`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
