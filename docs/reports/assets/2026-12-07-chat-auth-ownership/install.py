"""Reuse atomic installation from a one-shot job outside Tavro's process tree."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import runpy
import subprocess

evidence = Path(__file__).resolve().parent
root = evidence.parents[3]
os.chdir(root)
os.environ['DEVELOPER_DIR'] = '/Applications/Xcode.app/Contents/Developer'
os.environ['TAVRO_BACKGROUND_LAUNCH'] = '1'
receipt = json.loads((evidence / 'package-result.json').read_text())
app = Path('/Applications/Tavro.app')
version = lambda: plistlib.loads((app / 'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
if version() != receipt['version']:
    install = runpy.run_path(str(root / 'docs/reports/assets/2026-12-01-model-picker-fidelity/install-built-app.py'))['install']
    install.__globals__['evidence'] = evidence
    install(Path(receipt['app']), reopen=False, backup=root / '.dravion/chat-auth-ownership/previous-Tavro.app', expected_version=json.loads((evidence / 'installed-before.json').read_text())['version'])
digest = hashlib.sha256((app / 'Contents/Resources/app.asar').read_bytes()).hexdigest()
assert version() == receipt['version'] and digest == receipt['appAsarSha256']
(evidence / 'installed-final.json').write_text(json.dumps({'passed': True, 'version': version(), 'sha256': digest}, indent=2) + '\n')
subprocess.run(['/usr/bin/open', '-g', '--env', 'TAVRO_BACKGROUND_LAUNCH=1', str(app)], check=True, timeout=30)
