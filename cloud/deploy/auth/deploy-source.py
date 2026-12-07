"""Send only the Auth build inputs and deployment entry points over SSH."""

import base64
import hashlib
import json
from pathlib import Path
import re
import shlex
import subprocess
import sys


SOURCE_FILES = (
    'LICENSE', 'deploy.sh', 'cloud/package.json', 'cloud/pnpm-lock.yaml',
    'cloud/pnpm-workspace.yaml', 'cloud/apps/auth/package.json',
    'cloud/apps/auth/Dockerfile', 'cloud/apps/auth/Dockerfile.dockerignore',
    'src/shared/product/tavro-cloud.json', 'src/shared/product/product-mark.json',
    'cloud/deploy/auth/deploy.py', 'cloud/deploy/auth/deploy-source.py',
    'cloud/deploy/auth/deploy-artifacts.py',
    'cloud/deploy/auth/compose.yaml', 'cloud/deploy/auth/compose.script.yaml',
    'cloud/deploy/auth/compose.https.yaml',
    'cloud/deploy/auth/Caddyfile',
)
SOURCE_GLOBS = ('cloud/patches/*.patch', 'cloud/apps/auth/src/*.mjs',
                'cloud/apps/auth/migrations/*.sql')

# The fresh directory and relative regular files prevent overwriting remote state.
RECEIVE_SOURCE = r'''
import base64, hashlib, json, pathlib, sys, uuid
import os, shutil
os.umask(0o077)
payload = json.load(sys.stdin)
parent = pathlib.Path(sys.argv[1]).expanduser().absolute() if len(sys.argv) > 1 else pathlib.Path.home() / '.local/share/tavro/auth-sources'
if parent.is_symlink():
    raise ValueError('Source directory must not be a symlink')
parent.mkdir(parents=True, exist_ok=True, mode=0o700)
if parent.stat().st_uid != os.getuid() or parent.stat().st_mode & 0o077:
    raise ValueError('Source directory must be owned by the deployment user with mode 0700')
parent = parent.resolve()
root = parent / str(uuid.uuid4())
root.mkdir(parents=True, mode=0o700)
state = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else '~/.config/tavro/auth-deploy').expanduser().resolve()
with (root / '.tavro-auth-source.json').open('x') as marker:
    json.dump({'state': str(state), 'id': root.name}, marker)
try:
    for item in payload:
        path = pathlib.PurePosixPath(item['path'])
        if path.is_absolute() or '..' in path.parts or str(path) != item['path']:
            raise ValueError('Invalid source path')
        data = base64.b64decode(item['data'], validate=True)
        if hashlib.sha256(data).hexdigest() != item['sha256']:
            raise ValueError('Source checksum mismatch')
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('xb') as output:
            output.write(data)
        target.chmod(0o644)
        for directory in target.parents:
            if directory == root:
                break
            directory.chmod(0o755)
except BaseException:
    shutil.rmtree(root)
    raise
print(root)
'''


def source_payload(root):
    paths = set(SOURCE_FILES)
    for pattern in SOURCE_GLOBS:
        paths.update(path.relative_to(root).as_posix() for path in root.glob(pattern))
    payload = []
    for relative in sorted(paths):
        path = root / relative
        if not path.is_file() or path.is_symlink() or root.resolve() not in path.resolve().parents:
            raise ValueError('源码必须是仓库内的普通文件：' + relative)
        data = path.read_bytes()
        payload.append({'path': relative, 'sha256': hashlib.sha256(data).hexdigest(),
                        'data': base64.b64encode(data).decode('ascii')})
    return json.dumps(payload).encode('utf-8')


def deploy_remote(args, root):
    if not re.fullmatch(r'(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9][A-Za-z0-9_.-]*', args.target):
        raise ValueError('SSH 目标应为 user@host 或 SSH 配置中的主机名；端口使用 --ssh-port。')
    if not 1 <= args.ssh_port <= 65535:
        raise ValueError('SSH 端口必须在 1–65535 之间。')
    ssh = ['ssh', '-p', str(args.ssh_port), '-o', 'ConnectTimeout=15',
           '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3']
    if args.non_interactive:
        ssh += ['-o', 'BatchMode=yes']
    print('[Tavro] 上传 Auth 源码白名单；账号配置保存在目标服务器。', flush=True)
    receiver = ['python3', '-c', RECEIVE_SOURCE,
                args.source_dir or '~/.local/share/tavro/auth-sources', args.state_dir or '~/.config/tavro/auth-deploy']
    received = subprocess.run(ssh + [args.target, shlex.join(receiver)],
                              input=source_payload(root), stdout=subprocess.PIPE, check=True)
    remote_root = received.stdout.decode().strip()
    if not remote_root.startswith('/') or '\n' in remote_root:
        raise ValueError('SSH 返回的源码目录无效，请检查远程 shell 是否输出了额外文字。')
    forwarded = ['python3', '-B', remote_root + '/cloud/deploy/auth/deploy.py', '--target', 'local']
    for name in ('state_dir', 'source_dir', 'env_file', 'project', 'proxy', 'http_port', 'image', 'origin', 'keep_releases', 'keep_backups'):
        value = getattr(args, name)
        if value is not None:
            forwarded.extend(['--' + name.replace('_', '-'), str(value)])
    for name in ('non_interactive', 'configure', 'skip_public_check'):
        if getattr(args, name):
            forwarded.append('--' + name.replace('_', '-'))
    terminal = '-T' if args.non_interactive else '-t'
    print('[Tavro] 在目标服务器执行部署，使用该服务器的 Docker 和持久卷。', flush=True)
    return subprocess.call(ssh + [terminal, args.target, shlex.join(forwarded)])


if __name__ == '__main__':
    sys.stdout.buffer.write(source_payload(Path(__file__).resolve().parents[3]))
