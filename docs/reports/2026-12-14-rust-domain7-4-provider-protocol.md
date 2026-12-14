# RUST-03 域 7.4（Provider 协议适配与请求/响应编解码）落地报告

本报告记录 RUST-03 域 7.4 向 `native/tavro-rust/crates/tavro-usage` 与 `tavro-cli` 的端到端迁移、TS 宿主桥接与真机验证结果。本次迁移严格保持纯内存编解码边界：Rust 侧绝不发起 HTTP 请求、不派生 provider 子进程、不接触 OS 钥匙串或明文 API Key；宿主缺失 `tavro-rust` 二进制时显式抛错，不静默回退到 TS 旧实现。

## 1. 防回归核对（对照 `docs/bug-checklist.md`）

在设计与实现前逐项核对了防回归清单及域 7.1–7.3 既有契约，确保本次迁移不引入无界内存、语义偏差或凭据越界。

- **BUG-001（有界容量上限）**：在 `provider_protocol.rs` 中强制设定 `MAX_PROTOCOL_PAYLOAD_BYTES`（4 MiB）、`MAX_PROTOCOL_MODELS`（2,048）、`MAX_PROTOCOL_DELTAS`（4,096）、`MAX_PROTOCOL_EFFORTS`（16）、`MAX_PROTOCOL_SERVICE_TIERS`（32）与 `MAX_PROTOCOL_NAME_LEN`（1,024），超限请求或响应直接拒绝。
- **BUG-002 / BUG-003（模型选择器与思考等级同步）**：仅替换异步模型目录解析与协议编解码步骤，保留既有 `AgentModelCatalogService`、会话 `sessionId` 刷新与订阅通知机制，不在 Rust 侧引入孤立缓存。
- **BUG-006（JS 语义等价性与显式失败）**：沿用与 `String.prototype.trim()` 一致的 `is_js_whitespace`（保留 `U+0085` NEL 不裁剪），保持 `ModelProtocolError` 状态码（400/422/502）与 TS 等价；二进制缺失时由 `@tavro/process-host` 通道直接抛错，禁止静默回退。
- **零凭据边界**：`cc-switch-model-catalog.ts` 的 `provider.key` 泄漏校验继续保留在 TS 宿主侧，绝不向 Rust 传递密钥；`tavro-cli` 对 `normalizeProviderModelId` 与 `normalizeProviderRequestParams` 入口强制执行敏感键名递归拦截。

## 2. 实现摘要

本次改动严格限定在 `native/tavro-rust/crates/tavro-usage/`、`native/tavro-rust/crates/tavro-cli/`、`src/main/rate-limits/`、`src/main/codex/structured/catalog/`、`src/main/cc-switch/` 及本报告文件内，未触碰域 5、域 6、域 8、域 9 及 `docs/milestones/RUST-03.md`。

- **Rust 核心库（`antigravity_models.rs` 与 `provider_protocol.rs`）**：扩展 `antigravity_models.rs` 导出 `ANTIGRAVITY_EFFORT_LEVELS`、`split_antigravity_model_level`、`compose_antigravity_launch_model`、`antigravity_model_choices` 与 `resolve_antigravity_model_alias`；新增 `provider_protocol.rs` 实现 Antigravity、Claude、Codex、DeepSeek、OpenCode 的模型 ID 与别名/前缀归一化（`normalize_provider_model_id`）、Fast 模式 / `serviceTiers` / 思考等级 `effort` 参数规范化（`normalize_provider_request_params`）、四协议（`chat-completions` / `responses` / `anthropic` / `gemini`）结构化响应帧双向编解码（`decode_provider_response_frame` / `encode_provider_response_frame`），以及 Codex 与 CC-Switch 模型目录分页解码（`parse_codex_model_catalog_page` / `parse_cc_switch_model_catalog_page`）。
- **Rust CLI（`quota_and_catalog.rs` 与 `main.rs`）**：复用持久 NDJSON `quota-and-catalog` 通道追加注册 6 个 7.4 操作，完全保持 7.1/7.2/7.3 契约兼容；在 `Capabilities` 声明 `provider.protocol.normalize-model`、`provider.protocol.normalize-params` 与 `provider.protocol.codec`。
- **TS 宿主桥接与生产入口**：新增 `src/main/rate-limits/rust-provider-protocol-client.ts`（基于 `@tavro/process-host` 的 `callRustQuotaCatalog` 封装并还原 `ModelProtocolError` 状态码），已接入 `codex-structured-model-catalog.ts`（`listCodexModelPages`）、`cc-switch-model-catalog.ts`（`fetchGeminiModelCatalog` 与 `fetchCcSwitchModelCatalog`）以及 `model-stream-read.ts`（`readModelStream` 非流式 `application/json` 响应解码）。

## 3. 验证结果

全部检查均在最终修改后于本隔离工作区实际运行并通过。

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 退出码 `0`（0 warnings）。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过（含 `provider_protocol` 5 项单元测试，覆盖五厂商模型 ID 归一化、参数矩阵、四协议 golden fixture 往返编解码、refusal/超限/非法 usage 拒绝以及目录分页解析）。
- **Release 构建与产物指纹**：`node config/scripts/native-build/build-rust-runtime.mjs` 构建生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `981de54c113caa16ae8ad60cfedde2cea5c2b8abcb808a0be0d4625a1e817d22`；`tavro-rust capabilities` 已输出全部 3 项 7.4 能力声明。
- **Node 类型检查与静态检查**：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 退出码 `0`（0 errors）；`oxfmt --write` 与 `oxlint`（5 个 TS 文件，172 条规则，0 warnings / 0 errors）全部通过。
- **Vitest 真实二进制 E2E 与回归测试**：指定 `TAVRO_RUST_RUNTIME_PATH` 指向新构建二进制后，运行 `rust-provider-protocol.test.ts`（5/5）、`cc-switch-model-catalog.test.ts`（4/4）、`model-stream-roundtrip.test.ts`（4/4）、`model-gemini-protocol.test.ts`（4/4）、`rust-quota-catalog-client.test.ts`（6/6）、`rust-quota-aggregation.test.ts`（5/5）、`rust-account-projection.test.ts`（6/6），共 7 个测试文件 34 项用例全部通过（3.05 s）。
