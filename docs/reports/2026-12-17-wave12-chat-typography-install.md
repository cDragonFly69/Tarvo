# 第十二批（Wave 12）聊天排版方案 B 合入、四视图冒烟验证与 macOS arm64 原子重装报告

日期：2026-12-17
范围：在主集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 以 `--no-ff` 合入 `e6cd81bb7`（方案 B 聊天排版精调），完成三端类型检查、格式与 lint、9 个关联测试文件 52 项、四视图真实渲染烟雾、Chromium 排版计算样式断言、三目标 `tavrod-template` 构建与签名 arm64 打包，并原子替换 `/Applications/Tavro.app`
结论：目标分支已无冲突合入，方案 B 字号阶梯与字体栈已生效，四视图烟雾与全部门禁通过；带三目标模板、`pg`/`mysql2` 与 NAS 云端地址的新签名应用已原子安装，旧进程未被强杀，也未推送。

## 1. 一句话结论

`cDragonFly69/feat-chat-typography-t3code-orca-reuse` 的两次提交（`c4edf06e7` 与 `e6cd81bb7`）已通过合并提交 `91a3d09a8` 以 `--no-ff` 合入主集成分支，合并过程没有文本冲突。三端 TypeScript 检查、19 个改动文件格式检查、13 个改动代码文件 lint、9 个聊天排版 Vitest 文件 52 项、四视图真实渲染烟雾 4 项、无头 Chromium 排版计算样式断言以及 `tavro-rust` 109/109 能力校验全部通过；新的签名 macOS arm64 应用已原子替换到 `/Applications/Tavro.app`，本机剩余的旧 Tavro 进程 PID 4862 未被强杀，需要你自行按 `Cmd + Q` 退出后重新打开才会运行新版本。

## 2. 做完了什么

**方案 B 聊天排版已合入并叠加在 Wave 11 之上。** 合并后主分支同时保留第十一批的 GPU 与空载优化规则、`prefers-reduced-motion` 去动画块位于 `[data-task-step-dots]` 与 `[data-task-working-shimmer]` 动画规则之后，以及本次新增的聊天字号阶梯 `--text-chat-summary: 0.8125rem`（13px）、`--text-chat-preview: 0.78125rem`（12.5px）、`--text-chat-command: 0.75rem`（12px）。无衬线字体栈改为 `"SF Pro Text", -apple-system, BlinkMacSystemFont, "Inter Variable", "PingFang SC", "Hiragino Sans GB", "Segoe UI", system-ui, sans-serif`，等宽栈首选 `'SF Mono'`；正文 14px / 23px / 400、`-0.011em` 字距，浅色 96% 暖炭黑与深色 90% 前景，行内代码 0.88em 无边框胶囊，活动摘要 13px、实时预览 12.5px、命令与明细 12px。合并无文本冲突，未做额外语义改写。

**四条不变量红线逐一核查通过。** `src/shared/product/tavro-cloud.json` 保持 `authOrigin: "https://auth.pipimoew.asia"` 与 `relayOrigin: "https://relay.pipimoew.asia"`；`config/packaged-runtime-node-modules.cjs` 保留 `mysql2` 与 `pg`；`main.css` 的 Wave 11 GPU/空载规则与去动画块顺序未被本次合并改动，新增字号 token 位于 `@theme` 块内；深蓝无下划线 Markdown 文件链接（`.native-chat-markdown a[data-native-chat-file-link]` 使用 `--chat-file-link` 且 `text-decoration: none`）、中性灰工具行、340ms 收起与 Antigravity 经典路径均保留。改动文件中只有既有的 `useShallow(selectNativeChatAppearanceSettings)` 与返回原始值的 `useAppStore((state) => state.keybindings)`，没有返回新对象或新数组的选择器，不存在新增 React #185 风险。

**全量门禁在合并后的最终提交上通过。** Node、Web、CLI 三端类型检查全部退出 0；19 个改动文本文件通过 `oxfmt --check`，13 个改动代码文件（TS、TSX、MJS）通过 `oxlint --deny-warnings`（0 错误 0 警告）；9 个聊天排版关联 Vitest 文件 52 项全部通过；`tavro-rust` 的 release 二进制、darwin-arm64 预构建二进制与预构建产物均输出 109 项能力且 109 项唯一。完整输出见 [三端类型检查](assets/2026-12-17-wave12-chat-typography-install/typecheck.txt)、[格式与 lint](assets/2026-12-17-wave12-chat-typography-install/format-lint.txt)、[聊天排版测试](assets/2026-12-17-wave12-chat-typography-install/tests-chat.txt) 与 [Rust 能力](assets/2026-12-17-wave12-chat-typography-install/rust-capabilities.txt)。

**四视图真实渲染烟雾与 Chromium 排版断言通过。** `workbench-render-smoke.test.tsx` 覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式，4 项全部通过，每项均断言 `RecoverableRenderErrorBoundary` 未触发、控制台错误为空、窗口错误与未决 Promise 拒绝为空，未出现 `React #185`。另外在无头 Chromium 中运行 `verify-chat-typography.mjs`，对明暗双主题的真实示例夹具逐项断言正文 14px / 23px、字距 `-0.154px`、标题 `-0.24px`、行内代码 12.32px 且无边框、摘要 13px / 19px / `-0.065px`、预览 12.5px、命令与明细 12px、`optimizeLegibility`、暖炭黑与深色前景，以及 Antigravity 经典路径仍渲染 `[data-antigravity-tool-run="true"]` 而不渲染融合预览，脚本退出 0。证据见 [四视图烟雾](assets/2026-12-17-wave12-chat-typography-install/smoke.txt) 与 [Chromium 排版断言](assets/2026-12-17-wave12-chat-typography-install/typography-fixture.txt)。

**签名版 macOS arm64 应用已构建、验证并原子安装。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标构建 `tavrod-template` 并通过全文件哈希校验，随后将 `DEVELOPER_DIR` 指向 `/Applications/Xcode.app/Contents/Developer` 执行 `pnpm run build:mac`。构建版本为 `1.4.217-local.1797506564549.91a3d09a88a2`，构建目录与安装目录的 `codesign --verify --deep --strict` 均通过，主程序、`tavro-rust` 与终端宿主均为 arm64；安装包内三目标模板校验通过，`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`，`app.asar` 内云端地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。安装时用 `ditto` 复制到 `/Applications` 同卷暂存目录并验签，再通过两次重命名完成原子替换，新包复验通过后才删除旧备份。

**中间产物已清理，旧进程未被强杀。** 工作区 `dist/`、`out/tavrod-template`、`out/.tavrod-template-build` 与 `out/.tavrod-template-targets.json` 已删除，`/Applications` 下只保留一份 `/Applications/Tavro.app`。安装前后旧进程 PID 4862 一直在运行，未执行任何强杀操作；也未执行 `git push`。

## 3. 没做完什么

**没有强制退出正在运行的旧 Tavro 进程。** 安装时 PID 4862 仍运行旧版本，需要你自己按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会真正运行。

**没有在打包后的 Electron 窗口内逐视图点击验收。** 本轮验证包含四视图挂载烟雾、无头 Chromium 排版计算样式断言与截图、52 项定向单元测试以及安装包静态校验，不包含在打包应用里逐项点击聊天视图的端到端操作。

**没有执行 `git push`。** 按任务要求仅在本地分支提交了合并提交与本报告。

## 4. 证据

### 门禁与测试

三端类型检查全部退出 0；19 个改动文本文件通过 `oxfmt --check`，13 个改动代码文件通过 `oxlint --deny-warnings`；9 个聊天排版测试文件 52 项全部通过；四视图烟雾 4 项全部通过；`tavro-rust` 三处二进制均为 109 项能力且 109 项唯一；Chromium 排版脚本退出 0 且无 `pageerror`。完整记录见 [类型检查](assets/2026-12-17-wave12-chat-typography-install/typecheck.txt)、[格式与 lint](assets/2026-12-17-wave12-chat-typography-install/format-lint.txt)、[聊天排版测试](assets/2026-12-17-wave12-chat-typography-install/tests-chat.txt)、[四视图烟雾](assets/2026-12-17-wave12-chat-typography-install/smoke.txt)、[Rust 能力](assets/2026-12-17-wave12-chat-typography-install/rust-capabilities.txt) 与 [Chromium 排版断言](assets/2026-12-17-wave12-chat-typography-install/typography-fixture.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
TAVRO_FIXTURES_BROWSER="/Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/verify-chat-typography.mjs
```

### 最终排版渲染截图

以下截图由组件 fixture 在无头 Chromium 中渲染真实 `NativeChatTypography:showcase` 夹具得到，视口 900px、2 倍像素密度，包含中英文混排正文、行内代码、活动流摘要、三行实时预览与展开明细。明暗两张截图的哈希与分支原截图一致，证明合并未改变方案 B 的最终视觉输出。

![方案 B 最终浅色排版](assets/2026-12-17-wave12-chat-typography-install/native-chat__NativeChatTypography--showcase.light.png)

![方案 B 最终深色排版](assets/2026-12-17-wave12-chat-typography-install/native-chat__NativeChatTypography--showcase.dark.png)

### 构建与安装

新包版本为 `1.4.217-local.1797506564549.91a3d09a88a2`，构建源码提交为 `91a3d09a88a2`。构建目录与安装目录的 `codesign --verify --deep --strict` 均退出 0；主程序、`tavro-rust` 与终端宿主均为 arm64 Mach-O；安装包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一；安装包内 `tavrod-template/tavrod-template.json` 通过 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标全文件哈希校验；`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`；`app.asar` 内 `tavro-cloud.json` 的认证与中继地址为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。`/Applications` 下只保留 `/Applications/Tavro.app` 一份应用；工作区 `dist/` 与模板构建产物已清理；旧进程 PID 4862 未被强杀。完整记录见 [安装与模板校验](assets/2026-12-17-wave12-chat-typography-install/package-verification.txt)、[模板构建记录](assets/2026-12-17-wave12-chat-typography-install/build-template.txt) 与 [打包日志](assets/2026-12-17-wave12-chat-typography-install/build-mac.txt)。

## 5. 需要你决定的问题

没有需要你决定的问题；唯一待办是你自行重启应用让新版本生效。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核合并提交、旧进程状态、签名、版本、模板目标、打包内云端地址、打包依赖与 Rust 能力。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"

git log --oneline --merges ca4d2c748..HEAD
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

- 分支交付报告：`docs/reports/2026-12-17-chat-typography-t3code-orca-reuse.md`
- 云端配置：`src/shared/product/tavro-cloud.json`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 排版计算样式验证：`config/scripts/component-fixtures/verify-chat-typography.mjs`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 上一批合入报告：`docs/reports/2026-12-17-wave11-3-branches-install.md`
- 原生聊天排版规范：`docs/styleguide/native-chat.md`
- 来源登记：`docs/source-provenance.md`（随分支携带 T3 Code 与 Orca 的 MIT 复用登记）
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、报告与证据已本地提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支，未执行 `git push`。
