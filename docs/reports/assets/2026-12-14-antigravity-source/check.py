"""Run with python3 check.py /path/to/Tavro.app/Contents/MacOS/tavro-rust."""

import json
import subprocess
import sys

model = "gemini-4-neon"
api = dict(id="ccs-relay", name="Relay", current=True, authentication="api")
base = dict(agent="antigravity", route=None, providers=[api], sessionOptions=dict(model=model))
account = dict(id="account-1", email="selected@example.com")
route = dict(app="antigravity", providerId=api["id"], model=model)
cases = [
    (base, None, None),
    (dict(base, antigravityActiveAccount=account), "antigravity-account:account-1", account["email"]),
    (dict(base, route=route), "ccs-relay", "Relay"),
]
payload = "".join(
    json.dumps(dict(id=i, op="resolveSessionEffectiveRoute", input=case)) + "\n"
    for i, (case, _, _) in enumerate(cases, 1)
)
proc = subprocess.run(
    [sys.argv[1], "quota-and-catalog"], input=payload, text=True,
    stdout=subprocess.PIPE, check=True, timeout=15,
)
for line, (_, provider, label) in zip(proc.stdout.splitlines(), cases, strict=True):
    row = json.loads(line)
    result = row["result"]
    actual = (result.get("providerId"), result.get("providerLabel"), result["modelId"])
    if not row["ok"] or actual != (provider, label, model):
        raise ValueError(row)
    print("PASS", actual)
