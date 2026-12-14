# 新建 GPT（Codex）会话 `config/read` 3s 超时根因修复与 Rust 重构报告

日期：2026-12-14
分支：`cDragonFly69/rust-fix-codex-startup`
关联清单：`docs/bug-checklist.md`（`BUG-010`）

## 一、问题现象与根因定位

用户在 Tavro 中新建 GPT（Codex）会话并发送首条消息时，会话启动阶段报错 `Codex couldn't start. ... Codex took too long to start (no response to config/read after 3s).`。通过追踪会话启动与线程打开链路，并结合本机真实 `codex-cli 0.177.4` 实测，确认问题由以下三项叠加引起：

- **新建线程阻塞路径被硬编码 3 秒截断**：`src/main/codex/structured/threads/codex-configured-thread-provider.ts` 复用了面向非关键模型列表的 `CODEX_CONFIG_READ_TIMEOUT_MS = 3_000`，并用 `Math.min(timeoutMs ?? 3_000, 3_000)` 强制将 `config/read` 上限锁死在 3 秒。即便宿主传入 `timeoutMs = null`（交由宿主启动取消信号控制）或更大的超时值，也会在 3 秒处直接中断启动并抛出 `CodexAppServerTimeoutError`。
- **冷启动重复触发 `config/read` 且前置预算过短**：新建会话默认启用 `preferHttp`（`httpProvider: 'dravion_openai_https'`）。在进入 `openCodexThread` 之前，`codex-structured-skill-roots.ts` 的 `writableRootsConfig` 仅给 `config/read` 分配了 2 秒预算；冷启动（或配置体积较大、MCP/插件初始化繁忙）下，前置读取超时导致 `prepared.configuredDefaults` 为空，随后 `openCodexThread` 再次触发阻塞式 `config/read` 并在 3 秒处被误杀。
- **启动握手与帧解析缺乏分层诊断与噪音容错**：此前 `initialize` 与 `config/read` 逻辑分散在 TypeScript 宿主中，缺少统一的冷启动超时规划、3 秒非致命慢启动提示、stdout 非 JSON 启动噪音与 UTF-8 BOM 帧过滤，以及对「冷启动慢 / 进程异常退出 / 协议错误 / 真超时」的精确区分。

本机实测真实 `/opt/homebrew/bin/codex app-server`（`codex-cli 0.177.4`）经 `tavro-rust runtime-codex-startup` 探针握手，单次 `initialize` 耗时 1,044ms，`config/read` 返回 46.5 KB 完整配置（包含项目信任表、hooks、MCP 与插件配置），在冷启动或系统高负载场景下极易突破原先的 2s/3s 硬上限。

## 二、Rust 重构与修复方案

本次将 Codex app-server 启动握手规划、stdout 帧分类与噪音脱敏、配置响应解析、分层失败诊断及独立进程组探活迁入 Rust，并经 `@tavro/process-host` 接入 TypeScript 宿主，缺失二进制时显式报错而不静默回退。

### 1. Rust 运行时模块与 CLI 子命令

- 新增 `native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs` 与 `codex_startup_protocol.rs`，并在 `lib.rs` 导出。
- 在 `native/tavro-rust/crates/tavro-cli/src/main.rs` 新增 `runtime-codex-startup` NDJSON 子命令，并在 `capabilities` 声明 `runtime.codex-startup`。
- 超时分级策略：冷启动 `config/read` 默认预算提升至 `15_000ms`（热启动 `8_000ms`），完整尊重调用方显式超时而不再截断至 3 秒；3 秒仅作为非致命 `cold_start_slow` 告警阈值，继续等待完成。
- 帧过滤与凭据安全：`classify_stdout_line` 自动跳过 ANSI/日志/纯文本启动噪音行并剥离 UTF-8 BOM；`redact_diagnostic_text` 对诊断摘要与 stderr 片段中的 `Bearer`、`sk-`、`OPENAI_API_KEY=` 等敏感凭据做脱敏处理，不复制凭据权威、不将明文 token 写入 Rust 缓存或日志。
- 分层诊断与独立探针：`diagnose_startup_failure` 精确区分 `cold_start_slow`、`process_exited`、`protocol_error`、`genuine_timeout` 与 `spawn_failed`；`run_codex_startup_probe` 在独立进程组中执行 `initialize` → `initialized` → `config/read` 完整握手并在结束或超时后回收进程组。

### 2. TypeScript 宿主桥接

- 新增 `src/main/codex/app-server/rust-codex-startup-client.ts`，经 `RustNdjsonWorker`（底层使用 `@tavro/process-host` 的 `spawnProcess`）调用 `tavro-rust runtime-codex-startup`。若 `tavro-rust` 二进制缺失，立即抛出 `CodexRustStartupUnavailableError`，绝不静默回退。
- 更新 `src/main/codex/app-server/codex-app-server-handshake.ts`、`src/main/codex/structured/threads/codex-configured-thread-provider.ts` 与 `src/main/codex/structured/launch/codex-configured-launch-defaults.ts`，统一走 Rust 启动预算规划、3 秒慢启动告警、`config/read` 解析与失败分层诊断。
- 将 `src/main/codex/structured/launch/codex-structured-skill-roots.ts` 的 `config/read` 预算放宽至 `CODEX_VISUALS_CONFIG_READ_BUDGET_MS = 8_000`，降低冷启动时前置读取失败导致的重复请求。

### 3. 防回归清单更新

- 已按约定将本次故障登记至 `docs/bug-checklist.md` 第六节 `BUG-010`，包含现象、根因、修复方案、回归测试与后续重构注意事项。

## 三、验证结果与产物记录

所有要求的构建、静态检查、Rust 单测与真实二进制 Vitest E2E 回归均已执行通过：

1. **Rust Clippy 零告警**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 退出码 `0`。
2. **Rust Workspace 全量测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过（含 `codex_startup` 冷启动慢响应、噪音行过滤与密钥脱敏、进程异常退出、真超时及 NDJSON 协议单测）。
3. **Rust Release 构建与校验**：`node config/scripts/native-build/build-rust-runtime.mjs` 构建成功。
   - 产物路径：`native/tavro-rust/.build/darwin-arm64/tavro-rust`
   - SHA-256：`408327db26c87b2e758c7fbf608a73a3636b1b4627cc4dfb8bfa49b0e9f64968`
4. **真实本机 Codex CLI 探针验证**：通过 `tavro-rust runtime-codex-startup` 对 `/opt/homebrew/bin/codex app-server` 执行 `probe_startup`，返回 `status: "ready"`、`phase: "complete"`、`initializeMs: 1044`、`configReadMs: 18`、`resolvedProvider: "dravion_openai_https"`。
5. **TS 格式化与 Lint**：`oxfmt` 与 `oxlint` 对全部 6 个新增/修改 TS 文件均输出 `0 warnings and 0 errors`。
6. **Node 侧类型检查**：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 退出码 `0`（零报错）。
7. **Vitest 真实二进制 E2E 与回归测试**：
   - `src/main/codex/app-server/codex-startup-rust.test.ts`：7/7 通过（覆盖 `capabilities` 校验、15s 冷启动预算、模拟 >3s 冷启动成功、启动噪音与 BOM 过滤及密钥脱敏、真超时与异常退出分层诊断、缺失 `tavro-rust` 二进制显式抛出 `CodexRustStartupUnavailableError`）。
   - `src/main/codex/structured/threads/codex-route-thread-open.test.ts`：13/13 通过。
   - `src/main/codex/app-server/shared-servers/codex-shared-server-pool.test.ts`：41/41 通过。
