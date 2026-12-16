# 第三批 10 项分支合入、真实渲染烟雾防线与 macOS arm64 重装报告

日期：2026-12-16
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（基线 `e8ccb75b6`）合入第三批 10 个已审查分支，跑通门禁与四视图渲染烟雾，并打包重装 `/Applications/Tavro.app`
结论：10 个分支已全部合入并提交，三端类型检查、格式、lint、全部定向测试与四视图真实组件挂载烟雾通过；新包已签名并原子覆盖安装，构建产物已清理。

## 1. 一句话结论

第三批十项功能已经全部合入主集成分支，合入后的代码通过全部类型、格式、lint 与测试门禁，四类工作台视图的真实组件挂载没有出现错误边界、React #185 或未捕获异常。新的 macOS arm64 应用已经通过签名校验并覆盖安装到 `/Applications/Tavro.app`，本机没有残留的构建包或安装镜像。当前正在运行的旧进程未被强制退出，重启应用后即可使用新版本。

## 2. 做完了什么

**十项分支按顺序无损失合入。** 10 个已通过独立只读审查的分支按任务顺序以 `--no-ff` 合入，合并提交依次为 `94a2b9391`（聊天翻译 API 流解析）、`8ee0ed982`（CLI 更新三分钟卡死）、`550e75ba8`（重新添加项目）、`147da95db`（交给 Bot 后项目可见）、`d570b6aca`（模型选择器三栏布局）、`4d4c81f9d`（侧边栏双进度条与 Tavro 账号）、`23fac91a6`（悬浮布局按钮右下角）、`b86e75734`（子会话石墨灰顶栏）、`604a1fce6`（输入框纯图标与底栏防裁切）、`a121d21d1`（120fps 思考动画）。分支 5、6、10 的 `en.json` / `zh.json` 以及分支 8、10 的 `main.css` 全部保留双方新增词条、语义 token 和功能，核对后没有任何键值丢失。

**问题编号统一顺延。** `docs/bug-checklist.md` 中四条并行使用 `BUG-044` 的记录已整理为 `BUG-044`（聊天翻译，第 781 行）、`BUG-045`（CLI 更新器，第 611 行）、`BUG-046`（重加项目，第 807 行）、`BUG-047`（交给 Bot 项目可见性，第 820 行），同时修复了 `BUG-045` 中两处反引号内 `\r` 被误换行的排版问题。

**新增四视图真实渲染烟雾防线。** 新增 `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`，用真实 React 组件挂载覆盖 Bot Home Chat、文件夹工作区聊天、普通项目聊天（`NativeChatStructuredSession`）以及 TCode 模式（`CodeModeHost`），全部包在 `terminal.workbench` 恢复边界内。四项用例断言错误边界「工作区工作台遇到错误」不出现、控制台零错误、零 `Maximum update depth` / React #185、零未捕获 `pageerror` 与拒绝异常，并且实际渲染出消息区与输入框。对合入文件的静态核对显示，所有 `useAppStore` / `useAppStoreWithHostStatuses` / `useSyncExternalStore` 选择器都使用模块级常量、缓存 Map/Set 或稳定字符串，没有每次返回新 `[]` 或 `{}` 的写法。

**Rust release 二进制保持完好。** `native/tavro-rust/.build/darwin-arm64/tavro-rust` 为 arm64 Mach-O 可执行文件，`capabilities` 输出 109 项且 109 项全部唯一；本轮无 Rust 源码改动。安装包内的 `tavro-rust` 同样报告 109 项唯一能力。

**打包并原子重装应用。** 重建工作区包、CLI、Electron 主进程与渲染进程、Web 客户端投影和 mobile-web 资源后，用 `build-mac-local.mjs --publish never` 生成开发签名版本 `1.4.217-local.1797410489105.d8c004ba1353`。安装包内 `Tavro` 与 `tavro-rust` 均为 arm64，`codesign --verify --deep --strict` 在构建目录与安装目录均通过，包内渲染产物与 `out/renderer` 逐文件一致。新包先 `ditto` 到 `/Applications/Tavro.app.new` 复核版本与签名，再通过两次 `mv` 原子切换，随后删除旧包与 `dist/` 中的 DMG、ZIP、blockmap 和解包目录。

## 3. 没做完什么

**没有强制退出当前运行的旧应用进程。** 新包已在磁盘上就位，但运行中的旧进程仍使用旧版本；原因是本轮不打断用户正在使用的会话，需要用户自行重启 Tavro 或接受应用内重启提示后生效。桌面上的 `~/Desktop/Tavro.app` 是指向 `/Applications/Tavro.app` 的符号链接，不是第二份应用副本。

**没有做安装包内交互式桌面 E2E。** 渲染烟雾是在合并后的组件与构建产物上执行的 `happy-dom` 真实挂载测试，其中会话运行时与文件写入接口用测试替身隔离，能证明渲染路径不崩溃，不证明真实模型会话、终端或可点击工作流的端到端行为；安装包层面的验证覆盖版本、签名、arm64 二进制、109 项 Rust 能力以及渲染产物一致性。

## 4. 证据

### 测试与门禁

最终代码状态 `60b28d358` 上，Web、Node、CLI 三端 TypeScript 类型检查全部退出 0；159 个变更非图片文件的 `oxfmt --check` 通过；139 个变更代码文件的 `oxlint --deny-warnings` 退出 0，零 warning 零 error。全部 10 个分支涉及的 Vitest 批次、移动端测试批次以及新增四视图烟雾测试共 324 项测试全部通过，单批运行时间均小于 15 秒。完整命令输出见 [gates.txt](assets/2026-12-16-wave3-10-branches-integration-and-install/gates.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 构建与安装

安装包版本为 `1.4.217-local.1797410489105.d8c004ba1353`，构建时源码提交为 `d8c004ba1`；此后仅有一个测试夹具类型修正提交 `60b28d358`，不改变应用运行代码。`Info.plist` 的 `CFBundleShortVersionString` 与 `CFBundleVersion` 均为该版本，主二进制与 `tavro-rust` 均为 arm64 Mach-O，安装目录签名校验退出 0。版本、签名、能力数与清理记录见 [package-verification.txt](assets/2026-12-16-wave3-10-branches-integration-and-install/package-verification.txt)。

### 烟雾测试覆盖范围

四项真实挂载测试的视图与结果如下表，全部为 0 错误边界、0 React #185、0 控制台错误与 0 未捕获异常。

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

git log --oneline --merges e8ccb75b6..HEAD
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
file /Applications/Tavro.app/Contents/MacOS/Tavro /Applications/Tavro.app/Contents/MacOS/tavro-rust
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

## 6. 参考

- 问题登记：`docs/bug-checklist.md` 的 `BUG-044`、`BUG-045`、`BUG-046`、`BUG-047`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一批合入报告：`docs/reports/2026-12-16-wave2-9-branches-merge.md`
- 上一轮渲染崩溃修复：`docs/reports/2026-12-16-p0-workbench-error-boundary-fix.md`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
