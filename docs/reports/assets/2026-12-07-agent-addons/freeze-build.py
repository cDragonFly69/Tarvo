"""Capture the exact build inputs and installed version before packaging."""
import hashlib
import json
from pathlib import Path
import plistlib

root = Path.cwd()
evidence = Path(__file__).resolve().parent
sources = [
    'src/cli/skills/bundled-skill-install-command.ts',
    'src/main/skills/bundled-skill-install/bundled-skill-installation.ts',
    'src/shared/mcp-servers/mcp-server-catalog.ts',
    'src/renderer/src/components/settings/mcp-servers/McpServersAddDialog.tsx',
    'src/renderer/src/components/bots/apps/BotAppBrandLogo.tsx',
    'src/renderer/src/components/skills/SkillsPage.tsx',
    'src/renderer/src/components/skills/catalog/FeaturedSkillCatalog.tsx',
    'src/main/skills/bundled-skill-install/bundled-skill-sources.ts',
    'resources/skills/current-manifest.json',
    'skills/gemini-frontend-design/SKILL.md',
]
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
files = {}
for directory in ('out/main', 'out/preload', 'out/renderer', 'out/cli', 'out/shared', 'out/mobile-web', 'resources/licenses'):
    for file in sorted((root / directory).rglob('*')):
        if file.is_file() and file.suffix != '.map' and '.vite' not in file.parts and not file.name.endswith('.test.js'):
            files[str(file.relative_to(root))] = digest(file)
record = {'files': files, 'sources': {name: digest(root / name) for name in sources}}
(evidence / 'build-manifest.json').write_text(json.dumps(record, indent=2) + '\n')
app = Path('/Applications/Tavro.app')
info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
(evidence / 'installed-before.json').write_text(json.dumps({
    'version': info['CFBundleShortVersionString'],
    'sha256': digest(app / 'Contents/Resources/app.asar'),
}, indent=2) + '\n')
print(json.dumps({'frozenFiles': len(files), 'sources': len(sources)}))
