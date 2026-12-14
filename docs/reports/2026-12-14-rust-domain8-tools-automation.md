# RUST-03 域 8（工具与自动化）拆分设计与 8.1 迁移报告

日期：2026-12-14  
分支：`cDragonFly69/rust-81-tools-policy`  
状态：域 8.1 已完成迁移与验证；8.2–8.5 完成拆分设计

## 1. 防回归核对（对照 `docs/bug-checklist.md`）

域 8 涵盖插件、MCP 服务、工具调用钩子、Bots 编排以及自动化触发，迁移过程中必须守住四条防线。所有边界均在设计阶段固化到协议与 crate 约束中，防止旧问题在 Rust 侧复发。

- **高优人工介入即时通道（BUG-004）**：涉及 `needs_you`、权限审批与阻塞告警的事件禁止进入 500ms 批量防抖或静默合并窗口，必须走独立即时通道直接投递。
- **有界容量与输入上限（BUG-001）**：清单声明产物数量（`MAX_DECLARED_ARTIFACTS = 1024`）、同意列表条目（`PLUGIN_CONSENT_MAX_ENTRIES = 4096`）、单行 NDJSON 载荷（8 MiB）及字段长度均设定硬上限，避免无界内存增长。
- **错误显式暴露与语义等价（BUG-006）**：缺失 `tavro-rust` 二进制或进程异常时由 `@tavro/process-host` 宿主层直接抛出错误，严禁静默回退到 TS 旧实现；字符串截断按 UTF-16 码元对齐 JS 语义。
- **不新增第二套调度权威**：Rust 侧仅承担纯规则判定、路径边界校验、状态投影与格式解析，定时触发、并发锁与任务状态机权威仍留在既有 TS 宿主或唯一调度器。

---

## 2. 域 8 拆分方案（8.1–8.5）

域 8 按「纯规则判定 → 声明解析 → 状态投影 → 触发匹配 → 恢复审计」五步渐进迁入 `tavro-tools` crate，每步均通过 `tavro-cli` 的 NDJSON 子命令经 `@tavro/process-host` 接入。

| 子域 | 名称 | 核心迁移范围（TS 源模块） | Rust 落点 | 验收标准与防回归门禁 |
| :--- | :--- | :--- | :--- | :--- |
| **8.1** | 工具权限判定与 MCP/插件策略匹配核心（**已落地**） | `src/main/plugins/artifacts/plugin-contained-artifact.ts`、`plugin-artifact-validation.ts`、`src/shared/plugins/approval/plugin-consent-state.ts`、`src/main/bots/tool-relay/bot-tool-relay-grants.ts`、`src/main/agent-hooks/tool-events/agent-tool-call-reader.ts` | `tavro-tools`（`containment`、`plugin_policy`、`relay_policy`、`tool_hook`、`policy_ops`）+ `tavro-cli tools-policy-ops` | 路径逃逸/符号链接越界/大小写错拼拦截；缺失二进制显式报错不回退；Clippy 零警告 + Rust 单测 + Vitest 真实二进制 E2E 全绿。 |
| **8.2** | MCP 与插件清单及声明式内容校验 | `src/main/plugins/artifacts/plugin-host-call-validation.ts`、`plugin-manifest-file.ts`、`src/main/mcp-servers/mcp-host-list.ts`、`mcp-plugin-server-sync.ts` | `tavro-tools::manifest`、`tavro-tools::mcp_registry` | 清单 JSON/字段边界、宿主机 API 静态扫描与 MCP 服务列表归一化全量在 Rust 完成，扫描文件数与字节预算严格有界。 |
| **8.3** | Bots 编排状态投影与变更通知分类 | `src/main/bots/bot-change-notices.ts`、`bot-work-rows.ts`、`bot-active-work.ts` | `tavro-tools::bot_projection` | 仅做工作行聚合、归因与紧急度分级（`urgent` vs 普通批量）；`needs_you` 与权限请求继续走即时直通，不引入第二个事件调度器。 |
| **8.4** | 自动化触发器与工作时段判定 | `src/main/automations/automation-due-runs.ts`、`bot-automation-work-hours.ts`、`automation-trigger-runs.ts` | `tavro-tools::automation_rules` | 到期时间计算、Cron/One-shot 窗口与工作时段拦截作为纯函数迁入 Rust；实际 `dispatch` 与锁控制留在原宿主，杜绝双调度权威。 |
| **8.5** | 运行恢复、审计快照与证据归集 | `src/main/automations/observation/retained-run-reconciliation.ts`、`src/main/agent-hooks/server/server-persistence-validation.ts` | `tavro-tools::recovery_audit` | 崩溃恢复后的孤立运行对账与只读审计摘要生成迁入 Rust，异常记录保留诊断信息不静默丢弃。 |

---

## 3. 8.1 实施详情

本次在隔离工作区新建 `native/tavro-rust/crates/tavro-tools/` 并在 `tavro-cli` 注册 `tools-policy-ops` 子命令，随后通过 `@tavro/process-host`（`RustNdjsonWorker`）接入插件产物边界校验与声明产物批量校验主链路。

- **Rust 核心 crate（`native/tavro-rust/crates/tavro-tools/`）**：
  - `src/containment.rs`：实现 `path_inside_plugin_root`、`resolve_path_from_real_root`、`assert_exact_path_spelling` 与 `validate_declared_artifacts`，覆盖符号链接逃逸拦截、文件/目录类型检查、字节上限校验及大小写敏感拼写检查。
  - `src/plugin_policy.rs`：实现 `is_qualified_plugin_key`、`get_plugin_activation_state`、`needs_reconsent` 与 `evaluate_live_plugin_activation`，对齐 TS 同意指纹、禁用列表与团队强制策略。
  - `src/relay_policy.rs`：实现 `match_relay_tool_path` 与 `is_valid_mcp_server_id`，匹配 `/bot-tools/`、`/mcp-servers/`、`/mcp-processes/` 路由规则。
  - `src/tool_hook.rs`：实现 `normalize_hook_event_name`、`classify_tool_hook_phase` 与 `normalize_agent_tool_call`，按 UTF-16 码元截断 256 字符对齐 JS 行为。
  - `src/policy_ops.rs`：提供 NDJSON stdio 服务入口 `serve_tools_policy_ops`。
- **CLI 与 TS 宿主接入**：
  - `native/tavro-rust/crates/tavro-cli/src/main.rs` 新增 `ToolsPolicyOps` 子命令。
  - `src/main/plugins/artifacts/rust-tools-policy-client.ts` 基于 `RustNdjsonWorker`（底层调用 `@tavro/process-host` `spawnProcess`）封装客户端，缺失 `tavro-rust` 时直接拒绝并抛出错误。
  - `src/main/plugins/artifacts/plugin-contained-artifact.ts` 与 `src/main/plugins/artifacts/plugin-artifact-validation.ts` 已切换至 Rust 通道执行。

---

## 4. 验证结果

全部验证项均在本地隔离工作区 `cDragonFly69/rust-81-tools-policy` 实测通过，未修改域 5、域 6、域 7 或 `docs/milestones/RUST-03.md`。

- **`cargo clippy --workspace --all-targets -- -D warnings`**：通过，0 warnings / 0 errors。
- **`cargo test --workspace`**：全部通过（含 `tavro-tools` 9/9 单元测试，覆盖路径包含、符号链接逃逸、字节上限、大小写拼写、插件激活/同意指纹、Relay 路由匹配及 Hook 事件归一化）。
- **Release 构建（`node config/scripts/native-build/build-rust-runtime.mjs`）**：通过，生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`。
- **TypeScript 节点侧类型检查（`./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.node.json` -> `config/tsconfig.node.json`）**：通过，exit code 0。
- **代码格式与 Lint（`oxfmt` + `oxlint`）**：全部受影响 TS 文件 0 warnings / 0 errors。
- **Vitest 真实二进制 E2E 与插件安全测试（`--maxWorkers=2 --testTimeout=15000`）**：3 个测试文件 9/9 用例全部通过：
  - `src/main/plugins/artifacts/rust-tools-policy-client.test.ts`（2/2：含缺失 `tavro-rust` 二进制显式失败校验 + 真实二进制 E2E）
  - `src/main/plugins/artifacts/plugin-content-safety.test.ts`（3/3）
  - `src/main/plugins/plugin-service-integrity.test.ts`（4/4）
