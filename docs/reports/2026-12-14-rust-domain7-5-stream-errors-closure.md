# RUST-03 域 7.5（流式终态机与错误分类）落地与域 7 收口报告

本报告记录 RUST-03 域 7.5（流式终态机与错误分类）向 Rust 核心（`tavro-usage` + `tavro-cli`）的迁移、TypeScript 宿主桥接以及域 7 全量（7.1–7.5）真机回归验收结果。随着 7.5 验收通过，域 7（模型与账号：额度解析、聚合调度、账号元数据与去重、协议编解码、流式终态与错误分类）所有五个子阶段均已完成向 Rust 核心的迁移并收口。

## 1. 防回归核对（对照 `docs/bug-checklist.md`）

在进入编码与联调前，逐项核对了防回归清单及域 7.1–7.4 既有协议契约，确保流式终态机与错误分类满足有界内存、零凭据泄露与 JS 语义等价要求。

- **BUG-001（有界容量上限）**：`stream_terminal.rs` 强制执行 `MAX_STREAM_BYTES`（32 MiB）、`MAX_EVENT_BYTES`（4 MiB）、`MAX_HTML_SNIFF_BYTES`（4 KiB）、`MAX_OPEN_BLOCKS`（1,024）与 `MAX_STREAM_CHUNKS`（65,536）；`tavro-cli` 增量流式会话表上限为 `MAX_ACTIVE_STREAM_SESSIONS`（128）；`error_classification.rs` 强制限定错误输入 `256 KiB` 与脱敏摘要 `[32, 4096]` 字符区间。
- **BUG-006（JS 语义等价性与显式失败）**：错误摘要裁剪与流式前缀探测统一使用与 `String.prototype.trim()` 一致的 `is_js_whitespace`（保留 `U+0085` NEL 不裁剪），并修复多字节 UTF-8 字符边界切片；宿主缺失 `tavro-rust` 二进制时通过 `@tavro/process-host` 直接抛错，禁止静默回退到 TS 旧实现。
- **零凭据泄露与纯内存边界**：Rust 侧不接管网络 socket，不访问 OS 钥匙串或明文凭据库；`sanitize_error_summary` 对 Bearer Token、Basic Auth、Authorization / Proxy-Authorization / Cookie / Set-Cookie 头部、`sk-ant-*` / `sk-*` / `gh*_` / `github_pat_*` / `AKIA*` / JWT / `Fe26.2**` / PEM 私钥块与 URL userinfo 执行幂等脱敏。

## 2. 域 7.5 实现摘要

本次改动严格限定在 `native/tavro-rust/crates/tavro-usage/`、`native/tavro-rust/crates/tavro-cli/`、`src/main/rate-limits/`、`src/main/cc-switch/protocol/model-stream-read.ts` 及本收口报告内，未触碰域 5、域 6、域 8、域 9 及 `docs/milestones/RUST-03.md`。

- **Rust 核心模块（`tavro-usage`）**：新增 `stream_terminal.rs` 实现有界 SSE / JSONL 流式终态机（`StreamTerminalMachine` 与 `evaluate_stream_terminal`），覆盖 `chat-completions`、`anthropic`、`responses`、`gemini` 与 `generic` 协议的正常结束、意外截断、工具调用挂起、空流、末尾 `\r` 处理以及 HTML 登录重定向页误判防护；新增 `error_classification.rs` 实现 `classify_thrown_usage_request_error`、`classify_claude_oauth_usage_error`、`classify_codex_rpc_failure_kind`、`classify_http_usage_error`（覆盖 401/403/429/5xx/超时/配额耗尽/网络错误/HTML 重定向）与幂等有界脱敏 `sanitize_error_summary`。
- **Rust CLI 暴露（`tavro-cli`）**：在持久 NDJSON 通道 `quota-and-catalog` 上扩展注册 9 个 7.5 操作（`evaluateStreamTerminal`、`streamTerminalOpen`、`streamTerminalFeed`、`streamTerminalFinish`、`classifyThrownUsageRequestError`、`classifyClaudeOAuthUsageError`、`classifyCodexRpcFailureKind`、`classifyHttpUsageError`、`sanitizeErrorSummary`），完全保持 7.1–7.4 既有契约兼容，并在 `Capabilities` 声明 `stream.terminal.evaluate`、`usage.classify.errors` 与 `usage.sanitize.error-summary`。
- **TS 宿主桥接与生产入口**：新增 `src/main/rate-limits/rust-stream-errors-client.ts` 通过 `@tavro/process-host` 复用 `callRustQuotaCatalog` 通道，已接入 `usage-request-failure-kind.ts`、`claude-oauth-usage-error.ts`、`claude-oauth-usage-request.ts`、`claude-usage-error-classification.ts`、`claude-active-usage-fetch.ts`、`codex-rpc-failure-kind.ts`、`codex-rpc-rate-limit-probe.ts`、`grok-fetcher.ts`、`kimi-fetcher.ts`、`opencode-go-usage-api.ts`、`opencode-go-usage-fetcher.ts` 以及 `src/main/cc-switch/protocol/model-stream-read.ts`。

## 3. 域 7（7.1–7.5）收口总览

域 7 全部五个子阶段现均已通过 `tavro-rust quota-and-catalog` 统一持久通道交付并在真机二进制下完成回归验收。

| 子阶段 | 职责范围 | Rust 核心模块 | Capabilities 声明 |
| :--- | :--- | :--- | :--- |
| 7.1 | 额度响应解析与模型目录规范化 | `quota_response.rs`、`model_catalog.rs` | `usage.parse.quota-responses`、`models.normalize-catalog` |
| 7.2 | 额度窗口聚合、跨源合并与缓存调度 | `quota_aggregation.rs` | `usage.aggregate.windows`、`usage.schedule.refresh` |
| 7.3 | 账号元数据解析、指纹归一化与 BUG-009 去重 | `account_projection.rs` | `accounts.project.metadata`、`accounts.project.providers` |
| 7.4 | Provider 协议适配与四协议帧编解码 | `antigravity_models.rs`、`provider_protocol.rs` | `provider.protocol.normalize-model`、`provider.protocol.normalize-params`、`provider.protocol.codec` |
| 7.5 | 流式终态机、HTTP/RPC 错误分类与有界脱敏 | `stream_terminal.rs`、`error_classification.rs` | `stream.terminal.evaluate`、`usage.classify.errors`、`usage.sanitize.error-summary` |

## 4. 真机验证结果

全部检查均在最终改动完成后于当前隔离工作区实跑通过，未跳过任何门禁或使用模拟回退。

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 退出码 `0`（0 warnings）。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过（含 `tavro-usage` 共 33 项单元测试，覆盖 7.5 新增 11 项异常断流、待完成工具调用、HTML 登录页防护、401/403/429/5xx 分类、UTF-8 边界与错误脱敏断言）。
- **Release 构建与产物指纹**：`node config/scripts/native-build/build-rust-runtime.mjs` 构建生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `04fb11fd2203752d6af02aea858fad4bfa4d950ca0e144b0e2c77fdb46eb1c7f`；`tavro-rust capabilities` 已输出全部 3 项 7.5 能力声明及全部 7.1–7.4 既有能力声明。
- **TS 格式化、静态检查与类型检查**：`oxfmt --write` 与 `oxlint` 对全部 14 个新增/修改 TS 文件执行通过（172 条规则，0 warnings / 0 errors）；`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 退出码 `0`（0 errors）。
- **Vitest 真实二进制 E2E 与域 7.1–7.5 全量回归**：指定 `TAVRO_RUST_RUNTIME_PATH` 指向新构建二进制后，运行 `rust-quota-catalog-client.test.ts`（6/6）、`rust-quota-aggregation.test.ts`（5/5）、`rust-account-projection.test.ts`（6/6）、`rust-provider-protocol.test.ts`（5/5）、`rust-stream-errors.test.ts`（6/6，含缺失二进制显式失败断言）、`opencode-go-usage-api.test.ts`（10/10）、`model-stream-terminal.test.ts`（6/6）、`model-stream-roundtrip.test.ts`（4/4）、`model-gemini-protocol.test.ts`（4/4）、`cc-switch-model-catalog.test.ts`（4/4），以及 5 个速率限制服务回归测试文件（19/19），累计 15 个测试文件 75 项用例全部通过。
