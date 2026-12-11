"""Run the compiled Rust login command without changing the user's gh account."""

import os
from pathlib import Path
import re
import selectors
import subprocess
import sys
import tempfile


def read_code(process, timeout=5):
    with selectors.DefaultSelector() as selector:
        selector.register(process.stdout, selectors.EVENT_READ)
        assert selector.select(timeout), "Timed out waiting for a device code"
    return process.stdout.readline()


def command(runtime, gh):
    return [runtime, "github-cli-login", "--gh-executable", gh]


runtime = str(Path(sys.argv[1]).resolve())
with tempfile.TemporaryDirectory(prefix="tavro-gh-sign-in-") as tmp:
    fixtures = Path(tmp)
    fake_gh = fixtures / "gh"
    fake_gh.write_text(
        "#!" + sys.executable + "\n"
        "import os, pathlib, sys, time\n"
        "assert sys.argv[1:] == ['auth', 'login', '--hostname', 'github.com', '--web', '--skip-ssh-key', '--clipboard=false']\n"
        "assert os.environ['GH_PROMPT_DISABLED'] == '1'\n"
        "pathlib.Path(os.environ['FIXTURE_PID']).write_text(str(os.getpid()))\n"
        "print('sensitive diagnostic only', file=sys.stderr, flush=True)\n"
        "print('! First copy your one-time code: ABCD-0123', file=sys.stderr, flush=True)\n"
        "print('! First copy your one-time code: WXYZ-9876', file=sys.stderr, flush=True)\n"
        "if os.environ['FIXTURE_MODE'] == 'fail': sys.exit(7)\n"
        "while not pathlib.Path(os.environ['FIXTURE_ALLOW']).exists(): time.sleep(0.01)\n"
    )
    fake_gh.chmod(0o700)
    gate, pidfile = fixtures / "allow", fixtures / "pid"
    for mode in ("approve", "fail", "cancel"):
        gate.unlink(missing_ok=True)
        pidfile.unlink(missing_ok=True)
        env = dict(os.environ, FIXTURE_MODE=mode, FIXTURE_ALLOW=str(gate), FIXTURE_PID=str(pidfile))
        with subprocess.Popen(
            command(runtime, fake_gh), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, env=env
        ) as process:
            try:
                assert read_code(process) == b"ABCD-0123\n"
                if mode == "approve":
                    assert process.poll() is None, "authorization must still be pending"
                    gate.touch()
                elif mode == "cancel":
                    process.stdin.close()
                assert (process.wait(timeout=5) == 0) == (mode == "approve")
                assert process.stdout.read() == b""
                assert b"sensitive diagnostic" not in process.stderr.read()
                if mode == "cancel":
                    try:
                        os.kill(int(pidfile.read_text()), 0)
                    except ProcessLookupError:
                        pass
                    else:
                        raise AssertionError("Cancelled gh is still alive")
            finally:
                if process.poll() is None:
                    process.stdin.close()
                    process.wait(timeout=5)
        print(f"PASS fixture: {mode}", flush=True)

    if len(sys.argv) > 2:
        gh = Path(sys.argv[2]).resolve()
        env = {name: value for name, value in os.environ.items() if name not in (
            "GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN",
            "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy",
        )}
        env["GH_CONFIG_DIR"] = str(fixtures / "gh-config")
        with subprocess.Popen(
            command(runtime, gh), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, env=env
        ) as process:
            try:
                assert re.fullmatch(rb"[A-Z0-9]{4}-[A-Z0-9]{4}\n", read_code(process, 15))
                assert process.poll() is None
            finally:
                process.stdin.close()
                assert process.wait(timeout=5) != 0
        assert not (Path(env["GH_CONFIG_DIR"]) / "hosts.yml").exists()
        print("PASS official gh: device code before approval; cancelled without saving an account")
