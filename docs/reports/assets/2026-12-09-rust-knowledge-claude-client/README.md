# RUST-03 §3.3 — Claude Code client smoke

`result.json` contains two matching runs on macOS arm64 with native Claude Code 2.1.340. Run from the repository root, using a native Tavro Rust executable:

```sh
python3 config/scripts/runtime-verification/rust-knowledge/verify-claude-knowledge-mcp.py \
  --claude "$HOME/.local/bin/claude" \
  --runtime native/tavro-rust/target/release/tavro-rust
```

The harness drives the real `claude --bare --print` client with built-ins disabled and exactly one stdio MCP entry. It seeds and edits one card in a disposable SQLite database using the real Tavro runtime. A deterministic Anthropic Messages fixture requests search and two Unicode read pages at revision 2, then a read at the superseded revision 1. It verifies the actual tool results returned by Claude Code, including the stale-revision error, before emitting its completion marker.

No real account, session, API key, model usage, or service is involved. The fresh Claude home and project are temporary, a deliberately invalid fixture key is sent only to the local HTTP model fixture, and the CLI and all its children run under a macOS sandbox that denies external network and permits only the fixture's one localhost port. The harness also verifies that a second listening localhost port is denied. It refuses to run with enterprise-managed Claude configuration present.

This verifies actual Claude CLI MCP tool calls, not model quality, a live provider round trip, Tavro desktop wiring, Antigravity, Windows/Linux, remote/mobile, or the entire §3.3 matrix. The tested executable is identified by its SHA-256, not by the nearby checkout commit alone.
