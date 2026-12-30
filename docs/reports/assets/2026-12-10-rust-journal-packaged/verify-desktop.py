"""Exercise agentSession.item on an isolated, signed macOS desktop bundle."""

import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import uuid


def json_compact(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True, ensure_ascii=True)


def call(metadata_file, method, params, timeout=30):
    metadata = json.loads(metadata_file.read_text())
    transports = metadata.get("transports") or [metadata["transport"]]
    endpoint = next(entry["endpoint"] for entry in transports if entry["kind"] == "unix")
    request_id = str(uuid.uuid4())
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(timeout)
        conn.connect(endpoint)
        conn.sendall((json_compact(dict(id=request_id, authToken=metadata["authToken"],
                                        method=method, params=params)) + "\n").encode())
        with conn.makefile() as frames:
            for line in frames:
                frame = json.loads(line)
                if frame.get("id") == request_id:
                    if frame.get("ok") is False or "result" not in frame:
                        raise RuntimeError(f"{method}: {frame.get('error')}")
                    return frame["result"]
    raise RuntimeError(f"{method}: no response")


def wait_for_ready(path, process):
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"app exited: {process.returncode}")
        if path.exists():
            try:
                call(path, "status.get", {}, timeout=3)
                return
            except (OSError, ValueError, RuntimeError):
                pass
        time.sleep(.2)
    raise RuntimeError("runtime did not become ready")


def seed_conversation(database, session, workspace_id, workspace, home, fixture):
    stamp = int(time.time() * 1000)
    record = dict(
        schemaVersion=2, sessionId=session, provider="codex", providerHandleChain=[],
        location=dict(executionHostId="local", wslDistro=None, workspaceId=workspace_id,
                      workspaceKind="folder"),
        accountHome=dict(variable="CODEX_HOME", path=str(home / ".codex")),
        launchDirectory=str(workspace), createdAt=stamp, updatedAt=stamp,
        lease=dict(sessionId=session, runtimeKind="native", runtimeFence=1, handoffStage=None,
                   provenHandleLinkId=None, ownerProcess=None, reservedSpawnToken=None,
                   leaseDeadlineAt=0, lastRenewedAt=0, handoffOperationId=None,
                   claimKeyId="fixture", claimStatus="released", unreconciled=False,
                   deathEvidence=None),
    )
    with sqlite3.connect(database, timeout=5) as conn:
        conn.execute("INSERT INTO agent_session_records(session_id,record_json) VALUES (?,?)",
                     (session, json_compact(record)))
        epoch = "fixture-" + uuid.uuid4().hex
        values = dict(fixture["fields"], session_id=session, epoch=epoch,
                      output_blob=bytes.fromhex(fixture["blobHex"]))
        conn.execute(
            "INSERT INTO journal_chat_state"
            "(session_id,workspace_id,epoch,last_sequence,highest_fence) VALUES (?,?,?,?,?)",
            (session, workspace_id, epoch, values["sequence"], 1),
        )
        columns = [column[1] for column in conn.execute("PRAGMA table_info(journal_items)")
                   if column[1] in values]
        assert set(columns) == values.keys()
        conn.execute(f"INSERT INTO journal_items ({','.join(columns)}) VALUES "
                     f"({','.join('?' for _ in columns)})",
                     [values[column] for column in columns])


def stop(child):
    if child.poll() is None:
        child.terminate()
        try:
            child.wait(timeout=12)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait(timeout=5)


def run(app, fixture, golden, log_root, strict):
    mode = "strict" if strict else "default"
    with tempfile.TemporaryDirectory(prefix="jr42c-", dir="/private/tmp") as temp:
        root = Path(temp)
        profile, home, workspace = (root / name for name in ("data", "home", "workspace"))
        for directory in (profile, home, workspace):
            directory.mkdir(mode=0o700)
        spawn_log = root / "spawns.jsonl"
        env = dict(os.environ, HOME=str(home), TAVRO_BACKGROUND_LAUNCH="1",
                   TAVRO_E2E_USER_DATA_DIR=str(profile), TAVRO_E2E_HOME_DIR=str(home),
                   TAVRO_E2E_SPAWN_LOG=str(spawn_log))
        env.pop("TAVRO_RUST_JOURNAL_POINT_ITEMS", None)
        env["TAVRO_RUST_RUNTIME_PATH"] = str(root / "must-not-use-override")
        metadata = profile / "tavro-runtime.json"
        argv = [app / "Contents/MacOS/Tavro", "--password-store=basic", "--use-mock-keychain"]
        with (log_root / f"{mode}.log").open("w") as log:
            child = subprocess.Popen(argv, env=env, stdout=log, stderr=subprocess.STDOUT)
            try:
                wait_for_ready(metadata, child)
                repo = call(metadata, "repo.add", dict(path=str(workspace), kind="folder"))["repo"]
                worktrees = call(metadata, "worktree.list", dict(repo="id:" + repo["id"]))
                workspace_id = worktrees["worktrees"][0]["id"]
                session = "journal42c_" + uuid.uuid4().hex
                params = dict(sessionId=session, itemId=golden["itemId"])
                database = profile / "agent-session-domain.db"
                deadline = time.monotonic() + 20
                while not database.exists() and child.poll() is None and time.monotonic() < deadline:
                    time.sleep(.2)
                stop(child)
                assert database.is_file(), "app did not initialize the isolated journal database"
                seed_conversation(database, session, workspace_id, workspace, home, fixture)
                metadata.unlink(missing_ok=True)
                if strict:
                    env["TAVRO_RUST_JOURNAL_POINT_ITEMS"] = "strict"
                child = subprocess.Popen(argv, env=env, stdout=log, stderr=subprocess.STDOUT)
                wait_for_ready(metadata, child)
                assert call(metadata, "agentSession.item", dict(params, itemId="absent"))["item"] is None
                item = call(metadata, "agentSession.item", params)["item"]
                assert item == golden, "the packaged RPC replied with a changed synthetic item"
                lines = spawn_log.read_text().splitlines() if spawn_log.exists() else []
                calls = [record for line in lines if (record := json.loads(line)).get("args") ==
                         ["journal-tool-output"]]
                assert len(calls) == int(strict), f"incorrect Rust call count: {len(calls)}"
                if strict:
                    assert Path(calls[0]["file"]).resolve() == (app / "Contents/MacOS/tavro-rust").resolve()
                return dict(mode=mode, exactItem=True, journalRustSpawns=len(calls))
            except TimeoutError:
                hang_path = profile / "main-thread-hang.json"
                if hang_path.is_file():
                    observations = json.loads(hang_path.read_text())["observations"]
                    capture = [{key: row.get(key) for key in ("kind", "durationMs", "selfRecovered")}
                               for row in observations]
                    (log_root / f"{mode}-stall.json").write_text(json.dumps(capture, indent=2))
                raise
            finally:
                stop(child)


if __name__ == "__main__":
    app, fixture_file, golden_file, log_dir = map(Path, sys.argv[1:5])
    app = app.resolve()
    fixture = json.loads(fixture_file.read_text())
    golden = json.loads(golden_file.read_text().splitlines()[0])["item"]
    log_dir.mkdir(parents=True, exist_ok=True)
    modes = sys.argv[5:] or ["default", "strict"]
    for mode in modes:
        if mode not in {"default", "strict"}:
            raise ValueError(f"unknown smoke-test mode: {mode}")
        print(json.dumps(run(app, fixture, golden, log_dir, mode == "strict")), flush=True)
