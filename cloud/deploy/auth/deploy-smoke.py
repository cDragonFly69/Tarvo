"""Run the real deployment entry twice against isolated Docker resources."""

import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tarfile
import tempfile
import uuid


ROOT = Path(__file__).resolve().parents[3]
image = sys.argv[1] if len(sys.argv) > 1 else None
project = 'tavro-auth-deploy-smoke-' + uuid.uuid4().hex[:10]
environment = os.environ.copy()
environment.update(AUTH_ORIGIN='https://login.example.test', WORKOS_CLIENT_ID='client_deploy_smoke',
                   WORKOS_API_KEY=secrets.token_urlsafe(32),
                   AUTH_SESSION_KEY='literal$NOT_EXPANDED#' + secrets.token_urlsafe(32))

with tempfile.TemporaryDirectory(prefix='tavro-deploy-smoke-') as directory:
    state = Path(directory)
    command = ['bash', str(ROOT / 'deploy.sh'), '--target', 'local', '--non-interactive',
               '--state-dir', directory, '--project', project, '--proxy', 'external',
               '--http-port', '0', '--skip-public-check']
    if image:
        command += ['--image', image]
    compose = ['docker', 'compose', '--project-name', project, '--env-file', os.devnull,
               '--file', str(ROOT / 'cloud/deploy/auth/compose.yaml'),
               '--file', str(ROOT / 'cloud/deploy/auth/compose.script.yaml')]
    environment.update(AUTH_ENV_FILE=str(state / 'auth.env'), AUTH_IMAGE=image or 'tavro-auth:local', AUTH_HTTP_PORT='0',
                       AUTH_DEPLOY_STATE=directory)
    try:
        if image:
            initial_bad = subprocess.run(command + ['--origin', 'http://login.example.test'], env=environment)
            assert initial_bad.returncode != 0 and not (state / 'auth.env').exists()
        subprocess.run(command, env=environment, check=True)
        before = (state / 'auth.env').read_bytes()
        result = json.loads((state / 'last-result.json').read_text())
        image = result['image']
        environment['AUTH_IMAGE'] = image
        assert result['status'] == 'local-ready' and result['oauth_verified'] is False
        assert (state / 'auth.env').stat().st_mode & 0o777 == 0o600
        subprocess.run(compose + ['exec', '-T', 'auth', 'node', '--input-type=module', '-e', '''
            import assert from 'node:assert/strict';
            import { randomBytes, createHash } from 'node:crypto';
            import { writeFileSync } from 'node:fs';
            assert.ok(process.env.AUTH_SESSION_KEY.startsWith('literal$NOT_EXPANDED#'));
            const random = () => randomBytes(32).toString('base64url');
            const response = await fetch('http://127.0.0.1:8080/v1/server-sign-in/requests', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ clientId: 'tavro-server', localProfileId: 'deploy-smoke',
                codeChallengeMethod: 'S256', codeChallenge: createHash('sha256').update(random()).digest('base64url'),
                state: random(), nonce: random(), scope: 'openid profile email offline_access',
                machineLabel: 'Deployment smoke', machinePlatform: 'linux' }) });
            assert.equal(response.status, 201);
            const {requestId, claimToken} = await response.json();
            writeFileSync('/var/lib/tavro-auth/deploy-smoke-claim.json', JSON.stringify({requestId, claimToken}));
        '''], env=environment, check=True)
        # The saved settings must suffice for a later invocation from another shell.
        repeat = ['bash', str(ROOT / 'deploy.sh'), '--non-interactive', '--state-dir', directory,
                  '--image', image, '--skip-public-check']
        clean = environment.copy()
        for key in ('AUTH_ORIGIN', 'WORKOS_CLIENT_ID', 'WORKOS_API_KEY', 'AUTH_SESSION_KEY'):
            clean.pop(key, None)
        subprocess.run(repeat, env=clean, check=True)
        assert (state / 'auth.env').read_bytes() == before
        result = json.loads((state / 'last-result.json').read_text())
        assert result['status'] == 'local-ready' and Path(result['backup']).stat().st_size > 0
        with tarfile.open(result['backup']) as archive:
            assert archive.extractfile('./auth.sqlite').read(16) == b'SQLite format 3\x00'
        assert ('AUTH_SESSION_KEY=' + environment['AUTH_SESSION_KEY']) in Path(result['backup']).with_suffix('.env').read_text()
        subprocess.run(compose + ['exec', '-T', 'auth', 'node', '--input-type=module', '-e', '''
            import assert from 'node:assert/strict';
            import { readFileSync } from 'node:fs';
            const body = readFileSync('/var/lib/tavro-auth/deploy-smoke-claim.json', 'utf8');
            const response = await fetch('http://127.0.0.1:8080/v1/server-sign-in/requests/poll', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
            assert.equal(response.status, 200);
            assert.equal((await response.json()).status, 'pending');
        '''], env=environment, check=True)
        original_container = result['container']
        saved_artifacts = json.loads((state / 'artifacts.json').read_text())
        # Invoke the real server validator with an invalid production origin.
        bad = subprocess.run(repeat + ['--origin', 'http://login.example.test'], env=clean)
        assert bad.returncode != 0
        assert (state / 'auth.env').read_bytes() == before
        assert json.loads((state / 'last-result.json').read_text())['status'] == 'failed'
        observed = subprocess.check_output(compose + ['ps', '--quiet', 'auth'], env=environment, text=True).strip()
        assert observed == original_container
        assert [entry for entry in json.loads((state / 'artifacts.json').read_text()) if entry['status'] == 'ready'] == [entry for entry in saved_artifacts if entry['status'] == 'ready']
        subprocess.run(compose + ['exec', '-T', 'auth', 'node', 'src/healthcheck.mjs'], env=environment, check=True)
        with tempfile.TemporaryDirectory(prefix='tavro-deploy-other-') as other:
            conflict = subprocess.run(repeat + ['--state-dir', other, '--project', project], env=clean)
            assert conflict.returncode != 0
        saved = state / 'saved-auth.env'
        (state / 'auth.env').rename(saved)
        try:
            missing = subprocess.run(repeat, env=clean)
            assert missing.returncode != 0 and not (state / 'auth.env').exists()
        finally:
            saved.rename(state / 'auth.env')
        for _ in range(3):
            subprocess.run(repeat, env=clean, check=True)
        result = json.loads((state / 'last-result.json').read_text())
        assert result['cleanup']['status'] == 'complete'
        assert len(result['cleanup']['backups']) == 1
        assert len(list((state / 'backups').glob('*.tar.gz'))) == 3
        assert len(list((state / 'backups').iterdir())) == 9
        assert (state / 'auth.env').read_bytes() == before
        subprocess.run(compose + ['exec', '-T', 'auth', 'node', 'src/healthcheck.mjs'], env=environment, check=True)
        print('PASS: initial deployment, repeat configuration, literal credentials, valid database and key backup, approval persistence, invalid-config rejection with old service healthy, foreign-resource and missing-key rejection', flush=True)
        print('PASS: successful deployment triggers backup retention; latest 3 complete backups and active credentials remain', flush=True)
    finally:
        subprocess.run(compose + ['down', '--volumes', '--remove-orphans'], env=environment, check=True)
        if (state / 'artifacts.json').exists():
            for entry in json.loads((state / 'artifacts.json').read_text()):
                if entry['managed_image'] and entry['image_id']:
                    subprocess.run(['docker', 'image', 'rm', entry['image']], check=True)
        print('CLEANUP: isolated deployment containers, network, volume and temporary configuration removed', flush=True)
