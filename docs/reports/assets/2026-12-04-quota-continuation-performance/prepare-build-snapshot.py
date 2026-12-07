"""Freeze a build tree without sharing mutable output or workspace dependency directories."""
import datetime
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

evidence = Path(__file__).resolve().parent
root = evidence.parents[3]
parent = root / '.dravion/quota-continuation-performance'
parent.mkdir(parents=True, exist_ok=True)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--repair-dependencies', type=Path)
args = parser.parse_args()
stage = args.repair_dependencies.resolve() if args.repair_dependencies else Path(
    tempfile.mkdtemp(prefix='build-snapshot-', dir=parent))
assert stage.parent == parent and stage.name.startswith('build-snapshot-')
excluded = {'.git', '.cache', '.vite', '.vite-temp', '.vitest-cache',
            '.pnpm-task-run-state-v1', '__pycache__', '.DS_Store', '.npmrc'}
hashes = {}


def omitted(name):
    return (name in excluded or name == '.env' or name.startswith('.env.')
            or name.endswith(('.log', '.db', '.sqlite', '.sqlite3', '.pem', '.key', '.p12')))


def copy_links(source, target):
    # Reuse the model-picker snapshot's dependency rebasing; workspace links stay inside this tree.
    if source.parent.name == '.bin' and source.is_file():
        target.symlink_to(source)
    elif source.is_symlink():
        resolved = source.resolve()
        if resolved.is_relative_to(root):
            resolved = stage / resolved.relative_to(root)
        target.symlink_to(resolved, target_is_directory=source.is_dir())
    elif source.is_dir():
        target.mkdir()
        for child in source.iterdir():
            if not omitted(child.name):
                copy_links(child, target / child.name)
    elif source.is_file():
        shutil.copy2(source, target)
        name = source.relative_to(root)
        if 'node_modules' not in name.parts and '.build' not in name.parts:
            hashes[name.as_posix()] = hashlib.sha256(target.read_bytes()).hexdigest()


if args.repair_dependencies:
    dependencies = [root / 'node_modules']
    for name in ('src', 'mobile', 'native'):
        for base, directories, _ in os.walk(root / name, followlinks=False):
            if 'node_modules' in directories:
                dependencies.append(Path(base) / 'node_modules')
            directories[:] = [child for child in directories
                              if child != 'node_modules' and not omitted(child)]
    for source in dependencies:
        target = stage / source.relative_to(root)
        if target.is_symlink():
            target.unlink()
        elif target.exists():
            shutil.rmtree(target)
        copy_links(source, target)
    print(json.dumps({'repairedDependencyDirectories': len(dependencies), 'snapshotRoot': str(stage)}))
    raise SystemExit(0)

for name in ('src', 'config', 'mobile', 'native', 'resources', 'assets', 'skills', 'cloud',
             'scripts', 'skill-stubs', 'skill-guides', 'tests', 'node_modules'):
    copy_links(root / name, stage / name)
for name in ('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json',
             'electron.vite.config.ts', 'vite.web.config.ts', 'components.json',
             'LICENSE', 'NOTICE', '.gitignore'):
    copy_links(root / name, stage / name)
(stage / '.dravion').mkdir()
shutil.copy2(root / '.dravion/macos-signing-identity.json',
             stage / '.dravion/macos-signing-identity.json')
for name in ('orca-toolchain', 'code-server-runtime'):
    source = root / '.dravion' / name
    if source.exists():
        (stage / '.dravion' / name).symlink_to(source, target_is_directory=True)
git_dir = subprocess.check_output(['git', 'rev-parse', '--absolute-git-dir'],
                                 cwd=root, text=True).strip()
(stage / '.git').write_text(f'gitdir: {git_dir}\n')
changed = [name for name, expected in hashes.items()
           if not (root / name).is_file()
           or hashlib.sha256((root / name).read_bytes()).hexdigest() != expected]
record = {
    'createdAtUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'sourceRoot': str(root), 'snapshotRoot': str(stage),
    'baseline': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
    'reason': 'Concurrent edits and CLI compilation changed inputs and outputs during delivery.',
    'sourceFiles': hashes, 'changedDuringSnapshot': changed,
    'dependenciesSharedReadOnly': ['external pnpm store', '.dravion/orca-toolchain', '.dravion/code-server-runtime'],
    'independentBuildOutput': True,
    'reusedFrom': '2026-11-28-model-picker-repair/complete-snapshot-resources.py',
}
(evidence / 'build-snapshot.json').write_text(json.dumps(record, indent=2) + '\n')
assert not changed, f'Source changed while copying: {changed}'
print(json.dumps({'snapshotRoot': str(stage), 'sourceFiles': len(hashes), 'sourcesStable': True}))
