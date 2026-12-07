"""Install the verified local bundle, preserving a rollback copy and normal quit."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

evidence = Path(__file__).resolve().parent
root = evidence.parents[3]
candidate = root / '.dravion/chat-stop-scope/package/mac-arm64/Tavro.app'
installed = Path('/Applications/Tavro.app')
staging = Path('/Applications/.Tavro-chat-stop-scope.app')
backup = root / f'.dravion/chat-stop-scope/previous-Tavro-{time.time_ns()}.app'
old = root / '.dravion/quota-continuation-performance/package/mac-arm64/Tavro.app'
helper = root / '.dravion/codex-quota-effort-recovery/application'
record = {'replaced': False, 'opened': False}

def run(args):
    return subprocess.check_output([str(x) for x in args], text=True, timeout=60)

def digest(app):
    return hashlib.sha256((app / 'Contents/Resources/app.asar').read_bytes()).hexdigest()

def state(app):
    return json.loads(run([helper, app, 'state']))

try:
    expected = json.loads((evidence / 'package-verified.json').read_text())
    assert expected['passed'] and digest(candidate) == expected['appAsarSha256']
    assert not backup.exists()
    if not staging.exists():
        run(['/usr/bin/ditto', candidate, staging])
    run(['/usr/bin/codesign', '--verify', '--deep', '--strict', staging])
    assert digest(staging) == expected['appAsarSha256']
    record['quit'] = [json.loads(run([helper, app, 'quit'])) for app in (old, installed)]
    deadline = time.monotonic() + 30
    while state(old) or state(installed):
        if time.monotonic() >= deadline:
            raise RuntimeError('Normal quit did not complete; refusing to replace the running app.')
        time.sleep(0.5)
    swap = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True).renamex_np
    swap.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    if swap(os.fsencode(staging), os.fsencode(installed), 2) != 0:
        raise OSError(ctypes.get_errno(), 'Application exchange failed')
    record['replaced'] = True
    staging.rename(backup)
    assert digest(installed) == expected['appAsarSha256']
    with (evidence / 'app-launch.txt').open('a') as output:
        subprocess.Popen([str(installed / 'Contents/MacOS/Tavro')],
                         cwd=root, env={**os.environ, 'TAVRO_BACKGROUND_LAUNCH': '1'},
                         stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
    deadline = time.monotonic() + 45
    while not state(installed):
        if time.monotonic() >= deadline:
            raise RuntimeError('New application did not start.')
        time.sleep(0.5)
    initial = state(installed)
    time.sleep(10)
    assert [x['pid'] for x in state(installed)] == [x['pid'] for x in initial]
    record.update(opened=True, running=initial, app=str(installed), backup=str(backup),
                  appAsarSha256=digest(installed), oldProcessExited=not state(old))
except Exception as error:
    record['error'] = str(error)
    raise
finally:
    (evidence / 'installation.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps(record))
