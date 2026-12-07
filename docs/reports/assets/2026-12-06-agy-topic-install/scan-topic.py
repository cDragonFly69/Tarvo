"""Read public plugin manifests without executing installers or changing agent settings."""
import concurrent.futures
import json
from pathlib import Path
import subprocess
import sys

repositories = json.loads(Path(sys.argv[1]).read_text())
output = Path(__file__).resolve().parent

def inspect(repo):
    findings = []
    for file in ('plugin.json', '.antigravity-plugin/plugin.json', '.claude-plugin/plugin.json'):
        url = 'https://raw.githubusercontent.com/' + repo['full_name'] + '/' + repo['default_branch'] + '/' + file
        result = subprocess.run(['curl', '--fail', '--silent', '--show-error', '--max-time', '15', url], capture_output=True, text=True, timeout=20)
        if result.returncode == 0:
            try:
                manifest = json.loads(result.stdout)
            except json.JSONDecodeError:
                findings.append({'path': file, 'error': 'Response is not JSON'})
                continue
            findings.append({'path': file, 'manifest': manifest})
    return {'repository': repo['full_name'], 'branch': repo['default_branch'], 'description': repo.get('description'), 'findings': findings}

with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    results = list(pool.map(inspect, repositories))
(output / 'topic-inventory.json').write_text(json.dumps(results, indent=2, ensure_ascii=False) + '\n')
for result in results:
    if result['findings']:
        print(json.dumps(result, ensure_ascii=False))
print(json.dumps({'repositories': len(results), 'manifestRepositories': sum(bool(r['findings']) for r in results)}))
