# RUST-03 域 8.5（自动化调度执行与跨重启恢复收口）验收报告

日期：2026-12-14
分支：`cDragonFly69/rust-85-tools-closure`
状态：域 8.5 已完成 Rust 核心迁移、TS 宿主桥接与真机二进制验证，域 8（8.1–8.5）全面收口

## 1. 迁移范围与隔离边界

本次在隔离工作区完成 RUST-03 域 8.5 收口，将自动化调度执行与跨重启恢复的核心状态机迁入 `tavro-tools` crate，并通过 `tavro-cli tools-policy-ops` 与 `RustNdjsonWorker`（底层复用 `@tavro/process-host`）接入 TS 主进程。全部修改严格限定在 `tavro-tools`、`tavro-cli`、`src/main/automations/` 及本报告内，未触碰域 9 代码、`docs/milestones/RUST-03.md` 或主工作区 `/Users/dragonfly/codeproject/Tavro`，未推送远端。

- **Rust 核心新增模块（`native/tavro-rust/crates/tavro-tools/`）**：
  - `src/automation_execution.rs`：实现跨重启启动恢复分类 `plan_retained_run_recovery`、保留运行定时扫描与宽限期搁浅判定 `evaluate_retained_run_sweep`、唤醒稳定门控与宽限折算 `evaluate_automation_wake_gate`、派发前置校验与拒绝文案判定 `evaluate_dispatch_preflight`、运行终端保留清理计划 `plan_run_terminal_retention`，以及可复用终端会话候选筛选 `select_reusable_automation_run`。
  - `src/lib.rs` 与 `src/policy_ops.rs`：向后兼容扩展 `tools-policy-ops` 持久 NDJSON 协议，新增 `plan_retained_run_recovery`、`evaluate_retained_run_sweep`、`evaluate_automation_wake_gate`、`evaluate_dispatch_preflight`、`plan_run_terminal_retention` 与 `select_reusable_automation_run` 六个操作码，保持 8.1–8.4 全部操作码兼容。
  - `native/tavro-rust/crates/tavro-cli/src/main.rs`：在 `capabilities` 中新增声明 `tools.automation-execution`（全量 82 项唯一能力）。
- **TS 宿主桥接与生产接线（`src/main/automations/`）**：
  - 新增 `rust-automation-execution-protocol.ts` 与 `rust-automation-execution-client.ts`，经 `RustNdjsonWorker` 调用 `tavro-rust tools-policy-ops`，缺失 Rust 二进制时显式报错，禁止静默降级回 TS 旧实现。
  - 更新 `automation-service.ts`、`automation-service-options.ts`、`dispatch/automation-wake-settle.ts`、`dispatch/automation-dispatch-request.ts`、`dispatch/automation-dispatch-preflight.ts`、`observation/retained-run-reconciliation.ts`、`observation/run-completion-watcher.ts`、`terminal-retention/run-terminal-retention.ts`、`launch/automation-terminal-launch.ts` 与 `launch/automation-terminal-session-reuse.ts`，将启动期跨重启恢复、唤醒门控、派发前后前置校验、终端保留清理与可复用会话筛选接入 Rust 通道，并在 `AutomationService.evaluateDueRuns` 中补齐并发 tick 重入合流，避免 Rust 首次冷启动吞掉后续唤醒 tick。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

本次实现逐项核对了 `docs/bug-checklist.md` 中的相关红线，并将约束固化到 Rust 单元测试与真实二进制 Vitest 回归用例中。

- **单一调度权威**：Rust 侧仅执行无状态确定性纯函数与状态转移规划，不引入任何后台定时器、独立事件循环或第二套调度权威；`setInterval`、`inLane` 串行锁与持久化写入仍由原 TS 宿主统一持有。
- **有界容量上限（BUG-001）**：跨重启恢复、终端保留与会话复用候选数组均受硬上限保护（`MAX_RECOVERABLE_RUNS = 4096`、`MAX_RETENTION_RUNS = 4096`、`MAX_REUSABLE_CANDIDATE_RUNS = 4096`），超限时显式返回错误。
- **语义等价与显式失败（BUG-006）**：拒绝文案与 `AUTOMATION_RUN_FAILURE_COPY` 保持字节级一致以确保重复跳过折叠不分裂；可复用会话路径比对完整对齐 Windows 盘符、UNC 与 WSL 别名（`//wsl.localhost/<distro>` 与 `//wsl$/<distro>`）以及 macOS NFC 规范化；Bot 延迟待运行条目（`botOutsideWorkHours` / `botChatBusy`）在跨重启恢复时保持 `pending` 不误杀；六个操作码在缺失 `tavro-rust` 二进制时全部显式拒绝。

## 3. 验证结果

全部 Rust 与 TypeScript 检查及域 8（8.1–8.5）真实二进制回归测试均在隔离工作区实测通过，零警告零报错。

| 检查项                               | 执行命令                                                                                                                      | 实测结果                                                                                                                          |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| Rust Clippy                          | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`                          | 通过，0 warnings / 0 errors                                                                                                       |
| Rust 全工作区测试                    | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`                                                         | 通过，299/299 全部通过（其中 `tavro-tools` 37/37，含 `automation_execution` 新增 6 项单测）                                       |
| Release 二进制构建与能力校验         | `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities`                                         | 通过，SHA-256 `e10053e8b83219b8d76540d5e1a29a5e00585826194f1ec2333cb521ba1220d5`，82/82 唯一能力，含 `tools.automation-execution` |
| Node TypeScript 类型检查             | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`                                                               | 通过，0 errors                                                                                                                    |
| 格式与 Lint 检查                     | `./node_modules/.bin/oxfmt --write` + `./node_modules/.bin/oxlint`（全部 13 个变更/新增 TS 文件）                             | 通过，0 warnings / 0 errors                                                                                                       |
| 域 8 全量（8.1–8.5）真机 Vitest 回归 | `TAVRO_RUST_RUNTIME_PATH=... ./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2`（16 个测试文件） | 通过，16/16 文件、37/37 用例全部通过                                                                                              |

域 8 全量 16 个回归测试文件覆盖：

- 域 8.1–8.2：`rust-tools-policy-client.test.ts`、`plugin-content-safety.test.ts`、`plugin-manifest-file.test.ts`、`plugin-service-integrity.test.ts`、`mcp-host-list.test.ts`、`mcp-plugin-server-sync.test.ts`
- 域 8.3：`rust-bot-projection-client.test.ts`、`bot-change-notices.test.ts`、`bot-needs-you-latency-rust.test.ts`
- 域 8.4：`rust-automation-rules-client.test.ts`、`bot-automation-work-hours.test.ts`、`bot-automation-native-admission.test.ts`、`automation-wake-settle.test.ts`、`bot-trigger-people.test.ts`
- 域 8.5：`rust-automation-execution-client.test.ts`（含全部 6 项操作码缺失二进制显式报错、真实二进制端到端及 BUG-001 越界拒绝）、`run-completion-watcher-quit.test.ts`

## 4. 收口结论

域 8（工具权限与内容安全 8.1、插件清单与 MCP 注册表 8.2、Bot 投影与低延迟通知 8.3、自动化规则与工作时段 8.4、自动化调度执行与跨重启恢复 8.5）已全部迁入 `tavro-tools` 并完成真实二进制回归验证。待与并行分支域 9.4 统一合入时，再集中更新 `docs/milestones/RUST-03.md` 进度勾选。
