# 全部 Rust 性能优化与修复集成 macOS 打包及隔离实机验收报告

日期：2026-12-15
分支：`cDragonFly69/rust-all-fixes-and-perf-integration`
结论：已补齐两项 P2 细节并重新打包、签名并在隔离目录完成三轮实机验收，产物可本地试用；未覆盖系统已安装应用，未推送远端。

## 1. 一句话结论

当前分支已经补齐独立集成审查提出的两项低优先级细节，并基于最新提交重新生成、签名了本地 macOS arm64 应用包、DMG 镜像与 ZIP 归档。新包在全新隔离目录中连续三轮正常启动、完成界面水合并以退出码 0 优雅退出，包内渲染资源与本次源码构建产物逐文件一致，常驻内存与冷启动耗时均明显低于 10.4b 基线。产物没有安装覆盖系统里的应用，也没有推送到远端。

## 2. 做完了什么

**P2 细节补齐与报告清单校正。** 从来源工作区只读复制了图片工作室模型选择器的长模型名换行样式，现在触发按钮与默认模型项都使用 `h-auto` 和 `wrap-anywhere whitespace-normal`，不再把长模型名截断；这部分落在 `src/renderer/src/components/tavro-tools/ImageStudioModelPicker.tsx`。同时把 `src/main/ipc/filesystem/search/rust-workspace-command-client.ts` 的帧文本分支收紧为仅在 `rg` 与 `rg.stdout` 都存在时才启用不关闭输入的管道，避免测试 mock 省略 `stdout` 时 Rust 子进程等待标准输入结束。修订后的说明保留在 `docs/reports/2026-12-15-rust-all-fixes-and-perf-integration.md`，逐项纠正了 5 个与 `2ad01a016`/`1fc0a6970` 实际提交不符的文件清单：`use-native-chat-model-effort.ts` 实际随 `1fc0a6970` 提交；`SidebarNav.tsx`、`SidebarProjectFilterPopover.tsx`、`NativeChatUsageLimitActions.tsx` 未纳入 `2ad01a016`；`ImageStudioModelPicker.tsx` 未纳入 `1fc0a6970`，由本次补齐提交单独加入。上述改动已本地提交为 `adfa8bcc76d056b6ede68785f1344daf4f66c394`。

**macOS arm64 重新打包与签名。** 复用仓库现有构建链完整重建了工作区包、CLI、Electron 主进程与渲染进程、Web 客户端投影、移动 Web 包、全部 macOS 原生辅助二进制与 release 版 `tavro-rust`，再通过 `node config/scripts/desktop-distribution/macos/build-mac-local.mjs --publish never` 生成开发签名包。版本号为 `1.4.217-local.1797303567090.adfa8bcc76d0`，提交号记录为 `adfa8bcc76d0`，未触发任何发布动作，也未触碰 `/Applications/Tavro.app`、`/Users/dragonfly/codeproject/Tavro` 或用户日常数据目录。

| 产物 | 完整路径 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| 应用包 | `dist/mac-arm64/Tavro.app` | 1,469,591,552 字节（约 1.4 GB） | 目录已签名并通过 `codesign --verify --deep --strict` |
| DMG 镜像 | `dist/Tavro-macos-arm64.dmg` | 532,014,204 字节（约 507 MB） | `1b499d0c0194a7b9d5c42d2b855f1b2c1890391fe1860d82e35e0c56cea6b654` |
| ZIP 归档 | `dist/Tavro-1.4.217-local.1797303567090.adfa8bcc76d0-arm64-mac.zip` | 540,358,505 字节（约 515 MB） | `35eed201481ce2c1c8fb99228c4f3ae73c0e8e4512ca2b57dc592941dba131ee` |
| 包内 Rust 运行时 | `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust` | 24,491,376 字节 | `e13f9b638999f077441392ff3b7056848e532a37bb9df091899ab716e45e970e` |
| 构建目录 Rust 运行时 | `native/tavro-rust/.build/darwin-arm64/tavro-rust` | 24,614,704 字节 | `9e595f5ac33cd5d5772cd69b9a0ed109f3b632499a67e75d65c5ca84f0c63a24` |

签名主体为 `Apple Development: 8615085084938 (AMS33SRKPH)`，TeamIdentifier 为 `GLW4LC32UW`，Identifier 为 `com.stablyai.tavro`，`codesign` 返回 `valid on disk` 且 `satisfies its Designated Requirement`；`hdiutil verify` 返回 `VALID`。这是本机开发证书签名，未启用 hardened runtime，也未执行 Apple 公证。包内与构建目录的 `tavro-rust` 哈希差异来自打包后的 `codesign` 重签名，两者的 `capabilities` 输出逐字节相同，均为 109 项且 109 项唯一，包含全部 5 项性能优化对应的 6 个能力名：`models.ccswitch-bridge`、`workspace.file-watch`、`runtime.multiplex`、`runtime.terminal-daemon`、`desktop.startup-handshake` 与 `session.domain-list`。

**包内渲染资源与 UI 特征核验。** 打包后的 `Contents/Resources/app.asar.unpacked/out/renderer` 与当前构建目录 `out/renderer` 逐文件比对，1,738 个文件全部字节一致，仅构建目录多出未打包的 `.vite/manifest.json`。对包内渲染资源的关键字符串核验均命中：账号切换浮层 6 项优化对应的 `sidebar.accountSwitcher.title`、`sidebar.accountSwitcher.addAccount`、`sidebar.accountSwitcher.settings`、`data-low-quota-badge`、`pl-[42px]` 与 `max-h-[420px]` 全部存在；T3 模型路由控件的 `modelRoute.catalogLabel`、`modelRoute.officialCatalog`、`modelRoute.sources` 与 `w-1/3 min-w-28 max-w-44` 存在于模型路由分块；模型列表平铺与隐藏 `你的 agy` 对应的 `data-model-row-check`、`modelRoute.capability.thinking/fast/tools`、`data-antigravity-auth-chip` 以及编译后的 `if(i?.ownLogin)return null` 均存在；Fast 顶档特效的 `data-overdrive`、`effort-slider-overdrive-track` 与 `effort-slider-overdrive-glow` 同时存在于 JS 与 CSS；账号管理 Switch Account 卡片的 `Add Google Account`、`accounts.antigravity.active`、`rounded-xl border px-3.5 py-3` 与 `AccountsPane.e74831fb6b` 存在于设置分块。需要说明的是，本次补入换行样式的 `ImageStudioModelPicker.tsx` 当前没有被其他渲染模块导入，因此不会进入渲染包；它已通过格式、Lint 与类型检查。

**隔离环境实机验收。** 使用三轮各自独立的 `mktemp -d` 临时目录作为 `HOME`、`XDG_*`、`TAVRO_*` 与 `--user-data-dir`，配合 `TAVRO_BACKGROUND_LAUNCH=1`、`TAVRO_E2E_HEADLESS=1`、`--use-mock-keychain` 和 `TAVRO_STARTUP_DIAGNOSTICS=1` 直接启动 `dist/mac-arm64/Tavro.app`；未显示窗口、未抢焦点，也未读取用户真实配置。三轮主进程诊断事件的中位数分别为 `app-ready` 754 ms、`window-created` 1118 ms、`ready-to-show` 1678 ms、`did-finish-load` 1679 ms、`renderer-startup-hydration-done` 2602 ms、`daemon-current-ready` 1971 ms；DevTools 端口就绪中位数 1207 ms，渲染界面挂载就绪中位数 2356 ms。与 10.4b 基线中位数相比，`ready-to-show` 从 2424.7 ms 降至 1678 ms（下降约 30.8%），水合完成从 5349.2 ms 降至 2602 ms（下降约 51.4%），`daemon-current-ready` 从 4124.8 ms 降至 1971 ms（下降约 52.2%）。

| 诊断事件（毫秒） | 第 1 轮 | 第 2 轮 | 第 3 轮 | 中位数 | 10.4b 基线中位数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| app-ready | 919 | 726 | 754 | 754 | 893.7 |
| window-created | 1432 | 1082 | 1118 | 1118 | 1217.7 |
| ready-to-show | 3444 | 1678 | 1517 | 1678 | 2424.7 |
| did-finish-load | 3444 | 1679 | 1518 | 1679 | 2424.8 |
| renderer-startup-hydration-done | 4213 | 2602 | 1958 | 2602 | 5349.2 |
| daemon-current-ready | 3035 | 1971 | 1743 | 1971 | 4124.8 |

稳态整应用进程树在启动后 12 秒与 16 秒各采样一次，三轮中 16 秒样本的合计 RSS 中位数为 556.4 MB（范围 527.0 至 580.8 MB），低于 10.4b 基线的两轮稳态 660.9 至 708.0 MB（按两轮中间值 684.5 MB 计约下降 18.7%）。常驻的 Node `parcel-watcher` 与 Node `daemon-entry.js` 数量均为 0；`tavro-rust` 稳态收敛为 3 个进程，分别是主进程拉起的 `serve-multiplex`（7.2 至 7.3 MB）、`workspace-file-watch`（6.8 至 7.4 MB）以及常驻的重连守护进程 `terminal-daemon`（6.3 至 6.5 MB），合计 20.4 至 21.0 MB。相比 10.4b 基线中 5 个 `tavro-rust` 子进程合计 26.5 至 27.3 MB 且另有 47 至 63 MB 的 Node `daemon-entry.js`，新包把终端守护也换成了纯 Rust 小进程。全新隔离配置没有插件缓存，水合完成后延迟触发的插件源抓取会在 16 秒时仍留下 8 个 `git` 及其远程辅助进程，合计约 43.2 MB，因此 556.4 MB 中包含了这部分临时网络抓取开销。

| 16 秒稳态分组 RSS（MB） | 三轮范围 | 中位数 | 10.4b 基线参考 |
| --- | --- | ---: | --- |
| 主进程 | 163.7 至 179.7 | 177.1 | 170.3 至 205.1 |
| Renderer | 109.5 至 142.8 | 124.9 | 113.8 至 150.2 |
| GPU | 68.1 至 71.7 | 69.0 | 65.7 至 69.0 |
| Network | 45.1 至 46.5 | 45.7 | 46.2 至 48.9 |
| Utility | 66.9 至 67.5 | 67.5 | 64.1 至 64.9 |
| Electron 其他辅助（crashpad） | 5.5 至 5.6 | 5.6 | 未单列 |
| `tavro-rust` 3 个进程 | 20.4 至 21.0 | 20.6 | 5 个进程 26.5 至 27.3，另有 Node 守护 47.0 至 63.4 |
| Node `parcel-watcher` | 0 | 0 | 约 63 |
| Node `daemon-entry.js` | 0 | 0 | 约 47 至 63 |
| 插件源 `git` 抓取 | 43.1 至 43.4 | 43.2 | 首次配置启动时约 25 |
| 合计 | 527.0 至 580.8 | 556.4 | 660.9 至 708.0 |

首屏抢跑核验显示，水合完成之前三轮都没有出现任何插件源 `git` 进程；`git` 进程首次出现时间分别为 4509、3003、2508 ms，均晚于各自水合完成时间 4213、2602、1958 ms 约 296 至 550 ms，说明冷启动优化已把插件市场源抓取推迟到水合完成之后。主进程与渲染进程日志中没有未捕获异常、`entry_missing`、二进制校验失败或哈希不匹配，渲染器 CDP 也没有捕获异常；日志中的其他输出只是隔离环境中缺少部分可选 Agent CLI 的预期 `ENOENT`、插件安全列表网络 `ECONNRESET` 以及既有的 MaxListeners 警告。离屏截图显示完整的欢迎引导界面，没有白屏或 React 崩溃。

优雅退出与残留清理在三轮中结果一致。通过 CDP 调用 `window.api.app.quit()` 后主进程均以退出码 0 结束，退出流程耗时 257 至 684 ms；退出后 Electron 主进程、Renderer、GPU、Network、Utility 与 crashpad 辅助进程均为 0，`serve-multiplex` 与 `workspace-file-watch` 均为 0，Node 与 `git` 均为 0。按设计，用于应用重启后重连终端会话的 `terminal-daemon` 会脱离主进程继续存活（ppid 为 1，占 6.8 至 6.9 MB），它是设计上的持久守护进程而非孤儿 Electron 辅助进程或工作型 `tavro-rust` 子进程；隔离脚本随后向这个仅属于临时目录的实例发送 SIGTERM，复核所有类别残留进程总数为 0，并删除三轮临时隔离目录。

## 3. 没做完什么

**没有覆盖安装系统应用，也没有推送分支。** 按任务范围不触碰 `/Applications/Tavro.app` 与远端；需要用当前产物替换本机应用或推送分支时，由你确认后再执行。

**没有做 Apple 公证与正式分发签名。** 当前产物使用本机 Apple Development 证书签名，`codesign` 与 DMG 校验均通过，但没有 Developer ID 与公证票据，不满足直接对外分发条件。

**没有构建其他平台安装包，也没有在真实日常账号与终端会话下做长时验收。** 本机是 macOS arm64，Windows、Linux 安装包需要对应平台环境；隔离验收使用全新配置，没有覆盖真实登录态、现有终端会话和长期运行内存曲线。

**本次本地包没有携带 `tavrod` 远端部署模板。** 打包日志显示该模板按本配置跳过，不影响本地桌面包；如果后续要发布远端服务端，需要另行构建并验证模板。

## 4. 证据

### P2 检查与回归

修改文件通过 `oxfmt --check`、`oxlint`、`npm run tc:web` 与 `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`，并运行了覆盖搜索命令客户端的 6 个 Vitest 文件共 19 项测试全部通过。原始检查与命令由以下过程复现：

```sh
./node_modules/.bin/oxfmt --check src/renderer/src/components/tavro-tools/ImageStudioModelPicker.tsx src/main/ipc/filesystem/search/rust-workspace-command-client.ts
./node_modules/.bin/oxlint src/renderer/src/components/tavro-tools/ImageStudioModelPicker.tsx src/main/ipc/filesystem/search/rust-workspace-command-client.ts
npm run tc:web
./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/ipc/filesystem/search/filesystem-text-search-framing-52.test.ts \
  src/main/ipc/filesystem/search/filesystem-text-search-52.test.ts \
  src/main/ipc/filesystem/search/filesystem-content-search-ownership.test.ts \
  src/main/ipc/filesystem/search/filesystem-content-search-packaged-desktop.test.ts \
  src/main/ripgrep/standalone-tavrod-search-layout.test.ts \
  src/main/ripgrep/rust-workspace-text-search-packaged.test.ts
```

### 打包产物、签名与能力清单

签名、镜像校验、文件大小与原始哈希输出保存在 [codesign-and-artifacts.txt](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/codesign-and-artifacts.txt)，结构化核验结果见 [package-verification.json](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/package-verification.json)，包内 `tavro-rust` 的 109 项能力原始输出见 [capabilities.json](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/capabilities.json)。

### 隔离实机数据与截图

三轮隔离启动的完整耗时、进程树、RSS、退出与残留数据保存在 [isolated-verification.json](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/isolated-verification.json)，原始主进程与渲染日志分别在 [isolated-run-1.log](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/isolated-run-1.log)、[isolated-run-2.log](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/isolated-run-2.log)、[isolated-run-3.log](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/isolated-run-3.log)，实际使用的隔离验收脚本已保存为 [isolated-smoke.mjs](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/isolated-smoke.mjs)。

![隔离环境无焦点启动后的 Tavro 欢迎界面](assets/2026-12-15-rust-all-fixes-and-perf-macos-package/packaged-hidden-ui.png)

截图来自隐藏窗口渲染器的 CDP 离屏采集，证明了打包后的主进程、预加载桥接、渲染器和首次配置引导界面能正常加载；它不证明真实登录态下的账号切换、模型路由和插件下载交互，那些需要真实账号与交互会话另行验证。

## 5. 需要你决定的问题

**是否用本次打包产物覆盖本机已安装的 Tavro 并推送当前分支。** 现在可以直接从 `dist/mac-arm64/Tavro.app` 试用，也可以覆盖 `/Applications/Tavro.app` 让日常入口直接使用新版本；覆盖会重启或替换正在使用的应用，推送则会把本地提交发布到远端。建议先试用打包产物并确认报告，再决定覆盖安装与推送。

## 6. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration` 下执行，先准备 Rust 工具链并跳过本机 pnpm 版本切换检查。

```sh
export PATH="$HOME/.cargo/bin:$PATH"
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false

# 1. 复核签名、DMG 校验与包内 Rust 能力
codesign --verify --deep --strict --verbose=4 dist/mac-arm64/Tavro.app
hdiutil verify dist/Tavro-macos-arm64.dmg
dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'

# 2. 复核 P2 提交内容与核心测试
git show --stat adfa8bcc76d056b6ede68785f1344daf4f66c394
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/ipc/filesystem/search/filesystem-text-search-framing-52.test.ts \
  src/main/ipc/filesystem/search/filesystem-text-search-52.test.ts \
  src/main/ripgrep/standalone-tavrod-search-layout.test.ts

# 3. 复核隔离实机验收（会自动创建并清理临时 HOME 与 user-data 目录）
node docs/reports/assets/2026-12-15-rust-all-fixes-and-perf-macos-package/isolated-smoke.mjs \
  --app "$PWD/dist/mac-arm64/Tavro.app" \
  --out /tmp/tavro-smoke-recheck --runs 3 --screenshot 1
```

## 7. 参考

- 集成报告与文件清单修订：`docs/reports/2026-12-15-rust-all-fixes-and-perf-integration.md`
- 10.4b 基线与对比口径：`docs/reports/2026-12-14-rust-domain10-4b-macos-package-baseline.md`
- 上一轮本地打包交付格式：`docs/reports/2026-12-15-merge-all-fixes-macos-package.md`
- 性能优化分项报告：`docs/reports/2026-12-15-rust-perf-ccswitch-bridge.md`、`docs/reports/2026-12-15-rust-perf-native-watcher.md`、`docs/reports/2026-12-15-rust-perf-multiplexed-daemon.md`、`docs/reports/2026-12-15-rust-perf-main-cold-start.md`、`docs/reports/2026-12-15-rust-perf-terminal-daemon.md`
- 呈现规范：`docs/reporting.md`

本次改动与报告均留在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支的本地提交中，提交顺序为 `adfa8bcc7`（P2 补齐与清单校正）之后的本报告提交，未执行 push。
