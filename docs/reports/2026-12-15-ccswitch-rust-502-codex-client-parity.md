# Codex 经 Rust 协议桥接 502 修复与请求端对齐 Codex 客户端报告

日期：2026-12-15
范围：`CcSwitchProtocolBridge` 的 Rust 上游转发客户端（`native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs`）与宿主头部适配（`src/main/cc-switch/cc-switch-protocol-headers.ts`）
结论：Rust 桥接上游请求端已对齐真实 Codex CLI 0.177.4 的 HTTP/2 ALPN、压缩协商与请求头行为，逐跳头与凭据脱敏补齐，传输错误输出完整 source 链；全部门禁通过，真实 Codex CLI 经 release 桥接访问真实上游成功返回。

## 1. 一句话结论

问题已修复。此前 Rust 桥接的上游 `reqwest` 客户端被 `default-features = false` 去掉了 `http2` 与压缩特性，TLS ALPN 只提供 `http/1.1`，并且丢弃 Codex CLI 发出的 `accept-encoding: zstd,gzip`，经本地代理或中转站时与 Codex 官方客户端的请求端特征不一致，失败时又只回传 `error sending request for url (...)` 掩盖真实底层原因。现在 release 二进制的 ALPN 为 `["h2","http/1.1"]`，上游请求头与真实 Codex CLI 直连抓包逐项一致（仅按设计替换鉴权头），传输失败会输出完整脱敏的错误链。

## 2. 排查证据与根因

**真实 Codex CLI 对照抓包。** 本机 `codex-cli 0.177.4` 请求 `http://` 本地捕获服务时发出 `user-agent`、`originator`、`session-id`、`thread-id`、`x-client-request-id`、6 个 `x-codex-*`/`x-openai-*` 头、`content-type`、`accept` 以及 `accept-encoding: zstd,gzip`。其二进制包含 `reqwest-0.12.28`、`h2-0.4.19` 与 hyper HTTP/2 客户端代码，HTTPS 连接使用 HTTP/2 ALPN。

**修复前桥接抓包差异。** 同样让真实 Codex CLI 经修复前的 release `tavro-rust models-ccswitch-bridge` 转发到本地捕获服务，桥接发往上游的请求头只缺少 `accept-encoding: zstd,gzip`；同时 `cargo tree -p tavro-models -e features` 显示 `reqwest` 未启用 `http2` 与 `gzip`/`deflate`/`brotli`/`zstd` 特性，`hyper-rustls` 只启用 `http1`，因此 TLS ALPN 仅能提供 `http/1.1`。

**错误链缺失与头清理缺口。** 桥接的 Responses、Gemini、delegate 与响应流错误路径直接调用 `error.to_string()`，只得到 reqwest 的外层 `error sending request for url (...)`；修复前用失效代理（`HTTPS_PROXY=http://127.0.0.1:1`）经 release 二进制复现 502，确认为 `error sending request for url (https://api666.zzzcoding.org/v1/responses)`。另外自定义头和 delegate 转发未统一剥离 `connection`、`keep-alive`、`proxy-connection`、`proxy-authorization`、`te`、`trailer`、`transfer-encoding`、`upgrade` 等逐跳头。

## 3. 修复内容

**请求端对齐 Codex 客户端。** `tavro-models/Cargo.toml` 为 `reqwest` 启用 `http2`、`gzip`、`deflate`、`brotli`、`zstd`，同时保留既有的 `rustls-tls-native-roots`、`system-proxy`、`socks`、`stream` 与 `default-features = false`。原生 Responses/Anthropic 透传现在会转发经过编码白名单校验的 Codex `accept-encoding`，并由 reqwest 按响应 `content-encoding` 流式解压，未知编码回退到 reqwest 自动协商。

**逐跳头与非法头清理。** Rust 与 TS 两侧统一过滤自定义头与透传路径中的逐跳头、`connection` 声明头、`host` 与 `content-length`，鉴权头继续由桥接独占覆盖；`connection`、`host`、`cookie` 不再可能进入上游请求。

**完整脱敏错误链。** 新增 `format_error_chain()` 沿 `Error::source()` 拼接因果链，新增 `redact_url_credentials()` 脱敏任意 URL 的 userinfo，并保留既有 key/token/delegate secret/proxy 凭据脱敏。所有桥接传输失败路径统一输出完整错误链。实测失效代理错误变为：

```text
error sending request for url (https://api666.zzzcoding.org/v1/responses): client error (Connect): tunnel error: failed to create underlying connection: tcp connect error: Connection refused (os error 61)
```

## 4. 验证与门禁

| 检查 | 结果 |
| --- | --- |
| `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 通过，0 告警 |
| `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 全量通过 |
| `node config/scripts/native-build/build-rust-runtime.mjs` | 通过，`tavro-rust` SHA-256 `05a605006f9b7c6916c59e4925e8fc3cea880a4d4345031b4a9a55f271209647` |
| `tavro-rust capabilities` | `implemented` 109 项、去重 109 项，含 `models.ccswitch-bridge` |
| `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 0 报错 |
| `oxfmt --check` / `oxlint`（3 个改动 TS 文件） | 0 告警 / 0 错误 |
| `vitest run --config config/vitest.config.ts src/main/cc-switch` | 22 个测试文件、100 项用例全部通过 |

**真实 release 二进制复测。** 捕获 release 二进制发出的 TLS ClientHello，ALPN 为 `["h2","http/1.1"]`，与 Codex CLI 一致；真实 Codex CLI 经 release 桥接转发到本地捕获服务时，上游收到 `accept-encoding: zstd,gzip` 与全部 Codex 官方头，无逐跳头或伪造 `host`。真实 release 二进制通过本地 gzip SSE 上游返回解压后的 `GZIP_OK`；连接本地仅接受 `h2` ALPN 的自签名 TLS 服务时进入证书校验并输出 TLS 证书错误链，证明 h2 已实际提供且 TLS 失败可诊断。使用真实 Codex CLI 0.177.4 经 release 桥接、按应用环境代理 `HTTPS_PROXY=http://127.0.0.1:7890` 调用真实 `https://api666.zzzcoding.org/v1/responses` 完成一轮对话并返回 `OK`。

**回归测试覆盖。** Rust 单测覆盖 Codex 头透传、逐跳头剥离、`accept-encoding` 白名单、URL 凭据脱敏与传输错误链；真实二进制 Vitest 覆盖 gzip SSE 解压与请求头对齐、不可达上游完整错误链与脱敏、h2 ALPN 与 TLS 证书错误链；TS 单测覆盖 Electron 适配路径的逐跳自定义头过滤。Bug 已登记到 `docs/bug-checklist.md` 的 `BUG-024`。

## 5. 没做完什么

**没有覆盖或重启 `/Applications/Tavro.app`。** 按要求只提交本地分支改动，未 push、未触碰系统安装应用；用户需要用新构建替换日常应用后才能真机验证。

**没有对第三方上游做长稳压测。** 真实验证只做了单轮 Codex CLI 经 release 桥接调用真实上游；多并发和长时间流式稳定性仍由既有并发基准与后续试用观察。
