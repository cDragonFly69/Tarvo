// Run from any directory with Node 24: node --expose-gc usage-event-log-benchmark.mjs > usage-event-log-benchmark.json
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const now = Date.parse('2026-12-04T00:00:00Z')
const sourceUrl = new URL(
  '../../../../src/main/usage/reporting/usage-event-log.ts',
  import.meta.url
)
const beforeUrl = new URL('./usage-event-log.before.ts.txt', import.meta.url)
const sourceText = await readFile(sourceUrl, 'utf8')
const beforeText = await readFile(beforeUrl, 'utf8')
const hash = (text) => createHash('sha256').update(text).digest('hex')

function corpus(size, order) {
  const sessions = Array.from({ length: 20 }, (_, index) => ({
    sessionId: `session-${index % 7}`,
    usageEvents: []
  }))
  for (let index = 0; index < size; index++) {
    const rank =
      order === 'newest-first'
        ? index
        : order === 'oldest-first'
          ? size - index - 1
          : (index * 7919) % size
    const at = order === 'ties' ? now - 1000 : now - rank * 1000
    sessions[index % sessions.length].usageEvents.push({
      timestamp: new Date(at).toISOString(),
      model: `model-${index % 13}`,
      ...(index % 3 ? { worktreeId: 'synthetic-workspace' } : {}),
      inputTokens: 100,
      cachedInputTokens: 30,
      cacheReadTokens: 20,
      cacheWriteInputTokens: 5,
      cacheWriteTokens: 5,
      outputTokens: 25,
      totalTokens: 125,
      estimatedCostUsd: index % 5 ? 0.001 : null
    })
  }
  return sessions
}

async function loadBefore() {
  return import(
    `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(beforeText)).toString('base64')}`
  )
}

async function loadAfter() {
  const result = await build({
    entryPoints: [fileURLToPath(sourceUrl)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm'
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
  )
}

const [mode, variant, order, sizeArgument, limitArgument] = process.argv.slice(2)
if (mode === '--worker') {
  assert.equal(typeof global.gc, 'function', 'Use --expose-gc')
  const project =
    variant === 'before'
      ? (await loadBefore()).projectUsageEventLog
      : (await loadAfter()).projectUsageEventLog
  const sessions = corpus(Number(sizeArgument), order)
  const limit = Number(limitArgument)
  // Compile once outside both measured windows without retaining the returned rows.
  project(sessions.slice(0, 1), 'codex', 'all', limit, now)
  global.gc()
  const before = process.memoryUsage()
  console.log(`MEASURE_START ${JSON.stringify(before)}`)
  const started = performance.now()
  const rows = project(sessions, 'codex', 'all', limit, now)
  const elapsedMs = performance.now() - started
  const after = process.memoryUsage()
  console.log(`MEASURE_END ${JSON.stringify({ elapsedMs, ...after, returned: rows.length })}`)
  console.log(`OUTPUT_SHA256 ${hash(JSON.stringify(rows))}`)
} else {
  assert.equal(
    Number(process.versions.node.split('.')[0]),
    24,
    'Run with the repository Node 24 toolchain'
  )
  const before = (await loadBefore()).projectUsageEventLog
  const after = (await loadAfter()).projectUsageEventLog
  let equalCases = 0
  for (const order of ['newest-first', 'oldest-first', 'shuffled', 'ties']) {
    const sessions = corpus(3000, order)
    sessions.push(
      {
        sessionId: 'invalid',
        usageEvents: [
          null,
          { timestamp: 'bad' },
          { timestamp: new Date(now + 1).toISOString() },
          { timestamp: new Date(now - 48 * 3600_000 - 1).toISOString() }
        ]
      },
      {
        sessionId: 'boundary',
        usageEvents: [
          { timestamp: new Date(now).toISOString() },
          { timestamp: new Date(now - 48 * 3600_000).toISOString() }
        ]
      },
      {
        sessionId: 'duplicate',
        usageEvents: [{ timestamp: new Date(now - 1).toISOString(), model: 'first' }]
      },
      {
        sessionId: 'duplicate',
        usageEvents: [{ timestamp: new Date(now - 1).toISOString(), model: 'second' }]
      }
    )
    for (const provider of ['codex', 'claude', 'opencode', 'muse', 'antigravity']) {
      for (const scope of ['all', 'tavro']) {
        for (const limit of [0, -1, Number.NaN, 1.9, 200, 1000, Infinity]) {
          assert.deepEqual(
            after(sessions, provider, scope, limit, now),
            before(sessions, provider, scope, limit, now)
          )
          equalCases++
        }
      }
    }
  }

  function measure(variant, order, size, limit, traceGc) {
    const child = spawnSync(
      process.execPath,
      [
        '--expose-gc',
        ...(traceGc ? ['--trace-gc-nvp'] : []),
        import.meta.filename,
        '--worker',
        variant,
        order,
        String(size),
        String(limit)
      ],
      {
        encoding: 'utf8',
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
      }
    )
    assert.equal(child.status, 0, child.error?.message ?? child.stderr)
    const lines = child.stdout.split('\n')
    const start = lines.findIndex((line) => line.startsWith('MEASURE_START '))
    const end = lines.findIndex((line) => line.startsWith('MEASURE_END '))
    assert.ok(start !== -1 && end > start, child.stdout)
    const baseline = JSON.parse(lines[start].slice('MEASURE_START '.length))
    const result = JSON.parse(lines[end].slice('MEASURE_END '.length))
    const digest = lines.find((line) => line.startsWith('OUTPUT_SHA256 '))
    assert.ok(digest, child.stdout)
    const gcSamples = lines
      .slice(start + 1, end)
      .flatMap((line) =>
        [...line.matchAll(/(?:total_size_(?:before|after)|(?:start|end)_object_size)=(\d+)/g)].map(
          (match) => Number(match[1])
        )
      )
    assert.ok(
      !lines.slice(start + 1, end).some((line) => / gc=/.test(line)) || gcSamples.length > 0,
      'Unrecognized V8 GC heap-size fields'
    )
    return {
      elapsedMs: result.elapsedMs,
      heapBaselineBytes: baseline.heapUsed,
      sampledHeapPeakBytes: Math.max(baseline.heapUsed, result.heapUsed, ...gcSamples),
      sampledHeapPeakDeltaBytes: Math.max(
        0,
        result.heapUsed - baseline.heapUsed,
        ...gcSamples.map((value) => value - baseline.heapUsed)
      ),
      heapEndDeltaBytes: result.heapUsed - baseline.heapUsed,
      rssEndDeltaBytes: result.rss - baseline.rss,
      gcSamples: gcSamples.length,
      returned: result.returned,
      outputSha256: digest.slice('OUTPUT_SHA256 '.length)
    }
  }
  const results = []
  for (const [order, size, limit] of [
    ['shuffled', 1000, 200],
    ['newest-first', 100000, 200],
    ['oldest-first', 100000, 200],
    ['shuffled', 100000, 200],
    ['ties', 100000, 200],
    ['shuffled', 100000, 0]
  ]) {
    const result = { order, events: size, limit }
    for (const variant of ['before', 'after']) {
      const samples = Array.from({ length: 3 }, () => measure(variant, order, size, limit, false))
      const elapsed = samples.map((sample) => sample.elapsedMs).sort((a, b) => a - b)
      const memory = measure(variant, order, size, limit, true)
      result[variant] = {
        medianMs: elapsed[1],
        timingSamplesMs: samples.map((sample) => sample.elapsedMs),
        ...memory
      }
    }
    assert.equal(result.before.outputSha256, result.after.outputSha256)
    results.push(result)
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        beforeSha256: hash(beforeText),
        afterSha256: hash(sourceText),
        outputEquality: { cases: equalCases, passed: true },
        methodology:
          'Synthetic input only. Each sample uses an isolated Node 24 process with --expose-gc; source bundling, input and warm-up excluded. Timing is the median of 3 runs without tracing. Memory runs separately with --trace-gc-nvp; sampled heap peak is the maximum of start/end heapUsed and GC start/end_object_size (or total_size_before/after) inside the call, not an absolute allocation-by-allocation peak. RSS is an end-minus-start sample, not peak RSS. Baseline is the preserved real function; after bundles production source and its dependencies with esbuild before measurement. No application/provider launches.',
        results
      },
      null,
      2
    )
  )
}
