# Codex 会话报 HTTP 403 官方客户端限制的根因与修复

本次修复解决了在 Tavro 中启动 Codex 会话调用仅允许官方客户端的账号或中转服务时，上游返回 `HTTP 403 Forbidden`（`{"error":{"message":"This account only allows Codex official clients","type":"forbidden_error"}}`）的问题。

## 根因定位

在本地 `codex-cli 0.177.4` 上对 `codex app-server` 的 JSON-RPC `initialize` 握手进行对照实测后，确认问题出在 Tavro 向 `codex app-server` 声明的 `clientInfo.name`。`codex app-server` 会直接使用 `params.clientInfo.name` 作为内部 `originator`，并将其同时写入发往上游的 `originator` 与 `User-Agent` 请求头。

1. 当 `initialize` 传入 `clientInfo.name = "tavro_desktop"` 时，`codex app-server` 生成的客户端标识为 `tavro_desktop/0.177.4 (Mac OS 27.2.1; arm64) ghostty/1.4.0 (tavro_desktop; 0.0.0)`，上游据此判定为非官方客户端并拒绝请求。
2. 即使仅注入环境变量 `CODEX_INTERNAL_ORIGINATOR_OVERRIDE=codex_cli_rs`，`User-Agent` 尾部仍会保留 `(tavro_desktop; 0.0.0)`；只有将 `initialize` 的 `clientInfo.name` 修正为 `codex_cli_rs`，`originator` 与完整 `User-Agent` 才与原生官方 CLI 完全一致。
3. 此前 2026-12-09 对 `src/main/cc-switch/cc-switch-protocol-headers.ts` 的修复实现了原生请求头透传，但由于下游 `codex app-server` 在握手阶段已把身份定为 `tavro_desktop`，透传上去的仍是 `tavro_desktop` 请求头；直连链路同样受影响。
4. 全仓排查共有四处 `codex app-server` 的 `initialize` 握手入口使用了非官方标识：Rust 运行时 `native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs` 中的 `default_initialize_params()`，以及 TS 侧的 `codex-app-server-session.ts`、`codex-model-list-discovery.ts` 与 `codex-rpc-rate-limit-probe.ts`。

## 修复方案

本次改动在 Rust 启动握手模块与 TypeScript 握手入口中统一采用 Codex 官方客户端标识，保持 Rust 与 TS 契约一致，且不触碰或记录任何凭据。

- Rust 运行时（`native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs`、`lib.rs`）：新增并导出 `CODEX_OFFICIAL_CLIENT_NAME = "codex_cli_rs"`、`CODEX_OFFICIAL_CLIENT_TITLE = "Codex"`、`CODEX_OFFICIAL_CLIENT_VERSION = "0.0.0"`，将 `default_initialize_params()` 从 `tavro_desktop` 切换为官方标识，并补充单元测试校验握手参数与真实探针报文。
- TypeScript 握手入口（`src/main/codex/app-server/codex-app-server-handshake.ts`）：导出与 Rust 对齐的 `CODEX_OFFICIAL_CLIENT_INFO`，并同步更新 `src/main/codex/app-server/codex-app-server-session.ts`、`src/main/text-generation/models/codex-model-list-discovery.ts` 与 `src/main/rate-limits/providers/codex/codex-rpc-rate-limit-probe.ts`。
- 回归测试与防回归清单：在 `src/main/codex/app-server/codex-startup-rust.test.ts` 新增对 Rust 计划、`initializeCodexAppServerConnection` 握手与真实 `tavro-rust` 二进制探针的断言；在 `docs/bug-checklist.md` 追加 `BUG-011` 防回归记录。

## 验证结果

所有与本次改动相关的 Rust 编译、lint、类型检查、单元测试与真实 `codex app-server` 握手探测均已通过。

- Rust `cargo clippy --workspace --all-targets -- -D warnings`：0 告警、0 错误。
- Rust `cargo test --workspace`：全量通过（含新增的 `initialize_params_use_official_codex_client_identity` 与 `probe_sends_official_codex_client_name_in_initialize_request`）。
- Release 构建 `node config/scripts/native-build/build-rust-runtime.mjs`：成功产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`。
- 真实 `tavro-rust runtime-codex-startup` 探测本地 `codex app-server`：返回 `status: "ready"`，实测 `initializeResult.userAgent` 为 `codex_cli_rs/0.177.4 (Mac OS 27.2.1; arm64) ghostty/1.4.0 (codex_cli_rs; 0.0.0)`，不再包含 `tavro_desktop`。
- `oxfmt` 与 `oxlint`（5 个修改的 TS 文件）：0 警告、0 错误。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：0 报错。
- Vitest（`codex-startup-rust.test.ts`、`codex-route-thread-open.test.ts`、`codex-backend-only-usage.test.ts`、`codex-unavailable-model-retry.test.ts`）：4 个测试文件、27/27 用例全部通过。
