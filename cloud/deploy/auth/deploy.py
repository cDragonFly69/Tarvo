#!/usr/bin/env python3
"""Interactive deployment using the existing Auth image and Compose contract."""

import argparse
from datetime import datetime, timezone
import getpass
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[3]
DEPLOY = ROOT / 'cloud/deploy/auth'
REQUIRED = ('AUTH_ORIGIN', 'WORKOS_CLIENT_ID', 'WORKOS_API_KEY', 'AUTH_SESSION_KEY')
PUBLIC_CHECK_SECONDS = 90


def companion(filename):
    spec = importlib.util.spec_from_file_location(filename.replace('-', '_'), DEPLOY / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def atomic_write(path, text):
    if path.is_symlink():
        raise ValueError('拒绝覆盖符号链接：' + str(path))
    descriptor, temporary = tempfile.mkstemp(prefix='.' + path.name + '.', dir=path.parent)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def read_private(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'r', encoding='utf-8') as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise ValueError('配置必须归当前用户所有，且为权限 0600 的普通文件：' + str(path))
        return source.read()


def read_env(path):
    values = {}
    for line in read_private(path).splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or not re.fullmatch(r'[A-Z][A-Z0-9_]*', key) or key in values:
            raise ValueError('配置需为不重复的 KEY=value；不支持 shell 命令或 export。')
        values[key] = value
    return values


def env_text(values):
    for value in values.values():
        if any(character in value for character in ('\n', '\r', '\0')):
            raise ValueError('配置值必须是单行文本。')
    return ''.join(f'{key}={value}\n' for key, value in values.items())


def prompt(label, default='', secret=False):
    if secret:
        value = getpass.getpass(label + ('（回车沿用）' if default else '') + ': ')
    else:
        value = input(label + (f' [{default}]' if default else '') + ': ')
    return value.strip() or default


def configure(args, state):
    path = Path(args.env_file).expanduser().absolute() if args.env_file else state / 'auth.env'
    if ROOT == path.resolve() or ROOT in path.resolve().parents:
        raise ValueError('真实账号配置必须放在源码仓库外。')
    existing = path.exists()
    if args.env_file and (not existing or args.configure):
        raise ValueError('--env-file 只读取已有配置；请直接编辑该文件后重试。')
    values = read_env(path) if existing else {}
    if not existing:
        values = {key: os.environ.get(key, '') for key in REQUIRED}
        values['AUTH_SESSION_KEY'] = values['AUTH_SESSION_KEY'] or secrets.token_urlsafe(32)
        values.update(AUTH_RELAY_ENABLED='false', AUTH_CONNECTOR_ENABLED='false', AUTH_WAKE_ENABLED='false')
    if args.origin:
        values['AUTH_ORIGIN'] = args.origin
    for key, label in (('AUTH_ORIGIN', '认证 HTTPS 地址，例如 https://login.example.com'),
                       ('WORKOS_CLIENT_ID', 'WorkOS Client ID'), ('WORKOS_API_KEY', 'WorkOS API Key')):
        if args.configure or not values.get(key):
            if args.non_interactive:
                raise ValueError('缺少 ' + key + '；首次运行请交互输入或通过环境变量提供。')
            values[key] = prompt(label, values.get(key, ''), secret=key == 'WORKOS_API_KEY')
    if not all(values.get(key) for key in REQUIRED):
        raise ValueError('域名、WorkOS 凭据和会话密钥均不能为空。')
    env_text(values)
    if args.env_file and args.origin and values['AUTH_ORIGIN'] != read_env(path).get('AUTH_ORIGIN'):
        raise ValueError('--origin 与 --env-file 中的 AUTH_ORIGIN 不一致。')
    return path, values


def run(label, command, env, capture=False):
    print('[Tavro] ' + label, flush=True)
    result = subprocess.run(command, env=env, text=True, check=True,
                            stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else ''


def check_project_owner(project, state, environment):
    containers = run('检查部署归属', ['docker', 'ps', '--all', '--quiet', '--filter',
                                     'label=com.docker.compose.project=' + project], environment, True)
    volumes = run('检查已有持久卷', ['docker', 'volume', 'ls', '--quiet', '--filter',
                                   'label=com.docker.compose.project=' + project], environment, True)
    if (containers or volumes) and not (state / 'auth.env').exists() and not (state / 'deployment.json').exists():
        previous_path = state / 'last-result.json'
        previous = json.loads(read_private(previous_path)) if previous_path.exists() else {}
        if containers or previous.get('activation_started') is not False:
            raise ValueError('存在持久数据但部署配置已丢失；请先恢复原配置和密钥，不能自动创建新身份。')
    for identifiers, command, field in ((containers, ['docker', 'inspect'], '.Config.Labels'),
                                         (volumes, ['docker', 'volume', 'inspect'], '.Labels')):
        if not identifiers:
            continue
        owners = run('核对已有资源', command + ['--format',
                     '{{index ' + field + ' "io.tavro.auth-deploy.state"}}',
                     *identifiers.splitlines()], environment, True)
        if any(owner != str(state) for owner in owners.splitlines()):
            raise ValueError('Compose 项目或数据卷已被其他部署使用；请指定独立的 --project 和 --state-dir。')


def backup_database(compose, environment, state):
    containers = run('检查旧账号容器', compose + ['ps', '--all', '--quiet', 'auth'], environment, True)
    if not containers:
        return None
    backup_dir = state / 'backups'
    backup_dir.mkdir(mode=0o700, exist_ok=True)
    filename = datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S') + '-' + secrets.token_hex(3) + '.tar.gz'
    path = backup_dir / filename
    settings = json.loads(read_private(state / 'deployment.json'))
    old_environment = json.loads(run('保存旧容器的有效配置', ['docker', 'inspect', '--format',
                                     '{{json .Config.Env}}', containers], environment, True))
    values = dict(entry.split('=', 1) for entry in old_environment)
    saved_keys = {key: value for key, value in values.items() if key.startswith(('AUTH_', 'WORKOS_'))}
    atomic_write(path.with_suffix('.env'), env_text(saved_keys))
    atomic_write(path.with_suffix('.json'), json.dumps(settings, indent=2) + '\n')
    running = run('记录旧服务状态', ['docker', 'inspect', '--format', '{{.State.Running}}', containers], environment, True)
    run('停止账号写入，准备备份持久卷', compose + ['stop', 'auth'], environment)
    try:
        with path.open('xb') as output:
            os.chmod(path, 0o600)
            subprocess.run(compose + ['run', '-T', '--rm', '--no-deps', '--entrypoint', 'tar',
                                      'auth', '-C', '/var/lib/tavro-auth', '-czf', '-', '.'],
                           env=environment, stdout=output, check=True)
        if path.stat().st_size == 0:
            raise ValueError('数据库备份为空。')
    except BaseException:
        path.unlink(missing_ok=True)
        path.with_suffix('.env').unlink(missing_ok=True)
        path.with_suffix('.json').unlink(missing_ok=True)
        if running == 'true':
            run('备份失败，重新启动原有容器', compose + ['start', 'auth'], environment)
        raise
    print('[Tavro] 数据卷备份：' + str(path), flush=True)
    return str(path)


def public_health(origin):
    expected = {'/readyz': {'status': 'ready'},
                '/v1/desktop/auth/clients/tavro-desktop': {'clientId': 'tavro-desktop'},
                '/v1/desktop/auth/clients/tavro-server': {'clientId': 'tavro-server'}}
    deadline = time.monotonic() + PUBLIC_CHECK_SECONDS
    while True:
        try:
            for path, body in expected.items():
                with urlopen(origin + path, timeout=5) as response:
                    if response.geturl() != origin + path or json.load(response) != body:
                        raise ValueError('公网接口内容不匹配')
            return
        except (URLError, OSError, ValueError) as error:
            if time.monotonic() >= deadline:
                raise ValueError('公网 HTTPS 验收失败：' + str(error) + '；检查 DNS、80/443 端口、证书和反向代理。') from None
            time.sleep(3)


def local_deploy(args):
    import fcntl

    state = Path(args.state_dir or '~/.config/tavro/auth-deploy').expanduser().absolute()
    if ROOT == state.resolve() or ROOT in state.resolve().parents:
        raise ValueError('部署状态和密钥必须保存在源码仓库外。')
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    if state.is_symlink() or state.stat().st_uid != os.getuid() or state.stat().st_mode & 0o077:
        raise ValueError('部署目录必须归当前用户所有且权限为 0700：' + str(state))
    state = state.resolve()
    lock = os.open(state / 'deploy.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError('同一配置目录已有部署正在运行。') from None
        deploy_locked(args, state)
    finally:
        os.close(lock)


def deploy_locked(args, state):
    settings_path = state / 'deployment.json'
    settings = json.loads(read_private(settings_path)) if settings_path.exists() else {}
    artifacts_module = companion('deploy-artifacts.py')
    keep_releases = args.keep_releases if args.keep_releases is not None else settings.get('keep_releases', artifacts_module.KEEP_RELEASES)
    keep_backups = args.keep_backups if args.keep_backups is not None else settings.get('keep_backups', artifacts_module.KEEP_BACKUPS)
    if keep_releases < 2 or keep_backups < 1:
        raise ValueError('至少保留 2 个成功版本和 1 份备份。')
    environment = os.environ.copy()
    source_parent = Path(args.source_dir or settings.get('source_dir') or artifacts_module.SOURCE_PARENT).expanduser().resolve()
    if settings.get('source_dir') and settings['source_dir'] != str(source_parent):
        raise ValueError('已有部署不能切换源码快照目录；请沿用原 --source-dir。')
    artifacts = artifacts_module.DeploymentArtifacts(state, environment, run, read_private, atomic_write, source_parent)
    release = artifacts.register(ROOT, args.image)
    image = release['image']
    project = args.project or settings.get('project', 'tavro-auth')
    proxy = args.proxy or settings.get('proxy', 'caddy')
    if not settings and not args.proxy and not args.non_interactive:
        proxy = prompt('HTTPS：caddy 自动申请证书（需要空闲的80/443端口），external 使用已有代理', 'caddy')
    port = args.http_port if args.http_port is not None else settings.get('http_port', 8080)
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]*', project) or not 0 <= port <= 65535:
        raise ValueError('项目名只能使用小写字母、数字、下划线和短横线；端口范围为 0–65535。')
    if proxy not in ('caddy', 'external'):
        raise ValueError('HTTPS 代理应为 caddy 或 external。')
    if settings and (settings['project'] != project or settings['proxy'] != proxy):
        raise ValueError('已有部署不能切换项目名或代理模式；独立部署请使用新的 --state-dir。')
    if not args.env_file and settings.get('env_file') != str(state / 'auth.env'):
        args.env_file = settings.get('env_file')
    if settings and not Path(args.env_file or state / 'auth.env').expanduser().exists():
        raise ValueError('已有部署的账号配置丢失，请从备份恢复原文件和密钥后重试。')
    run('检查 Docker 服务', ['docker', 'info', '--format', '{{.ServerVersion}}'], environment)
    version = run('检查 Compose', ['docker', 'compose', 'version', '--short'], environment, True)
    match = re.match(r'v?(\d+)\.(\d+)', version)
    if not match or tuple(map(int, match.groups())) < (2, 30):
        raise ValueError('需要 Docker Compose 2.30+，以原样读取密钥。')
    check_project_owner(project, state, environment)
    env_path, values = configure(args, state)
    candidate = state / ('.auth-candidate-' + secrets.token_hex(8) + '.env')
    atomic_write(candidate, env_text(values))
    environment.update(AUTH_ENV_FILE=str(candidate), AUTH_IMAGE=image, AUTH_HTTP_PORT=str(port),
                       AUTH_DOMAIN=values['AUTH_ORIGIN'], AUTH_DEPLOY_STATE=str(state), COMPOSE_DISABLE_ENV_FILE='1')
    compose = ['docker', 'compose', '--project-name', project, '--env-file', os.devnull,
               '--file', str(DEPLOY / 'compose.yaml'), '--file', str(DEPLOY / 'compose.script.yaml')]
    if proxy == 'caddy':
        compose += ['--file', str(DEPLOY / 'compose.https.yaml')]
    settings = {'project': project, 'proxy': proxy, 'http_port': port, 'env_file': str(env_path),
                'source': str(ROOT), 'source_dir': str(source_parent), 'image': image, 'origin': values['AUTH_ORIGIN'],
                'keep_releases': keep_releases, 'keep_backups': keep_backups}
    result = {'status': 'running', 'activation_started': False,
              'started_at': datetime.now(timezone.utc).isoformat(), **settings}
    result_path = state / 'last-result.json'
    atomic_write(result_path, json.dumps(result, indent=2) + '\n')
    try:
        run('检查 Compose 结构', compose + ['config', '--quiet'], environment)
        if not args.image:
            artifacts.build(release, ROOT, ROOT / 'cloud/apps/auth/Dockerfile')
        else:
            run('核对指定的本地镜像', ['docker', 'image', 'inspect', '--format', '{{.Id}}', image], environment)
        artifacts.observe_image(release)
        validated = json.loads(run('调用服务端配置预检', compose + ['run', '--rm', '--no-deps', 'auth',
                                   'node', 'src/check-deployment.mjs'], environment, True))
        origin = validated['origin']
        if proxy == 'caddy' and urlsplit(origin).port not in (None, 443):
            raise ValueError('自动 HTTPS 使用公网 443 端口；自定义 HTTPS 端口请使用 --proxy external。')
        environment['AUTH_DOMAIN'] = origin
        settings['origin'] = result['origin'] = origin
        if proxy == 'caddy':
            run('准备 HTTPS 代理镜像', compose + ['pull', 'caddy'], environment)
            run('校验 HTTPS 代理配置', compose + ['run', '--rm', '--no-deps', 'caddy',
                                                 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile'], environment)
        if args.env_file and read_env(env_path) != values:
            raise ValueError('外部配置在预检期间被修改，请重新部署。')
        result['backup'] = backup_database(compose, environment, state)
        if not args.env_file:
            atomic_write(env_path, env_text(values))
        environment['AUTH_ENV_FILE'] = str(env_path)
        atomic_write(settings_path, json.dumps(settings, indent=2) + '\n')
        result['activation_started'] = True
        atomic_write(result_path, json.dumps(result, indent=2) + '\n')
        run('启动服务并等待健康检查', compose + ['up', '--detach', '--no-build', '--force-recreate', '--wait', '--wait-timeout', '60'], environment)
        run('核验账号数据库就绪', compose + ['exec', '-T', 'auth', 'node', 'src/healthcheck.mjs'], environment)
        result['container'] = run('记录运行容器', compose + ['ps', '--quiet', 'auth'], environment, True)
        result['local_endpoint'] = run('记录回环监听地址', compose + ['port', 'auth', '8080'], environment, True)
        result['image_id'] = run('记录实际镜像', ['docker', 'inspect', '--format', '{{.Image}}', result['container']], environment, True)
        if not args.skip_public_check:
            print('[Tavro] 验证公网 HTTPS 和两个客户端登记接口（最多约 90 秒）。', flush=True)
            public_health(origin)
        result['status'] = 'local-ready' if args.skip_public_check else 'https-ready'
        result['oauth_verified'] = False
    except BaseException:
        release['status'] = 'failed'
        artifacts.save()
        result['status'] = 'failed'
        print('[Tavro] 部署未通过；配置和数据卷保留，未删除数据或自动回退数据库。', file=sys.stderr)
        raise
    finally:
        candidate.unlink(missing_ok=True)
        result['finished_at'] = datetime.now(timezone.utc).isoformat()
        atomic_write(result_path, json.dumps(result, indent=2) + '\n')
    try:
        result['cleanup'] = artifacts.cleanup(release, project, keep_releases, keep_backups)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        result['cleanup'] = {'status': 'failed', 'error': str(error)}
        print('[Tavro] 服务已就绪，但旧产物清理未完成；再次部署会重试。', file=sys.stderr)
        raise
    finally:
        atomic_write(result_path, json.dumps(result, indent=2) + '\n')
    cleanup = result['cleanup']
    print(f'[Tavro] 已清理旧镜像 {len(cleanup["images"])} 个、源码快照 {len(cleanup["sources"])} 份、备份 {len(cleanup["backups"])} 份；仍在使用的产物保留 {len(cleanup["in_use"])} 项。')
    print('\n[Tavro] ' + ('本机服务已就绪；本次跳过公网检查。' if args.skip_public_check else '账号服务和公网 HTTPS 已就绪。'))
    print('Auth 宿主回环接口：http://' + result['local_endpoint'])
    print('WorkOS Redirect URI: ' + origin + '/auth/callback')
    print('WorkOS Initiate login URI: ' + origin + '/sign-in')
    print('GitHub OAuth App 回调：填写 WorkOS 的 GitHub 面板提供的 Redirect URI。')
    print('客户端：将 src/shared/product/tavro-cloud.json 的 authOrigin 设为 ' + origin + '，再构建客户端。')
    print('真实 GitHub 登录仍需在客户端验证。配置目录：' + str(state))
    print('再次运行同一命令更新；已有会话密钥、SQLite 与证书卷继续保留。')


def main():
    parser = argparse.ArgumentParser(description='Tavro Auth 一键部署；目标机需要 Python 3.9+、Docker、Buildx 和 Compose 2.30+。')
    parser.add_argument('--target', help='local 或 SSH 的 user@host；省略时交互询问')
    parser.add_argument('--ssh-port', type=int, default=22)
    parser.add_argument('--state-dir', help='目标机的私有配置目录，默认 ~/.config/tavro/auth-deploy')
    parser.add_argument('--source-dir', help='目标机的私有源码快照目录，默认 ~/.local/share/tavro/auth-sources；SSH 更新时沿用同一参数')
    parser.add_argument('--env-file', help='目标机已有的原始 KEY=value 配置文件，权限 0600')
    parser.add_argument('--origin', help='公开认证 HTTPS origin')
    parser.add_argument('--project', help='Compose 项目名，默认 tavro-auth')
    parser.add_argument('--proxy', choices=('caddy', 'external'), help='默认 caddy 自动 HTTPS；external 使用已有反向代理')
    parser.add_argument('--http-port', type=int, help='Auth 宿主回环端口，默认 8080，0 为随机端口')
    parser.add_argument('--image', help='使用目标机已有镜像，跳过构建')
    parser.add_argument('--keep-releases', type=int, help='保留最近成功版本数，默认 2，至少 2；后续沿用')
    parser.add_argument('--keep-backups', type=int, help='保留最近数据库备份数，默认 3，至少 1；后续沿用')
    parser.add_argument('--non-interactive', action='store_true', help='缺少配置即失败，适用于后续更新或 CI')
    parser.add_argument('--configure', action='store_true', help='重新询问域名和 WorkOS 凭据，保留会话密钥')
    parser.add_argument('--skip-public-check', action='store_true', help='仅本机验收；结果明确标记未验证公网')
    args = parser.parse_args()
    os.umask(0o077)
    if sys.version_info < (3, 9) or os.name != 'posix':
        parser.error('请使用 Linux、macOS 或 Windows WSL 中的 Python 3.9+。')
    if args.configure and args.non_interactive:
        parser.error('--configure 需要交互终端。')
    if not args.non_interactive and not sys.stdin.isatty():
        parser.error('没有交互终端；自动化请加 --non-interactive。')
    args.target = args.target or ('local' if args.non_interactive else prompt('部署目标：local 或 user@host', 'local'))
    try:
        if args.target != 'local':
            module = companion('deploy-source.py')
            return module.deploy_remote(args, ROOT)
        local_deploy(args)
        return 0
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print('[Tavro] 失败：' + str(error), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print('\n[Tavro] 已中断；配置和数据保留。', file=sys.stderr)
        return 130


if __name__ == '__main__':
    sys.exit(main())
