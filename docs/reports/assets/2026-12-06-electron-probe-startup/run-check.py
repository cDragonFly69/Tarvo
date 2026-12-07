"""Record bounded startup checks with the existing repository evidence writer."""
from pathlib import Path
import runpy

evidence = Path(__file__).resolve().parent
runner = runpy.run_path(str(evidence.parent / '2026-11-28-bots-workbuddy/verify-command.py'))
runner['main'].__globals__['EVIDENCE'] = evidence
runner['main'].__globals__['ENVIRONMENT'] = {
    'TAVRO_BACKGROUND_LAUNCH': '1',
    'PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN': 'false',
}
raise SystemExit(runner['main']())
