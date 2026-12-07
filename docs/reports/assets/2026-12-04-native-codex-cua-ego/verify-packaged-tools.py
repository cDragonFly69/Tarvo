"""Check bundled guides and license with the signed app's CLI, without a model or GUI."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

evidence = Path(__file__).resolve().parent
root = evidence.parents[3]
app = Path(sys.argv[1]).resolve()
resources = app / 'Contents/Resources'
launcher = resources / 'bin/tavro'
record = {'passed': False, 'app': str(app), 'modelRequests': 0, 'guiLaunches': 0}
try:
    with tempfile.TemporaryDirectory(prefix='tavro-packaged-tools-') as profile:
        environment = {key: value for key, value in os.environ.items()
                       if key not in ('TAVRO_CLI_COMMAND', 'TAVRO_CLI_HANDOFF', 'TAVRO_CLI_CWD')}
        environment.update({'TAVRO_BACKGROUND_LAUNCH': '1', 'TAVRO_USER_DATA_PATH': profile})

        def cli(*arguments):
            result = subprocess.run([str(launcher), *arguments], cwd=profile, env=environment,
                                    capture_output=True, text=True, timeout=60, check=True)
            return result.stdout

        listed = json.loads(cli('skills', 'list', '--json'))
        topics = {topic['name'] for topic in listed['topics']}
        guides = {}
        for name in ('cua-driver', 'ego-browser'):
            assert name in topics, f'Packaged CLI does not list {name}'
            actual = cli('skills', 'get', name).strip()
            expected = (root / 'skills' / name / 'SKILL.md').read_text().strip()
            assert actual == expected, f'Packaged guide differs: {name}'
            guides[name] = hashlib.sha256(actual.encode()).hexdigest()
        record['skills'] = guides
        license_path = resources / 'app.asar.unpacked/resources/licenses/ego-lite/LICENSE'
        expected_license = (root / 'resources/licenses/ego-lite/LICENSE').read_bytes()
        assert license_path.read_bytes() == expected_license
        record['egoLicenseSha256'] = hashlib.sha256(expected_license).hexdigest()
        record['passed'] = True
except Exception as error:
    record['failure'] = str(error)
    raise
finally:
    (evidence / 'packaged-tools.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps(record))
