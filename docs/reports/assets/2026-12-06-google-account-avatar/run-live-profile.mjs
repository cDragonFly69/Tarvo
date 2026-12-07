import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createRequire, isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'

const PROBE_TIMEOUT_MS = 45_000
const require = createRequire(import.meta.url)
const { runProcess } = require('@tavro/process-host')
const { values, positionals } = parseArgs({
  options: { 'check-dependencies': { type: 'boolean', default: false } },
  allowPositionals: true
})
if (positionals.length !== 1) {
  throw new Error('Usage: node run-live-profile.mjs <receipt.json> [--check-dependencies]')
}

const output = resolve(positionals[0])
const sourceDirectory = import.meta.dirname
const temporary = await mkdtemp(join(tmpdir(), 'tavro-google-avatar-probe-'))
try {
  const bundle = await build({
    entryPoints: [join(sourceDirectory, 'verify-live-profile.ts')],
    outfile: join(temporary, 'live-profile.cjs'),
    bundle: true,
    packages: 'bundle',
    conditions: ['tavro-source'],
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    metafile: true,
    logLevel: 'silent'
  })
  const externalImports = [
    ...new Set(
      Object.values(bundle.metafile.outputs).flatMap((output) =>
        output.imports.filter((entry) => entry.external).map((entry) => entry.path)
      )
    )
  ]
  const missing = externalImports.filter((name) => name !== 'electron' && !isBuiltin(name))
  if (missing.length) {
    throw new Error(`Probe dependencies were left external: ${missing.join(', ')}`)
  }
  console.log(JSON.stringify({ externalImports }))

  const bootstrap = join(temporary, 'live-profile-bootstrap.cjs')
  await copyFile(join(sourceDirectory, 'live-profile-bootstrap.cjs'), bootstrap)
  await mkdir(join(temporary, 'user-data'))
  const environment = { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
  delete environment.ELECTRON_RUN_AS_NODE
  const result = await runProcess({
    program: require('electron'),
    args: [bootstrap, output, ...(values['check-dependencies'] ? ['--check-dependencies'] : [])],
    cwd: temporary,
    env: environment,
    timeoutMs: PROBE_TIMEOUT_MS,
    detached: process.platform !== 'win32',
    terminationBarrier: 'wait-for-posix-group'
  })
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  if (result.timedOut || result.code !== 0) {
    throw new Error(
      `Profile probe failed: code=${result.code}, signal=${result.signal}, timedOut=${result.timedOut}`
    )
  }
} finally {
  await rm(temporary, { recursive: true, force: true })
  console.log(JSON.stringify({ temporaryRemoved: true }))
}
