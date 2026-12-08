import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@tavro/process-host'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const args = process.argv.slice(2)
const provider = option('--provider', 'codex')
assert.ok(['codex', 'muse'].includes(provider), 'Unsupported raw provider')
const entry =
  provider === 'muse'
    ? 'src/main/muse-usage/scanner.ts'
    : 'src/main/codex-usage/codex-rollout-file-parse.ts'
const baselineNames = new Set(
  provider === 'muse'
    ? ['scanner.ts', 'muse-usage-record-parser.ts']
    : [
        'codex-rollout-file-parse.ts',
        'codex-usage-record-parser.ts',
        'codex-usage-token-delta.ts',
        'jsonl-line-offsets.ts'
      ]
)
const digest = (value) => createHash('sha256').update(value).digest('hex')
const nowMs = Date.parse('2026-12-08T00:00:00Z')

function option(name, fallback) {
  const index = args.indexOf(name)
  if (index === -1) {
    return fallback
  }
  assert.ok(args[index + 1], `Missing ${name}`)
  return args[index + 1]
}

function countOption(name, fallback) {
  const count = Number(option(name, fallback))
  assert.ok(Number.isSafeInteger(count) && count > 0, `Invalid ${name}`)
  return count
}

function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    )
  }
  return value
}

function execute(command, commandArgs) {
  const result = runProcessSync({
    program: command,
    args: commandArgs,
    cwd: root,
    env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
    timeoutMs: 60_000,
    maxOutputBytes: 4 * 1024 * 1024
  })
  assert.equal(result.timedOut, false, 'Worker exceeded 60 seconds')
  assert.equal(result.code, 0, result.stderr || result.stdout)
  assert.equal(result.outputTruncated, false)
  return result.stdout
}

async function worker() {
  process.env.TAVRO_RUST_RUNTIME_PATH = option('--runtime')
  Date.now = () => nowMs
  const parser = await import(pathToFileURL(option('--bundle')).href)
  let claimed = 0
  const started = performance.now()
  const path = option('--fixture')
  const result =
    provider === 'muse'
      ? await parser.parseMuseUsageFile({
          info: { path, mtimeMs: statSync(path).mtimeMs, size: statSync(path).size },
          sessionId: 'synthetic-session',
          inheritedCwd: null,
          resolveWorktree: () => null,
          claimEventKey: () => {
            claimed++
            return true
          }
        })
      : await parser.parseCodexUsageFile(path, () => null, { commitEventKey: () => claimed++ })
  const elapsedMs = performance.now() - started
  const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
  const count = countOption('--events', '20000')
  assert.equal(claimed, count)
  assert.equal(result.sessions.length, 1)
  assert.equal(result.sessions[0].eventCount, count)
  assert.equal(result.sessions[0].totalTokens, count * 110)
  if (provider === 'codex') {
    assert.equal(result.parseResumeState?.previousTotals.inputTokens, count * 100)
  } else {
    assert.equal(result.ownedEventKeys.length, count)
  }
  const output = JSON.stringify(canonical(result))
  process.stdout.write(
    JSON.stringify({ elapsedMs, parentPeakRssBytes, outputSha256: digest(output) })
  )
}

function fixture(path, count, textBytes, retained = false) {
  writeFileSync(
    path,
    `${JSON.stringify(
      provider === 'muse'
        ? {
            payload_type: 'runtime.session.metadata',
            payload: {
              record: { workspace_root: 'benchmark/workspace', model_id: 'synthetic-model' }
            }
          }
        : {
            type: 'session_meta',
            payload: { id: 'synthetic-session', cwd: 'benchmark/workspace' }
          }
    )}\n`
  )
  let batch = ''
  for (let index = 0; index < count; index++) {
    if (textBytes) {
      batch += `${JSON.stringify({
        type: 'response_item',
        payload: { type: 'function_call_output', output: 'x'.repeat(textBytes) }
      })}\n`
    }
    const record =
      provider === 'muse'
        ? {
            payload_type: 'runtime.session',
            recorded_at: (nowMs - 3600000 + Math.floor(index / 2)) * 1000,
            payload: {
              event: { kind: 'model_completed', usage: { input_tokens: 100, output_tokens: 10 } }
            }
          }
        : {
            type: 'event_msg',
            timestamp: new Date(nowMs - 3600000 + index).toISOString(),
            payload: {
              type: 'token_count',
              info: {
                model: 'synthetic-model',
                total_token_usage: {
                  input_tokens: (index + 1) * 100,
                  output_tokens: (index + 1) * 10
                },
                last_token_usage: { input_tokens: 100, output_tokens: 10 }
              }
            }
          }
    if (retained) {
      batch += index % 4 === 0 ? '{"children":[' : ','
      batch += JSON.stringify({ record_json: index % 2 === 0 ? JSON.stringify(record) : record })
      if (index % 4 === 3 || index === count - 1) {
        batch += ']}\n'
      }
    } else {
      batch += `${JSON.stringify(record)}\n`
    }
    if (batch.length > 1024 * 1024) {
      appendFileSync(path, batch)
      batch = ''
    }
  }
  if (batch) {
    appendFileSync(path, batch)
  }
}

async function compare() {
  const { build } = await import('esbuild')
  const count = countOption('--events', '20000')
  const pairs = countOption('--pairs', '6')
  const textBytes = countOption('--text-bytes', '4096')
  const schedule = buildCounterbalancedSchedule(pairs, 'baseline', 'current')
  const runtime = resolve(
    option(
      '--runtime',
      join(
        root,
        'native/tavro-rust/.build',
        `${process.platform}-${process.arch}`,
        process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
      )
    )
  )
  const baselineDirectory = resolve(
    option(
      '--baseline-dir',
      `docs/reports/assets/2026-12-08-${provider}-rust-parser/baseline-sources`
    )
  )
  const runtimeSha256 = digest(readFileSync(runtime))
  const temporary = mkdtempSync(join(tmpdir(), `tavro-${provider}-raw-`))
  const sourceHashes = { baseline: {}, current: {} }
  const bundles = {}
  const rows = []
  const startedAt = new Date().toISOString()
  const loadStart = loadavg()
  try {
    for (const arm of ['baseline', 'current']) {
      const outfile = join(temporary, `${arm}.cjs`)
      await build({
        entryPoints: [join(root, entry)],
        outfile,
        bundle: true,
        platform: 'node',
        target: 'node24',
        format: 'cjs',
        external: ['electron'],
        logLevel: 'silent',
        plugins: [
          {
            name: 'pinned-provider-baseline',
            setup(builder) {
              builder.onResolve(
                { filter: /(?:codex|muse)-usage-(record-parser|token-delta)$/ },
                (input) =>
                  arm === 'baseline'
                    ? { path: resolve(input.resolveDir, `${input.path}.ts`) }
                    : undefined
              )
              builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
                const source = relative(root, path)
                if (!source.startsWith('src/')) {
                  return undefined
                }
                const contents =
                  arm === 'baseline' && baselineNames.has(basename(path))
                    ? readFileSync(join(baselineDirectory, `${basename(path)}.txt`), 'utf8')
                    : readFileSync(path, 'utf8')
                sourceHashes[arm][source] = digest(contents)
                return { contents, loader: 'ts', resolveDir: dirname(path) }
              })
            }
          }
        ]
      })
      bundles[arm] = outfile
    }
    const scenarios = [
      ['usage-only', 0],
      ['transcript-text', textBytes],
      ...(provider === 'muse' ? [['retained-frames', 0]] : [])
    ]
    for (const [scenario, bytes] of scenarios) {
      const path = join(temporary, `${scenario}.jsonl`)
      fixture(path, count, bytes, scenario === 'retained-frames')
      let expectedHash
      for (const [round, order] of schedule.entries()) {
        for (const arm of order) {
          const measured = JSON.parse(
            execute(process.execPath, [
              import.meta.filename,
              '--worker',
              '--provider',
              provider,
              '--bundle',
              bundles[arm],
              '--events',
              String(count),
              '--fixture',
              path,
              '--runtime',
              runtime
            ])
          )
          expectedHash ??= measured.outputSha256
          assert.equal(
            measured.outputSha256,
            expectedHash,
            'Complete projection/checkpoint differs'
          )
          rows.push({ scenario, round, arm, ...measured })
        }
      }
    }
    const summary = scenarios.map(([scenario]) => {
      const entry = { scenario }
      for (const arm of ['baseline', 'current']) {
        const samples = rows.filter((row) => row.scenario === scenario && row.arm === arm)
        const rss = summarizeBenchmarkSamples(samples.map((row) => row.parentPeakRssBytes))
        entry[arm] = {
          ...summarizeBenchmarkSamples(samples.map((row) => row.elapsedMs)),
          parentPeakRssBytes: {
            median: rss.medianMs,
            p95: rss.p95Ms,
            min: rss.minMs,
            max: rss.maxMs
          }
        }
      }
      return entry
    })
    assert.equal(digest(readFileSync(runtime)), runtimeSha256, 'Runtime changed during benchmark')
    for (const [path, hash] of Object.entries(sourceHashes.current)) {
      assert.equal(digest(readFileSync(join(root, path))), hash, `Source changed: ${path}`)
    }
    const output = resolve(
      option('--output', `docs/reports/assets/2026-12-08-${provider}-rust-parser/benchmark.json`)
    )
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(
      output,
      `${JSON.stringify(
        {
          startedAt,
          finishedAt: new Date().toISOString(),
          command: [process.execPath, relative(root, import.meta.filename), ...args],
          count,
          provider,
          pairs,
          textBytes,
          measurement:
            'File read, raw decoding, claims, attribution, Rust aggregation and result decoding; Codex also validates a pinned checkpoint; Node parent RSS before hashing',
          excluded:
            'Rust child RSS, directory discovery, worker startup and Electron renderer; synthetic data only',
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          cpu: cpus()[0]?.model,
          loadStart,
          loadEnd: loadavg(),
          runtimeSha256,
          scriptSha256: digest(readFileSync(import.meta.filename)),
          sourceHashes,
          schedule,
          fullOutputEquivalent: true,
          summary,
          rows
        },
        null,
        2
      )}\n`
    )
    process.stdout.write(`${JSON.stringify({ output, summary }, null, 2)}\n`)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

await (args.includes('--worker') ? worker() : compare())
