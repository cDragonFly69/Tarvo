# Codex 经 CC Switch 协议桥接调用 `xsj-1000` 报 403 根因与修复

本次修复解决了在 Codex 会话中调用 `xsj-1000`（`https://api666.zzzcoding.org`，模型 `gpt-6-astra` / `gpt-6.2-astra`）时上游返回 `HTTP 403 Forbidden` 的问题。

## 根因分析

从本机 `agent-session-domain.db` 的会话 `eb09a6f3-95b6-401c-a3ce-6aa7acf9fa76` 失败记录中提取到上游完整返回：

```json
{
  "error": {
    "message": "This account only allows Codex official clients",
    "type": "forbidden_error"
  }
}
```

`xsj-1000` 上游会校验 Codex 官方客户端请求头（`User-Agent: codex_cli_rs/...`、`originator: codex_cli_rs`、`openai-beta` 等）。此前 `src/main/cc-switch/cc-switch-protocol-bridge.ts` 在原生同协议透传（`responses` -> `responses`）时只构造了 `Authorization: Bearer <key>`，把 Codex CLI 原本发出的 `user-agent`、`originator`、`openai-beta` 等身份头全部丢弃，导致 Electron `net.fetch` 发送了默认的 Electron/Tavro `User-Agent`，被上游判定为非官方客户端并拒绝。

## 改动摘要

- 新增 `src/main/cc-switch/cc-switch-protocol-headers.ts`，抽出 `bridgeApiEndpoint` 与 `buildBridgeUpstreamHeaders`。
- 在同协议原生透传时，为 `responses`（Codex）透传 `user-agent`、`originator`、`openai-beta`、`version`、`session_id`、`x-codex-beta-features`，为 `anthropic`（Claude）透传 `user-agent`、`anthropic-beta`、`x-app`、`anthropic-version`，同时保留 `provider.customHeaders` 并确保鉴权头仍由桥接层独占管理。
- 更新 `src/main/cc-switch/cc-switch-protocol-bridge.ts` 调用上述辅助函数，并在 `src/main/cc-switch/cc-switch-protocol-bridge.test.ts` 新增 Codex 原生请求头透传单测。

## 验证结果

- `oxfmt` / `oxlint`：3 个文件 0 警告、0 错误。
- `pnpm tc:node`：通过。
- `pnpm test src/main/cc-switch/cc-switch-protocol-bridge.test.ts --maxWorkers=2`：4/4 用例全部通过。
