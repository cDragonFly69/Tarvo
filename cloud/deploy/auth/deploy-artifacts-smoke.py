"""Exercise deletion boundaries with real Docker images, builders and source snapshots."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import uuid


spec = importlib.util.spec_from_file_location('deploy', Path(__file__).with_name('deploy.py'))
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)
artifacts = deploy.companion('deploy-artifacts.py')
source = deploy.companion('deploy-source.py')
environment = os.environ.copy()
images, containers, builders = [], [], []


def docker(*arguments):
    return subprocess.check_output(['docker', *arguments], text=True).strip()


with tempfile.TemporaryDirectory(prefix='tavro-artifact-smoke-') as directory:
    state = Path(directory).resolve()
    parent = state / 'sources'
    manager = artifacts.DeploymentArtifacts(state, environment, deploy.run, deploy.read_private,
                                            deploy.atomic_write, parent)

    def create_release():
        received = subprocess.run(['python3', '-B', '-c', source.RECEIVE_SOURCE, str(parent), str(state)],
                                  input='[]', text=True, capture_output=True, check=True)
        root = Path(received.stdout.strip())
        (root / 'artifact').write_text(uuid.uuid4().hex)
        (root / 'Dockerfile').write_text('FROM scratch\nCOPY artifact /artifact\nCMD ["/artifact"]\n')
        release = manager.register(root)
        images.append(release['image'])
        builders.append('tavro-auth-' + release['id'])
        return release, root

    def build(release, root):
        manager.build(release, root, root / 'Dockerfile')
        manager.observe_image(release)
        builder = 'tavro-auth-' + release['id']
        assert builder not in docker('buildx', 'ls', '--format', '{{.Name}}').splitlines()
        assert not docker('ps', '-aq', '--filter', 'name=buildx_buildkit_' + builder)
        assert not docker('volume', 'ls', '-q', '--filter', 'name=buildx_buildkit_' + builder)

    try:
        first, first_root = create_release()
        build(first, first_root)
        manager.cleanup(first, 'test')
        held = docker('create', '--label', 'com.docker.compose.project.config_files=' + str(first_root / 'compose.yaml'),
                      first['image'])
        containers.append(held)
        second, second_root = create_release()
        build(second, second_root)
        manager.cleanup(second, 'test')
        repeated = manager.register(second_root, second['image'])
        manager.observe_image(repeated)
        manager.cleanup(repeated, 'test')
        assert second in manager.releases
        failed, failed_root = create_release()
        build(failed, failed_root)
        failed['status'] = 'failed'
        manager.save()
        assert first_root.exists() and second_root.exists()
        assert docker('image', 'inspect', '--format', '{{.Id}}', first['image']) == first['image_id']
        current, current_root = create_release()
        build(current, current_root)
        # Reload the on-disk journal before deletion, as the next deployment does.
        manager = artifacts.DeploymentArtifacts(state, environment, deploy.run, deploy.read_private,
                                                deploy.atomic_write, parent)
        current = next(entry for entry in manager.releases if entry['id'] == current['id'])
        report = manager.cleanup(current, 'test')
        assert failed['image'] in report['images'] and str(failed_root) in report['sources']
        assert not failed_root.exists()
        assert first['image'] in report['in_use'] and str(first_root) in report['in_use']
        assert first_root.exists() and second_root.exists() and current_root.exists()
        docker('rm', held)
        containers.remove(held)
        report = manager.cleanup(current, 'test')
        assert first['image'] in report['images'] and str(first_root) in report['sources']
        assert not first_root.exists()
        assert docker('image', 'inspect', '--format', '{{.Id}}', second['image']) == second['image_id']
        assert docker('image', 'inspect', '--format', '{{.Id}}', current['image']) == current['image_id']
        assert {entry['image'] for entry in manager.releases} == {second['image'], current['image']}
        assert len(artifacts.retained_releases(manager.releases, 2)) == 2
        print('PASS: old and failed images/snapshots removed; current and previous success retained; stopped-container references protected and retried', flush=True)

        failed_build, failed_build_root = create_release()
        (failed_build_root / 'Dockerfile').write_text('FROM scratch\nCOPY missing /missing\n')
        try:
            manager.build(failed_build, failed_build_root, failed_build_root / 'Dockerfile')
            raise AssertionError('Invalid build should fail')
        except subprocess.CalledProcessError:
            pass
        failed_builder = 'tavro-auth-' + failed_build['id']
        assert failed_builder not in docker('buildx', 'ls', '--format', '{{.Name}}').splitlines()
        assert not docker('volume', 'ls', '-q', '--filter', 'name=buildx_buildkit_' + failed_builder)
        manager.cleanup(current, 'test')
        assert not failed_build_root.exists()
        print('PASS: build success and failure both remove isolated builder and its cache volume', flush=True)

        changed, changed_root = create_release()
        docker('tag', current['image'], changed['image'])
        manager.observe_image(changed)
        try:
            manager.cleanup(current, 'test')
            raise AssertionError('Mismatched release label should fail')
        except ValueError as error:
            assert '归属' in str(error)
        assert docker('image', 'inspect', '--format', '{{.Id}}', changed['image']) == current['image_id']
        assert changed_root.exists()
        print('PASS: moved or foreign-owned tags are rejected without deleting their image or snapshot', flush=True)
    finally:
        for container in containers:
            docker('rm', container)
        available = set(docker('buildx', 'ls', '--format', '{{.Name}}').splitlines())
        for builder in builders:
            if builder in available:
                docker('buildx', 'rm', builder)
        available = set(docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}').splitlines())
        for reference in images:
            if reference in available:
                docker('image', 'rm', reference)
        print('CLEANUP: test images, stopped containers, builders, cache volumes and source snapshots removed', flush=True)
