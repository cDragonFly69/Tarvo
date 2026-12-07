"""Run the existing atomic installer outside Tavro's process tree, then reopen quietly."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys

root = Path(__file__).resolve().parents[4]
evidence = Path(__file__).resolve().parent
os.chdir(root)
receipt = json.loads((evidence / 'package-result.json').read_text())
installed = Path('/Applications/Tavro.app')
current = plistlib.loads((installed / 'Contents/Info.plist').read_bytes())
if current['CFBundleShortVersionString'] == receipt['version']:
    assert hashlib.sha256((installed / 'Contents/Resources/app.asar').read_bytes()).hexdigest() == receipt['appAsarSha256']
    print('Verified target version already installed; no replacement or restart needed.')
    raise SystemExit(0)
env = {**os.environ, 'TAVRO_BACKGROUND_LAUNCH': '1'}
command = [
    sys.executable,
    str(root / 'docs/reports/assets/2026-12-01-model-picker-fidelity/install-built-app.py'),
    receipt['app'], '--evidence', str(evidence),
    '--backup', str(root / '.dravion/optical-chat/previous-installed-Tavro.app'),
    '--expected-version', '1.4.214-local.1796554605602.da337b1a0415', '--no-open',
]
result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=180)
(evidence / 'resumed-install.txt').write_text(result.stdout + result.stderr)
record = {'installerExitCode': result.returncode, 'passed': False}
if result.returncode == 0:
    app = Path('/Applications/Tavro.app')
    info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
    digest = hashlib.sha256((app / 'Contents/Resources/app.asar').read_bytes()).hexdigest()
    assert info['CFBundleShortVersionString'] == receipt['version']
    assert digest == receipt['appAsarSha256']
    record.update(version=receipt['version'], appAsarSha256=digest, passed=True)
    reopened = subprocess.run(['/usr/bin/open', '-g', '--env', 'TAVRO_BACKGROUND_LAUNCH=1', str(app)], capture_output=True, text=True, timeout=30)
    record.update(reopenExitCode=reopened.returncode, reopenError=reopened.stderr)
(evidence / 'installed-final.json').write_text(json.dumps(record, indent=2) + '\n')
raise SystemExit(result.returncode)
