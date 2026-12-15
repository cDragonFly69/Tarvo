#!/usr/bin/env node
/**
 * Three-stage probe for 5k file listing, short full-text search, and single OpenCode SQLite
 * history reads. Measures cumulative spawn_ms / first_batch_ms / total_ms for cold (no reused
 * resident state) and warm (resident channel reuse) calls separately.
 * Usage:
 *   TAVRO_BACKGROUND_LAUNCH=1 ./node_modules/.bin/tsx config/scripts/performance/rust-runtime/workspace-search-history-three-stage-benchmark.mjs \
 *     --runtime <tavro-rust> --output-dir <dir> [--cold-rounds 4] [--warm-rounds 8]
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { spawnProcess } from '@tavro/process-host'
import { bundledRipgrepCommand } from '../../../../src/main/ripgrep/bundled-ripgrep-path'
import { buildRgArgsForQuickOpen } from '../../../../src/shared/quick-open/quick-open-filter'
import { runRustWorkspaceListFiles } from '../../../../src/main/ipc/filesystem/search/rust-workspace-list-files'
import { runRustWorkspaceTextSearch } from '../../../../src/main/ripgrep/rust-workspace-text-search'
import {
  readOpenCodeTranscriptPageViaRust,
  readOpenCodeTranscriptSignalViaRust
} from '../../../../src/main/native-chat/transcript-history/opencode/rust-opencode-history'
import { RustMultiplexChannel } from '../../../../src/main/rust-runtime/rust-multiplex-channel'
import {
  disposeRustMultiplexClientGracefully,
  getRustMultiplexClient
} from '../../../../src/main/rust-runtime/rust-multiplex-client'

const args = process.argv.slice(2)
function option(name, fallback) {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1]
}
function integer(name, fallback) {
  const value = Number(option(name, fallback))
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid ${name}`)
  }
  return value
}
function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}
function p95(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]
}
function round3(value) {
  return Number(value.toFixed(3))
}
function summarize(samples) {
  const stat = (key) => {
    const values = samples.map((sample) => sample[key]).filter((value) => value !== null)
    return values.length === 0
      ? { median: null, p95: null }
      : { median: round3(median(values)), p95: round3(p95(values)) }
  }
  return {
    samples: samples.length,
    spawnMs: stat('spawnMs'),
    firstBatchMs: stat('firstBatchMs'),
    totalMs: stat('totalMs'),
    spawnSharePct:
      samples.length === 0
        ? null
        : round3(
            (samples.reduce((sum, sample) => sum + (sample.spawnMs ?? 0), 0) /
              samples.reduce((sum, sample) => sum + sample.totalMs, 0)) *
              100
          ),
    spawnedProcesses: samples.map((sample) => sample.spawnedProcesses)
  }
}

const FIXTURE_SESSION = 'ses-perf2-p1'
const SHORT_QUERIES = ['TODO', 'error', 'import', 'return', 'const']

function writeFixtureTree(root) {
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  const extensions = ['.ts', '.ts', '.ts', '.ts', '.ts', '.ts', '.ts', '.tsx', '.md', '.json']
  let count = 0
  for (let dir = 0; dir < 50; dir++) {
    const folder = join(root, 'src', `module-${String(dir).padStart(2, '0')}`)
    mkdirSync(folder, { recursive: true })
    for (let file = 0; file < 100; file++) {
      const id = dir * 100 + file
      const ext = extensions[file % extensions.length]
      const name = `file-${String(file).padStart(3, '0')}${ext}`
      const body =
        ext === '.json'
          ? JSON.stringify({ id, module: dir, items: [id, id + 1] }, null, 2)
          : [
              `// fixture ${id}`,
              id % 4 === 0 ? `import { helper${dir} } from './helper'` : `// module ${dir}`,
              id % 3 === 0 ? `export const value${id} = ${id}` : `export let value${id} = ${id}`,
              id % 5 === 0 ? `function compute${id}(input) { return input + ${id} }` : '',
              id % 7 === 0 ? `let note = 'TODO: follow up on item ${id}'` : '',
              id % 11 === 0 ? `throw new Error('fixture issue ${id}')` : '',
              `export default value${id}`,
              ''
            ].join('\n')
      writeFileSync(join(folder, name), body, 'utf8')
      count++
    }
  }
  return count
}

function writeFixtureDatabase(path) {
  rmSync(path, { force: true })
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, title TEXT,
        time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
        seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL, type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL,
        time_updated INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (message_id, ordinal));
    `)
    const base = 1_740_000_000_000
    db.exec('BEGIN')
    db.prepare(
      "INSERT INTO session_v2 VALUES (?, '/workspace/bench', 'Benchmark session', ?, ?)"
    ).run(FIXTURE_SESSION, base, base + 600_000)
    const insertMessage = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)')
    const insertPart = db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, NULL, ?, ?, ?)')
    for (let seq = 1; seq <= 600; seq++) {
      const time = base + seq * 1_000
      if (seq % 2 === 1) {
        insertMessage.run(
          `msg_u_${seq}`,
          FIXTURE_SESSION,
          'user',
          seq,
          time,
          time,
          JSON.stringify({ text: `user prompt ${seq}` })
        )
        continue
      }
      const messageId = `msg_a_${seq}`
      insertMessage.run(
        messageId,
        FIXTURE_SESSION,
        'assistant',
        seq,
        time,
        time,
        JSON.stringify({ content: [], finish: 'stop' })
      )
      insertPart.run(
        messageId,
        FIXTURE_SESSION,
        0,
        'reasoning',
        time,
        time,
        JSON.stringify({ type: 'reasoning', text: `reasoning for turn ${seq}` })
      )
      insertPart.run(
        messageId,
        FIXTURE_SESSION,
        1,
        'text',
        time + 1,
        time + 1,
        JSON.stringify({ type: 'text', text: `answer for turn ${seq} ${'x'.repeat(80)}` })
      )
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

function createRecorder() {
  return {
    startedAt: performance.now(),
    spawnMs: null,
    firstBatchMs: null,
    totalMs: null,
    spawnedProcesses: 0
  }
}
function elapsed(recorder) {
  return performance.now() - recorder.startedAt
}
function markSpawn(recorder) {
  recorder.spawnedProcesses++
  recorder.spawnMs ??= elapsed(recorder)
}
function markFirstBatch(recorder) {
  recorder.firstBatchMs ??= elapsed(recorder)
}
function markDispatch(recorder) {
  if (recorder.spawnMs === null) {
    recorder.spawnMs = elapsed(recorder)
  }
}
function instrumentedSpawn(recorder) {
  return (spec) => {
    const child = spawnProcess(spec)
    child.once('spawn', () => markSpawn(recorder))
    child.once('error', () => markSpawn(recorder))
    child.stdout?.prependListener('data', () => markFirstBatch(recorder))
    return child
  }
}

let activeRecorder = null
const originalChannelRequest = RustMultiplexChannel.prototype.request
RustMultiplexChannel.prototype.request = function (service, op, params, options) {
  const recorder = activeRecorder
  if (!recorder || service !== 'opencode-history') {
    return originalChannelRequest.call(this, service, op, params, options)
  }
  const pending = originalChannelRequest.call(this, service, op, params, options)
  markDispatch(recorder)
  return pending.then((value) => {
    markFirstBatch(recorder)
    return value
  })
}

async function measureScenario(ctx, scenario, operation) {
  const { runtime, rgProgram, tree, dbPath, primaryArgs, ignoredPassArgs, historyMode } = ctx
  const recorder = createRecorder()
  const spawn = instrumentedSpawn(recorder)
  const isHistory = scenario.startsWith('opencode-history')
  const historySpawn = isHistory && historyMode === 'short' ? spawn : undefined
  const historyResident = isHistory && !historySpawn
  const pidBefore = historyResident ? getRustMultiplexClient().pid : null
  if (historyResident) {
    activeRecorder = recorder
  }
  const run = async () => {
    if (scenario === 'list-files-5000') {
      const result = await runRustWorkspaceListFiles({
        authorizedRootPath: tree,
        primaryArgs,
        ignoredPassArgs,
        includeIgnored: true,
        excludePathPrefixes: [],
        maxResults: 5000,
        executable: runtime,
        rgProgram,
        spawn
      })
      return {
        value: {
          files: [...result.files].sort(),
          serializedBytes: result.serializedBytes,
          parseablePathCount: result.parseablePathCount,
          stoppedEarly: result.stoppedEarly
        },
        exact: result
      }
    }
    if (scenario === 'text-search-short') {
      const result = await runRustWorkspaceTextSearch({
        hostManaged: true,
        options: {
          rootPath: tree,
          query: operation,
          caseSensitive: true,
          wholeWord: false,
          useRegex: false,
          maxResults: 2000
        },
        rootPath: tree,
        resultRootPath: tree,
        onSpawn: () => () => undefined,
        executable: runtime,
        rgProgram,
        spawn
      })
      return {
        value: {
          totalMatches: result.totalMatches,
          truncated: result.truncated,
          files: [...result.files]
            .map((file) => ({
              relativePath: file.relativePath,
              matches: [...file.matches].sort(
                (a, b) => a.line - b.line || a.column - b.column || a.matchLength - b.matchLength
              )
            }))
            .sort((a, b) => a.relativePath.localeCompare(b.relativePath))
        },
        exact: result
      }
    }
    if (scenario === 'opencode-history-signal') {
      const result = await readOpenCodeTranscriptSignalViaRust(
        { dbPath, sessionId: FIXTURE_SESSION },
        undefined,
        historySpawn
      )
      return { value: result, exact: result }
    }
    if (scenario === 'opencode-history-page') {
      const result = await readOpenCodeTranscriptPageViaRust(
        { dbPath, sessionId: FIXTURE_SESSION, limit: 100 },
        undefined,
        historySpawn
      )
      return { value: result, exact: result }
    }
    throw new Error(`Unknown scenario ${scenario}`)
  }
  try {
    const { value } = await run()
    recorder.totalMs = elapsed(recorder)
    if (historyResident) {
      const pidAfter = getRustMultiplexClient().pid
      recorder.spawnedProcesses = pidAfter !== null && pidAfter !== pidBefore ? 1 : 0
    }
    return {
      operation,
      spawnMs: recorder.spawnMs === null ? null : round3(recorder.spawnMs),
      firstBatchMs: recorder.firstBatchMs === null ? null : round3(recorder.firstBatchMs),
      totalMs: round3(recorder.totalMs),
      spawnedProcesses: recorder.spawnedProcesses,
      outputHash: digest(value)
    }
  } catch (error) {
    recorder.totalMs = elapsed(recorder)
    throw error
  } finally {
    activeRecorder = null
  }
}

async function resetResidentState() {
  await disposeRustMultiplexClientGracefully(1_000).catch(() => {})
}

async function main() {
  const runtime = resolve(
    option('--runtime', join(process.cwd(), 'native/tavro-rust/.build/darwin-arm64/tavro-rust'))
  )
  const outputDir = resolve(option('--output-dir', join(process.cwd(), '.tmp-perf2-p1')))
  const coldRounds = integer('--cold-rounds', 8)
  const warmRounds = integer('--warm-rounds', 8)
  const warmupRounds = integer('--warmup-rounds', 2)
  const historyMode = option('--history-mode', 'resident')
  if (historyMode !== 'resident' && historyMode !== 'short') {
    throw new Error('Invalid --history-mode (expected resident or short)')
  }
  process.env.TAVRO_RUST_RUNTIME_PATH = runtime
  const rgProgram = bundledRipgrepCommand({ wsl: false })
  mkdirSync(outputDir, { recursive: true })
  const tree = join(outputDir, 'fixtures', 'tree')
  const dbPath = join(outputDir, 'fixtures', 'opencode.db')
  mkdirSync(join(outputDir, 'fixtures'), { recursive: true })
  const treeFileCount = writeFixtureTree(tree)
  writeFixtureDatabase(dbPath)
  const built = buildRgArgsForQuickOpen({
    searchRoot: '.',
    excludePathPrefixes: [],
    forceSlashSeparator: false
  })
  const ctx = {
    runtime,
    rgProgram,
    tree,
    dbPath,
    primaryArgs: [...built.primary],
    ignoredPassArgs: [...built.ignoredPass],
    historyMode
  }
  const loadStart = loadavg()
  const scenarios = [
    { id: 'list-files-5000', ops: ['list-files-5000'] },
    { id: 'text-search-short', ops: SHORT_QUERIES },
    { id: 'opencode-history-signal', ops: ['signal'] },
    { id: 'opencode-history-page', ops: ['page'] }
  ]
  const results = []
  for (const scenario of scenarios) {
    const cold = []
    for (let round = 0; round < coldRounds; round++) {
      await resetResidentState()
      const op = scenario.ops[round % scenario.ops.length]
      const sample = await measureScenario(ctx, scenario.id, op)
      cold.push({ round, stage: 'cold', ...sample })
    }
    const warm = []
    for (let round = 0; round < warmupRounds; round++) {
      const op = scenario.ops[round % scenario.ops.length]
      await measureScenario(ctx, scenario.id, op)
    }
    for (let round = 0; round < warmRounds; round++) {
      const op = scenario.ops[round % scenario.ops.length]
      const sample = await measureScenario(ctx, scenario.id, op)
      warm.push({ round, stage: 'warm', ...sample })
    }
    const hashesByOperation = new Map()
    let outputHashConsistentAcrossStages = true
    for (const sample of [...cold, ...warm]) {
      const previous = hashesByOperation.get(sample.operation)
      if (previous === undefined) {
        hashesByOperation.set(sample.operation, sample.outputHash)
      } else if (previous !== sample.outputHash) {
        outputHashConsistentAcrossStages = false
      }
    }
    const operationSummary = Object.fromEntries(
      scenario.ops.map((operation) => [
        operation,
        {
          cold: summarize(cold.filter((sample) => sample.operation === operation)),
          warm: summarize(warm.filter((sample) => sample.operation === operation))
        }
      ])
    )
    results.push({
      scenario: scenario.id,
      cold: { summary: summarize(cold), samples: cold },
      warm: { summary: summarize(warm), samples: warm },
      operationSummary,
      outputHashConsistentAcrossStages
    })
  }
  const report = {
    generatedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    nodeVersion: process.version,
    cpuModel: cpus()[0]?.model ?? 'unknown',
    loadavgStart: loadStart,
    loadavgEnd: loadavg(),
    runtime,
    runtimeSha256: createHash('sha256').update(readFileSync(runtime)).digest('hex'),
    rounds: { cold: coldRounds, warm: warmRounds, warmup: warmupRounds },
    historyMode,
    fixture: { treeFileCount, sessionId: FIXTURE_SESSION, shortQueries: SHORT_QUERIES },
    definitions: {
      cold: 'fresh call with no reused resident Rust channel; no warmup precedes cold samples',
      warm: 'call after explicit untimed warmup with resident channel reuse when the path supports it',
      spawnMs:
        'call start to Rust child spawn event (one-shot path) or request dispatch into the resident channel (resident path)',
      firstBatchMs: 'call start to first response data or resolved response batch',
      totalMs: 'call start to completed operation'
    },
    limitations:
      'Node process imports and host kernel page cache are already warm; child peak RSS and full Electron UI are excluded.',
    scenarios: results
  }
  const outPath = join(outputDir, 'three-stage.json')
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  console.log(
    JSON.stringify(
      {
        outPath,
        runtimeSha256: report.runtimeSha256,
        scenarios: results.map((entry) => ({
          scenario: entry.scenario,
          cold: entry.cold.summary,
          warm: entry.warm.summary,
          hashConsistent: entry.outputHashConsistentAcrossStages
        }))
      },
      null,
      2
    )
  )
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
