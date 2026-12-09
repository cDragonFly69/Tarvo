#!/usr/bin/env python3
"""Run real Claude Code stdio MCP calls with a synthetic Anthropic model, offline.

Usage: python3 verify-claude-knowledge-mcp.py --claude ~/.local/bin/claude --runtime /absolute/path/to/tavro-rust
Requires a native Claude Code with --bare and macOS sandbox-exec. No service or account is used.
"""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import threading

WALL = "/usr/bin/sandbox-exec"
MARKER = "tavro-claude-smoke-fixture"
CARD_ID = "claude_mcp_probe"
BODY = "合成知识🦐：固定正文。"
OLD_REVISION = 1
REVISION = 2
MODEL = "claude-sonnet-4-6"
SENTINEL = "TAVRO_CLAUDE_MCP_VERIFIED"
SERVER = "tavro_knowledge"
SEARCH = f"mcp__{SERVER}__tavro_knowledge_search"
READ = f"mcp__{SERVER}__tavro_knowledge_read"
USAGE = {"input_tokens": 1, "output_tokens": 1}


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def sandbox(root, executables, port=None):
    # Protect actual user configurations even if an executable ignores HOME.
    # The fixture root is resolved and lives outside /Users; only the named
    # binaries are excepted. Writes are confined to the fixture and /dev/null.
    rules = [
        "(version 1)", "(allow default)", "(deny network*)",
        '(deny file-read* (subpath "/Users"))',
        '(deny file-read* (subpath "/System/Volumes/Data/Users"))',
        '(deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.SecurityServer"))',
        "(deny file-write*)", f"(allow file-write* (subpath {json.dumps(str(root))}) (literal \"/dev/null\"))",
    ]
    rules.extend(f"(allow file-read* (literal {json.dumps(str(exe))}))" for exe in executables)
    if port is not None:
        rules.append(f'(allow network-outbound (remote ip "localhost:{port}"))')
    return [WALL, "-p", "\n".join(rules)]


def run(command, cwd, env, timeout, stdin=None):
    with subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          encoding="utf-8", start_new_session=True) as process:
        try:
            out, err = process.communicate(stdin, timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.communicate()
            raise TimeoutError(f"subprocess exceeded {timeout}s") from exc
        if process.returncode:
            raise RuntimeError(f"subprocess failed ({process.returncode}): {(err or out)[-1600:]}")
        return out


def check_network(wall, port, cwd, env):
    # Both targets are listening. The second must fail with an OS access error,
    # not ECONNREFUSED. No outside host is contacted by this guard test.
    probe = """import errno, socket, sys
for idx, port in enumerate(map(int, sys.argv[1:])):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=2):
            pass
        if idx != 0:
            raise RuntimeError("sandbox unexpectedly permitted another port")
    except OSError as error:
        if idx != 1 or error.errno not in (errno.EPERM, errno.EACCES):
            raise
"""
    with socket.socket() as blocked:
        blocked.bind(("127.0.0.1", 0))
        blocked.listen()
        run(wall + [sys.executable, "-c", probe, str(port), str(blocked.getsockname()[1])], cwd, env, 8)


class ModelFixture:
    """Select tool-use blocks deterministically and prove the client executed them."""
    def __init__(self):
        self.step = 0
        self.failure = None

    @staticmethod
    def result(payload, number):
        recent = payload["messages"][-1]
        check(recent["role"] == "user", "expected a tool-result user message")
        results = [c for c in recent["content"] if c.get("type") == "tool_result"
                   and c.get("tool_use_id") == f"toolu_fixture_{number}"]
        check(len(results) == 1, "client did not return precisely one result for the synthetic tool use")
        reply = results[0]
        fragments = reply["content"]
        txt = fragments if isinstance(fragments, str) else "".join(
            x["text"] for x in fragments if x.get("type") == "text")
        return bool(reply.get("is_error", False)), txt

    def respond(self, payload):
        available = {t.get("name"): t.get("input_schema", {}).get("properties", {})
                     for t in payload["tools"]}
        check({"query"} <= available.get(SEARCH, {}).keys(), "Claude did not advertise the search schema")
        check({"id", "expectedRevision", "offset", "limit"} <= available.get(READ, {}).keys(),
              "Claude did not advertise the paginated read schema")
        if self.step == 0:
            tool, args = SEARCH, {"query": MARKER}
        elif self.step == 1:
            err, txt = self.result(payload, 1)
            check(not err, "search failed in the actual CLI")
            matches = json.loads(txt)["cards"]
            check(len(matches) == 1 and matches[0]["id"] == CARD_ID and matches[0]["revision"] == REVISION,
                  "CLI search did not return the seeded record/revision")
            tool, args = READ, {"id": CARD_ID, "expectedRevision": REVISION, "limit": 5}
        elif self.step == 2:
            err, txt = self.result(payload, 2)
            check(not err, "first page failed in the actual CLI")
            page = json.loads(txt)
            check(page["referenceOnly"] is True and page["nextOffset"] == 5, "wrong page boundary")
            self.first = page["text"]
            tool, args = READ, {"id": CARD_ID, "expectedRevision": REVISION, "offset": page["nextOffset"]}
        elif self.step == 3:
            err, txt = self.result(payload, 3)
            check(not err, "second page failed in the actual CLI")
            page = json.loads(txt)
            check(self.first + page["text"] == BODY and page["nextOffset"] is None,
                  "cross-page Unicode body or final offset mismatch")
            tool, args = READ, {"id": CARD_ID, "expectedRevision": OLD_REVISION}
        elif self.step == 4:
            err, txt = self.result(payload, 4)
            check(err and "revision changed" in txt.lower(), "CLI did not return the expected revision error")
            self.step += 1
            return "end_turn", {"type": "text", "text": SENTINEL}
        else:
            raise RuntimeError("unexpected extra messaging request")
        self.step += 1
        return "tool_use", {"type": "tool_use", "id": f"toolu_fixture_{self.step}", "name": tool, "input": args}


def handler_for(fixture):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, _format, *args):
            pass

        def reply(self, status, format_, data):
            self.send_response(status)
            self.send_header("Content-Type", format_)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            route = self.path.split("?", 1)[0]
            if route not in ("/v1/messages", "/v1/messages/count_tokens"):
                self.reply(404, "application/json", b'{"error":"offline model route unavailable"}')
                return
            try:
                # Any inherited credential would fail; the passed key is an
                # intentionally invalid, fixed fixture value for a local mock.
                check(self.headers.get("x-api-key") == "tavro-offline-fixture", "unexpected auth header")
                size = int(self.headers["Content-Length"])
                check(0 < size <= 1_000_000, "invalid local request size")
                payload = json.loads(self.rfile.read(size))
                if route.endswith("/count_tokens"):
                    self.reply(200, "application/json", b'{"input_tokens":1}')
                    return
                if fixture.failure:
                    raise RuntimeError(fixture.failure)
                stop, content = fixture.respond(payload)
                message = {"type": "message", "id": f"msg_fixture_{fixture.step}", "role": "assistant",
                           "model": MODEL, "content": [content], "stop_reason": stop,
                           "stop_sequence": None, "usage": USAGE}
                if not payload.get("stream"):
                    self.reply(200, "application/json", json.dumps(message).encode())
                    return
                if stop == "tool_use":
                    block = {**content, "input": {}}
                    delta = {"type": "input_json_delta", "partial_json": json.dumps(content["input"])}
                else:
                    block = {**content, "text": ""}
                    delta = {"type": "text_delta", "text": content["text"]}
                sequence = [
                    ("message_start", {"message": {**message, "content": [], "stop_reason": None}}),
                    ("content_block_start", {"index": 0, "content_block": block}),
                    ("content_block_delta", {"index": 0, "delta": delta}),
                    ("content_block_stop", {"index": 0}),
                    ("message_delta", {"delta": {"stop_reason": stop, "stop_sequence": None}, "usage": USAGE}),
                    ("message_stop", {}),
                ]
                data = "".join(f"event: {event}\ndata: {json.dumps({'type': event, **params})}\n\n"
                               for event, params in sequence)
                self.reply(200, "text/event-stream", data.encode())
            except Exception as exc:
                fixture.failure = str(exc)
                error = {"type": "error", "error": {"type": "invalid_request_error", "message": str(exc)}}
                self.reply(400, "application/json", json.dumps(error).encode())
    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", required=True, type=Path)
    parser.add_argument("--claude", required=True, type=Path)
    args = parser.parse_args()
    rust, cli = args.runtime.resolve(strict=True), args.claude.resolve(strict=True)
    check(sys.platform == "darwin" and os.access(WALL, os.X_OK),
          "refusing to run without the macOS network containment wrapper")
    # --bare still permits enterprise-managed plugins/hooks. Don't run a
    # fixture that would execute these or get a managed credential helper.
    managed_root = Path("/Library/Application Support/ClaudeCode")
    managed_paths = (managed_root / "managed-settings.json", managed_root / "managed-settings.d")
    check(not any(path.exists() for path in managed_paths),
          "refusing to run with enterprise-managed Claude Code configuration present")
    runtime_sha, cli_sha = digest(rust), digest(cli)
    with tempfile.TemporaryDirectory(prefix="tavro-claude-mcp-", dir="/private/tmp") as tmp:
        root = Path(tmp).resolve()
        home, project, config, scratch = (root / name for name in ("home", "project", "config", "tmp"))
        for folder in (home, project, config, scratch):
            folder.mkdir(mode=0o700)
        env = {"HOME": str(home), "CLAUDE_CONFIG_DIR": str(config), "TMPDIR": str(scratch),
               "PATH": "/usr/bin:/bin", "LANG": "en_US.UTF-8", "NO_COLOR": "1",
               "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1", "DISABLE_AUTOUPDATER": "1"}
        executable = (cli, rust, Path(sys.executable).resolve(strict=True))
        totally_offline = sandbox(root, executable)
        version = run(totally_offline + [str(cli), "--version"], project, env, 8).strip()
        db = root / "synthetic.sqlite"
        seeds = [
            {"jsonrpc": "2.0", "id": i + 1, "method": "knowledge.save",
             "params": {"id": CARD_ID, "expectedRevision": i, "title": MARKER, "body": body}}
            for i, body in enumerate(("superseded fixture body", BODY))
        ]
        seeded = run(totally_offline + [str(rust), "serve", "--database", str(db)],
                     project, env, 10, "".join(json.dumps(item) + "\n" for item in seeds))
        replies = [json.loads(line) for line in seeded.splitlines()]
        check(len(replies) == len(seeds) and all("result" in reply for reply in replies),
              "isolated database seed rejected")
        mcp_json = root / "mcp.json"
        mcp_json.write_text(json.dumps({"mcpServers": {SERVER: {
            "type": "stdio", "command": str(rust), "args": ["mcp", "--database", str(db)],
        }}}), encoding="utf-8")
        fixture = ModelFixture()
        with ThreadingHTTPServer(("127.0.0.1", 0), handler_for(fixture)) as server:
            port = server.server_port
            wall = sandbox(root, executable, port)
            check_network(wall, port, project, env)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            model_env = {**env, "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{port}",
                         "ANTHROPIC_API_KEY": "tavro-offline-fixture", "NO_PROXY": "127.0.0.1,localhost"}
            try:
                raw = run(wall + [str(cli), "--bare", "--restricted", "--setting-sources", "",
                    "--strict-mcp-config", "--mcp-config", str(mcp_json), "--tools", "",
                    "--allowedTools", f"{SEARCH},{READ}", "--permission-mode", "dontAsk",
                    "--permission-prompts", "none", "--no-session-persistence", "--no-chrome",
                    "--model", MODEL, "--system-prompt", "Offline synthetic MCP acceptance fixture.",
                    "--output-format", "json", "--print", "Check the synthetic Tavro knowledge card."],
                    project, model_env, 45)
            except RuntimeError as exc:
                if fixture.failure:
                    raise RuntimeError(f"local model fixture failed: {fixture.failure}") from exc
                raise
            finally:
                server.shutdown()
                thread.join(timeout=4)
        final = json.loads(raw)
        check(not fixture.failure and fixture.step == 5 and final.get("is_error") is False
              and final.get("result") == SENTINEL, "CLI did not complete all synthetic model/tool exchanges")
        check(runtime_sha == digest(rust) and cli_sha == digest(cli), "binary changed during run")
        print(json.dumps({
            "passed": True, "client": version, "transport": "Claude Code CLI to Tavro MCP via stdio",
            "modelEndpoint": "deterministic local fixture; no live model turn",
            "network": "OS sandbox allows only fixture localhost port; another listening port denied",
            "searchMatches": 1, "revision": REVISION, "verifiedPages": 2, "staleRevisionRejected": True,
            "rejectedRevision": OLD_REVISION,
            "actualCliToolCalls": 4, "syntheticModelRequests": 5, "credentialSource": "fixed invalid fixture key",
            "rustSha256": runtime_sha, "claudeBinarySha256": cli_sha,
        }))


if __name__ == "__main__":
    main()
