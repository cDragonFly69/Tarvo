"""Install discovered native packages through agy, retaining every validation result."""
import concurrent.futures
import json
from pathlib import Path
import subprocess

evidence = Path(__file__).resolve().parent
base = Path.home() / '.local/share/antigravity-topic-plugins'
repos = json.loads((evidence / 'topic-inventory.json').read_text())
agy = str(Path.home() / '.local/bin/agy')

def run(args, timeout=90):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    return {'command': args, 'exitCode': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr}

def prepare(repo):
    path = base / repo['repository'].replace('/', '--')
    record = {'repository': repo['repository'], 'path': str(path)}
    record['clone'] = run(['git', 'clone', '--depth', '1', 'https://github.com/' + repo['repository'] + '.git', str(path)])
    if record['clone']['exitCode'] == 0:
        record['commit'] = run(['git', '-C', str(path), 'rev-parse', 'HEAD'])['stdout'].strip()
        record['validation'] = run([agy, 'plugin', 'validate', str(path), '--json'])
    return record

selected = [r for r in repos if r['findings'] and r['repository'] != 'Domush/antigravity-plugin-context-mode']
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    records = list(pool.map(prepare, selected))
for record in records:
    if record.get('validation', {}).get('exitCode') == 0:
        record['install'] = run([agy, 'plugin', 'install', record['path']])
    (evidence / 'native-install-results.json').write_text(json.dumps(records, indent=2) + '\n')
    print(record['repository'], record.get('install', record.get('validation', record['clone']))['exitCode'], flush=True)
snapshot = run([agy, 'plugin', 'list', '--json'])
(evidence / 'installed-plugins.json').write_text(snapshot['stdout'])
