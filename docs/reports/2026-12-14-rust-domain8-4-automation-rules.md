# RUST-03 域 8.4（自动化触发器与工作时段判定）迁移与验证报告

日期：2026-12-14  
分支：`cDragonFly69/rust-84-automation-rules`  
状态：域 8.4 已完成 Rust 核心迁移、TS 宿主桥接与真机二进制验证

## 1. 迁移范围与隔离边界

本次工作在隔离工作区完成 RUST-03 域 8.4 的迁移，将自动化到期时间计算、Cron/RRULE/One-shot 触发窗口判定、Bot 工作时段与下次可执行时间计算、以及事件触发匹配与去重判定等纯函数迁入 `tavro-tools` crate，并通过 `tavro-cli tools-policy-ops` 与 `RustNdjsonWorker` 接入 TS 宿主。全部改动严格限定在 `tavro-tools`、`tavro-cli`、`src/main/automations/` 宿主桥接与测试文件以及本报告内，未触碰域 5、域 6、域 7、域 9 及 `docs/milestones/RUST-03.md`。

- **Rust 核心新增模块（`native/tavro-rust/crates/tavro-tools/`）**：
  - `src/automation_rules.rs`：实现 `next_automation_occurrence_after`、`latest_automation_occurrence_at_or_before`、`evaluate_due_run_window`、`evaluate_bot_work_hours`、`evaluate_event_trigger`、`once_due_at`、`once_claimed`、`once_run_finished`、`is_deferred_bot_automation_run` 与 `missed_beyond_grace`。
  - `src/lib.rs` 与 `src/policy_ops.rs`：向后兼容扩展 `tools-policy-ops` 持久 NDJSON 协议，新增 `evaluate_automation_due_window`、`evaluate_bot_work_hours`、`evaluate_automation_event_trigger`、`compute_next_automation_occurrence` 与 `compute_latest_automation_occurrence` 五个操作码，保持 8.1–8.3 全部操作码兼容。
  - `native/tavro-rust/crates/tavro-cli/src/main.rs`：在 `capabilities` 中新增声明 `tools.automation-rules`。
- **TS 宿主桥接（`src/main/automations/`）**：
  - 新增 `src/main/automations/rust-automation-rules-protocol.ts` 与 `src/main/automations/rust-automation-rules-client.ts`，基于 `RustNdjsonWorker`（底层经 `@tavro/process-host` 启动 `tavro-rust tools-policy-ops`）封装全部 8.4 协议调用，缺失二进制时显式抛错，禁止静默回退。
  - 更新 `src/main/automations/automation-due-runs.ts`、`src/main/automations/automation-trigger-runs.ts`、`src/main/automations/bot-automation-work-hours.ts` 与 `src/main/automations/dispatch/automation-dispatch-request.ts`：生产到期窗口判定、事件触发准入判定与 Bot 工作时段拦截已切换至 Rust 通道执行，同时保留同步外部调用方兼容导出与既有 `timezoneExplicit` 桌面本地时钟语义。
  - 更新 `src/main/automations/automation-wake-settle.test.ts`：对齐异步 Rust 规则求值等待（`vi.waitFor`）。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

本次迁移逐项核对了既有防回归红线，并将约束固化到 Rust 单元测试与 Vitest 真机 E2E 断言中。

- **单一调度权威**：Rust 侧仅执行无状态确定性纯函数计算，不引入任何定时器、后台线程、并发锁或任务派发权威；实际 `dispatch`、`inLane` 串行锁与 `setInterval` 调度循环仍完全留在原 TS 宿主。
- **有界容量上限（BUG-001）**：Cron/RRULE 表达式长度上限 `AUTOMATION_CRON_EXPRESSION_MAX_BYTES = 2048`，单次求值运行记录上限 `MAX_AUTOMATION_RUNS_PER_EVAL = 4096`，工作时段窗口上限 `MAX_WORK_HOUR_WINDOWS = 128`，事件触发规则上限 `MAX_AUTOMATION_EVENT_TRIGGERS_EVAL = 256`，单条运行记录折叠事件键上限 `MAX_RUN_EVENT_KEYS_EVAL = 512`，超限显式报错。
- **语义等价与显式失败（BUG-006）**：Rust 侧对齐 Vixie/POSIX Cron 词法星号限制（DOM/DOW 双限制取 OR、通配步长取 AND）、RFC 5545 与 `America/New_York` DST 跳变/回退语义、跨午夜工作时段尾段归属起始日规则以及 JS 空白字符集合（不错误裁剪 `U+0085` NEL）；缺失 `tavro-rust` 二进制时全部五个操作码均显式拒绝，不静默回退至 TS 旧实现。

## 3. 验证结果

全部 Rust 与 TypeScript 验证项均在隔离工作区 `cDragonFly69/rust-84-automation-rules` 实测通过，零告警零报错。

- **`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`**：通过，0 warnings / 0 errors。
- **`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`**：全工作区测试通过，其中 `tavro-tools` 共 30/30 单元测试通过（含 `automation_rules` 新增 6 项单测，覆盖 Cron/RRULE 到期计算、One-shot 截止/过期/清理、跨午夜与跨时区工作时段与下次可执行时间、DST 跳变/回退、事件触发过滤/去重/宽限期及 BUG-001/BUG-006 边界）。
- **Release 构建（`node config/scripts/native-build/build-rust-runtime.mjs`）**：通过，产物路径 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `f53dbc7153e22a38194da2c9358e8cd89fa241c6907aa9cfae86f5881e4203de`。
- **`oxfmt` 与 `oxlint`**：对全部 8 个修改及新增 TS 文件执行格式化与检查，0 warnings / 0 errors。
- **`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`**：通过，exit code 0。
- **Vitest 真实二进制 E2E、automations 既有测试与 8.1–8.3 回归测试**：9 个测试文件共 19/19 用例全部通过：
  - `src/main/automations/rust-automation-rules-client.test.ts`（2/2，含缺失二进制显式失败断言与真实 `tavro-rust` 全链路 E2E 及 TS 等价性校验）
  - `src/main/automations/bot-automation-work-hours.test.ts`（2/2）
  - `src/main/automations/bot-automation-native-admission.test.ts`（1/1）
  - `src/main/automations/automation-wake-settle.test.ts`（2/2）
  - `src/main/automations/bot-trigger-people.test.ts`（1/1）
  - `src/main/bots/rust-bot-projection-client.test.ts`（2/2，8.3 回归）
  - `src/main/plugins/artifacts/rust-tools-policy-client.test.ts`（2/2，8.1/8.2 回归）
  - `src/main/plugins/artifacts/plugin-manifest-file.test.ts`（3/3，8.2 回归）
  - `src/main/mcp-servers/mcp-host-list.test.ts`（4/4，8.2 回归）
