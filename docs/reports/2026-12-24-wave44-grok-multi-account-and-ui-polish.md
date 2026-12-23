# 第四十四批 Grok 多账号、未联网智能体隐藏与指令默认折叠合入、门禁、四视图冒烟与签名 arm64 热部署报告

日期：2026-12-24
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上以 `--no-ff` 依次合入 `cDragonFly69/feat-grok-multi-account`（`25b1e3b2a`）、`cDragonFly69/feat-network-hide-idle-agents`（`2719907d3`）和 `cDragonFly69/feat-agy-command-default-collapsed`（`5a8a41024`），把版本升到 `1.4.224` 并补大白话更新日志，跑类型检查、改动文件 lint 与格式检查、三项功能相关 Vitest、构建前后四视图真实渲染冒烟、签名 arm64 打包，再用带签名的产物原子替换 `/Applications/Tavro.app`。
结论：合入提交为 `0433f7202`、`05cec35a4`、`22298614e`，更新日志与版本提交为 `01066daee`；`tc:node`、`tc:web` 退出 0，67 个改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；12 个相关测试文件 86 项全绿，`workbench-render-smoke` 构建前 4/4、构建后 4/4；签名 arm64 产物 `1.4.224-local.1798047516104.01066daee693` 已原子替换到 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict`，运行中的 Tavro 主进程 PID 60772 全程未被动过，也没有执行 `git push`。

## 1. 一句话结论

这一轮把 Grok 多账号登录与模型选择、右侧网络面板隐藏还没联网的智能体、以及 Antigravity 聊天指令默认收起合入集成分支，补齐用户看得懂的更新说明，跑完静态门禁与相关单测，构建前后四视图冒烟都是 4/4，签名 arm64 新版本已经装到 `/Applications/Tavro.app`。用户当前开着的进程没有被退出或重启，继续正常在用；重启或点更新横幅后就会用上 `1.4.224`。

## 2. 做完了什么

**三次无冲突合入。** 当前 HEAD 在合入前是 Wave 43 报告 `0dc850356`，工作区干净。`feat-grok-multi-account` 相对集成分支的分叉点是 `f63eafaa6`，双方改过的文件没有交集，`0433f7202` 干净合入。随后 `feat-network-hide-idle-agents` 合入为 `05cec35a4`，`en.json` 与 `zh.json` 由 Git 自动合并，合入后三个 locale JSON 都能被解析。`feat-agy-command-default-collapsed` 合入为 `22298614e`，同样没有冲突。

**更新日志与版本号。** `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.224-grok-accounts-network-and-commands` 批次，三条只说用户能看到的变化：Grok 多账号一键登录和模型选择、右侧网络面板藏起还没联网的智能体、Antigravity 聊天里的执行指令默认收起。为了守住单文件 300 行上限，把最老的 `1.4.217-model-selector-and-effort-slider` 原样移进 `local-changelog-archive.ts`。`DEFAULT_LOCAL_CHANGELOG_VERSION` 回退值改为 `1.4.224`，`package.json` 升到 `1.4.224`。合入后活动日志 290 行，归档 292 行，更早归档 197 行。

## 3. 没做完什么

**更早的一份安装备份被换掉了。** 原子替换时，原先的 `/Applications/.Tavro.app.old.prev`（`1.4.221-local.1798030806095.f0cd8a717baa`）被移除，腾出位置后把上一份 `.Tavro.app.old` 改名进去。现在可回滚的上一版是 `/Applications/.Tavro.app.old` 的 `1.4.223-local.1798042892182.4c7ed5fc088c`，再上一份是 `.Tavro.app.old.prev` 的 `1.4.222-local.1798042038104.e91cd27b0786`。

**安装包按既有配置跳过了公证。** `electron-builder` 打印了 `skipped macOS notarization`，因为配置里 `notarize` 明确为 `false`。签名校验用的是开发身份 `Apple Development: 8615085084938 (AMS33SRKPH)`。

## 4. 证据

### 门禁

`pnpm run tc:node`、`pnpm run tc:web` 均退出 0。打包过程里的桌面类型检查打印了 `No type errors in 5,287 files`。自 `0dc850356` 起 67 个改动与新增的 `.ts/.tsx/.mjs` 文件用 `./node_modules/.bin/oxlint --deny-warnings` 得到 0 错 0 警，`oxfmt --check` 通过。

```sh
pnpm run tc:node
pnpm run tc:web
xargs ./node_modules/.bin/oxlint --deny-warnings < /tmp/wave44-lint-files.txt
xargs ./node_modules/.bin/oxfmt --check < /tmp/wave44-lint-files.txt
```

### 测试

相关 12 个测试文件共 86 项全绿。Grok 多账号与模型选择 9 个文件 42 项：`grok-managed-accounts.test.ts` 14、`GrokAccountsSection.test.tsx` 8、`sidebar-account-presence.test.ts` 8、`acp-account-binding.test.ts` 5、`grok-provider-quota-accounts.test.ts` 2、`commit-message-agent-environment.grok.test.ts` 2、`service-grok-account-switch.test.ts` 1、`grok-model-discovery-fallback.test.ts` 1、`agent-session-option-catalog-grok.test.ts` 1。`NetworkMonitorPanel.test.tsx` 16/16。Antigravity 指令折叠 `antigravity-command-collapse.test.tsx` 3/3，同分支改过的 `antigravity-phase1.test.tsx` 25/25。`workbench-render-smoke.test.tsx` 构建前 4/4、构建后 4/4。冒烟日志里有模型目录和 bot 读取的 stderr，用例本身全部通过，断言零 ErrorBoundary、零 React #185。

```sh
pnpm test \
  src/main/grok-accounts/grok-managed-accounts.test.ts \
  src/main/acp/launch/acp-account-binding.test.ts \
  src/main/rate-limits/service/service-grok-account-switch.test.ts \
  src/main/text-generation/execution/commit-message-agent-environment.grok.test.ts \
  src/main/text-generation/models/grok-model-discovery-fallback.test.ts \
  src/renderer/src/components/settings/accounts/providers/GrokAccountsSection.test.tsx \
  src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts \
  src/renderer/src/components/status-bar/usage/grok-provider-quota-accounts.test.ts \
  src/shared/agent-session/options/catalog-providers/agent-session-option-catalog-grok.test.ts \
  src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.test.tsx \
  src/renderer/src/components/native-chat/antigravity/antigravity-command-collapse.test.tsx \
  src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx \
  --maxWorkers=2
pnpm test src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

- [node 类型检查](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/tc-node.txt)
- [web 类型检查](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/tc-web.txt)
- [lint](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/oxlint.txt)
- [格式检查](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/oxfmt.txt)
- [相关测试](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/related-tests.txt)：12 个文件 86 项全绿
- [构建前四视图冒烟](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/smoke-pre.txt)：4/4
- [构建后四视图冒烟](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/smoke-post.txt)：4/4

### 构建

用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`、`ELECTRON_OVERRIDE_DIST_PATH=/tmp/electron-v45.4.1-darwin-arm64` 执行 `pnpm run build:mac`，退出 0，产出 `dist/mac-arm64/Tavro.app`，版本 `1.4.224-local.1798047516104.01066daee693`，主程序与 `tavro-rust` 均为 arm64，`codesign --verify --deep --strict` 通过，签名身份为 `Apple Development: 8615085084938 (AMS33SRKPH)`，`app.asar` SHA-256 为 `a2505e9b7834a02a8babc87a678cb5aa281cf1599845a97192eb574cdd2eed8c`。

- [构建日志结尾](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/build-mac-tail.txt)
- [完整构建日志](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/build-mac.txt)
- [产物校验](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/package-verification.txt)

### 热部署

`ditto` 把 `dist/mac-arm64/Tavro.app` 复制到 `/Applications/.Tavro.app.new`，校验签名、版本与 `app.asar` 哈希一致后，移除更早的 `.Tavro.app.old.prev`，把原来的 `.Tavro.app.old` 改名为 `.Tavro.app.old.prev`，再把 `/Applications/Tavro.app` 改名为 `.Tavro.app.old`，最后把 `.Tavro.app.new` 改名到 `/Applications/Tavro.app`。替换后再次校验签名退出 0，版本与哈希均与构建产物一致。

部署前后核对进程表：用户正在运行的主进程 PID 60772 启动于 `Thu Dec 24 00:40:39 2026`，替换完成后仍在，启动时间没有变化。`lsof` 显示它的可执行文件现在位于 `/Applications/.Tavro.app.old/Contents/MacOS/Tavro`，inode `384149565`，也就是替换前的 `1.4.223`。新安装包 inode 是 `384607803`。全程没有发出任何 kill、退出或重启指令。

- [安装过程](assets/2026-12-24-wave44-grok-multi-account-and-ui-polish/install.txt)

## 5. 怎么自己复核

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/.Tavro.app.old/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
lsof -a -p 60772 -d txt
```

提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（`0433f7202`、`05cec35a4`、`22298614e` 三次合入，`01066daee` 更新日志与版本号，本报告），未执行 `git push`。
