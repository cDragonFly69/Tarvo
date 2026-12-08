import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { runProcessSync } from '@tavro/process-host'
import { root, digest, bundleClaudeRollups } from './claude-rollup-bundle.mjs'
import { canonical } from './opencode-sqlite-bundle.mjs'

const temporary = mkdtempSync(join(tmpdir(), 'tavro-rollup-profile-'))
const runtime = join(root, 'native/tavro-rust/target/release/tavro-rust')
try {
  const baseline = join(temporary, 'baseline.cjs'),
    current = join(temporary, 'current.cjs')
  await bundleClaudeRollups(baseline, true)
  await build({
    stdin: {
      contents:
        "export * from './claude-merge-frames'; export * from './rust-claude-rollup-output'",
      resolveDir: join(root, 'src/main/claude-usage'),
      loader: 'ts'
    },
    outfile: current,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    external: ['electron']
  })
  const old = await import(pathToFileURL(baseline).href),
    api = await import(pathToFileURL(current).href)
  const make = (i) => ({
    sessionId: `s${i % 10000}`,
    timestamp: new Date(
      Date.parse('2026-12-08T00:00:00Z') - 3600000 - (i % 24) * 3600000
    ).toISOString(),
    model: i % 3 === 0 ? 'claude-sonnet-4-5' : i % 3 === 1 ? 'unknown-model' : 'claude-sonnet-4-6',
    cwd: null,
    gitBranch: null,
    dedupeKey: `m${i}`,
    inputTokens: 100,
    outputTokens: 10,
    cacheReadTokens: 20,
    cacheWriteTokens: 30,
    cacheWrite1hTokens: 5,
    day: '2026-12-07',
    projectKey: `p${i % 5}`,
    projectLabel: `Project ${i % 5}`,
    repoId: null,
    worktreeId: null
  })
  const files = Array.from({ length: 10 }, (_, j) =>
    old.aggregateClaudeUsage(
      Array.from({ length: 10000 }, (_, i) => make(j * 10000 + i)),
      'sessions'
    )
  )
  const results = []
  let expected
  for (let round = 0; round < 5; round++) {
    const started = performance.now(),
      lines = [],
      encoder = new api.ClaudeMergeFrames()
    for (const file of files) {
      for (const session of file.sessions) {
        encoder.session(session)
        if (encoder.hasFrames) {
          lines.push(...encoder.drain())
        }
      }
      for (const daily of file.dailyAggregates) {
        encoder.daily(daily)
        if (encoder.hasFrames) {
          lines.push(...encoder.drain())
        }
      }
    }
    lines.push(...encoder.finish())
    const input = Buffer.concat(lines),
      encoded = performance.now()
    const result = runProcessSync({
      program: runtime,
      args: ['claude-rollups', '--merge', '--locale=en-US'],
      input,
      cwd: root,
      timeoutMs: 60000,
      maxOutputBytes: 64 * 1024 * 1024,
      captureStdoutAsBytes: true
    })
    assert.equal(result.code, 0, result.stderr)
    const received = performance.now()
    const output = api.decodeRustClaudeRollups(result.stdoutBytes)
    const decoded = performance.now()
    const hash = digest(JSON.stringify(canonical(output)))
    expected ??= hash
    assert.equal(hash, expected)
    results.push({
      round,
      encodeMs: encoded - started,
      rustAndPipeMs: received - encoded,
      decodeMs: decoded - received,
      inputBytes: Buffer.byteLength(input),
      outputBytes: result.stdoutBytes.length,
      diagnostics: result.stderr,
      sha256: hash
    })
  }
  const file =
    process.argv[2] ??
    join(root, 'docs/reports/assets/2026-12-08-claude-rollup-performance/profile-binary.json')
  writeFileSync(
    file,
    `${JSON.stringify({ description: 'Phase isolation, deliberately serial encode/child/decode; not production pipeline latency', runtimeSha256: digest(readFileSync(runtime)), results }, null, 2)}\n`
  )
  console.log(JSON.stringify(results, null, 2))
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
