"""Critical credential and source-transfer boundaries; no Docker mocks."""

import importlib.util
import base64
import hashlib
import json
from pathlib import Path
import tempfile
import subprocess
import sys
import unittest
import uuid


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


deploy = load('deploy', 'deploy.py')
source = load('deploy_source', 'deploy-source.py')
artifacts = load('deploy_artifacts', 'deploy-artifacts.py')


class DeploymentBoundaries(unittest.TestCase):
    def test_credentials_round_trip_without_shell_evaluation(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'auth.env'
            values = {'AUTH_SESSION_KEY': '$NOT_AN_ENV_VAR # literal "quote" \\backslash',
                      'WORKOS_API_KEY': '$(do-not-run)`do-not-run`'}
            deploy.atomic_write(path, deploy.env_text(values))
            self.assertEqual(deploy.read_env(path), values)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                deploy.read_env(path)

    def test_symlink_and_multiline_secrets_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'original'
            link = Path(directory) / 'link'
            deploy.atomic_write(path, 'KEEP=original\n')
            link.symlink_to(path)
            with self.assertRaises(ValueError):
                deploy.atomic_write(link, 'KEEP=changed\n')
            with self.assertRaises(OSError):
                deploy.read_env(link)
            self.assertEqual(path.read_text(), 'KEEP=original\n')
            with self.assertRaises(ValueError):
                deploy.env_text({'WORKOS_API_KEY': 'one\nANOTHER_KEY=two'})

    def test_upload_excludes_private_files_and_rejects_source_symlink(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for relative in source.SOURCE_FILES:
                path = root / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('public source')
            (root / '.env').write_text('secret')
            (root / 'cloud/apps/auth/auth.sqlite').write_text('private data')
            payload = source.source_payload(root)
            paths = {item['path'] for item in json.loads(payload)}
            self.assertNotIn('.env', paths)
            self.assertNotIn('cloud/apps/auth/auth.sqlite', paths)
            target = root / 'LICENSE'
            target.unlink()
            target.symlink_to(root / '.env')
            with self.assertRaises(ValueError):
                source.source_payload(root)

    def test_receiver_checks_paths_and_contents_before_writing(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            command = [sys.executable, '-c', source.RECEIVE_SOURCE, str(parent / 'received')]
            content = b'public source'
            item = {'path': 'cloud/apps/auth/src/app.mjs',
                    'data': base64.b64encode(content).decode(),
                    'sha256': hashlib.sha256(content).hexdigest()}
            received = subprocess.run(command, input=json.dumps([item]), text=True,
                                      capture_output=True, check=True)
            self.assertEqual((Path(received.stdout.strip()) / item['path']).read_bytes(), content)
            received_root = Path(received.stdout.strip())
            self.assertEqual(received_root.stat().st_mode & 0o777, 0o700)
            self.assertEqual((received_root / item['path']).stat().st_mode & 0o777, 0o644)
            self.assertEqual((received_root / item['path']).parent.stat().st_mode & 0o777, 0o755)
            for changes in ({'path': '../../escape'}, {'sha256': '0' * 64}):
                invalid = subprocess.run(command, input=json.dumps([{**item, **changes}]),
                                         text=True, capture_output=True)
                self.assertNotEqual(invalid.returncode, 0)
            self.assertFalse((parent / 'escape').exists())
            self.assertEqual(len(list((parent / 'received').iterdir())), 1)

    def test_custom_source_directory_keeps_ownership_and_rejects_shared_or_symlink_roots(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory).resolve()
            state = parent / 'state'
            state.mkdir(mode=0o700)
            sources = parent / 'data-volume' / 'sources'
            command = [sys.executable, '-c', source.RECEIVE_SOURCE, str(sources), str(state)]
            received = subprocess.run(command, input='[]', text=True, capture_output=True, check=True)
            root = Path(received.stdout.strip())
            registry = artifacts.DeploymentArtifacts(state, {}, deploy.run, deploy.read_private,
                                                     deploy.atomic_write, sources)
            release = registry.register(root)
            self.assertEqual(release['source'], str(root))
            self.assertEqual(artifacts.owned_source(root, state, deploy.read_private, sources), root)
            sources.chmod(0o755)
            refused = subprocess.run(command, input='[]', text=True, capture_output=True)
            self.assertNotEqual(refused.returncode, 0)
            sources.chmod(0o700)
            link = parent / 'source-link'
            link.symlink_to(sources, target_is_directory=True)
            refused = subprocess.run([*command[:3], str(link), str(state)], input='[]',
                                     text=True, capture_output=True)
            self.assertNotEqual(refused.returncode, 0)
            self.assertEqual(list(sources.iterdir()), [root])

    def test_retention_keeps_two_successful_versions_despite_failed_attempts(self):
        releases = [{'id': str(index), 'image': str(index), 'status': status}
                    for index, status in enumerate(('ready', 'ready', 'failed', 'ready', 'pending'))]
        self.assertEqual([entry['id'] for entry in artifacts.retained_releases(releases, 2)], ['3', '1'])
        releases.append({'id': '5', 'image': '3', 'status': 'ready'})
        self.assertEqual([entry['id'] for entry in artifacts.retained_releases(releases, 2)], ['5', '1'])

    def test_source_cleanup_rejects_unowned_paths_and_symlinks(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory).resolve()
            state = parent / 'state'
            snapshot = parent / str(uuid.uuid4())
            snapshot.mkdir()
            marker = snapshot / artifacts.SOURCE_MARKER
            deploy.atomic_write(marker, json.dumps({'state': str(state), 'id': snapshot.name}))
            self.assertEqual(artifacts.owned_source(snapshot, state, deploy.read_private, parent), snapshot)
            with self.assertRaises(ValueError):
                artifacts.owned_source(snapshot, parent / 'other', deploy.read_private, parent)
            link = parent / str(uuid.uuid4())
            link.symlink_to(snapshot, target_is_directory=True)
            with self.assertRaises(ValueError):
                artifacts.owned_source(link, state, deploy.read_private, parent)
            with self.assertRaises(ValueError):
                artifacts.owned_source(parent, state, deploy.read_private, parent)
            self.assertTrue(marker.is_file())

    def test_backup_retention_preserves_latest_sets_and_unrelated_files(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory).resolve()
            parent = state / 'backups'
            parent.mkdir()
            paths = []
            for index in range(5):
                path = parent / f'2026120700000{index}-abcdef.tar.gz'
                deploy.atomic_write(path, 'backup')
                deploy.atomic_write(path.with_suffix('.env'), 'PRIVATE=data')
                deploy.atomic_write(path.with_suffix('.json'), json.dumps({'project': 'test'}))
                paths.append(path)
            unrelated = parent / 'manual-backup.tar.gz'
            unrelated.write_text('keep')
            removed = artifacts.prune_backups(state, 'test', 3, deploy.read_private)
            self.assertEqual(set(removed), {str(path) for path in paths[:2]})
            for path in paths[2:]:
                self.assertTrue(path.exists() and path.with_suffix('.env').exists() and path.with_suffix('.json').exists())
            self.assertTrue(unrelated.exists())
            paths[2].unlink()
            paths[2].symlink_to(unrelated)
            with self.assertRaises(ValueError):
                artifacts.prune_backups(state, 'test', 1, deploy.read_private)
            self.assertEqual(unrelated.read_text(), 'keep')


if __name__ == '__main__':
    unittest.main()
