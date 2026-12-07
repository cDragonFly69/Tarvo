"""Rebuild, verify and optionally install using the existing signed desktop delivery steps."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--install', action='store_true', help='Replace the old app only after all package checks pass.')
args = parser.parse_args()
if sys.platform != 'darwin':
    parser.error('This delivery entry builds the macOS ARM64 application.')
evidence = Path(__file__).resolve().parent
source_root = evidence.parents[3]
root = Path(os.environ.get('TAVRO_DELIVERY_ROOT', source_root)).resolve()
prior = evidence.parent
environment = {**os.environ, 'TAVRO_BACKGROUND_LAUNCH': '1'}
environment['PATH'] = str(root / '.dravion/orca-toolchain/node_modules/.bin') + os.pathsep + environment.get('PATH', '')
candidate = source_root / '.dravion/quota-continuation-performance/package/mac-arm64/Tavro.app'


def run(command, timeout=900):
    subprocess.run([str(part) for part in command], cwd=root, env=environment, check=True, timeout=timeout)


sources = ['src/**/*', 'mobile/src/**/*', 'packages/*/src/**/*', 'packages/*/package.json',
           'config/**/*', 'resources/licenses/**/*', 'package.json', 'pnpm-lock.yaml', 'mobile/package.json']
source_arguments = [value for source in sources for value in ('--source', source)]
run([sys.executable, evidence / 'run-check.py', '--name', 'build-javascript', '--append',
     '--timeout', '900', *source_arguments, '--', 'timeout', '900', 'pnpm', 'run', 'build:release:javascript'], 930)
run([sys.executable, prior / '2026-12-04-codex-quota-reserve/freeze-build.py', '--evidence', evidence])
run([sys.executable, prior / '2026-12-03-question-card-app-install/package-app.py',
     '--evidence', evidence, '--root', root, '--output', candidate.parents[1]], 930)
run([sys.executable, prior / '2026-12-01-model-picker-fidelity/verify-package.py', candidate, evidence], 120)
run([sys.executable, evidence / 'run-check.py', '--name', 'packaged-smoke', '--append',
     '--timeout', '120', '--', 'timeout', '120', 'pnpm', 'exec', 'tsx',
     prior / '2026-12-04-codex-quota-reserve/verify-app.mts', candidate, evidence], 150)
if args.install:
    installed = Path('/Applications/Tavro.app')
    info = plistlib.loads((installed / 'Contents/Info.plist').read_bytes())
    with (installed / 'Contents/Resources/app.asar').open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    before = {'app': str(installed), 'version': info['CFBundleShortVersionString'],
              'bundleIdentifier': info['CFBundleIdentifier'], 'appAsarSha256': digest}
    (evidence / 'installed-before.json').write_text(json.dumps(before, indent=2) + '\n')
    run([sys.executable, prior / '2026-12-04-codex-quota-reserve/install-and-clean.py',
         '--evidence', evidence, '--candidate', candidate, '--backup',
         source_root / '.dravion/quota-continuation-performance/previous-Tavro.app'], 300)
print(json.dumps({'evidence': str(evidence), 'installed': args.install}))
