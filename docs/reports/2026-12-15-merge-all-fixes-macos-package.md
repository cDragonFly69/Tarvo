# 全量修复与 Rust 性能优化合入及 macOS 本地打包交付报告

## 一句话结论

本轮所有修复与 Rust 性能优化分支已经合入当前分支，并完成了完整的本地开发签名版 macOS 应用打包、签名核验和隔离实机启动验证，打包产物现已可用。当前停在待用户审阅状态，尚未替换系统已安装的应用，也没有推送到远端。

## 做完了什么

这次交付把近期分散在多个分支的稳定性修复和三项 Rust 性能改造合并到同一份构建中，同时修掉了合并后暴露出的编译、类型、历史解析与打包边界问题。

### Rust 性能改造全量合入并完成加固

用户在日常使用中能感受到更低的文件监听与后台常驻内存占用，以及更稳的本地协议桥接。相比前一天打包基线里 5 个常驻 Rust 子进程加 1 个 Node 文件监听进程（合计约 90.3 MB 内存），本次打包后的应用在稳态下仅保留 2 个 Rust 子进程（合计 14.8 MB 内存），Node 侧监听进程数量降为 0。

- 合入 `cDragonFly69/rust-perf-ccswitch-bridge` 及其加固提交，包含 Rust 协议桥接、系统代理与原生根证书支持，落在 `native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs` 和 `src/main/cc-switch/cc-switch-bridge-network.ts`。
- 合入 `cDragonFly69/rust-perf-native-watcher` 及其加固提交，引入基于 `RLIMIT_NOFILE` 的全局与单订阅文件描述符上限和路径安全检查，落在 `native/tavro-rust/crates/tavro-workspace/src/file_watch.rs`。
- 合入 `cDragonFly69/rust-perf-multiplexed-daemon`，将常驻 Rust 子进程整合到 `serve-multiplex` 多路复用服务，落在 `native/tavro-rust/crates/tavro-cli/src/multiplex.rs` 与 `src/main/rust-runtime/rust-multiplex-client.ts`。

### 上游修复合入与集成回归修复

合并 `tarvo/tavro-main` 与多个独立修复分支后，验证过程发现了五处真实跨分支兼容问题，现已全部修复并重新通过检查。用户侧可以正常导入含特殊转义字符的 Codex 分叉历史、查看多额度池标签与实时推理行，且工作区 Git 状态缓存不会误命中。

- 修复 `native/tavro-rust/crates/tavro-workspace/src/git_stamp.rs` 中错误函数名调用，使 Git 索引戳正确包含 inode 与 ctime；同时修复 `native/tavro-rust/crates/tavro-usage/src/antigravity_quota.rs` 的 clippy 警告。
- 修复 `native/tavro-rust/crates/tavro-history/src/codex_history.rs`、`native/tavro-rust/crates/tavro-history/src/codex_protocol.rs` 与 `src/main/native-chat/transcript-history/codex/codex-local-history.ts`，使 Rust 解析器无损保留 Codex 历史行中的孤立 UTF-16 代理转义，并在调用方未传入 `visitRecord` 时继续向 `visit` 分发可见记录。
- 修复 `src/renderer/src/components/settings/navigation/settings-navigation-types.ts` 与 `src/renderer/src/components/settings/page/tavro-logo-settings-icon.tsx`，解决 pnpm 全局虚拟存储下 `LucideProps` 丢失 `className` 导致的类型检查失败。
- 修复 `src/main/ipc/filesystem/search/rust-workspace-command-client.ts` 在无标准输出管道时未关闭 Rust 子进程标准输入导致的超时问题，并补齐 `src/main/ripgrep/bundled-ripgrep-packaged-contract.test.ts` 的模拟打包二进制链接和 `src/main/ipc/filesystem/watcher-process/rust-file-watch.test.ts` 的 106 项能力计数断言。
- 将 `src/shared/agent-session/failures/agent-session-failure-words.ts`、`src/shared/agent-session/failures/agent-session-authentication-failure.ts`、`src/main/codex/structured/threads/codex-resume-provider-configuration-missing.ts`、`src/main/project-context/project-context-capture.ts` 与 `src/main/project-context/project-context-retrieval.ts` 中的非 ASCII 正则字面量改为转义或 `RegExp` 构造，满足 `tavrod` 服务端单文件纯 ASCII 约束。

### macOS arm64 本地签名打包与实机启动核验

已基于最新提交 `2c51c7b40` 重新构建桌面主进程、preload、渲染进程、CLI、Web、移动端包与 release 版 `tavro-rust`，并生成本地开发签名版 `.app`、`.dmg` 与 `.zip`。整个打包与启动验证全程在隔离目录执行，未改动 `/Applications/Tavro.app` 或用户真实配置目录。

## 没做完什么

以下三项不在本次本地打包范围内或受当前环境约束，暂未执行。

- 未安装覆盖本机 `/Applications/Tavro.app`，也未推送分支 `cDragonFly69/merge-all-fixes-20261215`。原因是替换正在运行或日常使用的应用属于破坏性操作，需要用户先确认报告与产物，再决定是否覆盖安装或推送。
- `tavrod` 远端部署模板构建未完成。原因是在 `build-tavrod-template.mjs` 自检阶段，合入 Rust 原生监听后 `tavrod-server.js` 要求 `bin/tavro-rust` 随远端模板一起分发，而当前 `config/scripts/tavrod-distribution/` 尚未打包该二进制；本地桌面包不需要 `tavrod-template`，但若后续开启 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1` 发布远端服务端，需要为各目标平台补齐 `tavro-rust` 打包与校验逻辑。
- 未执行 Windows、Linux 安装包构建及 Apple 公证签名。原因是当前主机为 macOS arm64 开发环境，仅持有本机 Apple Development 证书；正式跨平台发布包需在对应平台或 CI 发布环境中生成。

## 证据

本次交付的所有自动化检查、打包产物摘要和隔离实机验证结果均已归档进仓库。

### 构建产物与签名校验

本地打包产物位于 `dist/`（git 忽略，随构建目录清理），签名、镜像校验与文件哈希原始输出已保存至 [codesign-and-artifacts.txt](assets/2026-12-15-merge-all-fixes-macos-package/codesign-and-artifacts.txt)。

| 产物             | 相对路径                                                            | 大小             | SHA-256（前 16 位） |
| ---------------- | ------------------------------------------------------------------- | ---------------- | ------------------- |
| macOS 应用包     | `dist/mac-arm64/Tavro.app`                                          | 完整包（已签名） | `codesign` 通过     |
| DMG 镜像         | `dist/Tavro-macos-arm64.dmg`                                        | 507 MB           | `848fb4193e9d5f4f`  |
| ZIP 归档         | `dist/Tavro-1.4.217-local.1797294939392.2c51c7b40ec1-arm64-mac.zip` | 515 MB           | `8c2f7931a186ebb6`  |
| 内置 Rust 运行时 | `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust`                | 23 MB            | `6cc34a2729ebce57`  |

- `codesign --verify --deep --strict --verbose=4 dist/mac-arm64/Tavro.app` 退出码 0，签名主体为 `Apple Development: 8615085084938 (AMS33SRKPH)`，结果为 `valid on disk`。这证明本地包体与全部嵌套二进制签名完整，但不代表已完成 Apple 公证。
- `hdiutil verify dist/Tavro-macos-arm64.dmg` 退出码 0，返回 `VALID`，证明镜像校验和完好。
- 运行打包副本 `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust capabilities` 返回 106 项唯一能力，原始清单见 [capabilities.json](assets/2026-12-15-merge-all-fixes-macos-package/capabilities.json)，确认包含 `models.ccswitch-bridge`、`workspace.file-watch` 与 `runtime.multiplex`。

### 代码检查与回归测试

单元测试与静态检查证明合入后的 Rust 核心、TypeScript 类型边界与重点业务回归逻辑正确，但不替代真实用户日常长时运行。

- Rust 工具链：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 0 告警通过；`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全工作区 crate 全部通过，0 失败。
- TypeScript 与代码规范：`pnpm tc` 全部 5 个工程 0 错误通过；修改文件的 `oxfmt` 与 `oxlint` 均 0 告警 0 错误通过。
- 重点回归测试：涵盖 cc-switch Rust 桥接、原生文件监听、多路复用守护进程、Git 索引时间戳、Codex 代理转义历史、打包 ripgrep 契约、Antigravity 额度刷新与 SSE 推理行等 37 个测试文件全部通过。

### 隔离环境无焦点实机启动验证

在临时隔离 `HOME` 与 `userData` 目录下，使用 `TAVRO_BACKGROUND_LAUNCH=1`、`TAVRO_E2E_HEADLESS=1` 和 `--use-mock-keychain` 启动打包后的 `Tavro.app`，完整结构化记录见 [smoke-verification.json](assets/2026-12-15-merge-all-fixes-macos-package/smoke-verification.json)。

![打包版 Tavro.app 隔离无焦点渲染截图](assets/2026-12-15-merge-all-fixes-macos-package/packaged-hidden-ui.png)

- 渲染就绪：DevTools 端口 1,233 ms 就绪，渲染器在 7,613 ms 完成挂载且 `window.api.app.quit` 可用，离屏截图显示完整中文引导界面、无白屏或 React 崩溃。这证明打包后主进程与渲染器可正常初始化，但不代表真实登录态下的全部交互链路。
- 进程树与常驻内存：启动后第 10.95 秒稳态采样共 12 个进程，总 RSS 941.9 MB；其中 `tavro-rust` 仅 2 个常驻进程（`serve-multiplex` 7.5 MB 与 `workspace-file-watch` 7.3 MB，合计 14.8 MB），Node 版 `parcel-watcher` 进程为 0。
- 优雅退出：调用 `window.api.app.quit()` 后主进程在 377 ms 内以退出码 0 退出，退出后残留 Electron 进程 0 个、残留 `tavro-rust` 进程 0 个（按设计保持存活的 1 个隔离 `daemon-entry.js` 随后已由测试脚本回收）。

## 需要用户决定的问题

有两项后续动作需要你确认后再执行。

1. 是否用本次打包的 `dist/mac-arm64/Tavro.app` 覆盖安装本机 `/Applications/Tavro.app` 并推送分支 `cDragonFly69/merge-all-fixes-20261215`。覆盖安装可以立刻用上整合后的低内存版本，但会重启或替换当前本机桌面端；暂不覆盖则可继续通过 `dist/mac-arm64/Tavro.app` 单独试用。
2. 是否安排后续改动，将跨平台 `tavro-rust` 二进制纳入 `tavrod-template` 分发清单。如果不做，本地桌面打包不受影响，但开启 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1` 构建远端 SSH 模板时会在文件监听预检阶段失败。

## 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/ballyhoo` 下执行以下命令，需确保已安装 Rust 工具链（`~/.cargo/bin` 在 `PATH` 中）；若本机 pnpm 12.18.0 shim 不可用，先设置环境变量跳过包管理器版本切换。

```bash
export PATH="$HOME/.cargo/bin:$PATH"
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false

# 1. 复核签名、DMG 校验与内置 Rust 能力数量
codesign --verify --deep --strict --verbose=4 dist/mac-arm64/Tavro.app
hdiutil verify dist/Tavro-macos-arm64.dmg
dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust capabilities | jq '.implemented | length'

# 2. 复核 Rust 静态检查、TypeScript 类型检查与重点回归测试
cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings
pnpm tc
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts \
  src/main/ipc/filesystem/watcher-process/rust-file-watch.test.ts \
  src/main/rust-runtime/rust-multiplex-client.test.ts \
  src/main/native-chat/transcript-history/codex/codex-local-history.test.ts \
  src/main/ripgrep/bundled-ripgrep-packaged-contract.test.ts
```

## 参考

- 当前分支：`cDragonFly69/merge-all-fixes-20261215`（打包基于提交 `2c51c7b40`，此前集成修复提交为 `8b86ed4d3`）。
- 相关前置性能与基线报告：`docs/reports/2026-12-14-rust-domain10-4b-macos-package-baseline.md`、`docs/reports/2026-12-15-rust-perf-ccswitch-bridge.md`、`docs/reports/2026-12-15-rust-perf-native-watcher.md`、`docs/reports/2026-12-15-rust-perf-multiplexed-daemon.md`。
- 阶段里程碑文档：`docs/milestones/RUST-03.md`。
