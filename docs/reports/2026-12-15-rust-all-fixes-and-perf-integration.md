# 全部 Rust 性能优化、未合入分支与两个脏工作区修复统一集成报告

本次在隔离集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`（基于 `95cc07327`）上，把全部 7 组尚未合入的已提交分支、来源 B 和来源 A 两个脏工作区中筛选出的有效改动统一合入，并修复了跨分支合入后暴露出的集成问题。最终代码通过 Rust 两项门禁、release 构建与能力清单校验、Node/Web 类型检查、183 个改动 TS 文件的格式与 lint 检查、`tavrod` 纯 ASCII 契约构建以及核心 Vitest 回归，全部改动已在本地提交，未推送到远端。

## 一、已提交分支合入清单

以下 7 组分支全部以 `--no-ff` 合入，保留各自原始提交历史。

| 分支 | 合入 commit | 带入的关键提交 | 合入结果 |
| --- | --- | --- | --- |
| `cDragonFly69/rust-perf-multiplexed-daemon` | `ada8fda36` | `0533bc1bd`（加固） | 常驻多路复用生命周期、64 KiB 写背压、超时关闭与取消会话回收生效 |
| `cDragonFly69/rust-perf-terminal-daemon` | `dfcad2385` | `d85569e62`（纯 Rust 持久终端守护进程） | `runtime.terminal-daemon` 能力、Unix 专属实现与终端守护进程测试生效 |
| `cDragonFly69/rust-perf-main-cold-start` | `6e03e6996` | `714fc937f`（主进程冷启动瘦身） | 会话域投影 `session.domain-list`、启动握手 `desktop.startup-handshake` 与延后启动调度生效 |
| `cDragonFly69/rust-main-integration` | `8dea9fb4b` | `2781188dc` | 侧边栏账号弹窗 6 项优化、Switch Account 卡片升级、平铺额度标签与 `SidebarUpdateBanner` 生效，并保留 HEAD 的底栏 4 图标布局与布局测试 |
| `ci/tavrod-rust-distribution-20261211` | `86b8aab8f` | `01040d5ba`、`4a43333de` | `tavro-rust` 纳入 tavrod 分发、Linux glibc/musl 目标与 `CARGO_TARGET_DIR` 支持生效 |
| `tarvo/feat/github-cli-rust-sign-in` | `344bd7a65` | `36da54b31` | Rust `github-cli-login` 子命令与桌面登录入口保留并合入（不新增 capability 数量） |
| `cDragonFly69/fix-model-sync-and-needs-you-latency` | `62b401d88` | `3afae9e03` | 逐 hunk 与 `0cb15e0eb` 核对后确认 `0cb15e0eb` 已覆盖并强化所有修复，仅合入额外的 CC-Switch 会话切换测试与延迟回复隔离测试，未回退 `bypassReadInterval` 与 Rust `session_effective_route` |

## 二、来源 B（`rust-main-integration` 工作区）提取记录

来源 B 在 `2781188dc` 基础上的 94 个未提交/未跟踪文件已在只读方式下完整盘点，筛选后提交为 `2ad01a016`（98 个文件，4597 行新增、473 行删除，包含随附报告与截图证据）。

### 已合入内容

- T3 选择器与聊天面板视觉改版：`main.css` 字体与深色 token 调整、`model-picker.tsx`、`NativeChatModelRoutePicker.tsx`、`NativeChatModelSourceList.tsx`、相关 fixture、`NativeChatComposerField.tsx`、`NativeChatPaneHeader.tsx`、`NativeChatStructuredSession.tsx`、`NativeChatToolRun*.tsx`、`NativeChatInterruptedContinue.tsx` 与配额保留提示组件。
- 模型/账号路由与缓存修复：`use-antigravity-provider-sources.ts` 重写并拆出 `antigravity-account-providers.ts`（按账号缓存目录、切号竞态隔离）、`use-native-chat-cc-switch.ts`、`use-native-chat-model-browser.ts`、`provider-source-account-quota.ts`、`model-source-selection.ts`（采用 HEAD 更新版本，未纳入提交）、`use-cc-switch-model-catalog.ts` 快照缓存、`use-cc-switch-providers.ts` 分阶段刷新、`antigravity-account-switch-gate.ts`。（`use-native-chat-model-effort.ts` 未包含在 `2ad01a016`，其 2 行改动实际随来源 A 提交在 `1fc0a6970`。）
- 账号选择与刷新区路修复：`claude-account-selection.ts`、`codex-account-selection.ts`、`service-account-refresh.ts`（切号时只复用目标账号缓存窗口）、`service-antigravity-account-race.test.ts`、`antigravity-accounts.ts`、`cc-switch-ipc.ts`（订阅账号模型目录快照富化）、`cc-switch-subscription-home.ts`、`antigravity-account-providers.ts`。
- 全文搜索加固与所有权测试：`text_search_runner.rs`、`tavro-workspace/Cargo.toml` 的 `serde_json` `raw_value` 特性、`rust-workspace-command-client.ts` 的 `stdin_framed` 帧协议（同时保留 HEAD 的无 stdout 关闭 stdin 修复）、恢复 `bundled-ripgrep-text-search.ts` 的独立 rg 路径、`rust-workspace-child.ts`、`filesystem-content-search-handler.ts`、`filesystem-content-search-*` 与 `filesystem-text-search-*` 测试、打包搜索契约测试。
- 终端历史恢复与内置 CLI 检测：`history-reader.ts`、`terminal-history-log.ts` 及其测试、`installed-agent-detection.ts`、`bundled-agent-cli-detection.ts` 及测试、`acp-mcp-server.ts`、`acp-structured-launch-resolution.ts`、`dsh-acp-launch-spec.ts`、`node-cli-command-resolution.ts`、`launch-agent-session-continuation.ts`。
- 侧边栏与通知 UI：`NativeChatNoticeRow.fixture.tsx`、`quota-reserve-terminated-sessions.ts`、`repo-header-project-actions.tsx`、`NativeChatMessageRail.tsx`。（`SidebarNav.tsx`、`SidebarProjectFilterPopover.tsx`、`NativeChatUsageLimitActions.tsx` 这 3 个文件均未包含在 `2ad01a016`，工作区保持 HEAD 原样未改动。）

### 明确跳过项及原因

- `native/tavro-rust/crates/tavro-usage/src/antigravity_quota.rs`、`tavro-usage/src/lib.rs`、`tavro-cli/src/main.rs` 中 NDJSON `antigravity-quota` worker 与 `rust-antigravity-quota.ts`、`antigravity-usage-response.ts` 重写：已被 HEAD 的 `rust-quota-catalog-client` 常驻 `quota-and-catalog` 服务（`parseAntigravityUsage`）以及已跟踪的 `antigravity_quota.rs` 单次调用实现取代，合入旧 NDJSON 协议会破坏当前 Rust 额度解析入口。
- `src/main/codex/structured/journal/codex-turn-failures.ts` 与对应测试、`src/shared/cc-switch/codex-client-restriction.ts`、`NativeChatCodexClientRestriction.tsx`、`native-chat-host-status-words.ts`、`cc-switch-protocol-bridge.ts` 中 Codex 403 拦截与测试：HEAD 已通过 Rust 桥接（`ccswitch_bridge.rs`）、`cc-switch-protocol-conversion.ts`、`codexOfficialClientRequired` 与 `cc-switch-protocol-bridge-rust.test.ts` 提供更新且更完整的实现（BUG-013），跳过来避免双实现分叉。
- `NativeChatNoticeRow.tsx`、`NativeChatUsageLimitActions.tsx`、`native-chat-option-picker-request.ts`、`use-native-chat-option-picker.ts` 的旧版 `sources` 字段与旧提示组件：HEAD 已使用更新的 `target: 'providers'` 协议与 `NativeChatCodexProviderChoice`，保留 HEAD 实现并合入 B 的 hook 修复。
- `model-source-selection.ts`：保留 HEAD 的 `7ae3a6000` 版本（含官方/订阅恢复切换与 API 目录兜底）；B 的同文件改动会移除该兜底逻辑。
- `SidebarNav.tsx`、`SidebarProjectFilterPopover.tsx` 的旧版顶栏结构改动：HEAD 已改为全局搜索栏、项目控件下放到项目标题，B 的改动基于旧结构，因此这两个文件未纳入 `2ad01a016`，保持 HEAD 原样。
- `src/renderer/src/i18n/locales/en.json`、`zh.json` 中 `codexClientRestricted`：仅被已跳过的旧组件使用，未添加未使用文案。
- `rust-usage-multiplex-accumulator`/`write-batcher` 等已在性能优化 #1 分支合入的文件按 HEAD 保留；B 未触及这些文件。

### 为集成通过所做的必要测试适配

- `filesystem-content-search-packaged-desktop.test.ts` 与 `standalone-tavrod-search-layout.test.ts`：在 B 工作区写作时路径授权尚未迁入 Rust；当前架构下 `resolveAuthorizedPath` 会拉起 Rust 认证子进程。为继续验证搜索布局与 rg 所有权，对路径授权解析做了本地 mock，其余真实 handler、rg 管线、帧协议和输出断言保持原样。
- `rust-multiplex-client.test.ts`：在多文件并发 worker 复用进程时，前一个测试文件刚退出的 `serve-multiplex` 子进程可能短暂同属当前 worker pid；改为记录测试开始前的子进程集合并只断言本次新增唯一的多路复用进程，仍严格校验独占共享与销毁回收。

## 三、来源 A（`codeproject/Tavro` 工作区）提取记录

来源 A 在 `a74e9503a` 基础上的 221 个未提交/未跟踪文件经逐文件比对后，去除已被 HEAD 更新实现取代的旧草稿，筛选出有效修复并提交为 `1fc0a6970`（107 个文件，1871 行新增、383 行删除，包含随附报告与截图证据）。

### 已合入内容

- Antigravity 瞬时断连自动重试：`acp-dialects/acp-dialect.ts`、`acp-reply-notice-failure.ts`、`antigravity-executor-error.ts` 及测试、`acp-prompt-turns.ts`、`acp-timeline-translator.ts`、`acp-turn-failures.ts`、`acp-structured-turns.ts`、`acp-turn-dispatch-contract.ts`、`acp-turn-failure-evidence.ts`，新增 `acp-transient-retry-schedule.ts`、`acp-transient-retry.test.ts` 与重构拆出的 `acp-turn-prompt-run.ts`、`acp-turn-transient-retry.ts`、`acp-turn-idle-wait.ts`、`acp-transient-retry.ts`；保持与原语义一致的有界重试、无工具/正文输出前才重试、Stop/steer 即时取消。
- 账号管理 Switch Account 卡片风格升级：`AntigravityAgyAccountRows.tsx`、`accounts-pane-codex-account-row.tsx`、`accounts-pane-claude-account-row.tsx`；保留原有切换、额度、重命名与鉴权逻辑。
- 额度弹窗两列卡片布局：`ProviderQuotaMetricRows.tsx`（多模型池总览两列卡片与单模型池两列进度条卡，窄屏自动单列回归）。
- 窄分屏聊天面板自适应：`NativeChatComposerToolbar.tsx`（新增 `squeeze` 中间态与可收缩控制）、`NativeChatAgentControls.tsx`、`NativeChatMessageUsage.tsx`，以及在 `main.css` 中把窄宽规则适配到 T3 选择器的最新 DOM 结构（保留 T3 capsule 与两行布局，不覆盖 `NativeChatPickerTrigger.tsx` 的新版实现）。
- 账号/账号投递与 Agent CLI 更新修复：`agent-cli-antigravity-update.ts`（下载重试、成功判定）、`AgentCliUpdateCard.tsx`（更新中收起浮层）、`AgentLaunchPicker*`、`BotApiModelPicker.tsx`、`DashboardAgentRow.tsx`、`agent-row-title-floor.ts`、`ai-vault-session-row-display.tsx`、`worktree-card-compact-agent-row.tsx`、`card-identity-parts.tsx`。（`ImageStudioModelPicker.tsx` 未包含在 `1fc0a6970`，其长模型名自动换行样式由后续 P2 补齐提交单独加入。）
- SSH 连接并打开工作区：`WorktreeCardSshHostControl.tsx`、`use-worktree-card-activation-actions.ts`，补齐 `WorktreeCardSshHostControl` 的 `connectAndOpen` 与 `connectName`/`retryName`/`authFailedName` 文案（en/zh）。
- 移动端国际化与投递提示：11 个 `mobile/src/i18n/locales/*.json` 补充 `projectMemorySkipped`；`native-chat-notice-copy.ts`、`MobileNativeChatSessionOptionRows.tsx` 等移动端文案与选项行适配。
- 其他：`NativeChatModelCapabilities.tsx` 保留现有设计 token，未覆盖；`ProjectContext`、`Codex` 客户端限制、Bot 工作者供应商解锁、模型列表平铺、Fast 顶档特效等改动经逐文件比对确认 HEAD 已包含更新版本（分别落在 `c3663bdf8`/`9015bff26`/`0cb15e0eb`/`abf245991` 等提交），因此只保留差异中的有效部分并补齐缺失文案与测试。

### 明确跳过项及原因

- Rust 知识库旧改动（`tavro-knowledge/src/card.rs`、`yaml_header.rs`、新增 `yaml_json_tags.rs`、`tests/yaml_compatibility.rs`、`tests/persistence.rs`、`tests/yaml_json_tags.rs`、`id_roundtrip.rs` 及相关验证脚本）：A 工作区版本停留在 12 月 9 日，早于 HEAD 的 `1a0dd59b6` 与 `8602e0c20`（YAML 数字、集合标签、跨平台路径与身份保留修复）；合入旧版会回退这些已合入修复，并且旧代码与新测试语义不兼容。
- Rust Antigravity 外部用量旧改动（`antigravity_protocol.rs`、`antigravity_protocol/`、`antigravity_models.rs`、`tavro-usage/src/lib.rs`、`tests/antigravity_usage.rs`、`antigravity_quota.rs`、`rust-antigravity-usage-codec.ts` 及对应测试）：A 工作的数组格式协议早于 HEAD `1151b94ef`/`151c22dc0` 的二进制 `TAG\x01` 协议与对象载荷；合入会让 TS 解码器与当前 Rust 输出不匹配。
- `project-context-capture.ts`、`project-context-retrieval.ts`、`project-context-turn.ts`、`project-context-delivery.test.ts` 等旧版文本注入改动：HEAD 已实现 `developerContext`/`developer_instructions` 通道（BUG-018）与非 ASCII 正则纯 ASCII 转义（`2c51c7b40`），A 工作区旧版本会回退这些修复。
- `codex-client-restriction.ts`、旧 `NativeChatNoticeRow`/`NativeChatUsageLimitActions`/`cc-switch-protocol-bridge.ts` 的 Codex 限制实现：已是 HEAD 的旧版或等价实现，HEAD 已包含更新 Rust 桥接与 UI 入口。
- `NativeChatModelRoutePicker.tsx`、`NativeChatPickerTrigger.tsx`、`NativeChatModelCombobox.tsx` 等旧版选择器改动：HEAD/B 已包含更新的 T3 选择和窄宽兼容结构，仅将窄宽 CSS 规则移植到当前 DOM，不覆盖新布局。
- `src/shared/agent-session/failures/codex-client-restriction.ts`（未跟踪）、`model-source-selection.ts`（未跟踪）：与 HEAD 已跟踪版本重复或更旧，跳过。
- 旧 A 文档与实验脚本：`docs/requirements.md`、`docs/milestones/OT-desktop.md`、`docs/milestones/RUST-03.md`、旧 `docs/reports/*` 的已跟踪版本未覆盖；`config/scripts/development/build-scratch.mjs`、旧 `verify-knowledge-compatibility.mjs`/`verify-legacy-paths.mjs`、旧 `antigravity-usage-benchmark.mjs` 等本地实验或旧协议辅助脚本跳过。

## 四、关键冲突与防回退核验

合入过程中处理的冲突与语义核验结果如下。

- 终端守护进程与 CC-Switch 桥接同时存在于 `tavro-cli/src/main.rs` 的命令枚举和 match 分支：两者均保留；`TerminalDaemon` 仍在获取 stdout 锁之前的首个 `match &arguments.command` 中提前分派，`runtime.terminal-daemon` 能力仍在 `#[cfg(unix)]` 条件下注入。
- 侧边栏三个冲突文件：`SidebarAccountPopoverCard.tsx` 采用最新 Switch Account 卡片与平铺额度标签实现；`SidebarAccountSwitcher.tsx` 保留 256px 紧凑侧栏下的 26px 额度环和 `onOpenSettings`；`SidebarToolbar.tsx` 保留 HEAD 的 4 图标左槽 + 右侧更新中心布局及 `data-sidebar-toolbar-left/right` 测试挂钩，同时叠加 `SidebarUpdateBanner`。
- `tavrod` 分发改动的路径搜索文件：保留 HEAD 已合入的 `spawnResolvedRipgrep`/异步 `bundledRipgrepCommandAsync` 实现和 8b86ed4d3 的打包 ripgrep 契约修复，同时合入分支的 `build-rust-runtime.mjs` 新目标与 glibc 2.17 链接参数。
- `fix-model-sync-and-needs-you-latency`：以 `0cb15e0eb` 的新版 `bot-change-notices.ts`、`bot-change-scope.ts`、`use-bot-host-read.ts`、`use-antigravity-provider-sources.ts`、`NativeChatSessionOptionPopover.tsx` 为准，并补充合入 B 的账号切换缓存与模型路由测试，确保 `bypassReadInterval`、`needs_you` 同步 flush、Rust `resolve_session_effective_route` 与 `Antigravity` 账号发布订阅全部保留。
- 修复了合并性能优化 #5 时暴露的 `structured-agent-session-host-status-feed.ts` 构造期提前调用 `args.deps()` 导致 `listConversationProjection` 读取未初始化依赖的问题，改为惰性解析，使 17 项 CC-Switch 会话切换测试恢复通过。
- 补齐合并分支带来的 `tc:web` 缺口：`config/tsconfig.tc.web.json` 增加两个被侧边栏测试引用的主进程持久化规范化文件；`web-app-api.ts` 补齐 `rendererStartupHydrated` web 适配器，使 `npm run tc:web` 零错误通过。
- 能力计数断言更新：`rust-terminal-daemon.test.ts`、`rust-file-watch.test.ts`、`rust-desktop-startup-handshake-client.test.ts` 从旧的 104/106/105 更新为最终 109 项，并显式断言 `runtime.terminal-daemon`、`desktop.startup-handshake`、`session.domain-list`、`models.ccswitch-bridge`、`workspace.file-watch`、`runtime.multiplex` 均存在。
- 为满足 `oxlint` 的 300 行上限且不放宽规则，将 `acp-structured-turns.ts` 与 `acp-timeline-translator.ts` 新增的重试/空闲等待逻辑拆分为 4 个职责明确的辅助模块；ACP 全量测试与重试测试通过。
- 防回退核对：`git diff 95cc07327` 显示 5 项性能优化相关能力与代码均保留；`0a9c50785`（`git_stamp.rs`、`antigravity_quota.rs`）、`8b86ed4d3`（Codex 历史孤立 UTF-16 代理、`LucideProps`、`rust-workspace-command-client.ts`、打包 ripgrep 契约）、`2c51c7b40`（5 处 `tavrod` 纯 ASCII 转义）相关文件未被旧工作区覆盖。验证 `tavrod` 服务端 bundle 构建通过纯 ASCII 检查（输出 19,780,248 字节，构建成功且无报错）。

## 五、全量门禁与回归结果

所有门禁均在最终代码状态下实测，原始摘要见 [gate-evidence.txt](assets/2026-12-15-rust-all-fixes-and-perf-integration/gate-evidence.txt)，最终能力清单见 [capabilities.json](assets/2026-12-15-rust-all-fixes-and-perf-integration/capabilities.json)。

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 通过，零告警。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过：47 个测试套件，419 passed，0 failed，0 ignored（含 `tavro-workspace` 新增全文搜索帧测试）。
3. `node config/scripts/native-build/build-rust-runtime.mjs` 成功生成 release 版 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，大小 24,614,704 字节，SHA-256 为 `9e595f5ac33cd5d5772cd69b9a0ed109f3b632499a67e75d65c5ca84f0c63a24`。`tavro-rust capabilities` 输出 109 项能力，109 项唯一、0 重复，包含全部既有能力以及 `models.ccswitch-bridge`、`workspace.file-watch`、`runtime.multiplex`、`runtime.terminal-daemon`、`desktop.startup-handshake`、`session.domain-list`；`runtime.terminal-daemon` 仅在 Unix 条件编译下注册，`github-cli-login` 子命令保留。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 通过，0 错误。
5. `npm run tc:web` 通过，0 错误。
6. 对全部 183 个改动/新增 TS/TSX/JS/MJS 文件执行 `oxfmt --check` 全部格式正确；`oxlint` 覆盖同一批文件退出码 0，0 warning、0 error；`tavrod` 纯 ASCII 服务端 bundle 构建通过。
7. 核心 Vitest 回归全部通过：
   - 5 项性能优化与核心契约批次（37 个测试文件，覆盖多路复用与加固、原生文件监听、CcSwitchProtocolBridge 双测试、纯 Rust 终端守护进程、会话域投影/启动握手/延后调度、tavrod 与打包 ripgrep 契约、额度与 Bot 延迟）：36 个文件通过、1 个文件按平台条件跳过，188 passed、2 skipped、0 failed。
   - 功能回归批次（200 个测试文件，覆盖 ACP 自动重试、Agent CLI 更新、Antigravity/Codex/CC-Switch/账号与额度、搜索帧协议与所有权、项目上下文、Codex 会话与限制、Bot/SSH/侧边栏/模型选择器/额度卡片 UI）：198 个文件通过、2 个文件跳过，953 passed、4 skipped、0 failed。
   - `codex-app-server-client.test.ts` 在构建 `native/provider-exec` 后 5/5 通过；搜索布局、打包桌面搜索、CC-Switch 会话切换与额度 parity 的定向复跑 4 个文件 25/25 通过。
   - `cursor-auth.test.ts` 未计入上述批次，原因是该文件 mock `process.platform = 'win32'` 并依赖 Windows DPAPI 的 `win32` `tavro-rust` 二进制，当前 macOS 主机未构建该目标；此失败与本轮改动无关。

## 六、脏工作区只读确认与提交状态

- 来源 A `/Users/dragonfly/codeproject/Tavro` 全程仅执行只读 `git status`/`git diff`/`git show` 与文件读取复制；核对仍为 `tavro-main` @ `a74e9503a`，未提交/未跟踪文件数 221，未做任何修改。
- 来源 B `/Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration` 同样仅只读读取；核对仍为 `2781188dc`，未提交/未跟踪文件数 94，未做任何修改。
- 本分支新增提交顺序为：7 个 `--no-ff` 分支合并提交、`2ad01a016`（来源 B 提取）、`1fc0a6970`（来源 A 提取与集成修复）、以及本报告提交。本报告提交后工作区应保持干净，分支未推送远端。
