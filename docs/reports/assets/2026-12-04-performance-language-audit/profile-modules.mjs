import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, release, tmpdir, totalmem } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { createFoldWorkloads } from '../../../../config/scripts/performance/native-chat/native-chat-fold-benchmark-workloads.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const digest = (value) => createHash('sha256').update(value).digest('hex')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function measure(operation, summarize) {
  global.gc()
  const memoryBefore = process.memoryUsage()
  const heapSamples = []
  const timer = setInterval(() => heapSamples.push(process.memoryUsage()), 10)
  await pause(20)
  const timerDrift = []
  let lastTick = performance.now()
  const heartbeat = setInterval(() => {
    const now = performance.now()
    timerDrift.push(Math.max(0, now - lastTick - 1))
    lastTick = now
  }, 1)
  const cpuBefore = process.cpuUsage()
  const started = performance.now()
  let output = await operation()
  const elapsedMs = performance.now() - started
  const cpu = process.cpuUsage(cpuBefore)
  heapSamples.push(process.memoryUsage())
  await pause(5)
  clearInterval(heartbeat)
  clearInterval(timer)
  global.gc()
  const retained = process.memoryUsage()
  const summary = summarize(output)
  output = undefined
  global.gc()
  timerDrift.sort((left, right) => left - right)
  return {
    elapsedMs,
    cpuMs: (cpu.user + cpu.system) / 1000,
    eventLoopMaxMs: timerDrift.at(-1),
    eventLoopP99Ms: timerDrift[Math.floor(timerDrift.length * 0.99)],
    sampledHeapDeltaMiB:
      (Math.max(...heapSamples.map((s) => s.heapUsed)) - memoryBefore.heapUsed) / 2 ** 20,
    retainedHeapDeltaMiB: (retained.heapUsed - memoryBefore.heapUsed) / 2 ** 20,
    rssEndDeltaMiB: (retained.rss - memoryBefore.rss) / 2 ** 20,
    summary
  }
}

if (process.argv[2] === '--sample') {
  assert.equal(typeof global.gc, 'function')
  const [bundle, mode, input, sizeText] = process.argv.slice(3)
  const lib = await import(pathToFileURL(bundle).href)
  const size = Number(sizeText)
  if (mode === 'parser') {
    const summarize = (result) => {
      const count = result.sessions.reduce((n, s) => n + s.eventCount, 0)
      assert.equal(count, size)
      assert.equal(
        result.sessions.reduce((n, s) => n + s.totalTokens, 0),
        size * 110
      )
      return {
        events: count,
        sessions: result.sessions.length,
        ownedKeys: result.ownedEventKeys.length
      }
    }
    const parse = await measure(() => lib.parse(input, () => null), summarize)
    let parsed = await lib.parse(input, () => null)
    const wire = { sessions: parsed.sessions, dailyAggregates: parsed.dailyAggregates }
    parsed = undefined
    const serialized = JSON.stringify(wire)
    const clone = await measure(
      () => structuredClone(wire),
      (result) => {
        assert.deepEqual(result, wire)
        return { events: size }
      }
    )
    const recent = await measure(
      () => lib.project(wire.sessions, 'codex', 'all', 200, Date.parse('2026-12-04T12:00:00Z')),
      (rows) => ({ returned: rows.length })
    )
    console.log(
      JSON.stringify({
        mode,
        size,
        parse,
        clone,
        wireBytes: Buffer.byteLength(serialized),
        wireSha256: digest(serialized),
        fixtureBytes: readFileSync(input).length,
        recent
      })
    )
  } else if (mode === 'chat') {
    const workloads = createFoldWorkloads(size)
    const results = []
    for (const name of ['immediate-pairs', 'reverse-results', 'named-orphans-singletons']) {
      const { messages } = workloads.find((workload) => workload.name === name)
      const pipeline = lib.createPipeline()
      const cold = await measure(
        () => pipeline(messages),
        (result) => ({
          rows: result.rows.length,
          pairedRuns: result.paired.length,
          outputSha256: digest(JSON.stringify(result.rows))
        })
      )
      const warm = await measure(
        () => pipeline(messages),
        (result) => ({
          rows: result.rows.length,
          pairedRuns: result.paired.length,
          outputSha256: digest(JSON.stringify(result.rows))
        })
      )
      assert.equal(cold.summary.outputSha256, warm.summary.outputSha256)
      results.push({ name, inputRows: messages.length, cold, warm })
    }
    console.log(JSON.stringify({ mode, size, results }))
  } else {
    throw new Error(`Unknown workload: ${mode}`)
  }
} else {
  assert.equal(Number(process.versions.node.split('.')[0]), 24)
  const output = resolve(process.argv[2] ?? join(import.meta.dirname, 'module-profile.json'))
  const temporary = mkdtempSync(join(tmpdir(), 'tavro-module-profile-'))
  const sourceHashes = {}
  const artifact = {
    date: '2026-12-04',
    environment: {
      node: process.version,
      v8: process.versions.v8,
      cpu: cpus()[0]?.model,
      platform: process.platform,
      arch: process.arch,
      osRelease: release(),
      memoryBytes: totalmem()
    },
    sourceHashes,
    measurements: [],
    methodology:
      'Production code bundled once; synthetic inputs only. Each size/repetition uses a fresh Node process with a 60s timeout. 3 repetitions. Input generation and module bundling excluded. GC outside timed region. Heap is 10ms samples plus end sample, not absolute peak. Negative retained deltas are measurement noise/previous allocation release, not savings. Event-loop delay is 1ms heartbeat drift in this Node workload, not the existing Electron main thread; production scan already uses a worker. structuredClone is an in-process payload copy proxy, not measured Electron IPC. Chat derives all rows and pairs all tool results; real UI windowing usually renders fewer. Repeated projection uses identical immutable input. No actual user input/React commits/DOM/remote/network latency measured.'
  }
  try {
    const bundle = join(temporary, 'production.mjs')
    await build({
      stdin: {
        resolveDir: root,
        sourcefile: 'performance-audit.ts',
        loader: 'ts',
        contents: `
      export { parseCodexUsageFile as parse } from './src/main/codex-usage/codex-rollout-file-parse'
      export { projectUsageEventLog as project } from './src/main/usage/reporting/usage-event-log'
      import { createNativeChatMessageListProjection } from './src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-projection'
      import { deriveNativeChatRowContent } from './src/shared/native-chat/transcript/row-content/native-chat-row-content'
      import { pairNativeChatToolResults } from './src/shared/native-chat/tools/native-chat-tool-pairing'
      export function createPipeline() {
        const project = createNativeChatMessageListProjection()
        return messages => {
          const projection = project(messages)
          const rows = [...projection.conversation, ...Array.from(projection.subagentRows.values()).flat().map(row => row.message)]
          const paired = rows.flatMap(row => {
            const tools = deriveNativeChatRowContent(row.blocks).tools
            return tools.length > 0 ? [pairNativeChatToolResults(tools)] : []
          })
          return { rows, paired }
        }
      }
    `
      },
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: bundle,
      logLevel: 'silent',
      plugins: [
        {
          name: 'record-source',
          setup(builder) {
            builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
              if (!path.startsWith(join(root, 'src/'))) {
                return undefined
              }
              const contents = readFileSync(path, 'utf8')
              sourceHashes[relative(root, path)] = digest(contents)
              return {
                contents,
                loader: path.endsWith('.tsx') ? 'tsx' : 'ts',
                resolveDir: dirname(path)
              }
            })
          }
        }
      ]
    })
    for (const { mode, sizes } of [
      { mode: 'parser', sizes: [1000, 10000, 100000] },
      { mode: 'chat', sizes: [512, 8192] }
    ]) {
      for (const size of sizes) {
        const fixture = join(temporary, `rollout-${size}.jsonl`)
        if (mode === 'parser') {
          writeFileSync(
            fixture,
            `${JSON.stringify({
              type: 'session_meta',
              payload: {
                id: 'synthetic-session',
                cwd: '/synthetic/workspace'
              }
            })}\n`
          )
          let batch = ''
          for (let index = 0; index < size; index++) {
            batch += `${JSON.stringify({
              timestamp: new Date(Date.parse('2026-12-04T00:00:00Z') + index * 100).toISOString(),
              type: 'event_msg',
              payload: {
                type: 'token_count',
                info: {
                  model: 'gpt-5-codex',
                  last_token_usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 }
                }
              }
            })}\n`
            if ((index + 1) % 5000 === 0) {
              appendFileSync(fixture, batch)
              batch = ''
            }
          }
          if (batch) {
            appendFileSync(fixture, batch)
          }
        }
        for (let repetition = 1; repetition <= 3; repetition++) {
          const child = spawnSync(
            process.execPath,
            ['--expose-gc', import.meta.filename, '--sample', bundle, mode, fixture, String(size)],
            {
              encoding: 'utf8',
              timeout: 60_000,
              maxBuffer: 4 * 1024 ** 2,
              env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
            }
          )
          assert.equal(child.status, 0, child.error?.message ?? child.stderr)
          artifact.measurements.push({ repetition, ...JSON.parse(child.stdout) })
          writeFileSync(output, `${JSON.stringify(artifact, null, 2)}\n`)
          console.error(`Measured ${mode} ${size}, repetition ${repetition}`)
        }
      }
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
    artifact.temporaryRemoved = true
    writeFileSync(output, `${JSON.stringify(artifact, null, 2)}\n`)
  }
}
