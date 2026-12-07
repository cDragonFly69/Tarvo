"""Repeat the six real CLI protocol journeys after final source corrections."""
import itertools
from pathlib import Path
import subprocess

root = Path.cwd()
runner = root / 'docs/reports/assets/2026-12-03-agent-model-protocol/run-native.mjs'
for agent, protocol in itertools.product(
    ('claude', 'codex'), ('anthropic', 'responses', 'chat-completions')
):
    subprocess.run(['timeout', '60', 'node', str(runner), agent, protocol, 'default'],
                   cwd=root, timeout=65, check=True)
