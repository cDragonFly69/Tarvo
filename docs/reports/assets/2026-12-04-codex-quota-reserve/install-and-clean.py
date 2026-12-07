"""Install the verified candidate, start it in the background, and remove its replaced bundle."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument('--evidence', type=Path, default=Path(__file__).resolve().parent)
parser.add_argument('--candidate', type=Path)
parser.add_argument('--backup', type=Path)
args = parser.parse_args()
evidence = args.evidence.resolve()
root = evidence.parents[3]
candidate = (args.candidate or root / '.dravion/codex-quota-reserve/package/mac-arm64/Tavro.app').resolve()
backup = (args.backup or root / '.dravion/codex-quota-reserve/previous-Tavro.app').resolve()
installed = Path('/Applications/Tavro.app')
before = json.loads((evidence / 'installed-before.json').read_text())
smoke = json.loads((evidence / 'packaged-startup.json').read_text())
assert smoke['passed'] and smoke['processExited'] and smoke['profileRemoved']
environment = {**os.environ, 'DEVELOPER_DIR': '/Applications/Xcode.app/Contents/Developer',
               'TAVRO_BACKGROUND_LAUNCH': '1'}
listing = subprocess.run(['node', str(root / 'out/cli/index.js'), 'agent', 'list', '--json'],
                         cwd=root, env=environment, capture_output=True, text=True,
                         check=True, timeout=30)
reply = json.loads(listing.stdout)
assert reply['ok'], 'Unable to verify current agent state; installation stopped.'
sessions = reply['result']
states = {}
for session in sessions['agents']:
    state = session.get('state', 'unknown')
    states[state] = states.get(state, 0) + 1
preflight = {'checkedAtUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
             'stateCounts': states, 'truncated': sessions['truncated'],
             'omittedHostCount': len(sessions['hostScope']['omittedHostIds'])}
preflight['safeToRestart'] = (not preflight['truncated'] and preflight['omittedHostCount'] == 0
                              and all(state == 'done' for state in states))
(evidence / 'installation-agent-preflight.json').write_text(json.dumps(preflight, indent=2) + '\n')
assert preflight['safeToRestart'], 'An agent may still be active; installation stopped.'
subprocess.run([
    sys.executable, str(evidence.parent / '2026-12-01-model-picker-fidelity/install-built-app.py'),
    str(candidate), '--evidence', str(evidence), '--backup', str(backup),
    '--expected-version', before['version'], '--no-open',
], cwd=root, env=environment, check=True, timeout=240)
record = json.loads((evidence / 'installation.json').read_text())
assert record['replaced'] and record['appAsarSha256'] == smoke['appAsarSha256']


def run(args, timeout=60):
    return subprocess.check_output(args, env=environment, text=True, timeout=timeout)


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


try:
    with tempfile.TemporaryDirectory(prefix='tavro-installed-background-') as directory:
        helper = Path(directory) / 'application'
        run(['/usr/bin/swiftc', '-module-cache-path', str(Path(directory) / 'module-cache'),
             str(evidence.parent / '2026-11-30-tavro-install-cleanup/application.swift'),
             '-o', str(helper)], timeout=120)
        run(['/usr/bin/open', '-g', '--env', 'TAVRO_BACKGROUND_LAUNCH=1', str(installed)])
        deadline = time.monotonic() + 45
        stable_pid = None
        stable_since = None
        while time.monotonic() < deadline:
            running = json.loads(run([str(helper), 'state']))
            if len(running) == 1 and running[0]['pid'] not in record['previousPids']:
                if stable_pid != running[0]['pid']:
                    stable_pid = running[0]['pid']
                    stable_since = time.monotonic()
                if time.monotonic() - stable_since >= 10:
                    record.update(opened=True, openedInBackground=True, reopenRequired=False,
                                  running=running, stableSeconds=round(time.monotonic() - stable_since, 2))
                    break
            else:
                stable_pid = None
                stable_since = None
            time.sleep(0.5)
        assert record['opened'], 'The installed application did not remain running.'
    assert Path(record['previousBundleRetainedAt']) == backup
    assert backup.is_dir() and not backup.is_symlink() and backup.resolve() == backup
    old = plistlib.loads((backup / 'Contents/Info.plist').read_bytes())
    assert old['CFBundleIdentifier'] == 'com.stablyai.tavro'
    assert old['CFBundleShortVersionString'] == before['version']
    assert digest(backup / 'Contents/Resources/app.asar') == record['oldAppAsarSha256'] == before['appAsarSha256']
    assert digest(installed / 'Contents/Resources/app.asar') == record['appAsarSha256']
    shutil.rmtree(backup)
    record['oldApplicationDeleted'] = not backup.exists()
    record['deletedOldApplicationPath'] = str(backup)
except Exception as error:
    record['failure'] = str(error)
    raise
finally:
    (evidence / 'installation.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(record, ensure_ascii=False))
