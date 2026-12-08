import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundlePiHistory, digest, evidence, root } from './pi-history-bundle.mjs'

const run = promisify(execFile)
const rounds = Number(process.env.PI_BENCH_ROUNDS ?? 8)
if (!Number.isInteger(rounds) || rounds < 2) {
  throw new Error('PI_BENCH_ROUNDS must be at least 2')
}
const runtime = process.env.TAVRO_RUST_RUNTIME_PATH
const baselineFramer = process.env.PI_BENCH_BASELINE_FRAMER
if (!runtime) {
  throw new Error('Set TAVRO_RUST_RUNTIME_PATH to the release runtime')
}
const directory = await mkdtemp(join(tmpdir(), 'tavro-pi-benchmark-'))
const scenarios = [
  { name: 'active-branch', records: 100_000, bodyBytes: 64, compaction: false },
  { name: 'compacted-branch', records: 100_000, bodyBytes: 64, compaction: true },
  { name: 'large-message-bodies', records: 20_000, bodyBytes: 4096, compaction: false }
].filter(
  (scenario) => !process.env.PI_BENCH_SCENARIO || scenario.name === process.env.PI_BENCH_SCENARIO
)
if (scenarios.length === 0) {
  throw new Error('Unknown PI_BENCH_SCENARIO')
}
const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
try {
  const bundles = { baseline: join(directory, 'baseline.cjs'), rust: join(directory, 'rust.cjs') }
  const sourceHashes = {}
  for (const version of ['baseline', 'rust']) {
    sourceHashes[version] = await bundlePiHistory(
      bundles[version],
      version === 'baseline' && !baselineFramer,
      true,
      version === 'baseline' ? baselineFramer : undefined
    )
  }
  const samples = []
  for (const scenario of scenarios) {
    const filePath = join(directory, `${scenario.name}.jsonl`)
    const stream = createWriteStream(filePath)
    const write = async (record) => {
      if (!stream.write(`${JSON.stringify(record)}\n`)) {
        await once(stream, 'drain')
      }
    }
    try {
      await write({ type: 'session', version: 3 })
      for (let index = 0; index < scenario.records; index++) {
        await write({
          type: 'message',
          id: `m${index}`,
          parentId: index === 0 ? null : `m${index - 1}`,
          timestamp: '2026-12-08T00:00:00.000Z',
          message: {
            role: index % 2 ? 'assistant' : 'user',
            content: [{ type: 'text', text: 'x'.repeat(scenario.bodyBytes) }]
          }
        })
        if (index % 5 === 0) {
          await write({
            type: 'message',
            id: `side${index}`,
            parentId: `m${index}`,
            message: { role: 'user', content: 'excluded' }
          })
        }
      }
      if (scenario.compaction) {
        await write({
          type: 'compaction',
          id: 'cut',
          parentId: `m${scenario.records - 1}`,
          firstKeptEntryId: `m${scenario.records - 1000}`,
          summary: 'Synthetic summary'
        })
        await write({
          type: 'message',
          id: 'leaf',
          parentId: 'cut',
          message: { role: 'user', content: 'after' }
        })
      }
      stream.end()
      await once(stream, 'finish')
    } finally {
      stream.destroy()
    }
    let expected
    for (let round = -1; round < rounds; round++) {
      const order = round % 2 === 0 ? ['baseline', 'rust'] : ['rust', 'baseline']
      for (const version of order) {
        const { stdout } = await run(
          process.execPath,
          [
            join(root, 'config/scripts/performance/rust-runtime/pi-history-benchmark-worker.mjs'),
            bundles[version],
            filePath
          ],
          {
            env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
            timeout: 60_000,
            maxBuffer: 1024 * 1024
          }
        )
        const sample = JSON.parse(stdout)
        const signature = JSON.stringify([
          sample.records,
          sample.messages,
          sample.consumedBytes,
          sample.sha256
        ])
        expected ??= signature
        if (signature !== expected) {
          throw new Error(`Full result differs: ${scenario.name}/${version}/${round}`)
        }
        if (round >= 0) {
          samples.push({ scenario: scenario.name, version, round, ...sample })
        }
      }
    }
    process.stdout.write(`Verified ${scenario.name}: ${rounds * 2} complete outputs.\n`)
  }
  const summary = scenarios.map(({ name }) => ({
    scenario: name,
    ...Object.fromEntries(
      ['baseline', 'rust'].map((version) => {
        const rows = samples.filter(
          (sample) => sample.scenario === name && sample.version === version
        )
        return [
          version,
          {
            medianMs: median(rows.map((row) => row.milliseconds)),
            p95Ms: percentile(
              rows.map((row) => row.milliseconds),
              0.95
            ),
            medianNodeRssBytes: median(rows.map((row) => row.nodeMaxRssBytes))
          }
        ]
      })
    )
  }))
  const output = process.env.PI_BENCH_OUTPUT ?? join(evidence, 'benchmark.json')
  await writeFile(
    output,
    `${JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        runtimeSha256: digest(await readFile(runtime)),
        comparison: baselineFramer
          ? 'Same Rust runtime and collector; baseline overrides only the transcript framer.'
          : 'Original TypeScript branch collector versus current Rust collector.',
        scope:
          'File read, branch indexing, selection, existing message decoding, complete output hashing; excludes journal persistence and desktop UI. RSS measures Node parent only.',
        rounds,
        scenarios,
        sourceHashes,
        summary,
        samples
      },
      null,
      2
    )}\n`
  )
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
} finally {
  await rm(directory, { recursive: true, force: true })
}
