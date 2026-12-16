# 第六批（Wave 6）6 项分支统一合入、全门禁、四视图渲染烟雾与 macOS arm64 重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 按顺序合入 6 项已审查分支，完成门禁、四视图真实渲染烟雾、带 `tavrod-template` 的签名打包与原子覆盖安装
结论：6 项分支均已合入并通过三端类型检查、格式与 lint、60 个定向 Vitest 文件 316 项测试、Node 运行时 98 项代理/下载测试及四视图渲染烟雾；新包已签名安装到 `/Applications/Tavro.app`，模板与 Rust 能力校验通过，未强杀运行中的旧进程。

## 1. 一句话结论

六项已审查分支已统一合入主集成分支，合入冲突按双方特性保留，并补齐了合入后才暴露的 CLI 类型解析与本地子集模板校验问题。全量定向测试与四视图真实渲染烟雾全部通过，没有组件崩溃或 React #185。新的 macOS arm64 签名应用已原子替换到 `/Applications/Tavro.app`，安装包内包含三个目标的 `tavrod-template`；正在运行的旧 Tavro 进程仍在运行，需要你自己退出并重新打开生效。

## 2. 做完了什么

**远端服务器模板与悬浮按钮修复已合入。** 本地 macOS 打包链路会自动准备并校验 `out/tavrod-template`，连接 Linux SSH 主机时不再因缺少服务端模板报「此 Tavro 构建不包含该服务器」；悬浮布局按钮的持久化键升级到 `v3`，旧版半空坐标在启动时被丢弃并回到右下角。修复落在 `config/scripts/tavrod-distribution/template/`、`config/scripts/desktop-distribution/macos/build-mac-local.mjs` 与 `src/renderer/src/components/floating-terminal/trigger/`，清单登记为 `BUG-049`。

**Antigravity CLI 更新超时修复已合入并顺延为 `BUG-050`。** 更新下载现在会发现 macOS 系统代理与登录 shell 代理，Node 通道支持 SOCKS5、HTTPS 隧道、跨源重定向头清理、`Range` 断点续传与按整段耗时报告超时，桌面 Electron 通道固定使用会话代理。原分支的 `BUG-049` 与本批连接服务器条目重号，已在 `docs/bug-checklist.md` 与该分支报告中统一改为 `BUG-050`，清单保持 `BUG-044` 至 `BUG-050` 连续。

**模型选择列表已统一为单行。** 原生聊天模型选择器移除了原始模型 ID 副标题，所有行统一为单行等高布局，能力标签与选中标记保持可见，窄视口下长名称省略而不挤压标签。

**时间线已按代理类型分流。** 非 Antigravity 代理改用 T3 Code 与 Orca 的工作日志组件和纯文字 Shimmer，Antigravity 恢复 Wave 4 的经典折叠条与星光动效；合入后保留了代码文件语言图标与工具行胶囊样式。

**顶栏、子会话、工具胶囊与 `@Worker` 提及已精调。** 侧栏切换移入顶栏第一行并使用纤细空心图标与紧凑模式切换，子会话保留不截断的 `‹ 返回`，工具文件胶囊改为低对比柔雾底色，`@Worker` 提及使用官方提供商图标芯片。与本批时间线的合并冲突发生在工具行组件，合入时同时保留了源分支的 `NativeChatToolFilePill` 默认无框胶囊和时间线分支的 `FileLanguageIcon` 语言图标。

**账号弹层与输入区对齐已合入。** 左下角账号卡片箭头与双进度条垂直居中，切换账号改为一页式多提供商手风琴并防止额度卡片截断，右侧评论框底留白消除并与中间聊天输入框齐平。

**合入后修复了三处集成问题。** `src/main/network/http-client.ts` 的动态导入改为显式 `.js` 扩展名，使 CLI 类型检查工程在 Node16 解析下通过；`compact-packaged-tavrod-ripgrep.cjs`、`packaged-tavrod-browser.cjs` 与 `packaged-tavrod-template.cjs` 在打包后签名重封和校验时遵循本地目标子集环境变量，不再在本地三目标模板上强制要求全部八个发布目标。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 新应用已替换磁盘上的 `/Applications/Tavro.app`，旧进程（PID 7852）仍在运行旧版本；需要你自行按 `Cmd + Q` 退出并重新打开 Tavro 让新包生效。

**没有重建四条 Swift 命令行辅助工具。** `build:keyboard-layout-macos`、`build:process-footprint-macos`、`build:socket-owner-macos` 与 `build:notification-status-macos` 在重建通用二进制时调用 `swiftc -target x86_64-apple-macosx11.0` 失败，本机 CommandLineTools 的 Swift 兼容库只带 arm64/arm64e 切片。本批分支没有修改这些源码，构建使用工作区中已有的通用（x86_64 + arm64）签名辅助二进制，macOS arm64 应用仍完整可用；若后续修改这些 Swift helper 源码，需要安装带 x86_64 Swift 运行库的完整 Xcode 或改用单架构构建。

**模板清单文件名与任务描述有一字之差。** 应用内实际存在且被代码校验的清单是 `/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json`，不含名为 `manifest.json` 的文件；`tavrod-template.json` 已确认列出 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三个目标并通过清单全文件校验。

**没有做安装包内的交互式桌面端到端验证。** 四视图烟雾使用合并后的真实组件在 `happy-dom` 中挂载，会话运行时与文件接口使用测试替身，能证明渲染路径不崩溃，不证明真实模型会话、SSH 连接或拖拽交互的端到端行为。

## 4. 证据

### 测试与门禁

合入提交 `f86e6a869` 与后续提交 `1060f246a` 上，Web、Node、CLI 三端类型检查全部退出 0；123 个改动源码与脚本文件 `oxfmt --check` 通过，改动 TypeScript/JavaScript 文件 `oxlint --deny-warnings` 通过。Bun 运行时 60 个定向 Vitest 文件共 316 项全部通过，包含分支一至六的全部定向套件；Node 运行时 16 个代理与 Antigravity 下载测试文件共 98 项全部通过；四视图真实渲染烟雾 4 项全部通过。完整输出见 [门禁记录](assets/2026-12-17-wave6-6-branches-integration-and-install/gates.txt)、[Bun 定向测试](assets/2026-12-17-wave6-6-branches-integration-and-install/tests-bun.txt)、[Node 定向测试](assets/2026-12-17-wave6-6-branches-integration-and-install/tests-node.txt) 与 [四视图烟雾](assets/2026-12-17-wave6-6-branches-integration-and-install/smoke.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 四视图烟雾覆盖范围

四项真实挂载用例分别为 Bot Home Chat（`folder:fw-bot-home`）、文件夹工作区聊天（`folder:fw-rust`）、普通项目聊天（`wt-project`）与 TCode 模式（`CodeModeHost`），全部断言 0 个 `ErrorBoundary`、0 个 React #185、0 个未捕获 `pageerror`。

### 构建与安装

新包版本为 `1.4.217-local.1797445241468.1060f246a659`，构建源码提交为 `1060f246a`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序与 `tavro-rust` 均为 arm64 Mach-O；安装包内的 `tavro-rust capabilities` 输出 109 项且 109 项唯一。安装包内 `tavrod-template` 通过三目标清单校验，`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用，工作区 `dist/` 与构建镜像临时产物已清理。完整记录见 [安装与模板校验](assets/2026-12-17-wave6-6-branches-integration-and-install/package-verification.txt) 与 [合并提交列表](assets/2026-12-17-wave6-6-branches-integration-and-install/merge-commits.txt)。

## 5. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges be61cbaee..HEAD
pgrep -fl "/Applications/Tavro.app"
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
node -e "const m=require('/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json'); console.log(Object.keys(m.targets))"
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('/Applications/Tavro.app/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
```

## 6. 参考

- 分支交付报告：`docs/reports/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist.md`、`docs/reports/2026-12-16-fix-antigravity-download-1min-timeout.md`、`docs/reports/2026-12-16-fix-model-picker-single-line-rows.md`、`docs/reports/2026-12-16-timeline-t3code-orca-and-antigravity-classic.md`、`docs/reports/2026-12-16-ui-chrome-and-worker-mention-polish.md`、`docs/reports/2026-12-16-account-popover-and-composer-align.md`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一批合入报告：`docs/reports/2026-12-16-wave5-agent-native-timelines-integration-and-install.md`
- 问题清单：`docs/bug-checklist.md`（`BUG-044` 至 `BUG-050`）
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
