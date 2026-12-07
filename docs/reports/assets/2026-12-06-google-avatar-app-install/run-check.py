"""Reuse the bounded delivery runner without changing the user's profile."""
from pathlib import Path
import runpy

evidence = Path(__file__).resolve().parent
runner = runpy.run_path(str(evidence.parent / '2026-11-28-bots-workbuddy/verify-command.py'))
runner['main'].__globals__.update({
    'ROOT': evidence.parents[3],
    'EVIDENCE': evidence,
    'ENVIRONMENT': {
        'TAVRO_BACKGROUND_LAUNCH': '1',
        'DEVELOPER_DIR': '/Applications/Xcode.app/Contents/Developer',
    },
})
raise SystemExit(runner['main']())
