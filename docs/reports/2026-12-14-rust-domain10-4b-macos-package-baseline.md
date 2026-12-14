# RUST-03 域 10.4b（macOS arm64 安装包构建签名、产物自检与 Electron 整应用进程树基线）验收报告

日期：2026-12-14  
分支：`cDragonFly69/rust-104b-macos-package-baseline`（基于 `cDragonFly69/rust-batch5-all-domains` `97bb93c4d688f79d66bff8cefb3452c3dc0e82a3` 切出，未推送）  
范围：在隔离工作区完成 macOS arm64 本地开发签名版 `Tavro.app`、`.dmg` 与 `.zip` 构建，核验签名和内置 `tavro-rust`，并在一次性隔离 HOME/userData 下实测冷启动耗时、Electron 整应用进程树 RSS 与优雅退出清理。

## 1. 交付产物与本地签名

本次打包基于当前 `HEAD`（`97bb93c4d688`）重新构建前端、主进程、preload、mobile-web 与 release `tavro-rust`，未改动任何已跟踪业务源码。最终产物位于当前隔离工作区的 `dist/`（git 忽略）：

| 产物        | 绝对路径                                                                                                                           |          大小 | SHA-256                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------: | ------------------------------------------------------------------ |
| `Tavro.app` | `/Users/dragonfly/tavro/workspaces/Tavro/rust-batch4-domains234/dist/mac-arm64/Tavro.app`                                          |     约 1.3 GB | 见下方签名与资源校验                                               |
| `.dmg`      | `/Users/dragonfly/tavro/workspaces/Tavro/rust-batch4-domains234/dist/Tavro-macos-arm64.dmg`                                        | 530,059,905 B | `e4895e2f79a52872e0eefecc4c8893ff7620119b3dbbad4fb6204a221d6445bc` |
| `.zip`      | `/Users/dragonfly/tavro/workspaces/Tavro/rust-batch4-domains234/dist/Tavro-1.4.217-local.1797262795269.97bb93c4d688-arm64-mac.zip` | 538,368,616 B | `e81bb3a24f25705a6872330338d2bc2108b679db22a6cf89bc529a665eed49cf` |

应用版本为 `1.4.217-local.1797262795269.97bb93c4d688`，`tavro-local-build.json` 记录 `commit=97bb93c4d688`、`architecture=arm64`。`hdiutil verify dist/Tavro-macos-arm64.dmg` 返回 `checksum ... is VALID`。打包命令 `node config/scripts/desktop-distribution/macos/build-mac-local.mjs --publish never` 退出码为 0，未产生任何远端发布行为，也未触碰 `/Applications/Tavro.app`（打包前后其目录与内置 `tavro-rust` 的修改时间、大小一致）或用户真实 `~/Library/Application Support/Tavro`。

`codesign --verify --deep --strict --verbose=4 dist/mac-arm64/Tavro.app` 退出码 0，结果为 `valid on disk` 且 `satisfies its Designated Requirement`。签名主体为 `Apple Development: 8615085084938 (AMS33SRKPH)`（SHA-1 `A77F94A409470DB39D17639678DDAC3DB1BE6FDE`，已固定到本地 `.dravion/macos-signing-identity.json`），TeamIdentifier 为 `GLW4LC32UW`，Identifier 为 `com.stablyai.tavro`。这是本机 Apple Development 证书的本地开发签名；未启用 hardened runtime，也未执行 Apple 公证或生成 Developer ID 分发签名。

渲染包与主进程包均来自本次构建，且与 `app.asar` 内文件逐字节一致：`out/main/index.js`（SHA-256 `be13028b…`）、`out/preload/index.js`（`0db88db7…`）、`out/renderer/index.html`（`a6d655fe…`）、`out/mobile-web/index.html`（`86513bf4…`）在磁盘与 asar 中哈希相同，构建时间为 2026-12-14 23:39，晚于 `HEAD` 提交时间且无旧缓存混入。最终渲染包仅含一份 React 运行时，渲染启动图中无 `react-server` 副本；隔离启动轨迹中 `react_error_boundary_crash` 计数为 0。

## 2. 内置 `tavro-rust` 二进制与 103 项能力核对

应用内置的 `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust` 为 arm64 Mach-O 可执行文件，可直接运行 `capabilities`。本次 release 构建 `native/tavro-rust/.build/darwin-arm64/tavro-rust` 的 SHA-256 为 `fa1fd229f1055611f0721afa141a4bcf25de6ce344e823b4658637c2db75b9d6`，与批次 5 集成报告记录的 release 哈希一致；打包后签名副本的 SHA-256 为 `e470691ef16b3d51a9b69b8df4712dafb55beee5048bc0461605ed1597c6fba4`。

两者的哈希差异只来自 `codesign` 替换 Mach-O 的 `LC_CODE_SIGNATURE` 与相关头字段。对 19,803,104 字节代码区逐字节比较，仅有 6 个字节不同（均位于加载命令/签名描述头），其余代码与数据完全一致；独立运行 `.build` 二进制与打包副本的 `capabilities` 输出逐字节相同。因此可以确认应用内运行的是本次 release 构建产物，同时如实记录打包签名后的实际文件哈希。

`tavro-rust capabilities` 输出 103 项能力、去重后仍为 103 项唯一能力，其中 `desktop.*` 共 13 项：`desktop.browser-navigation`、`desktop.browser-snapshot`、`desktop.code-workbench`、`desktop.dpapi-metadata`、`desktop.menu-rules`、`desktop.notification-policy`、`desktop.password-vault`、`desktop.tray-state`、`desktop.updater-manifest`、`desktop.updater-policy`、`desktop.updater-verify`、`desktop.window-bounds`、`desktop.windows-metadata`。

打包日志同时表明产物自检通过：打包后 daemon 入口加载成功、2 个内置插件资源校验通过、serve 载荷 75 个资产解包通过、arm64 终端宿主实际启动 PTY 成功并通过 `verifyMacTerminalHost`（macOS 13.5+）。

## 3. 隔离环境冷启动耗时

冷启动在一次性临时目录中进行，环境包含独立 `HOME`、`TAVRO_E2E_HOME_DIR`、`TAVRO_E2E_USER_DATA_DIR`、`TAVRO_USER_DATA_PATH`、`XDG_CONFIG_HOME`/`XDG_CACHE_HOME`/`XDG_DATA_HOME`/`XDG_STATE_HOME`，并设置 `TAVRO_BACKGROUND_LAUNCH=1`、`TAVRO_E2E_HEADLESS=1`、`TAVRO_E2E_RUNTIME_WS_PORT=0`，不显示窗口、不抢焦点、不连接用户真实 profile。由于本次新签名包的代码身份与用户已授权的 `/Applications/Tavro.app` 不同，无人值守访问系统钥匙串会弹出阻塞授权框（无 mock 的启动曾因此卡住 123.7 秒），所以隔离测量使用 Electron 的 `--use-mock-keychain` 开关避免触碰用户钥匙串；该情况不是域 1–10.4a 迁移缺陷。

三次独立冷启动的启动诊断事件耗时如下（毫秒）：

| 轮次   | app-ready | window-created | ready-to-show | did-finish-load | renderer-startup-hydration-done | daemon-current-ready |
| ------ | --------: | -------------: | ------------: | --------------: | ------------------------------: | -------------------: |
| 1      |     990.5 |         1364.7 |        1795.2 |          1933.6 |                          5349.2 |               5318.3 |
| 2      |     837.8 |         1210.6 |        5559.6 |          5559.8 |                          6002.0 |               4110.4 |
| 3      |     893.7 |         1217.7 |        2424.7 |          2424.8 |                          4150.5 |               4124.8 |
| 中位数 |     893.7 |         1217.7 |        2424.7 |          2424.8 |                          5349.2 |               4124.8 |

测量时主机正承载其他并发构建与代理会话（系统负载较高），因此窗口显示到水合完成的时间存在波动；三次启动均成功完成水合、以 `window.api.app.quit()` 正常退出（退出码 0）且没有 Electron helper 或 `tavro-rust` 残留。

## 4. Electron 整应用进程树 RSS 基线

详细进程树测量运行于 `/tmp/tavro-104b-baseline-final`，总时长约 30 秒，包含启动期、空闲稳态与一次真实用户操作活跃期。进程树覆盖 Electron 主进程、Chromium Renderer、GPU、Network、Utility、Electron `parcel-watcher` Helper、`tavro-rust` 子进程（`workspace-file-io`、`workspace-file-auth`、`workspace-catalog-ops`、`tools-policy-ops`），以及隔离 profile 下派生的持久终端守护进程 `Tavro Agents.app/daemon-entry.js`。RSS 取自 `ps` 各进程 RSS 之和，不含 compressed memory/footprint 差异。

| 阶段     | 时间点 | 主进程 | Renderer |  GPU | Network | Utility | tavro-rust | 终端守护 | 其他 helper/子进程 |     合计 |
| -------- | ------ | -----: | -------: | ---: | ------: | ------: | ---------: | -------: | -----------------: | -------: |
| 启动峰值 | 7.7 s  |  339.3 |    222.4 | 59.7 |    49.8 |    84.0 |       17.1 |     63.4 |                7.1 | 842.9 MB |
| 稳态 1   | 20.0 s |  170.3 |    113.8 | 69.0 |    46.2 |    64.9 |       26.5 |     48.0 |              122.3 | 660.9 MB |
| 稳态 2   | 24.0 s |  205.1 |    150.2 | 65.7 |    48.9 |    64.1 |       27.3 |     47.0 |               99.8 | 708.0 MB |
| 活跃峰值 | 25.7 s |  198.4 |    193.7 | 79.2 |    46.1 |    64.1 |       26.7 |     48.3 |               94.6 | 750.9 MB |
| 活跃结束 | 29.1 s |  183.5 |    175.6 | 76.0 |    46.0 |    64.1 |       26.6 |     48.8 |               97.7 | 718.2 MB |

启动阶段在约 7.7 秒达到 842.9 MB 峰值，此后空闲稳态在 660.9–708.0 MB 之间，活跃期峰值为 750.9 MB。`tavro-rust` 在稳态下常驻 5 个子命令进程，合计 27.3 MB，占整应用约 4%；Electron 主进程与 Chromium Renderer 是主要内存项。稳态快照的“其他 helper/子进程”约 100 MB 主要由 `parcel-watcher-process-entry.js`（约 63 MB）、首次 profile 启动时插件市场源的临时 `git` 抓取进程（约 25 MB，受主机网络超时影响）、终端守护进程的登录 shell（约 9 MB）以及 TCC 日志探测子进程约 2.7 MB 构成，属于实际启动状态的如实记录。

活跃期通过 CDP 调用渲染进程真实 API `window.api.repos.add({ path: <临时工作区>, kind: "folder" })` 添加一个临时文件夹工作区，渲染器从 150.2 MB 升至 193.7–194.5 MB，`tavro-rust` 子命令保持稳定，期间未出现渲染错误边界崩溃或显式降级日志。

## 5. 优雅退出与残留进程检查

详细测量在 29.65 秒时通过 `window.api.app.quit()` 触发普通应用退出，主进程退出码 0，退出流程耗时约 0.51 秒（计时轮次中约 0.3–0.5 秒）。退出后 Electron 主进程、Renderer、GPU、Network、Utility、`parcel-watcher` helper 及全部 5 个 `tavro-rust` 子进程均已退出，残留的 Electron helper 与 `tavro-rust` 子进程数为 0。

按设计，终端守护进程 `Tavro Agents.app/daemon-entry.js` 在应用退出后保持存活，以支持终端会话在应用重启后重连；它与由它拉起的登录 shell（`login`/`zsh`）脱离主进程（ppid 1），在本次隔离运行中于退出后短暂残留，不属于孤儿 Electron helper 或 `tavro-rust` 进程。测试脚本随后对这批仅属于临时隔离目录的进程发送 `SIGTERM` 并完成回收，复查结果为 `daemonRemainingAfterCleanup=0`、`isolatedProcessesAfterCleanup=0`；三次冷启动计时中 1 次出现同一持久守护进程、其余 2 次因无终端会话退出后无残留。

## 6. 打包环境说明与边界

本机 `pnpm run build:mac` 在类型检查阶段会遇到与本域无关的既有错误 `src/renderer/src/components/native-chat/messages/notices/NativeChatNoticeRow.tsx(242,77): Cannot find name 'toneClass'`（此前侧边栏报告已记录），因此本次未修改业务代码，而是执行了等价的资源构建、原生组件构建、release `tavro-rust` 构建与 `electron-builder --mac` 流程。主机 CommandLineTools 的 Swift 标准库缺少 x86_64 兼容切片，单文件 Swift CLI helper 使用脚本自带的 `--single-arch` 选项按 arm64 目标构建；`Tavro Computer Use.app` 仍成功构建为通用二进制。打包期间工作区原本指向其他 worktree 的 `node_modules` 符号链接状态不一致，执行 `pnpm install --frozen-lockfile --prefer-offline` 修复后重新构建渲染包并复测，最终产物不存在重复 React 副本或渲染崩溃。

本阶段完成了 macOS arm64 本地构建签名、产物自检与 Electron 整应用进程树基线；Windows 与 Linux 平台的安装包构建签名、三平台真实安装包升级/替换流程仍需在对应平台环境与真实签名条件下补验，域 10.4b 暂不勾选、域 10 整域保持未完成。本次未执行 push，也未修改 `/Users/dragonfly/codeproject/Tavro` 主工作区或 `/Applications/Tavro.app`。

## 7. 证据文件

完整结构化证据位于 [verification.json](assets/2026-12-14-rust-domain10-4b-macos-package-baseline/verification.json)，原始能力清单见 [capabilities.json](assets/2026-12-14-rust-domain10-4b-macos-package-baseline/capabilities.json)，进程树与 RSS 原始测量见 [measurement.json](assets/2026-12-14-rust-domain10-4b-macos-package-baseline/measurement.json)，三次冷启动原始数据见 [timing.json](assets/2026-12-14-rust-domain10-4b-macos-package-baseline/timing.json)，签名与 DMG 校验输出见 [codesign-and-dmg.txt](assets/2026-12-14-rust-domain10-4b-macos-package-baseline/codesign-and-dmg.txt)。
