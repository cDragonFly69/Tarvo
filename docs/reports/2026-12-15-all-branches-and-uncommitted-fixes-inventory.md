# 全仓库分支提交、未合入修复与工作区未提交改动总清单（给合并 Bot 用）

## 一句话结论

排查了全仓库 72 个本地/远端分支与 66 个 git worktree，找到了“修过的问题打包后仍未生效”的真正原因：除了 5 个尚未合入的已提交分支外，大量 12 月 9 日至 14 日的 UI 改版与 bug 修复仍以**未提交改动**形式停留在 `/Users/dragonfly/codeproject/Tavro`（221 个文件）和 `/Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration`（94 个文件）两个工作区中，从未进入 git 提交历史。

## 一、尚未合入的已提交分支（5 组必检，按推荐合入顺序）

以下 5 个分支在 `HEAD`（`cDragonFly69/merge-all-fixes-20261215` @ `e9b0a8fed`）之上仍有独立提交，需由合并 Bot 逐一合入或核对差异。

| 优先级 | 分支名                                              | 最新提交与时间                          | 修复 / 优化内容                                                                     | 合并注意点                                                           |
| ------ | --------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| P0     | `cDragonFly69/rust-perf-multiplexed-daemon`         | `0533bc1bd`（12-15 08:37）              | 加固常驻 `serve-multiplex` 生命周期、64 KiB 写背压、超时关闭与取消会话回收          | 直接 `git merge`，随后重编 `tavro-rust`                              |
| P0     | `cDragonFly69/rust-main-integration`                | `2781188dc`（12-15 08:15）              | 侧边栏账号弹窗 UI 打磨、平铺额度标签、`SidebarUpdateBanner` 与工具栏测试            | 与已合入的 `a258a01b8` 有同文件重叠，合并时保留最新 UI               |
| P1     | `ci/tavrod-rust-distribution-20261211`              | `01040d5ba`、`4a43333de`（12-11 10:08） | 将 `tavro-rust` 纳入 `tavrod` 远端分发包并过发布门禁                                | 解决此前 `build-tavrod-template` 缺少 `bin/tavro-rust` 问题          |
| P1     | `tarvo/feat/github-cli-rust-sign-in`                | `36da54b31`（12-11 15:01）              | Rust 驱动的 GitHub CLI 设备码登录（`github_cli_login.rs` 与 `GitHubCliSignIn.tsx`） | 核对 `tavro-cli/src/main.rs` 能力数与 `rust-file-watch.test.ts` 断言 |
| P2     | `cDragonFly69/fix-model-sync-and-needs-you-latency` | `3afae9e03`（12-13 00:25）              | 进入会话同步模型供应商、立即刷新 `needs-you` 紧急通知                               | 部分已被 `0cb15e0eb` 覆盖，需逐文件 `git diff` 核对是否漏掉 hunk     |

其余 7 个未直接做祖先合并的旧分支均为历史中间分支，内容已通过批次 2–5 合入，无需重复合入：`cDragonFly69/rust-42a-fix-and-42b`、`cDragonFly69/rust-55-git-worktree`、`cDragonFly69/rust-42c-journal-search`、`cDragonFly69/rust-6-exec-runtime`、`cDragonFly69/rust-parallel-hydrogen`、`tarvo/ci/tavrod-rust-distribution-20261211`（与本地同提交）、`tarvo/main`（12-10 旧 PR 合并）。

## 二、停留在工作区未提交的修复与 UI 改版（导致“修过但打包没生效”的主因）

以下两处工作区的改动尚未做成 git commit，因此任何基于分支的合并与打包都拿不到这些修改。建议 Bot 先在原工作区按主题分批确认或另切快照分支提交（不要直接覆盖原工作区未提交文件），再合入目标分支。

### 1. `/Users/dragonfly/codeproject/Tavro`（`tavro-main` @ `a74e9503a`，221 个未提交/未跟踪文件）

该工作区保留了大量用户直接验收过的界面优化与稳定性修复，对应报告在当前分支中缺失：

- 模型列表平铺排版、隐藏 `你的 agy` 与 Fast + 顶档特效增强（`docs/reports/2026-12-12-model-list-flat-layout-and-overdrive-effect.md`，涉及 63 个 `src/renderer/src` 文件）。
- 账号管理 Switch Account 卡片风格升级与额度弹窗两列卡片布局（`2026-12-13-account-management-switch-card-style.md`、`2026-12-09-quota-overview-two-column-cards.md`）。
- 窄分屏聊天面板自适应布局修复（`2026-12-12-narrow-chat-pane-responsive-layout.md`）。
- Antigravity `Error 0 / net::ERR_CONNECTION_CLOSED` 友好提示与有界自动重试（`2026-12-11-antigravity-transient-connection-retry.md`，涉及 `src/main/acp/` 12 个文件）。
- CC-Switch `gemini / any` 探测与兼容、同模型切换供应商保留 Antigravity 会话（`2026-12-11-cc-switch-any-gemini-compatibility.md`、`2026-12-11-same-model-provider-switch.md`、`model-source-selection.ts`）。
- Codex 账号模型与消息投递、Codex 客户端限制提示、Codex 模型刷新与项目记忆（`2026-12-12-codex-account-and-delivery.md`、`2026-12-12-codex-discovery-project-memory.md`、`src/main/project-context/` 9 个文件、`src/main/codex/` 4 个文件、`codex-client-restriction.ts`）。
- Bot 工作者空闲时被派发状态锁死无法切换 API 供应商修复（`2026-12-09-bot-worker-provider-switch-unlock.md`）。
- SSH 连接并打开工作区（`2026-12-11-ssh-connect-open-workspace.md`）。
- 移动端国际化与消息提示同步（`mobile/src/i18n/` 11 个语言文件、`mobile/src/session/` 4 个文件）。
- Rust 知识卡片 ID 往返与 YAML 标签兼容、Antigravity 外部性能补证（`native/tavro-rust/crates/` 16 个文件，需与已合入的 `rust-32-yaml-paths` / `rust-25c1` 对比去重）。

### 2. `/Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration`（`cDragonFly69/rust-main-integration` @ `2781188dc`，94 个未提交文件）

该工作区包含最新一轮整合与 UI/运行时修复，其中 87 个源码文件与当前 `HEAD` 有差异：

- T3 选择器与聊天面板顶部/输入/模型路由控件改版（`docs/reports/2026-12-14-t3-picker.md`，涉及 42 个 `src/renderer/src` 文件，含 `NativeChatModelRoutePicker.tsx`、`NativeChatModelSourceList.tsx`、`NativeChatProviderField.tsx`、`NativeChatSessionOptionPopover.tsx`、`NativeChatNoticeRow.tsx`、`NativeChatComposerField.tsx`、`main.css`）。
- Codex 客户端限制拦截与提示（`docs/reports/2026-12-14-codex-client-restriction.md`、`src/shared/cc-switch/codex-client-restriction.ts`、`src/main/codex/`）。
- Claude / Codex 账号选择与 Antigravity 额度刷新竞态修复（`claude-account-selection.ts`、`codex-account-selection.ts`、`antigravity-usage-fetcher.ts`、`service-account-refresh.ts`、`antigravity-accounts.ts`）。
- CC-Switch IPC / 协议桥接 / 订阅主目录调整（`src/main/cc-switch/` 4 个文件，注意不要回退 `rust-perf-ccswitch-bridge` 的 Rust 桥接改造）。
- 终端历史恢复与全文搜索打包所有权验收（`src/main/daemon/history/` 4 个文件、`src/main/ipc/filesystem/search/` 8 个文件、`src/main/ripgrep/` 4 个文件）。
- 内置 Agent CLI 检测与 ACP MCP 服务端调整（`bundled-agent-cli-detection.ts`、`installed-agent-detection.ts`、`acp-mcp-server.ts`、`dsh-acp-launch-spec.ts`）。

其余 10 个脏工作区中：`fix-sidebar-crash-pkg` 的 5 个未提交文件（`2026-12-14-sse-reasoning`）已通过提交 `e46387e84` 合入当前分支；其余 9 个 12 月 9 日旧 `rust-*` 工作区为批次 4 之前的草稿残留，内容已被后续提交替代。全仓库无任何 `git stash`。

## 三、已经合入当前分支 `cDragonFly69/merge-all-fixes-20261215` 的提交（60 个分支已包含）

以下近期主要修复与优化已经在 `e9b0a8fed` 中，Bot 整理时无需重复搬运，仅需在冲突解决时防止被旧工作区代码覆盖回退。

- Rust 全域重构批次 2–5 与域 10.4b 基线：`rust-batch2-wrapup`、`rust-batch3-wrapup`、`rust-batch4-domains234`、`rust-batch5-all-domains`、`rust-104b-macos-package-baseline`（`f68282fa8`）。
- Rust 三大性能优化主干：`rust-perf-ccswitch-bridge`（含 `ee3572a47` 加固）、`rust-perf-native-watcher`（含 `c13fb249b` FD 预算加固）、`rust-perf-multiplexed-daemon`（含初版 `6f9a7251b`，差最新加固 `0533bc1bd`）。
- 上游同步：`tarvo/tavro-main`（`151c22dc0`）与本机 `tavro-main` 已提交部分（`a74e9503a`）。
- 侧边栏与 Bot 稳定性修复：`fix-sidebar-selection-layout`（`b6cae0cf3`）、`fix-sidebar-crash-pkg`（`74f6efa0f`）、`design-a-bot-project-ui`（`31f0b7614`）、`rust-fix-bot-setup-sync-latency`（`0cb15e0eb`）。
- Codex 与 SSE 修复：`rust-fix-codex-403`（`3b8577823`）、`rust-fix-codex-startup`（`ca11fed0e`）、`rust-codex-bridge-403-e2e`（`1af1b6985`）、`rust-codex-context-isolation`（`9015bff26`）、SSE 实时推理行稳定修复（`e46387e84`）、多池额度栏标签区分（`a258a01b8`）。
- 12-15 集成回归修复：`0a9c50785`（stat ctime/mtime 精度与索引戳）、`8b86ed4d3`（Codex 历史孤立 UTF-16 代理转义、`git_stamp`、`LucideProps`、打包 ripgrep 管道关闭）、`2c51c7b40`（`tavrod` 纯 ASCII 正则转义）。

## 四、给合并 Bot 的执行顺序建议

1. 先合入 5 个已提交分支（`rust-perf-multiplexed-daemon` -> `rust-main-integration` -> `ci/tavrod-rust-distribution-20261211` -> `tarvo/feat/github-cli-rust-sign-in` -> 核对 `fix-model-sync-and-needs-you-latency`）。
2. 为 `/Users/dragonfly/codeproject/Tavro` 与 `/Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration` 的未提交改动各自导出 patch 或创建隔离快照分支（禁止直接覆盖或清空原工作区），逐项对照本清单筛选并合入，特别注意不要用旧工作区覆盖已合入的 Rust 桥接、Rust 文件监听与 `serve-multiplex` 代码。
3. 全量重跑门禁：`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace`、`pnpm run build:rust-runtime`、`pnpm tc`、重点 Vitest 回归测试与完整 `build-mac-local.mjs --publish never` 打包，并对打包产物做隔离实机功能验收（逐项核对用户提过的 UI 与 bug 修复是否真正生效）。
