import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { resetDeferredStartupRegistryForTests } from '../../../../src/main/startup/deferred-startup-task.ts'
import {
  createFixture,
  installFixturePath,
  startProcessSampler
} from './plugin-marketplace-throttle-fixture.ts'
import { runScenarios, type Mode } from './plugin-marketplace-throttle-scenarios.ts'

const root = resolve(import.meta.dirname, '../../../..')
const outIndex = process.argv.indexOf('--out')
const modeIndex = process.argv.indexOf('--mode')
const mode: Mode = modeIndex !== -1 && process.argv[modeIndex + 1] === 'before' ? 'before' : 'after'
const outPath =
  outIndex !== -1 && process.argv[outIndex + 1]
    ? resolve(process.argv[outIndex + 1]!)
    : join(root, 'docs/reports/assets/2026-12-15-perf2-p1-plugin-fetch-throttle/benchmark.json')
const TTL_MS = 6 * 60 * 60 * 1000

async function main(): Promise<void> {
  const workRoot = mkdtempSync(join(tmpdir(), 'tavro-plugin-marketplace-throttle-'))
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    const { shimDir, gitLogPath } = createFixture(workRoot)
    const restorePath = installFixturePath(shimDir, gitLogPath)
    try {
      const scenarios = await runScenarios({
        mode,
        workRoot,
        gitLogPath,
        startSampler: startProcessSampler
      })
      const report = {
        generatedAt: new Date().toISOString(),
        mode,
        node: process.version,
        platform: `${process.platform}-${process.arch}`,
        loadavg: loadavg(),
        fixture: {
          paddingBytes: 1024 * 1024,
          smallFiles: 300,
          realGit: true,
          urlRewriteShim: true,
          ttlMs: TTL_MS
        },
        scenarios
      }
      mkdirSync(dirname(outPath), { recursive: true })
      writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`)
      console.log(JSON.stringify(report, null, 2))
    } finally {
      restorePath()
    }
  } finally {
    console.warn = originalWarn
    resetDeferredStartupRegistryForTests()
    rmSync(workRoot, { recursive: true, force: true })
  }
}

await main()
