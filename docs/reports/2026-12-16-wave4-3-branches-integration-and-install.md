# 第四批 3 项分支合入、四视图渲染烟雾防线与 macOS arm64 重装报告

日期：2026-12-16
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（基线 `9f9fe95e1`）合入第四批 3 个已审查分支，跑通门禁与四视图真实渲染烟雾，并打包原子覆盖安装 `/Applications/Tavro.app`
结论：3 个分支无冲突合入，三端类型检查、格式、lint、17 个定向测试文件与四视图真实挂载烟雾全部通过；新包已签名并原子覆盖安装，`dist/` 与安装镜像已清理。

## 1. 一句话结论

第四批三项功能已经全部合入主集成分支，合入后的代码通过类型、格式、lint 与测试门禁，四类工作台视图的真实组件挂载没有出现 `ErrorBoundary`、React #185 或未捕获 `pageerror`。新的 macOS arm64 应用已经通过签名校验并覆盖安装到 `/Applications/Tavro.app`，本机没有残留的构建包或安装镜像。

## 2. 做完了什么

**三项分支按顺序无冲突合入。** 三个已通过独立只读审查的分支按任务顺序以 `--no-ff` 合入，合并提交依次为 `45b2f14a9`（Gemini 经典思考动画、输入框模型/权限翻译对调与防截断、紧凑微指标行、悬浮布局按钮固定右下角）、`7b78d54ef`（侧边栏底栏双进度条与登录 Tavro 间距比例放大）、`dd401ebd2`（Antigravity 更新 12 分钟超时修复）。三次合并均由 `ort` 自动完成，没有冲突。

**问题编号连续完整。** 核对 `docs/bug-checklist.md`，`BUG-044` 至 `BUG-048` 五条记录全部存在，其中 `BUG-048` 位于第 635 行「更新 Antigravity CLI 静默挂起并在 12 分钟后报错」，编号连续且内容完整。

**四视图真实渲染烟雾通过。** 在打包之前运行 `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`，覆盖 Bot Home Chat、文件夹工作区聊天、普通项目聊天（`NativeChatStructuredSession`）与 TCode 模式（`CodeModeHost`），四项用例全部通过，断言零 `ErrorBoundary`、零 React #185、零未捕获 `pageerror`，并确认消息区与输入框实际渲染。

**Rust release 二进制保持完好。** `native/tavro-rust/.build/darwin-arm64/tavro-rust` 为 arm64 Mach-O 可执行文件，`capabilities` 输出 109 项且 109 项全部唯一；安装包内 `tavro-rust` 同样报告 109 项唯一能力。本轮无 Rust 源码改动。

**打包并原子重装应用。** 重建工作区包、CLI、Electron 主进程与渲染进程、Web 客户端投影和 mobile-web 资源后，用 `build-mac-local.mjs --publish never` 生成开发签名版本 `1.4.217-local.1797418370434.dd401ebd2a62`。安装包内 `Tavro` 与 `tavro-rust` 均为 arm64，`codesign --verify --deep --strict` 在构建目录与安装目录均通过。新包先 `ditto` 到 `/Applications/Tavro.app.new` 复核版本与签名，再通过两次 `mv` 原子切换，随后删除旧包与本工作区的 `dist/` 目录（含 DMG、ZIP、blockmap 与解包目录）。

## 3. 没做完什么

**没有强制退出当前运行的旧应用进程。** 新包已在磁盘上就位，运行中的旧进程仍使用旧版本；需要用户自行重启 Tavro 或接受应用内重启提示后生效。桌面上的 `~/Desktop/Tavro.app` 是指向 `/Applications/Tavro.app` 的符号链接，不是第二份应用副本。

**没有做安装包内交互式桌面 E2E。** 渲染烟雾是在合并后的组件上用 `happy-dom` 真实挂载运行的测试，其中会话运行时与文件写入接口用测试替身隔离，能证明渲染路径不崩溃，不证明真实模型会话、终端或可点击工作流的端到端行为；安装包层面的验证覆盖版本、签名、arm64 二进制、109 项 Rust 能力与完整打包流程。

## 4. 证据

### 测试与门禁

当前代码状态 `dd401ebd2` 上，Web、Node、CLI 三端 TypeScript 类型检查全部退出 0；57 个变更代码文件的 `oxfmt --check` 通过；同批 57 个文件的 `oxlint --deny-warnings` 退出 0，零 warning 零 error。四视图烟雾测试 4 项全部通过；本轮 3 个分支涉及的 16 个 Vitest 文件共 114 项测试全部通过。完整命令输出见 [gates.txt](assets/2026-12-16-wave4-3-branches-integration-and-install/gates.txt) 与 [tests.txt](assets/2026-12-16-wave4-3-branches-integration-and-install/tests.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 构建与安装

安装包版本为 `1.4.217-local.1797418370434.dd401ebd2a62`，构建时源码提交为 `dd401ebd2`。`Info.plist` 的 `CFBundleShortVersionString` 与 `CFBundleVersion` 均为该版本，主二进制与 `tavro-rust` 均为 arm64 Mach-O，安装目录签名校验退出 0。版本、签名、能力数与清理记录见 [package-verification.txt](assets/2026-12-16-wave4-3-branches-integration-and-install/package-verification.txt)。

### 烟雾测试覆盖范围

四项真实挂载测试的视图与结果如下表，全部为 0 错误边界、0 React #185、0 未捕获异常。

| 视图             | 挂载组件                                                        | 用例结果 |
| ---------------- | --------------------------------------------------------------- | -------- |
| Bot Home Chat    | `NativeChatStructuredSession`（`folder:fw-bot-home`，绑定 Bot） | 通过     |
| 文件夹工作区聊天 | `NativeChatStructuredSession`（`folder:fw-rust`）               | 通过     |
| 普通项目聊天     | `NativeChatStructuredSession`（`wt-project`）                   | 通过     |
| TCode 模式       | `CodeModeHost`                                                  | 通过     |

## 5. 怎么自己复核

在仓库根目录执行以下命令，可以复核提交、安装包与关键门禁。构建步骤使用工具链中的 Node 24 与 pnpm 12.18.0。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges 9f9fe95e1..HEAD
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的 `BUG-048`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 分支自带报告：`docs/reports/2026-12-16-wave4-gemini-composer-floating-polish.md`、`docs/reports/2026-12-16-wave4-sidebar-footer-spacing.md`、`docs/reports/2026-12-16-fix-antigravity-update-12min-timeout.md`
- 上一批合入报告：`docs/reports/2026-12-16-wave3-10-branches-integration-and-install.md`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
