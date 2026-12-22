# 修复 Rust 推理网关无法直连局域网自签 CA HTTPS 端点导致 `502: tls handshake eof`

本次修复定位并解决了 Tavro 本地 Rust 推理网关（`tavro-rust models-ccswitch-bridge`）在调用局域网自签 CA HTTPS 提供商（`https://192.168.0.103:9000/v1/messages`）时持续返回 `502: tls handshake eof` 的问题。

## 根因分析

通过对比宿主机 `curl`、代理环境变量与 `reqwest` 0.12 在无环境变量 GUI 态下的实测行为，确认问题由两方面叠加引起：

1. **macOS 系统代理忽略 `ExceptionsList` 导致局域网流量误入代理**：`tavro-models` 的 `ccswitch_bridge.rs` 原仅对回环地址（`localhost`、`127.*`、`::1`）使用 `.no_proxy()` 直连客户端；当 `route.proxy_url` 为空时，局域网地址 `192.168.0.103:9000` 会走启用了 `system-proxy` 的默认客户端。在 macOS GUI 进程未设置 `NO_PROXY` 环境变量时，`reqwest` 0.12 会读取系统代理 `127.0.0.1:7890` 但忽略系统代理例外列表 `ExceptionsList`（`192.168.0.103`），导致连接被代理端口直接 EOF 中断并报 `client error (Connect): tls handshake eof`。
2. **自定义 CA PEM 环境变量未完整覆盖**：`tavro-models/Cargo.toml` 已启用 `reqwest` 的 `rustls-tls-native-roots`（可正常加载 macOS 系统钥匙串中的 `Kernex LAN CA` 与 `SSL_CERT_FILE`），但未解析 Electron/Node 常用的 `NODE_EXTRA_CA_CERTS` 环境变量。

## 修复内容

本次修改仅涉及 `native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs` 与防回归清单 `docs/bug-checklist.md`（`BUG-072`）：

- **局域网与本地目标直连绕行系统代理**：将 `is_loopback_target()` 升级为 `is_direct_local_or_lan_target()`，在 `route.proxy_url` 未显式指定时，对回环地址、RFC1918 私有 IPv4（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`）、链路本地地址（`169.254.0.0/16`、`fe80::/10`）、IPv6 ULA（`fc00::/7`）及 `localhost` / `*.local` 域名统一切换至 `.no_proxy()` 直连客户端 `local_client`。
- **叠加加载 `SSL_CERT_FILE` 与 `NODE_EXTRA_CA_CERTS`**：新增 `extra_ca_cert_paths_from_env()`、`load_extra_root_certificates()` 与 `apply_tls_root_certificates()`，在严格保留 `tls_built_in_root_certs(true)`（OS 原生根证书）的前提下，将上述环境变量指定的 PEM 证书包注入默认客户端与直连客户端，未使用任何 `danger_accept_invalid_certs` 绕过校验。
- **补充单元测试**：新增 `local_or_lan_target_bypasses_system_proxy_for_loopback_and_private_lan` 与 `extra_ca_pem_bundle_trusts_custom_ca_and_rejects_untrusted_tls`，分别验证直连范围判定、自定义 CA 加载以及未信任自签证书仍被严格拒绝。

## 验证结果

所有 Rust 检查、单元测试与实机探针均在最终代码修改后执行通过，未修改任何 TS/JS 源码：

- `cargo test --manifest-path native/tavro-rust/Cargo.toml -p tavro-models -p tavro-rust --locked`：通过（`tavro-models` 20/20 通过，`tavro-rust` 14/14 通过）。
- `cargo check --manifest-path native/tavro-rust/Cargo.toml --workspace --locked`：通过。
- **实机网关探针**（清空 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY` 后启动 `./native/tavro-rust/target/debug/tavro-rust models-ccswitch-bridge` 并向 `https://192.168.0.103:9000` 转发请求）：
  - `GET /bridge/<id>/v1beta/models` 返回上游 `HTTP 401`（`new_api_error: Invalid token`，含 `request id`），TLS 握手与系统钥匙串 `Kernex LAN CA` 校验通过。
  - `POST /bridge/<id>/v1/messages` 返回上游 `HTTP 401`（`Model API returned HTTP 401`，含 `request id`），彻底消除 `502: tls handshake eof`。
