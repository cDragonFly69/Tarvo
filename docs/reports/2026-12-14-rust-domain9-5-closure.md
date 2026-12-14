# 域 9.5 移动端/Web E2EE 协议集成与域 9 全量收口验收报告

日期：2026-12-14
分支：`cDragonFly69/rust-95-remote-closure`
基线：`c2d6d8785`

## 1. 迁移范围、隔离边界与防回归核对

本阶段完成 RUST-03 域 9.5（移动端/Web E2EE v2 协议、配对与访问链接校验、中继协议与有界帧解码、以及出站内存预算控制）向 `tavro-remote` Rust 内核的迁移，并完成域 9（9.1–9.5）全量真实二进制回归验收。至此，RUST-03 域 9 全部五个子阶段已完成 Rust 迁移与真机二进制验证；整个 RUST-03 清单中，其余已勾选/待验收项为域 2（2.6、2.5c.1）、域 3（3.2、3.3）、域 4（4.3）、域 8（8.5）及域 10（桌面与发布）。

本批次严格遵守并行隔离边界：仅改动 `native/tavro-rust/crates/tavro-remote/`、`native/tavro-rust/crates/tavro-cli/src/main.rs`、`src/main/runtime/rpc/mobile/`、`src/main/ipc/runtime-environments/pairing/`、`src/main/runtime/rpc/server/pairing/` 与本报告，未修改域 8 代码及 `docs/milestones/RUST-03.md`，也未触碰 `/Users/dragonfly/codeproject/Tavro` 或向远端推送。

开工前已对照 `docs/bug-checklist.md` 完成防回归核对并落实以下约束：

- **有界容量与内存预算（BUG-001）**：持久 NDJSON 会话表（E2EE v2 会话与 Relay 帧解码器）均设有 `MAX_MOBILE_BRIDGE_SESSIONS = 256` 硬上限；Relay 流式帧解码器限制单帧 16 MiB、单次馈入上限 4,096 帧及最大滞留缓冲 `17 MiB + 13` 字节并自动丢弃超长载荷重同步；E2EE 出站预算保持 32 MiB 缓冲 / 128 MiB 排队 / 16,384 帧 / 256 socket 源上限。
- **确定性协议等价（BUG-006）**：纯 Rust 实现（零新增第三方 Crate 依赖）的 Curve25519（X25519）与 XSalsa20-Poly1305（`nacl.box.before` / `nacl.secretbox`）及 HKDF-SHA256 密钥派生已通过 `tweetnacl` 客户端真实双向加解密与握手互操作验证；`describe_mobile_e2ee_auth_failure` 与 `classify_e2ee_auth` 完整保留既有结构化错误码与重放计数拒绝语义。
- **显式失败契约**：TS 宿主经 `@tavro/process-host`（`runProcessSync` / `runProcess`）与 `RustNdjsonWorker` 调用 `tavro-rust remote-mobile-bridge`；当 Rust 二进制缺失、超时、非零退出或返回非法 JSON 时，显式抛出 `RustMobileRemoteBridgeError`，禁止静默降级回旧 TS 实现。

## 2. Rust 核心与宿主接线摘要

Rust 侧在 `native/tavro-rust/crates/tavro-remote/` 新增三个零额外第三方依赖模块，并在 `tavro-cli` 注册 `remote-mobile-bridge` 子命令与四项 `remote.*` 能力：

- `src/mobile_e2ee.rs`：实现纯 Rust HMAC-SHA256、HKDF-SHA256、X25519 标量乘、XSalsa20-Poly1305 加解密、`validate_mobile_e2ee_v2_handshake`、`encode_mobile_e2ee_v2_transcript`、`derive_mobile_e2ee_v2_key_schedule`、`DesktopMobileE2EEV2SessionState`（双向严格单调计数器防重放）、`classify_e2ee_auth`、`describe_mobile_e2ee_auth_failure`、`encode_device_proof_message`、`sanitize_device_label` 与 `UnpairedDeviceAuthThrottleState`。
- `src/mobile_pairing_relay.rs`：实现 `classify_remote_pairing_hostname`（区分 `loopback`、`tailscale`、`lan`、`public`、`custom` 并支持 IPv4/IPv6 内嵌地址）、`encode_pairing_offer` / `parse_pairing_code` / `parse_host_access_link`、`verify_remote_pairing_runtime_status`、`validate_relay_phone_hello`、`validate_relay_moved`、6 字节压缩帧头编解码、`RelayFrameDecoderState` 有界流式帧解码与 `MobileE2EEOutboundBudgetState` 出站预算状态机。
- `src/protocol_mobile.rs` 与 `tavro-cli/src/main.rs`：注册 `remote-mobile-bridge` 持久 NDJSON 子命令（兼容单次同步调用与 `RustNdjsonWorker` 长连接），并在 `capabilities` 声明 `remote.mobile-e2ee-v2`、`remote.mobile-e2ee-auth`、`remote.mobile-pairing` 与 `remote.mobile-relay-protocol`。

TypeScript 宿主侧新增三个桥接模块并完成六处生产入口接线：

- 桥接封装：`src/main/runtime/rpc/mobile/rust-mobile-remote-bridge.ts`（含 `MobileRemoteNdjsonClient` 基于 `RustNdjsonWorker`）、`src/main/runtime/rpc/mobile/rust-mobile-auth-budget-bridge.ts`、`src/main/runtime/rpc/mobile/rust-mobile-pairing-bridge.ts`。
- 生产入口：`src/main/runtime/rpc/mobile/e2ee/mobile-e2ee-v2-desktop-session.ts`、`src/main/runtime/rpc/mobile/e2ee/mobile-e2ee-auth-validation.ts`、`src/main/runtime/rpc/mobile/unpaired-device-auth-throttle.ts`、`src/main/runtime/rpc/mobile/e2ee/mobile-e2ee-outbound-memory-budget.ts`、`src/main/ipc/runtime-environments/pairing/runtime-environment-pairing-verification.ts`、`src/main/runtime/rpc/server/pairing/pairing-offer-requests.ts`。

## 3. 验证与构建结果

所有验证均在最终代码状态下于本机（macOS arm64）执行通过：

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 零告警通过。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全量通过（其中 `tavro-remote` 单测 60/60 全部通过）。
- **Release 构建与能力声明**：`node config/scripts/native-build/build-rust-runtime.mjs` 产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `744e141f2ef73ab01a0e9a29089b90d91b082989ba35064ee60772144c2af05f`；`tavro-rust capabilities` 输出 89 项唯一能力，其中 `remote.*` 共 19 项（含 9.5 新增 4 项 `remote.mobile-*`）。
- **TS 格式化、Lint 与类型检查**：`oxfmt --write` 与 `oxlint` 对全部 10 个新增/修改 TS 文件 0 警告 0 错误；`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` 零报错通过。
- **域 9 全量真实二进制 Vitest 回归测试**：`TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH=... vitest run --maxWorkers=2` 执行 21 个测试文件共 87/87 项用例全部通过（耗时 3.80s），涵盖新增 `src/main/runtime/rpc/mobile/rust-remote-domain9-5.test.ts`（6 项，含 9.5 四项能力校验、`tweetnacl` 与 Rust E2EE v2 握手/密钥/文本与二进制帧互操作及重放拦截、认证分类与限流、配对链接与协议版本校验、持久 `RustNdjsonWorker` 中继帧解码与出站预算、同步与异步缺失二进制显式抛 `RustMobileRemoteBridgeError`），以及 9.1–9.4 与既有 E2EE/配对回归套件（`rust-remote-domain9.test.ts`、`rust-remote-domain9-2.test.ts`、`rust-remote-domain9-3.test.ts`、`rust-remote-domain9-4.test.ts`、`e2ee-channel-v2.test.ts`、`device-key-auth.test.ts`、`mobile-e2ee-v2-framing.test.ts`、`pairing.test.ts`、`web-pairing.test.ts` 及全部 `src/main/ssh/` 测试）。
