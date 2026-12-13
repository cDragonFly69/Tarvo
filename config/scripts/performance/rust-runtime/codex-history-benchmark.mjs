import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import esbuild from 'esbuild'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '../../../..')
const rounds = Number(process.env.CODEX_BENCH_ROUNDS ?? 8)
const runtime = process.env.TAVRO_RUST_RUNTIME_PATH
if (!runtime) {
  throw new Error('Set TAVRO_RUST_RUNTIME_PATH to the release runtime')
}
const baselineDir = join(
  root,
  'docs/reports/assets/2026-12-09-rust-session-history-42/baseline-sources'
)
const sha256File = async (filePath) =>
  createHash('sha256')
    .update(await readFile(filePath))
    .digest('hex')

const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

async function bundleVersion(outfile, useBaseline) {
  const baselineLocal = join(baselineDir, 'codex-local-history.ts.txt')
  const baselineDecoder = join(baselineDir, 'transcript-line-decoders-codex.ts.txt')
  const plugins = useBaseline
    ? [
        {
          name: 'freeze-codex-baseline',
          setup(build) {
            build.onLoad({ filter: /codex-local-history\.ts$/ }, async () => ({
              contents: await readFile(baselineLocal, 'utf8'),
              loader: 'ts'
            }))
            build.onLoad({ filter: /transcript-line-decoders-codex\.ts$/ }, async () => ({
              contents: await readFile(baselineDecoder, 'utf8'),
              loader: 'ts'
            }))
          }
        }
      ]
    : []
  await esbuild.build({
    entryPoints: [
      join(
        root,
        'src/main/native-chat/agent-session-journal/history-import/journal-legacy-import.ts'
      )
    ],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    outfile,
    external: ['electron', 'jsonc-parser'],
    plugins
  })
}

async function writeLines(filePath, generator) {
  const stream = createWriteStream(filePath)
  let bytes = 0
  let count = 0
  try {
    for (const line of generator()) {
      const text = `${line}\n`
      bytes += Buffer.byteLength(text, 'utf8')
      count += 1
      if (!stream.write(text)) {
        await once(stream, 'drain')
      }
    }
    stream.end()
    await once(stream, 'finish')
  } finally {
    stream.destroy()
  }
  return { bytes, count }
}

function* paginatedLines(
  sessionId,
  turns,
  startOrdinal,
  historyBase,
  noisePerTurn,
  bodyBytes,
  visibleBodyBytes = 0
) {
  let ordinal = startOrdinal
  yield JSON.stringify({
    timestamp: '2026-12-09T00:00:00.000Z',
    ordinal: ordinal++,
    type: 'session_meta',
    payload: {
      id: sessionId,
      cwd: '/workspace',
      history_mode: 'paginated',
      ...(historyBase ? { history_base: historyBase } : {})
    }
  })
  const pad = 'x'.repeat(bodyBytes)
  const visiblePad = visibleBodyBytes > 0 ? ` ${'v'.repeat(visibleBodyBytes)}` : ''
  for (let t = 0; t < turns; t++) {
    const turnId = `turn-${startOrdinal}-${t}`
    const ts = new Date(Date.UTC(2026, 11, 9, 0, 0, t)).toISOString()
    yield JSON.stringify({
      timestamp: ts,
      ordinal: ordinal++,
      type: 'event_msg',
      payload: { type: 'task_started', turn_id: turnId }
    })
    yield JSON.stringify({
      timestamp: ts,
      ordinal: ordinal++,
      type: 'event_msg',
      payload: {
        type: 'item_completed',
        turn_id: turnId,
        item: {
          type: 'UserMessage',
          id: `u-${startOrdinal}-${t}`,
          content: [{ type: 'text', text: `prompt ${t}${visiblePad}` }]
        }
      }
    })
    for (let n = 0; n < noisePerTurn; n++) {
      yield JSON.stringify({
        timestamp: ts,
        ordinal: ordinal++,
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: pad }]
        }
      })
      yield JSON.stringify({
        timestamp: ts,
        ordinal: ordinal++,
        type: 'event_msg',
        payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 100 + n } } }
      })
    }
    yield JSON.stringify({
      timestamp: ts,
      ordinal: ordinal++,
      type: 'event_msg',
      payload: {
        type: 'item_completed',
        turn_id: turnId,
        item: {
          type: 'AgentMessage',
          id: `a-${startOrdinal}-${t}`,
          content: [{ type: 'text', text: `answer ${t}${visiblePad}` }]
        }
      }
    })
    yield JSON.stringify({
      timestamp: ts,
      ordinal: ordinal++,
      type: 'event_msg',
      payload: { type: 'task_complete', turn_id: turnId }
    })
  }
}

function* legacyLines(sessionId, turns, bodyBytes) {
  yield JSON.stringify({
    timestamp: '2026-12-09T00:00:00.000Z',
    type: 'session_meta',
    payload: { id: sessionId, cwd: '/workspace' }
  })
  const pad = 'y'.repeat(bodyBytes)
  for (let t = 0; t < turns; t++) {
    const ts = new Date(Date.UTC(2026, 11, 9, 0, 0, t)).toISOString()
    yield JSON.stringify({ timestamp: ts, type: 'turn_context', payload: { model: 'o3' } })
    yield JSON.stringify({
      timestamp: ts,
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: `u${t} ${pad}` }]
      }
    })
    yield JSON.stringify({
      timestamp: ts,
      type: 'event_msg',
      payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 500 } } }
    })
    yield JSON.stringify({
      timestamp: ts,
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: `a${t} ${pad}` }]
      }
    })
  }
}

const workDir = await mkdtemp(join(tmpdir(), 'tavro-codex-bench-'))
try {
  const bundles = { baseline: join(workDir, 'baseline.cjs'), rust: join(workDir, 'rust.cjs') }
  await bundleVersion(bundles.baseline, true)
  await bundleVersion(bundles.rust, false)

  const scenarios = []

  // Scenario 1: single paginated rollout with heavy response_item + token_count noise (~48k lines)
  {
    const acc = join(workDir, 's1', 'sessions')
    await mkdir(acc, { recursive: true })
    const sid = '01a17c7f-6f58-7a73-b87a-a8702ff2da01'
    const fp = join(acc, `rollout-2026-12-09T00-00-00-${sid}.jsonl`)
    await writeLines(fp, () => paginatedLines(sid, 2000, 0, null, 10, 512))
    scenarios.push({ name: 'paginated-heavy-noise', filePath: fp, rootDir: acc, sessionId: sid })
  }

  // Scenario 2: 3-segment paginated lineage (~54k lines across parent -> middle -> child)
  {
    const acc = join(workDir, 's2', 'sessions')
    await mkdir(acc, { recursive: true })
    const pId = '01a17c7f-6f58-7a73-b87a-a8702ff2da11'
    const mId = '01a17c7f-6f58-7a73-b87a-a8702ff2da12'
    const cId = '01a17c7f-6f58-7a73-b87a-a8702ff2da13'
    const pPath = join(acc, `rollout-2026-12-09T00-00-01-${pId}.jsonl`)
    const mPath = join(acc, `rollout-2026-12-09T00-00-02-${mId}.jsonl`)
    const cPath = join(acc, `rollout-2026-12-09T00-00-03-${cId}.jsonl`)
    const pStat = await writeLines(pPath, () => paginatedLines(pId, 1000, 0, null, 7, 256))
    const pBase = {
      thread_id: pId,
      end_ordinal_exclusive: pStat.count,
      end_byte_offset: pStat.bytes
    }
    const mStat = await writeLines(mPath, () =>
      paginatedLines(mId, 1000, pStat.count, pBase, 7, 256)
    )
    const mBase = {
      thread_id: mId,
      end_ordinal_exclusive: pStat.count + mStat.count,
      end_byte_offset: mStat.bytes
    }
    await writeLines(cPath, () =>
      paginatedLines(cId, 1000, pStat.count + mStat.count, mBase, 7, 256)
    )
    scenarios.push({
      name: 'paginated-lineage-3seg',
      filePath: cPath,
      rootDir: acc,
      sessionId: cId
    })
  }

  // Scenario 3: legacy non-paginated rollout with 2 KiB bodies + noise (~20k lines)
  {
    const acc = join(workDir, 's3', 'sessions')
    await mkdir(acc, { recursive: true })
    const sid = '01a17c7f-6f58-7a73-b87a-a8702ff2da21'
    const fp = join(acc, `rollout-2026-12-09T00-00-04-${sid}.jsonl`)
    await writeLines(fp, () => legacyLines(sid, 5000, 2048))
    scenarios.push({ name: 'legacy-large-bodies', filePath: fp, rootDir: acc, sessionId: sid })
  }

  // Scenario 4: paginated rollout with real 2 KiB visible message bodies (~12.5k lines)
  {
    const acc = join(workDir, 's4', 'sessions')
    await mkdir(acc, { recursive: true })
    const sid = '01a17c7f-6f58-7a73-b87a-a8702ff2da31'
    const fp = join(acc, `rollout-2026-12-09T00-00-05-${sid}.jsonl`)
    await writeLines(fp, () => paginatedLines(sid, 2500, 0, null, 0, 0, 2048))
    scenarios.push({
      name: 'paginated-visible-large-bodies',
      filePath: fp,
      rootDir: acc,
      sessionId: sid
    })
  }

  const samples = []
  const summary = {}
  const workerPath = join(
    root,
    'config/scripts/performance/rust-runtime/codex-history-benchmark-worker.mjs'
  )

  for (const sc of scenarios) {
    let expectedDigest = null
    const byVersion = { baseline: [], rust: [] }
    for (let round = -1; round < rounds; round++) {
      const order = round % 2 === 0 ? ['baseline', 'rust'] : ['rust', 'baseline']
      for (const version of order) {
        const { stdout } = await run(
          process.execPath,
          [workerPath, bundles[version], sc.filePath, sc.rootDir, sc.sessionId],
          {
            env: {
              ...process.env,
              TAVRO_BACKGROUND_LAUNCH: '1',
              NODE_PATH: join(root, 'node_modules')
            },
            timeout: 60_000,
            maxBuffer: 1024 * 1024
          }
        )
        const sample = JSON.parse(stdout)
        if (expectedDigest === null) {
          expectedDigest = sample.digest
        } else if (sample.digest !== expectedDigest) {
          throw new Error(`Digest mismatch in ${sc.name} (${version} round ${round})`)
        }
        if (round >= 0) {
          const entry = { scenario: sc.name, round, version, ...sample }
          samples.push(entry)
          byVersion[version].push(entry)
        }
      }
    }
    const bDur = byVersion.baseline.map((s) => s.durationMs)
    const rDur = byVersion.rust.map((s) => s.durationMs)
    const bRss = byVersion.baseline.map((s) => s.nodeRssBytes)
    const rRss = byVersion.rust.map((s) => s.nodeRssBytes)
    summary[sc.name] = {
      digest: expectedDigest,
      baselineMedianMs: Number(median(bDur).toFixed(2)),
      rustMedianMs: Number(median(rDur).toFixed(2)),
      deltaPct: Number((((median(rDur) - median(bDur)) / median(bDur)) * 100).toFixed(1)),
      baselineP95Ms: Number(percentile(bDur, 0.95).toFixed(2)),
      rustP95Ms: Number(percentile(rDur, 0.95).toFixed(2)),
      baselineNodeRssMiB: Number((median(bRss) / (1024 * 1024)).toFixed(1)),
      rustNodeRssMiB: Number((median(rRss) / (1024 * 1024)).toFixed(1)),
      nodeRssDeltaPct: Number((((median(rRss) - median(bRss)) / median(bRss)) * 100).toFixed(1))
    }
  }

  const report = {
    recordedAt: new Date().toISOString(),
    rounds,
    totalSamples: samples.length,
    allDigestsMatched: true,
    limitations: [
      'RSS measures Node parent process.memoryUsage.rss() only; Rust child process RSS is not included.',
      'Synthetic rollouts run locally on macOS arm64; Windows/Linux/remote hosts are unmeasured.'
    ],
    fingerprints: {
      rustBinarySha256: await sha256File(runtime),
      baselineCodexLocalHistorySha256: await sha256File(
        join(baselineDir, 'codex-local-history.ts.txt')
      ),
      currentCodexLocalHistorySha256: await sha256File(
        join(root, 'src/main/native-chat/transcript-history/codex/codex-local-history.ts')
      ),
      currentRustCodexBridgeSha256: await sha256File(
        join(root, 'src/main/native-chat/transcript-history/codex/rust-codex-history.ts')
      )
    },
    summary,
    samples
  }

  const outPath = process.env.CODEX_BENCH_OUTPUT
  if (outPath) {
    await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`)
  }
  console.log(JSON.stringify(summary, null, 2))
} finally {
  await rm(workDir, { recursive: true, force: true })
}
