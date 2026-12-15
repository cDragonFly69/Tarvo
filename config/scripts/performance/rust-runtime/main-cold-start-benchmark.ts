import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createBenchmarkDatabase } from './main-cold-start-fixture.ts'
import {
  measurePersistentSession,
  releaseBinaryPath as binary,
  verifyParity,
  verifyPluginDeferral,
  verifySpawnCounts
} from './main-cold-start-verify.ts'

const root = resolve(import.meta.dirname, '../../../..')
const childPath = join(import.meta.dirname, 'main-cold-start-child.ts')
const tsx = join(root, 'node_modules/.bin/tsx')
const outIndex = process.argv.indexOf('--out')
const outPath =
  outIndex !== -1 && process.argv[outIndex + 1]
    ? resolve(process.argv[outIndex + 1]!)
    : join(root, 'docs/reports/assets/2026-12-15-rust-perf-main-cold-start/benchmark.json')

function runChild(arm: string, dbPath: string): Record<string, unknown> {
  const result = spawnSync(
    tsx,
    ['--conditions=tavro-source', childPath, '--arm', arm, '--db', dbPath, '--binary', binary],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 240_000,
      env: {
        ...process.env,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --expose-gc`.trim(),
        TAVRO_RUST_RUNTIME_PATH: binary
      }
    }
  )
  if (result.status !== 0) {
    throw new Error(`benchmark arm ${arm} failed (${String(result.status)}): ${result.stderr}`)
  }
  const lines = result.stdout
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{'))
  const last = lines.at(-1)
  if (!last) {
    throw new Error(`benchmark arm ${arm} emitted no JSON: ${result.stdout}`)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: child emits one JSON result object.
  return JSON.parse(last) as Record<string, unknown>
}

async function main(): Promise<void> {
  const binaryHash = createHash('sha256').update(readFileSync(binary)).digest('hex')
  const capabilities = spawnSync(binary, ['capabilities'], { encoding: 'utf8', timeout: 5_000 })
  const capabilityJson = JSON.parse(capabilities.stdout) as { implemented: string[] }
  const workRoot = mkdtempSync(join(tmpdir(), 'tavro-main-cold-start-bench-'))
  try {
    const fixture = createBenchmarkDatabase(workRoot)
    const parity = verifyParity(fixture.dbPath)
    const arms = [
      'baseline-records',
      'ts-list-page',
      'rust-list-page',
      'ts-list-all',
      'rust-list-all',
      'ts-changes',
      'rust-changes',
      'handshake-separate',
      'handshake-batch'
    ]
    const results = Object.fromEntries(arms.map((arm) => [arm, runChild(arm, fixture.dbPath)]))
    const persistentSession = await measurePersistentSession(fixture.dbPath)
    const spawnCounts = await verifySpawnCounts(workRoot)
    const pluginDeferral = await verifyPluginDeferral(workRoot)
    const report = {
      generatedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      loadavg: loadavg(),
      binary: { path: binary, sha256: binaryHash },
      capabilities: {
        total: capabilityJson.implemented.length,
        unique: new Set(capabilityJson.implemented).size,
        sessionDomainList: capabilityJson.implemented.includes('session.domain-list'),
        desktopStartupHandshake: capabilityJson.implemented.includes('desktop.startup-handshake')
      },
      fixture: { sessions: fixture.count, dbPath: fixture.dbPath },
      parity,
      persistentSession,
      sessionBenchmark: {
        baselineRecords: results['baseline-records'],
        tsListPage: results['ts-list-page'],
        rustListPage: results['rust-list-page'],
        tsListAll: results['ts-list-all'],
        rustListAll: results['rust-list-all'],
        tsChanges: results['ts-changes'],
        rustChanges: results['rust-changes']
      },
      handshakeBenchmark: {
        separate: results['handshake-separate'],
        batch: results['handshake-batch']
      },
      spawnCountVerification: spawnCounts,
      pluginDeferralVerification: pluginDeferral
    }
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`)
    writeFileSync(
      join(dirname(outPath), 'capabilities.json'),
      `${JSON.stringify(capabilityJson, null, 2)}\n`
    )
    console.log(
      JSON.stringify({ outPath, binaryHash, parity, pluginDeferral, spawnCounts }, null, 2)
    )
  } finally {
    rmSync(workRoot, { recursive: true, force: true })
  }
}

await main()
