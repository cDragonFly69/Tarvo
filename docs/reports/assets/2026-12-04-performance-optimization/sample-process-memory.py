import json
import subprocess
from pathlib import Path

result = subprocess.run(
    ['/bin/ps', '-axo', 'pid=,ppid=,rss=,comm='], capture_output=True, text=True, check=True
)
rows = []
for line in result.stdout.splitlines():
    pid, parent, rss, command = line.strip().split(None, 3)
    rows.append({'pid': int(pid), 'parent': int(parent), 'rssKiB': int(rss), 'command': command})
owned = {row['pid'] for row in rows if '/Tavro.app/' in row['command']}
while True:
    expanded = owned | {row['pid'] for row in rows if row['parent'] in owned}
    if expanded == owned:
        break
    owned = expanded
selected = [
    {'pid': row['pid'], 'parent': row['parent'], 'rssMiB': round(row['rssKiB'] / 1024, 3),
     'executable': Path(row['command']).name}
    for row in rows if row['pid'] in owned
]
report = {
    'scope': 'Read-only point sample of currently running Tavro process trees, not the modified build. RSS includes shared pages, so the sum is not unique physical memory. Executable names only; no arguments, credentials or user contents collected.',
    'processes': selected,
    'sumRssMiB': round(sum(row['rssMiB'] for row in selected), 3),
    'processCount': len(selected)
}
Path(__file__).with_name('running-app-memory.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report))
