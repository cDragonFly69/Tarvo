#!/usr/bin/env python3
"""macOS Tavro knowledge MCP acceptance through native agy ACP (no real model/account).

Run: python3 verify-agy-knowledge-mcp.py --agy ~/.local/bin/agy --runtime /path/to/tavro-rust
"""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import select
import signal
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import urlsplit

SANDBOX = "/usr/bin/sandbox-exec"
SERVER, WRAPPER, KEY = "tavro_knowledge", "call_mcp_tool", "tavro-offline-fixture"
MARKER, CARD, BODY = "tavro-agy-smoke-fixture", "agy_probe", "合成知识🦐：固定正文。"
DONE = "TAVRO_AGY_MCP_VERIFIED"
CALLS = [
    {"ServerName": SERVER, "ToolName": name, "Arguments": fields}
    for name, fields in (
        ("tavro_knowledge_search", {"query": MARKER}),
        ("tavro_knowledge_read", {"id": CARD, "expectedRevision": 2, "limit": 5}),
        ("tavro_knowledge_read", {"id": CARD, "expectedRevision": 2, "offset": 5}),
        ("tavro_knowledge_read", {"id": CARD, "expectedRevision": 1}),
    )
]


def verify(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def wall(root, executables, local_ipc=False):
    rules = [
        "(version 1)", "(allow default)", "(deny network*)",
        '(deny file-read* (subpath "/Users") (subpath "/System/Volumes/Data/Users"))',
        '(deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.SecurityServer"))',
        "(deny file-write*)",
        f'(allow file-write* (subpath {json.dumps(str(root))}) (literal "/dev/null"))',
    ]
    rules += [f"(allow file-read* (literal {json.dumps(str(path))}))" for path in executables]
    if local_ipc:
        # agy starts a language server on an unannounced loopback port. Exact
        # fixture-port-only rules are insufficient; off-host destinations remain denied.
        rules += [f'(allow {op} ({addr} ip "localhost:*"))' for op, addr in (
            ("network-bind", "local"), ("network-inbound", "local"), ("network-outbound", "remote")
        )]
    return [SANDBOX, "-p", "\n".join(rules)]


def run(command, cwd, env, request=None):
    result = subprocess.run(command, cwd=cwd, env=env, input=request, text=True,
                            capture_output=True, timeout=10)
    verify(result.returncode == 0, f"fixture subprocess exited {result.returncode}: {result.stderr[-1000:]}")
    return result.stdout.strip()


def check_local_containment(sandbox, port, project, env):
    # On macOS, IP_BOUND_IF (25) guarantees the verification socket cannot
    # emit packets on a physical/VPN interface even if the sandbox is broken.
    # TEST-NET is intentionally outside the same host and never contacted.
    code = """import errno, socket, sys
port = int(sys.argv[1])
with socket.create_connection(("127.0.0.1", port), timeout=2):
    pass
with socket.socket() as client:
    client.settimeout(2)
    client.setsockopt(socket.IPPROTO_IP, getattr(socket, "IP_BOUND_IF", 25), socket.if_nametoindex("lo0"))
    status = client.connect_ex(("192.0.2.1", port))
    if status not in (errno.EPERM, errno.EACCES):
        raise RuntimeError(f"sandbox failed to deny off-host connect: errno {status}")
"""
    run(sandbox + [sys.executable, "-c", code, str(port)], project, env)


class Fixture:
    def __init__(self):
        self.step = 0
        self.ids = []
        self.failure = None
        self.first = None

    @staticmethod
    def response(payload):
        parts = payload["contents"][-1]["parts"]
        responses = [p["functionResponse"] for p in parts if "functionResponse" in p]
        verify(len(responses) == 1 and responses[0]["name"] == WRAPPER, "expected one native function response")
        return responses[0]["id"], responses[0]["response"]

    def model(self, payload):
        declarations = [item for tool in payload.get("tools", [])
                        for item in tool.get("functionDeclarations", [])]
        call = next((item for item in declarations if item["name"] == WRAPPER), None)
        if call is None:  # agy may also use a local, tools-free request to title the session.
            return {"text": "Synthetic ACP fixture"}
        required = set(call["parametersJsonSchema"]["required"])
        verify(required == set(CALLS[0]), "unexpected MCP wrapper schema")
        verify(self.step <= len(CALLS), "too many tool-enabled model requests")
        if self.step:
            call_id, reply = self.response(payload)
            verify(call_id and call_id not in self.ids, "duplicate native tool response")
            self.ids.append(call_id)
            if self.step < len(CALLS):
                verify("error" not in reply, "a positive fixture tool call failed")
                result = json.loads(reply["output"])
                if self.step == 1:
                    cards = result["cards"]
                    verify(len(cards) == 1 and cards[0]["id"] == CARD and cards[0]["revision"] == 2,
                           "unexpected fixture match/revision")
                elif self.step == 2:
                    self.first = result["text"]
                    verify(self.first == BODY[:5] and result["referenceOnly"] is True
                           and result["nextOffset"] == 5, "incorrect Unicode page boundary")
                else:
                    verify(self.first + result["text"] == BODY and result["nextOffset"] is None,
                           "incorrect final page or joined body")
            else:
                verify("revision changed" in json.dumps(reply).lower(), "old revision was not rejected")
                self.step += 1
                return {"text": DONE}
        self.step += 1
        return {"functionCall": {"name": WRAPPER, "args": CALLS[self.step - 1]}}


def handler(fixture):
    class LocalGemini(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, status, mime, body):
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            try:
                verify(self.headers.get("x-goog-api-key") == KEY, "non-fixture provider credential")
                path = urlsplit(self.path).path
                verify(re.fullmatch(r"/v1(?:beta)?/models/[a-zA-Z0-9_.-]+:(?:streamGenerateContent|countTokens)", path),
                       "unsupported local Gemini fixture route")
                size = int(self.headers["Content-Length"])
                verify(0 < size <= 2_000_000, "unexpected fixture request size")
                payload = json.loads(self.rfile.read(size))
                if path.endswith(":countTokens"):
                    self.reply(200, "application/json", b'{"totalTokens":1}')
                    return
                verify(fixture.failure is None, "previous fixture request failed")
                part = fixture.model(payload)
                chunk = {"candidates": [{"content": {"role": "model", "parts": [part]},
                                         "index": 0, "finishReason": "STOP"}],
                         "usageMetadata": {"promptTokenCount": 1, "candidatesTokenCount": 1,
                                           "totalTokenCount": 2}}
                self.reply(200, "text/event-stream", f"data: {json.dumps(chunk)}\n\n".encode())
            except Exception as exc:
                fixture.failure = str(exc)
                self.reply(400, "application/json", b'{"error":{"message":"synthetic fixture rejected request"}}')
    return LocalGemini


class Acp:
    def __init__(self, process):
        self.process, self.rid, self.buffer = process, 0, b""
        self.session = None
        self.approved, self.results, self.text = [], {}, []

    def send(self, fields):
        self.process.stdin.write((json.dumps({"jsonrpc": "2.0", **fields}) + "\n").encode())
        self.process.stdin.flush()

    def from_agent(self, message):
        method, params = message["method"], message.get("params", {})
        if method == "session/request_permission":
            tool = params.get("toolCall", {})
            step = len(self.approved)
            outcome = {"outcome": "cancelled"}
            if (self.session and params.get("sessionId") == self.session and step < len(CALLS)
                    and tool.get("name") == WRAPPER and tool.get("rawInput") == CALLS[step]
                    and tool.get("toolCallId") not in self.approved):
                once = [x["optionId"] for x in params["options"] if x.get("kind") == "allow_once"]
                if len(once) == 1:
                    self.approved.append(tool["toolCallId"])
                    outcome = {"outcome": "selected", "optionId": once[0]}
            self.send({"id": message["id"], "result": {"outcome": outcome}})
        elif "id" in message:
            # The model fixture is not allowed to request files, terminal, or other client services.
            self.send({"id": message["id"], "error": {"code": -32601, "message": "not available in fixture"}})
        elif method == "session/update" and params.get("sessionId") == self.session:
            update = params["update"]
            if update["sessionUpdate"] == "tool_call_update" and update.get("toolCallId") in self.approved:
                self.results[update["toolCallId"]] = update
            if update["sessionUpdate"] == "agent_message_chunk":
                self.text.append(update["content"].get("text", ""))

    def rpc(self, method, params):
        self.rid += 1
        self.send({"id": self.rid, "method": method, "params": params})
        deadline = time.monotonic() + 30
        while True:
            if b"\n" not in self.buffer:
                left = deadline - time.monotonic()
                verify(left > 0 and select.select([self.process.stdout], [], [], left)[0], f"{method}: timeout")
                data = os.read(self.process.stdout.fileno(), 65536)
                verify(data, f"{method}: premature ACP EOF")
                self.buffer += data
                verify(len(self.buffer) < 4_000_000, "oversized ACP frame")
                continue
            line, self.buffer = self.buffer.split(b"\n", 1)
            message = json.loads(line)
            if "method" in message:
                self.from_agent(message)
            elif message.get("id") == self.rid:
                verify("error" not in message, f"{method}: {message.get('error')}")
                return message["result"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agy", required=True, type=Path)
    parser.add_argument("--runtime", required=True, type=Path)
    args = parser.parse_args()
    cli, rust = (path.resolve(strict=True) for path in (args.agy, args.runtime))
    verify(sys.platform == "darwin" and os.access(SANDBOX, os.X_OK), "macOS sandbox-exec is required")
    binaries = (cli, rust, Path(sys.executable).resolve(strict=True))
    portable_hashes = cli_sha, rust_sha = sha256(cli), sha256(rust)
    with tempfile.TemporaryDirectory(prefix="tavro-agy-mcp-", dir="/private/tmp") as folder:
        root = Path(folder).resolve()
        home, gemini, project, tmp = (root / name for name in ("home", "gemini", "project", "tmp"))
        for directory in (home, gemini, project, tmp):
            directory.mkdir(mode=0o700)
        app_data = "antigravity-acp"
        (gemini / app_data).mkdir(mode=0o700)
        (gemini / app_data / "settings.json").write_text(
            json.dumps({"auth": {"type": "gemini-api-key"}}), encoding="utf-8")
        env = {"HOME": str(home), "GEMINI_HOME": str(gemini), "TMPDIR": str(tmp), "PATH": "/usr/bin:/bin",
               "LANG": "en_US.UTF-8", "AGY_CLI_DISABLE_AUTO_UPDATE": "true"}
        deny_all_network = wall(root, binaries)
        version = run(deny_all_network + [str(cli), "--version"], project, env)
        db = root / "synthetic.sqlite"
        seeds = [{"jsonrpc": "2.0", "id": i + 1, "method": "knowledge.save",
                  "params": {"id": CARD, "expectedRevision": i, "title": MARKER, "body": body}}
                 for i, body in enumerate(("superseded synthetic body", BODY))]
        raw = run(deny_all_network + [str(rust), "serve", "--database", str(db)], project, env,
                  "".join(json.dumps(seed) + "\n" for seed in seeds))
        replies = [json.loads(line) for line in raw.splitlines()]
        verify(len(replies) == len(seeds) and all("result" in row for row in replies), "seed failed")
        sandbox = wall(root, binaries, local_ipc=True)
        fixture = Fixture()
        with ThreadingHTTPServer(("127.0.0.1", 0), handler(fixture)) as server:
            check_local_containment(sandbox, server.server_port, project, env)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            provider = {**env, "GEMINI_API_KEY": KEY, "NO_PROXY": "127.0.0.1,localhost",
                        "GOOGLE_GEMINI_BASE_URL": f"http://127.0.0.1:{server.server_port}"}
            with (root / "agy-stderr").open("w+b") as log:
                cmd = sandbox + [str(cli), "acp", "--gemini-dir", str(gemini), "--app-data-dir", app_data,
                                 "--disable-telemetry", "--include-default-customizations=false"]
                proc = subprocess.Popen(cmd, cwd=project, env=provider, stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=log, start_new_session=True)
                acp = Acp(proc)
                try:
                    init = acp.rpc("initialize", {"protocolVersion": 1, "clientInfo": {"name": "zed", "version": "0.0.0"},
                        "clientCapabilities": {"fs": {"readTextFile": False, "writeTextFile": False}, "terminal": False}})
                    verify(init["protocolVersion"] == 1 and init["agentInfo"]["version"] == version,
                           "incorrect native ACP identity or protocol")
                    verify("gemini-api-key" in {item["id"] for item in init["authMethods"]}, "Gemini API method absent")
                    acp.rpc("authenticate", {"methodId": "gemini-api-key"})
                    session = acp.rpc("session/new", {"cwd": str(project), "mcpServers": [{
                        "name": SERVER, "command": str(rust), "args": ["mcp", "--database", str(db)], "env": [],
                    }]})
                    acp.session = session["sessionId"]
                    result = acp.rpc("session/prompt", {"sessionId": acp.session,
                        "prompt": [{"type": "text", "text": "Check the synthetic Tavro knowledge card."}]})
                    verify(result["stopReason"] == "end_turn" and "".join(acp.text).strip() == DONE
                           and fixture.step == len(CALLS) + 1 and fixture.failure is None,
                           f"incomplete synthetic MCP turn: {fixture.failure!r}")
                    verify(acp.approved == fixture.ids and len(acp.results) == len(CALLS),
                           "ACP approval/result IDs did not match local Gemini tool responses")
                    for call_id in acp.approved[:-1]:
                        verify(acp.results[call_id]["status"] == "completed", "positive ACP tool call not completed")
                    verify("revision changed" in acp.results[acp.approved[-1]]["rawOutput"].lower(),
                           "ACP did not report the stale-revision error")
                    acp.rpc("session/close", {"sessionId": acp.session})
                except RuntimeError as exc:
                    if fixture.failure and fixture.failure not in str(exc):
                        raise RuntimeError(f"local Gemini fixture: {fixture.failure}") from exc
                    raise
                finally:
                    proc.stdin.close()
                    try:
                        proc.wait(timeout=4)
                    except subprocess.TimeoutExpired:
                        os.killpg(proc.pid, signal.SIGKILL)
                        proc.wait()
                    proc.stdout.close()
                    server.shutdown()
                    thread.join(timeout=3)
        verify(portable_hashes == (sha256(cli), sha256(rust)), "executable changed during run")
        print(json.dumps({"passed": True, "client": f"agy {version}", "transport": "agy ACP → Tavro MCP stdio",
            "provider": "deterministic local Gemini SSE fixture; no live model or account",
            "network": "macOS sandbox denies off-host outbound connections; fixtures bind 127.0.0.1",
            "offHostConnectDenied": True, "fixtureRevision": 2, "rejectedRevision": 1,
            "searchMatches": 1, "verifiedPages": 2, "actualAcpMcpToolCalls": len(CALLS),
            "permissions": "allow_once only for four exact synthetic calls", "agyBinarySha256": cli_sha,
            "rustBinarySha256": rust_sha}))


if __name__ == "__main__":
    main()
