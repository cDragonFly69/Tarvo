# 第五批全量 Agent 原生时间线合入、四视图渲染烟雾防线与 macOS arm64 重装报告

日期：2026-12-16
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 以 `--no-ff` 合入 `cDragonFly69/feat-agent-native-timelines`（`49a391cdf`），跑通门禁、四视图真实组件渲染烟雾防线并原子覆盖安装 `/Applications/Tavro.app`
结论：分支以 `609b9d18c` 合入，仅 1 个测试文件冲突且已按双方特性合并解决；三端类型检查、105 个改动文件格式与 lint、12 个时间线套件 56 项测试、work-run 性能契约、9 个 Wave 4 关键测试与四视图真实挂载烟雾全部通过；新包已签名并原子覆盖安装，`dist/` 与安装镜像已清理。

## 1. 一句话结论

全量 12 Agent 原生时间线（12 槽位 Registry 与 11 个独立原生 Renderer）已合入主集成分支，同时保留了 Wave 4 的 Gemini 经典思考动效、输入框对调与底栏等改动。合入后的代码通过类型、格式、lint、定向测试与四视图真实渲染烟雾，四类视图均为 0 个 `ErrorBoundary`、0 个 React #185、0 个未捕获 `pageerror`。macOS arm64 新包已通过签名校验并覆盖安装到 `/Applications/Tavro.app`，本机没有残留的构建包或安装镜像。

## 2. 做完了什么

**目标分支以 `--no-ff` 合入。** `cDragonFly69/feat-agent-native-timelines` 的终审提交 `49a391cdf` 已合入为合并提交 `609b9d18c`。合并涉及 `NativeChatReasoningRow.tsx`、`NativeChatTurnActivityLine.tsx`、`native-chat-thinking-style.test.tsx` 三个交叉文件，前两个由 Git 自动合并且保留了双方改动，仅测试文件出现内容冲突。

**双方特性同时保留。** 合并后的 `NativeChatToolRun` 按 Wave 5 的 `runtimeTimelines` 注册表分发 12 个槽位（11 个 `native: true` 独立渲染器加 `generic` 兜底），同时保留 Wave 4 的 `isGemini` 经典样式传入成员列表与输入框、底栏、状态栏、悬浮按钮改动。`NativeChatTurnActivityLine` 与 `NativeChatReasoningRow` 保留 Wave 4 的 Gemini `Sparkles` 脉冲与 `data-task-working-shimmer`、经典星光图标且不渲染 Canvas 的逻辑，并改用 Wave 5 的 `useNativeChatThinkingStyle` 运行时身份判断；`main.css` 中 Wave 4 的经典动效规则未受影响。冲突测试文件保留 Wave 5 的运行时身份路由断言与原生时间线断言，同时保留 Wave 4 的 Gemini 经典活动行/推理行动画测试、Canvas 动画与可见性暂停测试，并补充了通用兜底路径的 `text-sm` 与动效停止断言。

**门禁与定向测试通过。** 在合并提交 `609b9d18c` 上，Web、Node、CLI 三端 TypeScript 类型检查全部退出 0；自基线 `9f9fe95e1` 起 105 个改动源码/脚本文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 全部退出 0。12 个时间线 Vitest 套件共 56 项全部通过（分支原有的 51 项加上合并保留的 Wave 4 经典动效用例），work-run 性能契约测试 1 项通过，Wave 4 关键单测 9 个文件 25 项全部通过。

**四视图真实渲染烟雾前置通过。** 在打包前运行 `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`，Bot Home Chat、文件夹工作区聊天、普通项目聊天与 TCode 模式四项用例全部通过，断言零 `ErrorBoundary`、零 React #185、零未捕获 `pageerror`。

**Rust release 二进制保持完好。** `native/tavro-rust/.build/darwin-arm64/tavro-rust` 为 arm64 Mach-O 可执行文件，`capabilities` 输出 109 项且 109 项全部唯一；本轮无 Rust 源码改动。

**打包并原子重装应用。** 重建工作区包、CLI、Electron 主进程与渲染进程、Web 客户端投影、mobile-web 资源与 skills CLI 校验后，用 `build-mac-local.mjs --publish never` 生成开发签名版本 `1.4.217-local.1797420751571.609b9d18cf54`。构建目录与安装目录内 `Tavro` 与 `tavro-rust` 均为 arm64，安装包内 `tavro-rust` 同样报告 109 项唯一能力，`codesign --verify --deep --strict` 在构建目录与安装目录均通过。新包先 `ditto` 到 `/Applications/Tavro.app.new` 复核版本与签名，再通过两次 `mv` 原子切换，随后删除旧包与本工作区的 `dist/` 目录（含 DMG、ZIP、blockmap 与解包目录）。

## 3. 没做完什么

**没有强制退出当前运行的旧应用进程。** 新包已在磁盘上就位，运行中的旧进程仍使用旧版本；需要用户自行重启 Tavro 或接受应用内重启提示后生效。桌面上的 `~/Desktop/Tavro.app` 是指向 `/Applications/Tavro.app` 的符号链接，不是第二份应用副本。

**没有做安装包内交互式桌面 E2E。** 渲染烟雾是在合并后的组件上用 `happy-dom` 真实挂载运行的测试，其中会话运行时与文件写入接口用测试替身隔离，能证明渲染路径不崩溃，不证明真实模型会话、终端或可点击工作流的端到端行为；安装包层面的验证覆盖版本、签名、arm64 二进制、109 项 Rust 能力与完整打包流程。

## 4. 证据

### 测试与门禁

当前代码状态 `609b9d18c` 上，Web、Node、CLI 三端类型检查、105 个改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 全部退出 0。四视图烟雾测试 4 项全部通过；12 个时间线套件 56 项全部通过；work-run 性能契约 1 项通过；Wave 4 关键单测 9 个文件 25 项全部通过。完整命令输出见 [gates.txt](assets/2026-12-16-wave5-agent-native-timelines-integration-and-install/gates.txt) 与 [tests.txt](assets/2026-12-16-wave5-agent-native-timelines-integration-and-install/tests.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

### 构建与安装

安装包版本为 `1.4.217-local.1797420751571.609b9d18cf54`，构建时源码提交为 `609b9d18c`。`Info.plist` 的 `CFBundleShortVersionString` 与 `CFBundleVersion` 均为该版本，主二进制与 `tavro-rust` 均为 arm64 Mach-O，安装目录签名校验退出 0。版本、签名、能力数与清理记录见 [package-verification.txt](assets/2026-12-16-wave5-agent-native-timelines-integration-and-install/package-verification.txt)。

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

- 分支终审报告：`docs/reports/2026-12-16-agent-native-timelines-p3-final-acceptance.md`
- 分支阶段报告：`docs/reports/2026-12-16-agent-native-timelines-p0.md`、`docs/reports/2026-12-16-agent-native-timelines-p1a-dsh-antigravity.md`、`docs/reports/2026-12-16-agent-native-timelines-p1b.md`、`docs/reports/2026-12-16-agent-native-timelines-p2.md`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 上一批合入报告：`docs/reports/2026-12-16-wave4-3-branches-integration-and-install.md`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
