"""Freeze the successful unified build with the existing delivery manifest format."""
import hashlib
import json
from pathlib import Path

root = Path.cwd()
evidence = Path(__file__).resolve().parent
sources = set(json.loads((evidence.parent / '2026-12-06-google-avatar-app-install/source-before.json').read_text()))
sources.update(json.loads((evidence / 'initial-package-result.json').read_text())['sourceSha256'])
sources.update(json.loads((evidence.parent / '2026-12-06-chat-interaction/production-build.json').read_text())['sources'])
sources.add('src/renderer/src/components/native-chat/usage/native-chat-context-vial.css')
files = {}
for directory in ('out/main', 'out/preload', 'out/renderer', 'out/cli', 'out/shared', 'out/mobile-web', 'resources/licenses/openmausbot', 'resources/licenses/model-provider-icons'):
    for file in sorted((root / directory).rglob('*')):
        if file.is_file() and file.suffix != '.map' and '.vite' not in file.parts and not file.name.endswith('.test.js'):
            files[str(file.relative_to(root))] = hashlib.sha256(file.read_bytes()).hexdigest()
record = {'files': files, 'sources': {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in sorted(sources)}}
(evidence / 'build-manifest.json').write_text(json.dumps(record, indent=2) + '\n')
print(json.dumps({'frozenFiles': len(files), 'productSources': len(sources)}))
