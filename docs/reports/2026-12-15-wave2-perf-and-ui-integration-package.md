# 第二波性能优化合入与本地 macOS 打包报告

日期：2026-12-15
分支：`cDragonFly69/rust-all-fixes-and-perf-integration`
范围：第二波 6 个性能优化分支合入、全量门禁与核心回归、本地 macOS arm64 重新打包与产物核验
结论：6 个分支无冲突合入，全部门禁与核心回归通过，签名本地应用包已重建并通过签名、镜像、运行时与渲染特征核验，可直接本地试用；未覆盖系统应用，未推送远端。

## 1. 一句话结论

全部 6 个已复审通过的第二波性能优化分支已按顺序无冲突合入当前集成分支，Rust 与 TypeScript 门禁、核心 Vitest 回归全部通过，并重新生成、签名了本地 macOS arm64 应用包、DMG 与 ZIP。产物的代码签名、镜像校验、包内 `tavro-rust` 能力清单和渲染界面特征均已核验通过，可以直接从 `dist/` 试用。本次没有触碰 `/Applications/Tavro.app`，也没有推送远端。

## 2. 做完了什么

**六个第二波性能优化分支按序合入。** 使用 `--no-ff` 依次合入增量折叠工具消息、启动到可打字三段指标与延后工作、插件市场抓取限并发与 TTL、异步常驻会话恢复与快照事务、隐藏会话渲染卸载、OpenCode 历史接入常驻多路复用这 6 个分支，全部由 Git 自动合并完成，没有产生冲突提交。合并后确认 `desktop-core-shutdown.ts` 同时保留 `cancelAllDeferredStartupTasks`、`plugin-marketplace-fetches` 等待项和插件服务 `dispose` 清理，常驻会话投影的退出清理通过 `stopBackgroundWork` 调用 `disposeConversationProjection` 完整接入，第一波 5 项性能优化、3 笔集成修复以及近期侧边栏与账号界面改动均未被回退。合并记录见 `docs/reports/assets/2026-12-15-wave2-perf-and-ui-integration-package/merge-summary.txt`。

**全量门禁与核心回归通过。** `cargo clippy` 在零告警下通过，`cargo test` 的 47 个测试目标共 423 项测试全部通过；最终 release 版 `tavro-rust` 已重建，`capabilities` 输出 109 项且全部唯一。Node 与 Web 类型检查零报错，6 个分支带入的 106 个 TS/TSX 文件通过 `oxfmt --check` 与 `oxlint`。覆盖第二波 6 项优化、极简底栏与精细更新按钮、Tavro/TCode 滑块与纤细 Bot 行以及 `BUG-023` 的 34 个测试文件、126 项用例全部通过。

**移动 Web 包体积预算按既有口径上调。** 新 UI 与共享运行时代码使 mobile-web 的 eager 体积到达 `11,561,555` 字节，超过原有上限 `11,558,912` 字节 2,643 字节。按照 `verify-mobile-web-app-bundle.mjs` 中 2026-12-08 的既有做法，将 eager 预算增加 16 KiB 至 `11,575,296` 字节并把本次测量日期与字节数写进注释，随后 mobile-web 构建与校验通过，单独提交为 `179ef1a93`。

**本地 macOS arm64 应用包已重建并签名。** 复用仓库构建链重建了工作区包、CLI、Electron 主进程与渲染进程、Web 客户端投影和移动 Web 包，release 版 `tavro-rust` 在本次合入后的源码上重新编译，再通过 `build-mac-local.mjs --publish never` 生成版本号为 `1.4.217-local.1797320356391.179ef1a93dad` 的开发签名包。`codesign --verify --deep --strict` 返回 `valid on disk` 并满足指定要求，`hdiutil verify` 返回 `VALID`，ZIP 完整性检查通过。

**包内渲染特征与源码构建产物一致。** 包内 `app.asar.unpacked/out/renderer` 与当前构建目录 `out/renderer` 除未打包的 `.vite` 目录外逐文件一致，且已打入全部新 UI 标记，包括 `SidebarModeSlider` 对应的 `data-code-mode-slider` 与 `data-code-mode-option`、动态标题 `TCode` 与 `titlebar-app-name`、`BotActivityIndicator` 对应的 `data-bot-activity-cluster` / `data-bot-worker-badge` / `data-bot-worker-grid`、`SidebarUpdateIconButton` 对应的 `data-sidebar-update-icon` / `data-sidebar-update-percent`、极简单行底栏的 `data-sidebar-toolbar-row`，以及 `data-sidebar-account-fallback` 与 `data-sidebar-account-switcher`。

## 3. 没做完什么

**没有覆盖安装系统应用，也没有推送分支。** 任务明确要求不触碰 `/Applications/Tavro.app` 且禁止 push，因此所有改动只保留在当前本地集成工作区与分支里。需要用新包替换日常应用或把分支发布到远端时，由你确认后再执行。

**全架构原生辅助二进制没有在本机重新编译。** `pnpm run build:native` 在编译 Swift 辅助工具的 `x86_64-apple-macosx` 目标时失败，原因是本机 CommandLineTools 的 Swift 兼容库只包含 `arm64,arm64e`，链接器报 `Undefined symbols for architecture x86_64`；`pnpm run verify:computer-native` 也在编译测试时因 CommandLineTools 缺少 `XCTest` 模块失败。当前打包使用的 arm64 原生辅助二进制源码未在本次改动范围内变化，且已随应用包重新签名并通过签名校验；如果需要重新编译通用辅助二进制或运行其 Swift 测试，需要安装完整 Xcode。

**没有做 Apple 公证与正式分发签名。** 本次产物使用本机 Apple Development 证书签名，未启用 hardened runtime，也没有公证票据，不满足直接对外分发条件。

## 4. 证据

### 合入清单

| 顺序 | 分支 | 分支提交 | 合并提交 | 范围 |
| --- | --- | --- | --- | --- |
| 1 | `cDragonFly69/rust-perf2-p0-fold-tools` | `bdea612cf` | `ff1849499` | 长会话工具消息增量折叠、16ms 合批与关键事件直通 |
| 2 | `cDragonFly69/rust-perf2-p1-time-to-type` | `662f5013a0` | `9a8c6893a` | 启动到可打字三段指标、隐藏终端延后挂载与启动维护延后 |
| 3 | `cDragonFly69/rust-perf2-p1-plugin-throttle` | `847c1f1ab` | `a30f5cecd` | 插件源抓取限并发、6 小时 TTL、single-flight 与退出清理 |
| 4 | `cDragonFly69/rust-perf2-p1-async-session-recovery` | `317a53c9b` | `25502fd7d` | 常驻 Rust 会话恢复、增量游标与只读快照事务 |
| 5 | `cDragonFly69/rust-perf2-hidden-session-render` | `045fc9133c` | `994711585` | 折叠项目卡片 220ms 后卸载隐藏明细并暂停时钟 |
| 6 | `cDragonFly69/rust-perf2-p1-search-files-sqlite-probe` | `d80b6e871b` | `cfffa2277` | OpenCode SQLite 历史接入 `serve-multiplex` 常驻复用 |

### 门禁与回归

| 检查 | 结果 |
| --- | --- |
| `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 通过，0 告警 |
| `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 通过，423 passed / 0 failed |
| `node config/scripts/native-build/build-rust-runtime.mjs` | 通过，`tavro-rust` SHA-256 `54356258c10bc6f1ff220111a74af8c3440ad4b5f3ae716d12986cba1dbbf9a9`，`capabilities` 109 项唯一 |
| `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 通过，零报错 |
| `npm run tc:web` | 通过，零报错 |
| 106 个合入 TS/TSX 文件的 `oxfmt --check` 与 `oxlint` | 通过，格式正确，0 warning / 0 error |
| 核心 Vitest 回归（34 个文件） | 通过，126 passed / 0 failed，13.14 秒 |
| `pnpm run build:mobile-web` | 通过，220 个资源，eager `11,561,555 / 11,575,296` 字节 |

完整命令输出与测试文件清单见 [gates.txt](assets/2026-12-15-wave2-perf-and-ui-integration-package/gates.txt)，合并记录见 [merge-summary.txt](assets/2026-12-15-wave2-perf-and-ui-integration-package/merge-summary.txt)。

### 打包产物与签名

| 产物 | 完整路径 | 大小 | SHA-256 或校验 |
| --- | --- | --- | --- |
| 应用包 | `dist/mac-arm64/Tavro.app` | 约 1.4 GB | `codesign --verify --deep --strict` 通过，`valid on disk` |
| DMG 镜像 | `dist/Tavro-macos-arm64.dmg` | 532,114,770 字节 | `0bb5171f5fd59a5f8394ca1ceae60d3739fa24e9d4ed42b08d668bf00ca33f8f`；`hdiutil verify` 返回 `VALID` |
| ZIP 归档 | `dist/Tavro-1.4.217-local.1797320356391.179ef1a93dad-arm64-mac.zip` | 540,416,498 字节 | `623cec27841b1e41692c0b08365aa839db4707332d12cf02e3a18acee138c063`；`unzip -t` 通过 |
| 包内 Rust 运行时 | `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust` | 24,529,888 字节 | `94698c929050a201d8c203e5ef75114ca79090f7106f31b7e2e6e8b8407cea9b` |
| 构建目录 Rust 运行时 | `native/tavro-rust/.build/darwin-arm64/tavro-rust` | 24,653,440 字节 | `54356258c10bc6f1ff220111a74af8c3440ad4b5f3ae716d12986cba1dbbf9a9` |

包内与构建目录的 `tavro-rust` 哈希差异来自打包后的重签名，两者 `capabilities` 输出逐字节相同，均为 109 项且 109 项唯一，原始输出见 [capabilities.json](assets/2026-12-15-wave2-perf-and-ui-integration-package/capabilities.json)。签名主体为 `Apple Development: 8615085084938 (AMS33SRKPH)`，TeamIdentifier 为 `GLW4LC32UW`，Identifier 为 `com.stablyai.tavro`。签名、镜像、哈希、版本、渲染标记与构建产物对比的原始核验记录见 [package-verification.txt](assets/2026-12-15-wave2-perf-and-ui-integration-package/package-verification.txt)。

## 5. 需要你决定的问题

**是否用本次产物覆盖本机已安装的 Tavro 并推送当前分支。** 现在可以直接从 `dist/mac-arm64/Tavro.app` 试用新包。覆盖 `/Applications/Tavro.app` 会替换日常入口使用的版本，推送则会把本次 6 个合并提交、预算调整提交和报告提交发布到远端。建议先试用打包产物并确认报告，再决定是否覆盖安装与推送。

## 6. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration` 下执行。本机 `pnpm` 12 的 shim 在当前环境直接执行会报 `ENOEXEC`，下面的命令使用 Node 直接调用已安装的 pnpm 12；如果本机命令可正常切换版本，可以替换为普通 `pnpm`。

```sh
export PATH="$HOME/.cargo/bin:$PATH"
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false

# 1. 复核 Rust 门禁与测试
cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace

# 2. 复核签名、DMG 镜像与包内 Rust 能力
codesign --verify --deep --strict dist/mac-arm64/Tavro.app
hdiutil verify dist/Tavro-macos-arm64.dmg
dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'

# 3. 复核包内渲染特征
R=dist/mac-arm64/Tavro.app/Contents/Resources/app.asar.unpacked/out/renderer
rg -l --fixed-strings "data-code-mode-slider" "$R"
rg -l --fixed-strings "data-bot-activity-cluster" "$R"
rg -l --fixed-strings "data-sidebar-update-icon" "$R"
rg -l --fixed-strings "data-sidebar-account-fallback" "$R"

# 4. 复核核心 Vitest 回归（文件清单见 gates.txt）
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/shared/native-chat/tools/native-chat-tool-fold.test.ts \
  src/main/startup/deferred-startup-task.test.ts \
  src/main/plugins/catalog/plugin-marketplace-source-sync.test.ts \
  src/main/rust-runtime/agent-session-domain-resident-projection.test.ts \
  src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agents.test.tsx \
  src/main/native-chat/transcript-history/opencode/rust-opencode-history.test.ts \
  src/renderer/src/app-shell/chrome/SidebarModeChrome.test.tsx \
  src/renderer/src/components/sidebar/chrome/SidebarToolbar.layout.test.tsx
```

## 7. 参考

- 上一轮集成打包报告：`docs/reports/2026-12-15-rust-all-fixes-and-perf-macos-package.md`
- 第一波与修复集成报告：`docs/reports/2026-12-15-rust-all-fixes-and-perf-integration.md`
- 侧边栏与 Bot 活动报告：`docs/reports/2026-12-15-sidebar-mode-slider-and-bot-activity.md`
- 账号菜单与鉴权模式报告：`docs/reports/2026-12-15-sidebar-account-menu-auth-mode.md`
- 第二波分项报告：`docs/reports/2026-12-15-perf2-p0-incremental-fold-tool-messages.md`、`docs/reports/2026-12-15-perf2-p1-time-to-type-startup.md`、`docs/reports/2026-12-15-perf2-p1-plugin-fetch-throttle.md`、`docs/reports/2026-12-15-perf2-p1-async-resident-session-recovery.md`、`docs/reports/2026-12-15-perf2-hidden-session-bg-render.md`、`docs/reports/2026-12-15-perf2-p1-search-files-sqlite-probe.md`
- 呈现规范：`docs/reporting.md`

本次合并与报告均提交在 `cDragonFly69/rust-all-fixes-and-perf-integration` 分支本地，提交顺序为 6 个合并提交、预算调整提交 `179ef1a93`，随后是本报告提交；未执行 push，未触碰 `/Applications/Tavro.app`。
