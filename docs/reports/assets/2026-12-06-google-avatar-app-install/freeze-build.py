"""Reuse the existing delivery manifest for this build's avatar and ring sources."""
import hashlib
import json
from pathlib import Path

root = Path.cwd()
evidence = Path(__file__).resolve().parent
build = json.loads((evidence / 'build-assets.result.json').read_text())
assert build['exitCode'] == 0 and not build['timedOut']
sources = json.loads((evidence / 'source-before.json').read_text())
for name, expected in sources.items():
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == expected, name
files = {}
for directory in (
    'out/main', 'out/preload', 'out/renderer', 'out/cli', 'out/shared', 'out/mobile-web',
    'resources/licenses/openmausbot', 'resources/licenses/model-provider-icons',
):
    for file in sorted((root / directory).rglob('*')):
        if file.is_file() and file.suffix != '.map' and '.vite' not in file.parts and not file.name.endswith('.test.js'):
            files[str(file.relative_to(root))] = hashlib.sha256(file.read_bytes()).hexdigest()
(evidence / 'build-manifest.json').write_text(json.dumps({'files': files, 'sources': sources}, indent=2) + '\n')
print(json.dumps({'frozenFiles': len(files), 'productSourcesUnchanged': len(sources)}))
