"""Retain verified releases and reclaim only artifacts owned by this deployment."""

import json
import os
from pathlib import Path
import re
import shutil
import uuid


OWNER_LABEL = 'io.tavro.auth-deploy.state'
RELEASE_LABEL = 'io.tavro.auth-deploy.release'
SOURCE_MARKER = '.tavro-auth-source.json'
SOURCE_PARENT = (Path.home() / '.local/share/tavro/auth-sources').resolve()
KEEP_RELEASES = 2
KEEP_BACKUPS = 3


def retained_releases(releases, count):
    selected, versions = [], set()
    for release in reversed(releases):
        version = (release.get('image_id') or release['image'], release.get('source'))
        if release['status'] == 'ready' and version not in versions:
            versions.add(version)
            selected.append(release)
            if len(selected) == count:
                break
    return selected


def owned_source(path, state, read_private, parent=SOURCE_PARENT):
    path = Path(path)
    if path.parent != parent or not re.fullmatch(r'[0-9a-f-]{36}', path.name):
        raise ValueError('源码清理路径不属于受管快照目录：' + str(path))
    if path.is_symlink() or path.resolve() != path or path.stat().st_uid != os.getuid():
        raise ValueError('拒绝清理符号链接或归属不明的源码：' + str(path))
    marker = json.loads(read_private(path / SOURCE_MARKER))
    if marker != {'state': str(state), 'id': path.name}:
        raise ValueError('源码快照归属不匹配：' + str(path))
    return path


def prune_backups(state, project, count, read_private):
    parent = state / 'backups'
    if not parent.exists():
        return []
    if parent.is_symlink() or parent.resolve() != parent:
        raise ValueError('拒绝清理符号链接备份目录。')
    backups = [path for path in parent.iterdir() if re.fullmatch(r'\d{14}-[0-9a-f]{6}\.tar\.gz', path.name)]
    for path in backups:
        companions = (path, path.with_suffix('.env'), path.with_suffix('.json'))
        for item in companions:
            if item.is_symlink() or not item.is_file() or item.stat().st_uid != os.getuid():
                raise ValueError('备份不是当前用户的普通文件：' + str(item))
        settings = json.loads(read_private(path.with_suffix('.json')))
        if settings.get('project') != project:
            raise ValueError('备份项目归属不匹配：' + str(path))
    backups.sort(key=lambda path: (path.stat().st_mtime_ns, path.name), reverse=True)
    removed = []
    for path in backups[count:]:
        for item in (path, path.with_suffix('.env'), path.with_suffix('.json')):
            item.unlink()
        removed.append(str(path))
    return removed


class DeploymentArtifacts:
    def __init__(self, state, environment, run, read_private, write, source_parent=SOURCE_PARENT):
        self.state, self.environment = state, environment
        self.run, self.read_private, self.write = run, read_private, write
        self.source_parent = source_parent
        self.path = state / 'artifacts.json'
        self.releases = json.loads(read_private(self.path)) if self.path.exists() else []
        for release in self.releases:
            if not re.fullmatch(r'[0-9a-f]{32}', release['id']):
                raise ValueError('部署产物记录损坏。')
            if release['managed_image'] and release['image'] != 'tavro-auth:' + release['id']:
                raise ValueError('受管镜像标签与发布记录不一致。')
            if release.get('builder') not in (None, 'tavro-auth-' + release['id']):
                raise ValueError('构建器与发布记录不一致。')

    def save(self):
        self.write(self.path, json.dumps(self.releases, indent=2) + '\n')

    def command(self, label, command, capture=False):
        return self.run(label, command, self.environment, capture)

    def register(self, root, image=None):
        release_id = uuid.uuid4().hex
        source = None
        if root.parent == self.source_parent:
            source = str(owned_source(root, self.state, self.read_private, self.source_parent))
        release = {'id': release_id, 'image': image or 'tavro-auth:' + release_id,
                   'managed_image': image is None, 'source': source, 'status': 'pending',
                   'builder': None, 'image_id': None}
        self.releases.append(release)
        self.save()
        return release

    def build(self, release, root, dockerfile):
        builder = 'tavro-auth-' + release['id']
        self.command('检查 Buildx', ['docker', 'buildx', 'version'])
        release['builder'] = builder
        self.save()
        self.command('创建本次部署的独立构建器',
                     ['docker', 'buildx', 'create', '--name', builder, '--driver', 'docker-container'])
        try:
            self.command('构建账号服务镜像', ['docker', 'buildx', 'build', '--builder', builder,
                         '--load', '--tag', release['image'], '--label', OWNER_LABEL + '=' + str(self.state),
                         '--label', RELEASE_LABEL + '=' + release['id'], '--file', str(dockerfile), str(root)])
        finally:
            self.command('删除本次构建器及其缓存', ['docker', 'buildx', 'rm', builder])
            release['builder'] = None
            self.save()

    def observe_image(self, release):
        release['image_id'] = self.command('记录发布镜像', ['docker', 'image', 'inspect',
                                            '--format', '{{.Id}}', release['image']], True)
        self.save()

    def containers(self):
        ids = self.command('检查所有容器的镜像和源码引用', ['docker', 'ps', '--all', '--quiet'], True)
        if not ids:
            return []
        template = '{"image":{{json .Image}},"mounts":{{json .Mounts}},"labels":{{json .Config.Labels}}}'
        output = self.command('保护仍被容器使用的产物',
                              ['docker', 'inspect', '--format', template, *ids.splitlines()], True)
        return [json.loads(line) for line in output.splitlines()]

    def source_in_use(self, source, containers):
        for container in containers:
            labels = container['labels'] or {}
            paths = [mount.get('Source', '') for mount in container['mounts']]
            paths += [labels.get('com.docker.compose.project.working_dir', '')]
            paths += labels.get('com.docker.compose.project.config_files', '').split(',')
            if any(path == source or path.startswith(source + '/') for path in paths):
                return True
        return False

    def remove_image(self, release, inventory, containers, report):
        reference = release['image']
        if not release['managed_image'] or reference not in inventory:
            return True
        template = '{"id":{{json .Id}},"labels":{{json .Config.Labels}}}'
        info = json.loads(self.command('核对待删除镜像的发布归属',
                          ['docker', 'image', 'inspect', '--format', template, reference], True))
        labels = info['labels'] or {}
        if (labels.get(OWNER_LABEL) != str(self.state) or labels.get(RELEASE_LABEL) != release['id']
                or release['image_id'] not in (None, info['id'])):
            raise ValueError('拒绝删除归属或摘要已变化的镜像：' + reference)
        active = self.command('再次检查待删镜像的容器引用',
                              ['docker', 'ps', '--all', '--quiet', '--filter', 'ancestor=' + info['id']], True)
        if active or any(container['image'] == info['id'] for container in containers):
            report['in_use'].append(reference)
            return False
        self.command('删除过期账号镜像 ' + reference, ['docker', 'image', 'rm', reference])
        report['images'].append(reference)
        return True

    def cleanup(self, release, project, keep_releases=KEEP_RELEASES, keep_backups=KEEP_BACKUPS):
        if keep_releases < 2 or keep_backups < 1:
            raise ValueError('至少保留 2 个成功版本和 1 份备份。')
        release['status'] = 'ready'
        self.save()
        protected = retained_releases(self.releases, keep_releases)
        protected_ids = {entry['id'] for entry in protected}
        images = {entry['image'] for entry in protected}
        sources = {entry['source'] for entry in protected if entry['source']}
        containers = self.containers()
        inventory = set(self.command('读取本机镜像标签', ['docker', 'image', 'ls',
                            '--format', '{{.Repository}}:{{.Tag}}'], True).splitlines())
        report = {'status': 'running', 'images': [], 'sources': [], 'backups': [],
                  'builders': [], 'in_use': [], 'keep_releases': keep_releases, 'keep_backups': keep_backups}
        for old in list(self.releases):
            if old['id'] in protected_ids:
                continue
            if old['builder']:
                builders = self.command('检查遗留构建器', ['docker', 'buildx', 'ls', '--format', '{{.Name}}'], True).splitlines()
                if old['builder'] in builders:
                    self.command('回收中断部署遗留的专属构建器', ['docker', 'buildx', 'rm', old['builder']])
                    report['builders'].append(old['builder'])
                old['builder'] = None
                self.save()
            image_done = (not old['managed_image'] if old['image'] in images
                          else self.remove_image(old, inventory, containers, report))
            source_done = True
            if old['source'] and old['source'] not in sources:
                source = Path(old['source'])
                if self.source_in_use(str(source), containers):
                    report['in_use'].append(str(source))
                    source_done = False
                elif source.exists() or source.is_symlink():
                    owned_source(source, self.state, self.read_private, self.source_parent)
                    if not shutil.rmtree.avoids_symlink_attacks:
                        raise ValueError('当前 Python 不支持安全删除源码目录。')
                    shutil.rmtree(source)
                    report['sources'].append(str(source))
            if image_done and source_done:
                self.releases.remove(old)
                self.save()
        report['backups'] = prune_backups(self.state, project, keep_backups, self.read_private)
        report['status'] = 'complete'
        return report
