# 第四十二批 防护弹窗关闭按钮合入、门禁、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-24
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 合入 `cDragonFly69/fix-shield-popover-close-btn`（HEAD `5335abc01`），把版本升到 `1.4.222` 并补大白话更新日志，跑类型检查、改动文件 lint 与格式检查、防护弹窗相关 Vitest、构建前后四视图真实渲染冒烟、签名 arm64 打包，再用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：合入提交为 `34ea1c741`，更新日志与版本提交为 `e91cd27b0`；`tc:node`、`tc:web` 退出 0，10 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；3 个相关测试文件 28 项全绿，其中 `workbench-render-smoke` 构建前 4/4、构建后 4/4；签名 arm64 产物 `1.4.222-local.1798042038104.e91cd27b0786` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，运行中的 Tavro 主进程 PID 77756 全程未被动过，也没有执行 `git push`。

## 1. 一句话结论

这一轮把防护弹窗的关闭按钮合入集成分支，补齐用户看得懂的更新说明，跑完静态门禁与相关单测，构建前后四视图冒烟都是 4/4，签名 arm64 新版本已经装到 `/Applications/Tavro.app`。用户当前开着的旧版本进程没有被退出或重启，继续正常在用；重启或点更新横幅后就会用上 `1.4.222`。

## 2. 做完了什么

**防护弹窗可以明确关掉。** 点开输入框盾牌后，弹窗右上角有一枚「×」。点它、点弹窗外面、按 Esc，或再点一次盾牌，都能收起。关掉之后输入框和发送按钮马上恢复可点，窗口较窄时弹窗也会留在屏幕里面。防泄漏提示和清理确认弹窗同样补上了关闭按钮。改动来自已合入的 `5335abc01`，落在 `TavroShieldGuide.tsx`、`TavroShieldChip.tsx`、`TavroShieldPopoverHeader.tsx`、`ClaudeLeakProtectionChip.tsx` 和 `DshPurgeChip.tsx`。

**更新日志与版本号。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.222-shield-popover-close` 批次，三条只说用户能看到的变化；为了守住单文件 300 行的上限，把 `1.4.217-bottom-left-restart-and-shield-probe` 与 `1.4.217-shield-foolproof-autoconfig` 两个旧批次原样移进 `local-changelog-archive.ts`，并把 `DEFAULT_LOCAL_CHANGELOG_VERSION` 回退值改为 `1.4.222`，`package.json` 升到 `1.4.222`。合入后活动日志 278 行，归档 287 行。

## 3. 没做完什么

**更早的一份安装备份被换掉了。** 原子替换时，原先的 `/Applications/.Tavro.app.old.prev`（`1.4.219-local.1798010325695.21e6b6e3a66b`）被移除，腾出位置后把上一份 `.Tavro.app.old` 改名进去。现在可回滚的上一版是 `/Applications/.Tavro.app.old` 的 `1.4.221-local.1798030806095.f0cd8a717baa`，再上一份是 `.Tavro.app.old.prev` 的 `1.4.220-local.1798019169007.4dfccb7ae303`。

**更新卡片相关的历史单测未纳入本轮。** 上一轮已经记录 `startup-changelog-model.test.ts` 与 `StartupChangelogCard.test.tsx` 仍写死旧批次。本轮任务要求的是防护弹窗相关单测和四视图冒烟，没有改这两处断言。

## 4. 证据

### 门禁

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0。10 个改动与新增的 `.ts/.tsx/.mjs` 文件用 `./node_modules/.bin/oxlint --deny-warnings` 得到 0 错 0 警，`oxfmt --check` 通过。`pnpm exec oxlint` 会把文件参数吃掉并报 0 files，所以这两项直接调用了本地二进制。

```sh
pnpm run tc:node
pnpm run tc:web
./node_modules/.bin/oxlint --deny-warnings $(git diff --name-only f63eafaa6..HEAD | grep -E '\.(ts|tsx|mjs)$')
./node_modules/.bin/oxfmt --check $(git diff --name-only f63eafaa6..HEAD | grep -E '\.(ts|tsx|mjs)$')
```

### 测试

相关 3 个测试文件共 28 项全绿：`TavroShieldPopover` 20/20，`TavroShieldVmSetupRecovery` 5/5，`NativeChatComposerActions` 3/3。`workbench-render-smoke.test.tsx` 构建前 4/4、构建后 4/4。冒烟日志里有模型目录和 bot 读取的 stderr，用例本身全部通过，断言零 ErrorBoundary、零 React #185。

```sh
pnpm test src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx --maxWorkers=2
pnpm test src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

- [node 与 web 类型检查](assets/2026-12-24-wave42-shield-popover-close-btn/tc-node-web.txt)
- [lint 与格式检查](assets/2026-12-24-wave42-shield-popover-close-btn/oxlint.txt)
- [三文件相关测试](assets/2026-12-24-wave42-shield-popover-close-btn/related-tests.txt)：3 个文件 28 项全绿
- [构建前四视图冒烟](assets/2026-12-24-wave42-shield-popover-close-btn/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-24-wave42-shield-popover-close-btn/smoke-post.txt)：4/4

### 构建

用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 执行 `pnpm run build:mac`，退出 0，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.222-local.1798042038104.e91cd27b0786`，主程序与 `tavro-rust` 均为 arm64，`codesign --verify --deep --strict` 通过，签名身份为 `Apple Development: 8615085084938 (AMS33SRKPH)`，`app.asar` SHA-256 为 `9e0fc6ebd835adcc6c742e225f30b9bee761da86ab1c27a29e1e3adc7c223603`。

- [构建日志结尾](assets/2026-12-24-wave42-shield-popover-close-btn/build-mac-tail.txt)
- [完整构建日志](assets/2026-12-24-wave42-shield-popover-close-btn/build-mac.txt)
- [产物与安装校验](assets/2026-12-24-wave42-shield-popover-close-btn/package-verification.txt)

### 热部署

`ditto` 把 `dist/mac-arm64/Tavro.app` 复制到 `/Applications/.Tavro.app.new`，校验签名、版本与 `app.asar` 哈希一致后，移除更早的 `.Tavro.app.old.prev`，把原来的 `.Tavro.app.old` 改名为 `.Tavro.app.old.prev`，再把 `/Applications/Tavro.app` 改名为 `.Tavro.app.old`，最后把 `.Tavro.app.new` 改名到 `/Applications/Tavro.app`。替换后再次校验签名退出 0，版本与哈希均与构建产物一致。

部署前后核对进程表：用户正在运行的主进程 PID 77756 启动于 `Wed Dec 23 22:32:14 2026`，替换完成后仍在。`lsof` 显示它的可执行文件 inode `383133199` 现在位于 `/Applications/.Tavro.app.old/Contents/MacOS/Tavro`，也就是替换前的 `1.4.221`。新安装包 inode 是 `384027022`。全程没有发出任何 kill、退出或重启指令。

- [安装过程](assets/2026-12-24-wave42-shield-popover-close-btn/install.txt)

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
lsof -a -p 77756 -d txt
```

提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`34ea1c741` 合入、`e91cd27b0` 更新日志与版本号、本报告），未执行 `git push`。
