# 第四十一批 完全隔离账号态同步与盾牌快捷引导弹窗（BUG-084）合入、门禁、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-23
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 合入 `cDragonFly69/fix-shield-auth-sync-and-popover`（HEAD `e51ab9f35`），把版本升到 `1.4.221` 并补大白话更新日志，跑类型检查、改动文件 lint 与格式检查、相关 Vitest 套件、构建前后四视图真实渲染冒烟、签名 arm64 打包，再用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：合入提交为 `6bf3ba6d0`，更新日志与版本提交为 `f0cd8a717`；`tc:node`、`tc:web` 退出 0，21 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；7 个相关测试文件 80 项全绿，其中 `workbench-render-smoke` 构建前 4/4、构建后 4/4；签名 arm64 产物 `1.4.221-local.1798030806095.f0cd8a717baa` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，运行中的 Tavro 主进程 PID 95209 全程未被动过，也没有执行 `git push`。

## 1. 一句话结论

这一轮把「完全隔离」的账号态同步和输入框盾牌快捷引导弹窗干净合入集成分支，补齐用户看得懂的更新说明，跑完静态门禁与相关单测，构建前后四视图冒烟都是 4/4，签名 arm64 新版本已经装到 `/Applications/Tavro.app`。用户当前开着的旧版本进程没有被退出或重启，继续正常在用；重启或点更新横幅后就会用上 `1.4.221`。

## 2. 做完了什么

**开启「完全隔离」后不再提示未登录。** 打开完全隔离时会把当前已登录的账号凭据安全同步进隔离环境，Antigravity、Claude、Codex 三家都覆盖，发消息时不用重新登录。改动落在 `src/main/security/shield/vm/shield-vm-credential-sync.ts` 及启动链路上的 `shield-launch.ts`、`shield-session-launch.ts`、`shield-vm-orchestrator.ts`。

**点输入框盾牌弹出快捷引导。** 恢复盾牌图标的引导弹窗，可一键在「透明观测」和「完全隔离」之间切换，弹窗里的「查看实时网络流量与连接」按钮会打开右侧网络面板。改动落在 `TavroShieldChip.tsx` 和新增的 `TavroShieldGuide.tsx`。

**盾牌颜色与网络健康态对齐。** 盾牌只在网络真正异常时才亮警示色，正常连接不再误亮。相关逻辑在 `shield-panel-backend-adapter.ts`。

**「最新连接」过滤内部探测噪声。** 列表里不再出现程序内部探测用的裸 IP 连接。改动落在 `network-telemetry.ts`。

**开关副标题与生效时机对齐。** 「完全隔离」开关下方的说明文字改成和实际生效时机一致的写法，中英文文案同步更新。

**更新日志与版本号。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.221-shield-auth-sync-and-guide` 批次，五条只说用户能看到的变化；为了守住单文件 300 行的上限，把 `1.4.218` 与 `1.4.217-shield-auto-setup` 两个旧批次原样移进 `local-changelog-archive.ts`，并把 `DEFAULT_LOCAL_CHANGELOG_VERSION` 回退值改为 `1.4.221`，`package.json` 升到 `1.4.221`。

## 3. 没做完什么

**构建需要宿主完整权限。** 第一次以受限沙箱执行 `pnpm run build:mac` 时，SwiftPM 以嵌套 `sandbox-exec` 启动清单编译被系统拦下（`sandbox_apply: Operation not permitted`），`~/Library` 下的 SwiftPM 缓存也不可写，构建在 `build-computer-macos` 步骤失败并退出 1。改用完整权限重跑后全程退出 0，产物正常。

**更新卡片相关的两条历史单测仍失败。** `startup-changelog-model.test.ts` 与 `StartupChangelogCard.test.tsx` 里共 5 条用例仍写死最新批次是 `release-1.4.217`，在本轮合入之前（`1.4.220` 批次已在顶部时）就已经失败。它们不在本轮任务要求的测试范围内，本轮没有改动；需要单独一轮把断言改成跟随最新批次。

## 4. 证据

### 门禁

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0，无诊断输出。21 个改动与新增的 `.ts/.tsx/.mjs` 文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过。

```sh
pnpm run tc:node
pnpm run tc:web
pnpm exec oxlint --deny-warnings $(git diff --name-only df33d758b..HEAD | grep -E '\.(ts|tsx|mjs)$')
pnpm exec oxfmt --check $(git diff --name-only df33d758b..HEAD | grep -E '\.(ts|tsx|mjs)$')
```

### 测试

相关 7 个测试文件共 80 项全绿，其中 `workbench-render-smoke.test.tsx` 4/4，`shield-vm-credential-sync` 7/7，`TavroShieldPopover` 18/18，`network-monitor` 38 项，`NetworkMonitorPanel` 7/7，`shield-vm-credential-wiring` 1/1，`TavroShieldVmSetupRecovery` 5/5。

```sh
pnpm test src/main/security/shield/__tests__/shield-vm-credential-sync.test.ts \
  src/main/security/shield/__tests__/shield-vm-credential-wiring.test.ts \
  src/main/security/network-monitor/__tests__/network-monitor.test.ts \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx \
  src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

- [node 类型检查](assets/2026-12-23-wave41-shield-auth-sync-and-guide/tc-node.txt)
- [lint 与格式检查](assets/2026-12-23-wave41-shield-auth-sync-and-guide/oxlint.txt)
- [七文件相关测试](assets/2026-12-23-wave41-shield-auth-sync-and-guide/related-tests.txt)：7 个文件 80 项全绿
- [构建前四视图冒烟](assets/2026-12-23-wave41-shield-auth-sync-and-guide/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-23-wave41-shield-auth-sync-and-guide/smoke-post.txt)：4/4

### 构建

用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 执行 `pnpm run build:mac`，退出 0，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.221-local.1798030806095.f0cd8a717baa`，架构 arm64，`codesign --verify --deep --strict` 通过，`app.asar` SHA-256 为 `dfe98edd5110228ec3741178d9bdbab149622d9389b808d1efc4c4a138145464`。

- [构建日志结尾](assets/2026-12-23-wave41-shield-auth-sync-and-guide/build-mac-tail.txt)
- [产物与安装校验](assets/2026-12-23-wave41-shield-auth-sync-and-guide/package-verification.txt)

### 热部署

`ditto` 把 `dist/mac-arm64/Tavro.app` 复制到 `/Applications/.Tavro.app.new`，校验签名、版本与 `app.asar` 哈希一致后，把原来的 `.Tavro.app.old` 改名为 `.Tavro.app.old.prev`，再把 `/Applications/Tavro.app` 改名为 `.Tavro.app.old`，最后把 `.Tavro.app.new` 改名到 `/Applications/Tavro.app`。替换后再次校验签名退出 0，版本与哈希均与构建产物一致；`.Tavro.app.old` 保留上一版 `1.4.220-local.1798019169007.4dfccb7ae303` 作为回滚副本。

部署前后核对进程表：用户正在运行的 `/Applications/Tavro.app/Contents/MacOS/Tavro` 主进程 PID 95209 及其 `tavro-rust` 辅助进程在替换完成后仍在，全程没有发出任何 kill、退出或重启指令。

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`6bf3ba6d0` 合入、`f0cd8a717` 更新日志与版本号、本报告），未执行 `git push`。
