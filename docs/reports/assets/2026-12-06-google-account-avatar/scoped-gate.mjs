// Reuse the repository's disposable comparison gate, scoped to this task's before-images.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const baseline = process.argv[2]
assert.ok(baseline, 'Expected baseline directory')
let script = await readFile(
  new URL('../2026-11-29-project-context/scoped-gate.mjs', import.meta.url),
  'utf8'
)
const begin = script.indexOf('const beforeRoot =')
const end = script.indexOf('const temporary =', begin)
assert.ok(begin !== -1 && end > begin)
script = `${script.slice(0, begin)}const beforeRoot = ${JSON.stringify(baseline)}\nconst files = JSON.parse(readFileSync(path.join(beforeRoot, 'changed-files.json'), 'utf8'))\n${script.slice(end)}`
script = script.replace(
  'const evidence = import.meta.dirname',
  `const evidence = ${JSON.stringify(import.meta.dirname)}`
)
script = script.replaceAll('project-context', 'google-account-avatar')
script = script.replace(
  "spawnSync('pnpm', ['check:changed'",
  "spawnSync('timeout', ['900', '/private/tmp/dravion-orca-toolchain/node_modules/@pnpm/exe.darwin-arm64/pnpm', 'check:changed'"
)
script = script.replace("'--timeout=900'", "'--timeout=1'")
await import(`data:text/javascript;base64,${Buffer.from(script).toString('base64')}`)
