import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { runProcess } from '@tavro/process-host'
import { fetchAntigravityRateLimits } from '../../../../src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher'

const [command, output] = process.argv.slice(2)
assert.ok(command && output, 'Usage: tsx verify-cli-cache.mts <agy-path> <result.json>')
const calls: { args: readonly string[]; elapsedMs: number; exitCode: number | null }[] = []
const runCommand: typeof runProcess = async (spec) => {
  const started = performance.now()
  const result = await runProcess(spec)
  calls.push({
    args: spec.args ?? [],
    elapsedMs: Math.round(performance.now() - started),
    exitCode: result.code
  })
  return result
}
const refreshes: { status: string; failureKind: string | null; elapsedMs: number }[] = []
for (let index = 0; index < 2; index += 1) {
  const started = performance.now()
  const reading = await fetchAntigravityRateLimits({
    launch: { command, env: process.env, authConfigured: true },
    signal: AbortSignal.timeout(40_000),
    runCommand
  })
  refreshes.push({
    status: reading.status,
    failureKind: reading.usageMetadata?.failureKind ?? null,
    elapsedMs: Math.round(performance.now() - started)
  })
}
const versionProbes = calls.filter((call) => call.args.includes('--version')).length
const usageProbes = calls.filter((call) => call.args.includes('/usage')).length
const result = {
  passed: versionProbes === 1 && usageProbes === 2,
  versionProbes,
  usageProbes,
  refreshes,
  calls
}
await writeFile(output, `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify(result))
assert.ok(result.passed, 'Two real refreshes must verify the unchanged CLI only once')
