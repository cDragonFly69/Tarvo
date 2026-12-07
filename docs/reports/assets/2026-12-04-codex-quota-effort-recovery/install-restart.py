"""Install the verified bundle and normally restart the observed Tavro instance."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

evidence = Path(__file__).resolve().parent
root = evidence.parents[3]
receipt = json.loads((evidence / 'package-result.json').read_text())
assert receipt['passed']
candidate = Path(receipt['app'])
installed = Path('/Applications/Tavro.app')
staging = Path('/Applications/.Tavro-quota-recovery.app')
backup = root / '.dravion/codex-quota-effort-recovery/previous-Tavro.app'
helper = root / '.dravion/codex-quota-effort-recovery/application'
old = root / '.dravion/quota-continuation-performance/package/mac-arm64/Tavro.app'
record = {'replaced': False, 'opened': False, 'version': receipt['version']}

def run(args):
    return subprocess.check_output([str(arg) for arg in args], text=True, timeout=60)

def digest(app):
    return hashlib.sha256((app / 'Contents/Resources/app.asar').read_bytes()).hexdigest()

def state(app):
    return json.loads(run([helper, app, 'state']))

try:
    assert not staging.exists() and not backup.exists()
    assert digest(candidate) == receipt['appAsarSha256']
    record['oldAppAsarSha256'] = digest(installed)
    run(['/usr/bin/ditto', candidate, staging])
    run(['/usr/bin/codesign', '--verify', '--deep', '--strict', staging])
    assert digest(staging) == receipt['appAsarSha256']
    record['quit'] = [json.loads(run([helper, app, 'quit'])) for app in (old, installed)]
    deadline = time.monotonic() + 30
    while state(old) or state(installed):
        if time.monotonic() >= deadline:
            raise RuntimeError('Tavro did not complete normal quit; installation stopped.')
        time.sleep(0.5)
    swap = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True).renamex_np
    swap.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    if swap(os.fsencode(staging), os.fsencode(installed), 2) != 0:
        raise OSError(ctypes.get_errno(), 'Atomic application exchange failed')
    record['replaced'] = True
    staging.rename(backup)
    record['backup'] = str(backup)
    assert digest(installed) == receipt['appAsarSha256']
    run(['/usr/bin/open', '-g', '--env', 'TAVRO_BACKGROUND_LAUNCH=1', installed])
    deadline = time.monotonic() + 45
    while not state(installed):
        if time.monotonic() >= deadline:
            raise RuntimeError('Installed application did not start.')
        time.sleep(0.5)
    initial = state(installed)
    time.sleep(10)
    assert [row['pid'] for row in state(installed)] == [row['pid'] for row in initial], 'Installed process did not remain stable.'
    record.update(opened=True, running=initial, app=str(installed),
                  appAsarSha256=digest(installed), oldProcessExited=not state(old))
except Exception as error:
    record['error'] = str(error)
    raise
finally:
    (evidence / 'installation.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(record, ensure_ascii=False))
