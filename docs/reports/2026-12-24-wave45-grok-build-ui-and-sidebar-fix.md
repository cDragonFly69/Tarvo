# 第四十五批 Grok 聊天交互、右侧边栏按钮与提供商显示合入、门禁、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-24
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 依次合入 `cDragonFly69/fix-14224-providers-and-sidebar-btn`（`d504b4ffa`）和 `cDragonFly69/feat-grok-build-native-chat-ui`（`abfcb8726`），把版本升到 `1.4.225` 并补大白话更新日志，跑类型检查、改动文件 lint 与格式检查、五项功能相关 Vitest、构建前后四视图真实渲染冒烟、签名 arm64 打包，再用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：合入提交为 `9829cd628`、`3ec28fd13`，更新日志与版本提交为 `84cbcfad3`；`tc:node`、`tc:web` 退出 0，28 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；5 个相关测试文件 30 项全绿，`workbench-render-smoke` 构建前 4/4、构建后 4/4；签名 arm64 产物 `1.4.225-local.1798078675530.84cbcfad3e17` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，运行中的 Tavro 主进程 PID 37552 全程未被动过，也没有执行 `git push`。

## 1. 一句话结论

这一轮把 Grok 聊天的简洁交互、顶栏右上角右侧边栏按钮可点击、输入框提供商与长模型名显示、以及设置页去重后的提供商列表合入集成分支，补齐用户看得懂的更新说明，跑完静态门禁与相关单测，构建前后四视图冒烟都是 4/4，签名 arm64 新版本已经装到 `/Applications/Tavro.app`。用户当前开着的进程没有被退出或重启，继续正常在用；重启或点更新横幅后就会用上 `1.4.225`。

## 2. 做完了什么

**两次无冲突合入。** 当前 HEAD 在合入前是 Wave 44 报告 `306be5c0d`，工作区干净。两个分支的分叉点都是这个提交。`fix-14224-providers-and-sidebar-btn` 合入为 `9829cd628`。随后 `feat-grok-build-native-chat-ui` 合入为 `3ec28fd13`，`src/renderer/src/assets/main.css` 由 Git 自动合并，合入结果同时保留右侧边栏按钮样式和 Grok 聊天进度动画，文件里没有冲突标记。`en.json` 与 `zh.json` 都能被解析。

**更新日志与版本号。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.225-grok-chat-and-sidebar-fix` 批次，四条只说用户能看到的变化：Grok 聊天换成带动态思考进度、实时计时和无外框工具过程的简洁交互；顶栏右上角右侧边栏按钮可以点击；输入框显示当前提供商，过长的模型名会省略；设置里的「AI 提供商账户」不再把同一个 Grok 列两次。为了守住单文件 300 行上限，把最老的 `1.4.217-local-translation-download-and-needs-you-bar` 和 `1.4.217-dual-mode-local-translation` 原样移进 `local-changelog-archive.ts`；归档因此也会超过 300 行，于是再把归档里最老的 `1.4.217-shield-skills-usage-quota` 和 `1.4.217-app-restart-banner` 原样移进 `local-changelog-archive-earlier.ts`。`DEFAULT_LOCAL_CHANGELOG_VERSION` 回退值改为 `1.4.225`，`package.json` 升到 `1.4.225`。合入后活动日志 287 行，归档 278 行，更早归档 253 行。26 个批次编号没有重复。

## 3. 没做完什么

**更早的一份安装备份被换掉了。** 原子替换时，原先的 `/Applications/.Tavro.app.old.prev`（`1.4.222-local.1798042038104.e91cd27b0786`）被移除，腾出位置后把上一份 `.Tavro.app.old` 改名进去。现在可回滚的上一版是 `/Applications/.Tavro.app.old` 的 `1.4.224-local.1798047516104.01066daee693`，再上一份是 `.Tavro.app.old.prev` 的 `1.4.223-local.1798042892182.4c7ed5fc088c`。

**安装包按既有配置跳过了公证。** `electron-builder` 打印了 `skipped macOS notarization`，因为配置里 `notarize` 明确为 `false`。签名校验用的是开发身份 `Apple Development: 8615085084938 (AMS33SRKPH)`。打包过程里创建 `/usr/local/bin/tavro-dev` 仍因权限被拒绝，构建继续完成并退出 0。

## 4. 证据

### 门禁

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0。打包过程里的桌面类型检查打印了 `No type errors in 5,287 files`。自 `306be5c0d` 起 28 个改动与新增的 `.ts/.tsx/.mjs` 文件用 `./node_modules/.bin/oxlint --deny-warnings` 得到 0 错 0 警，`oxfmt --check` 通过。

```sh
pnpm run tc:node
pnpm run tc:web
./node_modules/.bin/oxlint --deny-warnings <listed files>
./node_modules/.bin/oxfmt --check <listed files>
```

### 测试

相关 5 个测试文件共 30 项全绿：`NetworkMonitorPanel.test.tsx` 20、`grok-build-chat-ui.test.tsx` 7、`NativeChatPickerTrigger.test.tsx` 1、`T3AgentProvidersPanel.test.tsx` 1、`RightSidebarToggle.test.tsx` 1。`workbench-render-smoke.test.tsx` 构建前 4/4、构建后 4/4。冒烟和相关测试结束时有 happy-dom 拆除阶段的 stderr，用例本身全部通过，断言零 ErrorBoundary、零 React #185。

```sh
pnpm test \
  src/renderer/src/app-shell/chrome/RightSidebarToggle.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx \
  src/renderer/src/components/settings/accounts/t3-providers/T3AgentProvidersPanel.test.tsx \
  src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx \
  src/renderer/src/components/native-chat/grok/grok-build-chat-ui.test.tsx \
  --maxWorkers=2
pnpm test src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

- [类型检查](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/tc.txt)
- [lint](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/oxlint.txt)
- [格式检查](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/oxfmt.txt)
- [相关测试](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/related-tests.txt)：5 个文件 30 项全绿
- [构建前四视图冒烟](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/smoke-post.txt)：4/4

### 构建

用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 执行 `pnpm run build:mac`，退出 0，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.225-local.1798078675530.84cbcfad3e17`，主程序与 `tavro-rust` 均为 arm64，`codesign --verify --deep --strict` 通过，签名身份为 `Apple Development: 8615085084938 (AMS33SRKPH)`，`app.asar` SHA-256 为 `07cbc54aca6329f09818f162f227e549b4679fbf754e0906c88822a2944ca345`。

- [构建日志结尾](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/build-mac-tail.txt)
- [完整构建日志](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/build-mac.txt)
- [产物校验](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/package-verification.txt)

### 热部署

`ditto` 把 `dist/mac-arm64/Tavro.app` 复制到 `/Applications/.Tavro.app.new`，校验签名、版本与 `app.asar` 哈希一致后，移除更早的 `.Tavro.app.old.prev`，把原来的 `.Tavro.app.old` 改名为 `.Tavro.app.old.prev`，再把 `/Applications/Tavro.app` 改名为 `.Tavro.app.old`，最后把 `.Tavro.app.new` 改名到 `/Applications/Tavro.app`。替换后再次校验签名退出 0，版本与哈希均与构建产物一致。

部署前后核对进程表：用户正在运行的主进程 PID 37552 启动于 `Thu Dec 24 08:51:09 2026`，替换完成后仍在，启动时间没有变化。`lsof` 显示它的可执行文件现在位于 `/Applications/.Tavro.app.old/Contents/MacOS/Tavro`，inode `384607803`，也就是替换前的 `1.4.224`。新安装包 inode 是 `385201875`。全程没有发出任何 kill、退出或重启指令。

- [安装过程](assets/2026-12-24-wave45-grok-build-ui-and-sidebar-fix/install.txt)

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
lsof -a -p 37552 -d txt
```

提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`9829cd628`、`3ec28fd13` 两次合入，`84cbcfad3` 更新日志与版本号，本报告），未执行 `git push`。
