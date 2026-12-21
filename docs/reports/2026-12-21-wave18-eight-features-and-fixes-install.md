# 第十八批（Wave 18）八项功能与修复统一合入、四视图渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 依次合入 8 个已通过独立只读审查的分支，整理 `BUG-062` 到 `BUG-066` 编号，补齐 Wave 18 本地更新日志，完成门禁、定向测试、构建前后四视图真实渲染冒烟、签名 macOS arm64 打包、原子覆盖安装与隔离启动验证
结论：8 个分支已全部合入，既有 Wave 16 与 Wave 17 改动完整保留；门禁、定向测试与构建前后四视图冒烟全部通过；新签名 arm64 应用已原子覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797840335368.93370d9ef5ed`，隔离 profile 启动存活 10 秒后优雅退出，用户当前主进程 PID 23618 未被触碰，未执行 `git push`。

## 1. 一句话结论

八项已审查功能与修复已经合入、验证并覆盖安装，新版本可以正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**8 个已审查分支已依次合入，既有修复完整保留。** 集成主分支从 `6fd6093fc` 以 `--no-ff` 依次合入 8 个分支，最后一个合入提交为 `0d4a82c40`，各分支原始提交与合入顺序见[合并核对](assets/2026-12-21-wave18-eight-features-and-fixes-install/merge-summary.txt)。`docs/bug-checklist.md` 中 5 个分支并行新增 `BUG-062` 的冲突已全部保留并顺次重排为 `BUG-062` 到 `BUG-066`，对应关系为：已退出 Worker 句柄结算 `BUG-062`、可视化放大与 Lightbox `BUG-063`、Bot 设置三栏弹窗 `BUG-064`、子会话 2 分钟自动关闭 `BUG-065`、Antigravity 实时流式预览 `BUG-066`。`en.json`、`zh.json` 等语言文件合并后均保留双方新增键并通过 JSON 解析校验，`854651f3f`（`BUG-058`）、`c056f625e`（Wave 16）与 `6fd6093fc`（Wave 17）的祖先检查均返回 0。

**Wave 18 更新日志已写入并同步测试。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `wave-18` 条目，覆盖本次八项更新；`StartupChangelogCard.test.tsx` 与 `startup-changelog-model.test.ts` 的首条批次断言同步更新，提交为 `0ed805633`。合入后还处理了四处整合问题，提交为 `d71d1769c` 与 `93370d9ef`：持久化 journal schema 补充可选 `providerRetry` 声明使 `tc:node` 通过；放大预览对话框滚动容器补上 `scrollbar-sleek` 通过提交钩子样式规则；可视化 shell 测试调整 happy-dom 类型标注；内嵌预览测试为假 `contentWindow` 补上 `postMessage` 桩，消除 7 个测试进程未捕获异常。打包所用源码提交为 `93370d9ef`。

**静态门禁、定向测试与四视图真实渲染冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；87 个改动代码文件 `oxlint --deny-warnings` 退出 0；101 个改动文件 `oxfmt --check` 退出 0。定向 Vitest 共 23 个测试文件 199 项全部通过，覆盖 `NativeChatProviderFailureRow`、`native-chat-provider-retry-runs`、`retained-worker-follow-up`、`BotItemWorkers`、`TokenUsageBreakdownPane` 与 `usage-billing-breakdown`、`NativeChatInlineVisual`、`NativeChatMarkdownImage.lightbox`、`native-chat-visual-shell`、`NativeChatModelRoutePicker.layout`、`worker-auto-close`、`worker-terminal-auto-release`、`window-engagement`、`antigravity-phase1`、`native-chat-activity-preview`、`native-chat-history-activity`、`SidebarBotsNavEntry`、`bot-sidebar-older-chats-claims`、`StartupChangelogCard` 与 `startup-changelog-model` 等。四视图真实渲染冒烟在构建前与构建后各执行一次，每次 4 项全部通过，均覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，且零 `ErrorBoundary`、零 React `#185`、零未捕获 `pageerror`。输出见[类型检查](assets/2026-12-21-wave18-eight-features-and-fixes-install/tc-node.txt)、[类型检查 web](assets/2026-12-21-wave18-eight-features-and-fixes-install/tc-web.txt)、[lint](assets/2026-12-21-wave18-eight-features-and-fixes-install/oxlint.txt)、[格式检查](assets/2026-12-21-wave18-eight-features-and-fixes-install/oxfmt-check.txt)、[定向测试](assets/2026-12-21-wave18-eight-features-and-fixes-install/tests-targeted.txt)、[构建前冒烟](assets/2026-12-21-wave18-eight-features-and-fixes-install/smoke-pre.txt)与[构建后冒烟](assets/2026-12-21-wave18-eight-features-and-fixes-install/smoke-post.txt)。

**签名 arm64 应用已完成构建与包内校验。** 使用 Node 24.22.3、pnpm 12.18.0 执行 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm run build:mac --dir --arm64 --publish never`，构建退出 0，产物版本为 `1.4.217-local.1797840335368.93370d9ef5ed`。构建产物 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109/109，三目标模板、`mysql2`/`pg` 与云端地址 `https://auth.pipimoew.asia`、`https://relay.pipimoew.asia` 均核对通过。`app.asar` SHA-256 为 `e3c9bb9cd7ff4c49f74f042a7bc21dec1049c8badd16e76bc0b9c37476f4626a`；包内 `out/renderer/assets/App-DVGeWdo9.js` 包含 `data-startup-changelog-card`、`Wave 18`、`wave-18` 与 `data-sidebar-bot-provider-icon`，`out/renderer/assets/zh-BCwYtUfv.json` 与 `status-bar-agent-gating-DQxmvm2z.js` 分别包含「Token 消耗明细」与 `token-usage-breakdown`，`out/renderer/assets/NativeChatCodeBlock-DUoUmG8N.js` 包含内嵌预览放大弹窗标记 `data-native-chat-visual-preview-dialog`，`integration-status-pill-DNTrKMdX.js` 包含 `data-native-chat-provider-failure` 与 `data-native-chat-retry-row`。`BotProviderBrandIcon` 组件函数名在压缩后被改写，其渲染契约属性 `data-sidebar-bot-provider-icon` 已确认存在于包内。记录见[打包摘要](assets/2026-12-21-wave18-eight-features-and-fixes-install/build-mac.txt)、[完整构建日志](assets/2026-12-21-wave18-eight-features-and-fixes-install/build-mac-full.txt)、[构建产物校验](assets/2026-12-21-wave18-eight-features-and-fixes-install/package-verification.txt)与[包内标记](assets/2026-12-21-wave18-eight-features-and-fixes-install/asar-markers.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave18`，验签并核对 `app.asar` SHA-256 与源构建一致后，通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arm64、109/109 Rust 能力、三目标模板、`mysql2`/`pg` 与 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出，派生 daemon（PID 65194）已清理，临时 profile 已删除，用户既有主进程 PID 23618 全程保持运行。记录见[安装过程](assets/2026-12-21-wave18-eight-features-and-fixes-install/install.txt)、[安装后校验](assets/2026-12-21-wave18-eight-features-and-fixes-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave18-eight-features-and-fixes-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 23618 仍在运行旧版本 `1.4.217-local.1797834853482.d15c74d8d417`；为避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、云端地址、包内标记与 `app.asar` SHA-256 完成，没有做图形窗口里的逐项点击验收。

**没有执行 `git push`。** 合入提交、本地更新日志、整合修复、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

合入后的最后一次合并提交为 `0d4a82c40`，补齐 Wave 18 更新日志、整合修复与打包所用源码提交为 `93370d9ef`。`tc:node` 与 `tc:web` 均退出 0，87 个改动代码文件 `oxlint --deny-warnings` 退出 0，101 个改动文件 `oxfmt --check` 退出 0；23 个定向测试文件 199 项全部通过，其中 `workbench-render-smoke.test.tsx` 4/4；四视图冒烟在构建前后各 4/4 通过。上述测试与冒烟属于进程内/测试运行时验证，不替代图形窗口人工点击。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  $(git diff --name-only 6fd6093fc -- '*test.ts' '*test.tsx' | grep -v '^docs/') \
  src/renderer/src/components/maintenance/update-card/startup-changelog-policy.test.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

### 构建、安装与启动

最终安装版本为 `1.4.217-local.1797840335368.93370d9ef5ed`，构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0，`app.asar` SHA-256 均为 `e3c9bb9cd7ff4c49f74f042a7bc21dec1049c8badd16e76bc0b9c37476f4626a`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户主进程 PID 23618 未被触碰。签名与包内标记校验证明安装包内容，隔离启动只证明进程能够启动并干净退出。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-21-wave17-restore-agy-phase1-and-fix-history-install.md`
- 防回归清单：`docs/bug-checklist.md`
- 内置本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
