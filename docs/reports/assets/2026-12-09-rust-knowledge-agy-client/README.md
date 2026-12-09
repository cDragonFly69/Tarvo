# RUST-03 §3.3 — Antigravity ACP client smoke

`result.json` records two matching runs on macOS arm64 with the native Antigravity CLI (`agy` 1.5.27). From the repository root:

```sh
python3 config/scripts/runtime-verification/rust-knowledge/verify-agy-knowledge-mcp.py \
  --agy "$HOME/.local/bin/agy" \
  --runtime native/tavro-rust/target/release/tavro-rust
```

This runs Tavro's native `agy acp` Gemini API-key launch shape: a disposable `--gemini-dir` with `auth.type=gemini-api-key`, `GOOGLE_GEMINI_BASE_URL` pointing at a synthetic Gemini SSE fixture, and a deliberately invalid `GEMINI_API_KEY`. The ACP session registers the real Tavro MCP server over stdio. The fake model drives the native `call_mcp_tool` wrapper; the ACP client selects `allow_once` solely for the four exact read-only calls to the synthetic project. The harness verifies the native ACP tool IDs against Gemini function responses and checks one search result, two Unicode pages at revision 2, and rejection of superseded revision 1.

Both the fixture and agy's internal language server bind to 127.0.0.1. macOS sandboxing is mandatory: it denies off-host outbound connections and real user configuration access, and the test proves an off-host connection is denied using a verification socket pinned to `lo0` so it cannot leave the machine even if protection is misconfigured. Unlike the Claude smoke, agy needs a dynamic localhost IPC port in addition to the model fixture; this policy does not claim a one-port allowlist. No Google sign-in, keychain credentials, actual Gemini request, quota, or user data is involved.

This verifies the macOS Antigravity ACP + knowledge MCP tool path, not Tavro's Electron UI, the real CC Switch gateway, a live Gemini service, Windows/Linux, remote/mobile, or the entire §3.3 matrix. The executable digest identifies the tested Rust runtime; a nearby Git commit alone does not.
