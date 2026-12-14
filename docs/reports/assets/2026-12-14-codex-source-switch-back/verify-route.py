"""Run with python3 verify-route.py /path/to/Tavro.app/Contents/MacOS/tavro-rust."""

import json
import subprocess
import sys

api_id = "ccs-" + ("a" * 64)
providers = [
    dict(id="account:system", name="system@example.test", current=True, authentication="official", subscription=True),
    dict(id="account:second", name="second@example.test", current=False, authentication="official", subscription=True),
    dict(id=api_id, name="Relay", current=True, authentication="api"),
]
base = dict(agent="codex", providers=providers, nativeAccount=dict(kind="account", accountId="old"))
cases = [
    (dict(base, route=dict(app="codex", providerId="account:second", model="gpt-6.3-astra", effort="max")), "second", "second@example.test"),
    (dict(base, route=dict(app="codex", providerId="account:system", model="gpt-6.3-astra")), "system", "system@example.test"),
    (dict(base, route=dict(app="codex", providerId=api_id, model="gpt-6.3-astra")), None, "Relay"),
]
payload = "".join(
    json.dumps(dict(id=i, op="resolveSessionEffectiveRoute", input=case)) + "\n"
    for i, (case, _, _) in enumerate(cases, 1)
)
proc = subprocess.run(
    [sys.argv[1], "quota-and-catalog"],
    input=payload,
    text=True,
    stdout=subprocess.PIPE,
    check=True,
    timeout=15,
)
for line, (_, expected_account, expected_label) in zip(proc.stdout.splitlines(), cases, strict=True):
    row = json.loads(line)
    result = row["result"]
    actual = (result.get("accountId"), result.get("providerLabel"))
    if not row["ok"] or actual != (expected_account, expected_label):
        raise ValueError(row)
    print("PASS", actual)
