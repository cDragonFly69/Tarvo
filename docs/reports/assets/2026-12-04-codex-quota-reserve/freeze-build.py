"""Freeze checked sources and outputs using the question-card delivery manifest format."""
import argparse
import hashlib
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--evidence', type=Path, default=Path(__file__).resolve().parent)
args = parser.parse_args()
root = Path.cwd()
evidence = args.evidence.resolve()
build = json.loads((evidence / 'build-javascript.result.json').read_text())
assert build['exitCode'] == 0 and build['sourcesUnchanged']
files = {}
for directory in (
    'out/main', 'out/preload', 'out/renderer', 'out/cli', 'out/shared', 'out/mobile-web',
    'resources/licenses/openmausbot', 'resources/licenses/model-provider-icons',
    'resources/licenses/cliproxyapi',
):
    for file in sorted((root / directory).rglob('*')):
        if file.is_file() and file.suffix != '.map' and '.vite' not in file.parts and not file.name.endswith('.test.js'):
            files[str(file.relative_to(root))] = hashlib.sha256(file.read_bytes()).hexdigest()
record = {'files': files, 'sources': build['sha256After']}
for name, expected in record['sources'].items():
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == expected, name
(evidence / 'build-manifest.json').write_text(json.dumps(record, indent=2) + '\n')
print(json.dumps({'frozenFiles': len(files), 'productSources': len(record['sources'])}))
