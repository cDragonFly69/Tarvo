"""One-shot launchd install that survives the old Tavro quitting."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys

evidence = Path(__file__).resolve().parent
root = evidence.parents[3]
os.chdir(root)
receipt = json.loads((evidence / 'package-result.json').read_text())
app = Path('/Applications/Tavro.app')
info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
if info['CFBundleShortVersionString'] != receipt['version']:
    expected = json.loads((evidence / 'installed-before.json').read_text())['version']
    args = [sys.executable, str(root / 'docs/reports/assets/2026-12-01-model-picker-fidelity/install-built-app.py'), receipt['app'], '--evidence', str(evidence), '--backup', str(root / '.dravion/account-rail/previous-Tavro.app'), '--expected-version', expected, '--no-open']
    result = subprocess.run(args, env={**os.environ, 'TAVRO_BACKGROUND_LAUNCH': '1', 'DEVELOPER_DIR': '/Applications/Xcode.app/Contents/Developer'}, capture_output=True, text=True, timeout=180)
    (evidence / 'install.log').write_text(result.stdout + result.stderr)
    if result.returncode:
        raise SystemExit(result.returncode)
info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
digest = hashlib.sha256((app / 'Contents/Resources/app.asar').read_bytes()).hexdigest()
assert info['CFBundleShortVersionString'] == receipt['version']
assert digest == receipt['appAsarSha256']
(evidence / 'installed-final.json').write_text(json.dumps({'passed': True, 'version': receipt['version'], 'sha256': digest}, indent=2) + '\n')
subprocess.run(['/usr/bin/open', '-g', '--env', 'TAVRO_BACKGROUND_LAUNCH=1', str(app)], check=True, timeout=30)
