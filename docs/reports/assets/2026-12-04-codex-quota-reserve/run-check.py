"""Reuse the repository's bounded verification runner and retain this delivery's evidence."""
from pathlib import Path
import runpy

evidence = Path(__file__).resolve().parent
runner = runpy.run_path(str(evidence.parent / '2026-11-28-bots-workbuddy/verify-command.py'))
runner['main'].__globals__['EVIDENCE'] = evidence
runner['main'].__globals__['ENVIRONMENT'] = {'TAVRO_BACKGROUND_LAUNCH': '1'}
raise SystemExit(runner['main']())
