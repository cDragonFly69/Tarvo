import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { runProcess } = require('@tavro/process-host')
const evidence = import.meta.dirname
const probe = fileURLToPath(new URL('../2026-12-06-google-account-avatar/', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tavro-probe-startup-check-'))
const environment = { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
delete environment.ELECTRON_RUN_AS_NODE
const records = []
const receiptPath = join(evidence, 'dependency-check.json')

async function run(name, program, args) {
  const result = await runProcess({
    program,
    args,
    cwd: temporary,
    env: environment,
    timeoutMs: 25_000,
    detached: process.platform !== 'win32',
    terminationBarrier: 'wait-for-posix-group'
  })
  records.push({ name, ...result })
  assert.equal(result.timedOut, false, `${name} timed out`)
  return result
}

try {
  await rm(receiptPath, { force: true })
  const success = await run('bundled-dependencies', process.execPath, [
    join(probe, 'run-live-profile.mjs'),
    receiptPath,
    '--check-dependencies'
  ])
  assert.equal(success.code, 0, success.stderr)
  assert.match(success.stdout, /"temporaryRemoved":true/)
  assert.deepEqual(JSON.parse(await readFile(receiptPath, 'utf8')), {
    readOnly: true,
    realGoogleRequest: false,
    credentialRead: false,
    dependencyCheckOnly: true,
    dependenciesLoaded: true,
    windowCount: 0,
    passed: true
  })

  const bootstrap = join(temporary, 'live-profile-bootstrap.cjs')
  await copyFile(join(probe, 'live-profile-bootstrap.cjs'), bootstrap)
  await mkdir(join(temporary, 'user-data'))
  await writeFile(join(temporary, 'live-profile.cjs'), "require('@tavro/process-host')\n")
  assert.throws(() => createRequire(bootstrap).resolve('@tavro/process-host'), {
    code: 'MODULE_NOT_FOUND'
  })
  const failure = await run('missing-module-exits-with-error', require('electron'), [bootstrap])
  assert.equal(failure.code, 1)
  assert.match(failure.stderr, /Cannot find module '@tavro\/process-host'/)
  console.log('Bundled startup and missing-module failure checks passed.')
} finally {
  await rm(temporary, { recursive: true, force: true })
  await writeFile(
    join(evidence, 'startup-results.json'),
    `${JSON.stringify({ records, temporaryRemoved: true }, null, 2)}\n`
  )
}
