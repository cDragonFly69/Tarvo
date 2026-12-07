import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { parse } from '@babel/parser'

const root = resolve(import.meta.dirname, '../../../..')
const scratch = join(root, '.dravion/performance-optimization')
mkdirSync(scratch, { recursive: true })
const providers = ['codex', 'claude', 'opencode', 'muse']
const baseline = process.argv.includes('--baseline')
const hashes = {}
const digest = (text) => createHash('sha256').update(text).digest('hex')
const frozen = JSON.parse(
  readFileSync(join(import.meta.dirname, 'baseline-source-manifest.json'), 'utf8')
).sourceHashes

function sourceText(path) {
  const name = relative(root, path)
  const source = readFileSync(
    baseline ? join(import.meta.dirname, 'baseline-sources', `${name}.txt`) : path,
    'utf8'
  )
  if (baseline) {
    assert.equal(digest(source), frozen[name], `Baseline integrity: ${name}`)
  }
  return source
}

async function compile(provider) {
  const sourcePath = join(root, `src/main/${provider}-usage/store.ts`)
  const source = sourceText(sourcePath)
  hashes[relative(root, sourcePath)] = digest(source)
  const ast = parse(source, { sourceType: 'module', plugins: ['typescript'] }).program
  const text = (node) => source.slice(node.start, node.end)
  const imports = ast.body.filter((node) => node.type === 'ImportDeclaration').map(text)
  const klass = ast.body.find(
    (node) =>
      node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'ClassDeclaration'
  ).declaration
  const members = klass.body.body
    .filter((node) =>
      [
        'getSnapshot',
        'buildSnapshot',
        'snapshots',
        'getFilteredDaily',
        'getFilteredSessions'
      ].includes(node.key?.name)
    )
    .map(text)
  const constants = ast.body
    .filter(
      (node) =>
        node.type === 'VariableDeclaration' &&
        node.declarations.some((entry) => entry.id.name === 'EMPTY_HOUR')
    )
    .map(text)
  const aggregate =
    provider === 'claude'
      ? 'aggregateClaudeUsage'
      : `${provider === 'opencode' ? 'openCode' : provider}UsageAggregation.aggregate`
  const built = await build({
    stdin: {
      sourcefile: sourcePath,
      resolveDir: dirname(sourcePath),
      loader: 'ts',
      contents: `${imports.join('\n')}\n${constants.join('\n')}\n
        export class SnapshotProbe {
          constructor(state) { this.state = state }
          getScanState() { return this.state.scanState }
          ${members.join('\n')}
        }
        export const aggregate = ${aggregate}
      `
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    plugins: [
      {
        name: 'record-production-sources',
        setup(builder) {
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
            if (!path.startsWith(join(root, 'src/'))) {
              return undefined
            }
            const contents = sourceText(path)
            hashes[relative(root, path)] = digest(contents)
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
  const output = join(scratch, `${provider}-${baseline ? 'before' : 'after'}.mjs`)
  writeFileSync(output, built.outputFiles[0].text)
  return import(pathToFileURL(output).href)
}

const until = '2026-12-04T12:00:00Z'
function events(count, provider) {
  return Array.from({ length: count }, (_, index) => ({
    sessionId: `synthetic-${index % 20}`,
    timestamp: new Date(Date.parse(until) - (index % 30) * 3600000 - (index % 60000)).toISOString(),
    day: new Date(Date.parse(until) - (index % 30) * 3600000 - (index % 60000))
      .toISOString()
      .slice(0, 10),
    model: index % 3 ? (provider === 'claude' ? 'claude-sonnet-4-5' : 'gpt-5.4') : null,
    projectKey: `project-${index % 3}`,
    projectLabel: `Project ${index % 3}`,
    repoId: index % 2 ? 'repo' : null,
    worktreeId: index % 2 ? 'worktree' : null,
    cwd: null,
    gitBranch: null,
    inputTokens: index % 5 ? 100 : 300000,
    cachedInputTokens: 20,
    outputTokens: 10,
    reasoningOutputTokens: 2,
    totalTokens: index % 5 ? 110 : 300010,
    cacheReadTokens: 20,
    cacheWriteTokens: 5,
    cacheWrite1hTokens: 1,
    hasInferredPricing: false,
    longContextInputTokens: index % 5 ? 0 : 300000,
    longContextCachedInputTokens: index % 5 ? 0 : 20,
    longContextOutputTokens: index % 5 ? 0 : 10,
    estimatedCostUsd: 0.001,
    cacheWriteInputTokens: 5
  }))
}

const measurements = []
let comparisons = 0
for (const provider of providers) {
  const current = await compile(provider)
  if (baseline) {
    continue
  }
  const previous = await import(pathToFileURL(join(scratch, `${provider}-before.mjs`)).href)
  for (const count of [1000, 10000, 100000]) {
    const state = { ...previous.aggregate(events(count, provider)), scanState: { enabled: true } }
    const oldStore = new previous.SnapshotProbe(state)
    const newStore = new current.SnapshotProbe(state)
    for (const scope of ['all', 'tavro']) {
      for (const range of ['24h', '7d', '30d', '90d', 'all']) {
        assert.deepEqual(
          newStore.getSnapshot(scope, range, 10, until),
          oldStore.getSnapshot(scope, range, 10, until)
        )
        comparisons++
      }
    }
    const first = newStore.getSnapshot('all', '24h', 10, until)
    assert.equal(newStore.getSnapshot('all', '24h', 10, until).summary, first.summary)
    state.scanState = { enabled: false, isScanning: true }
    assert.equal(newStore.getSnapshot('all', '24h', 10, until).scanState, state.scanState)
    const changed = previous.aggregate(events(count + 1, provider))
    state.sessions = changed.sessions
    state.dailyAggregates = changed.dailyAggregates
    assert.deepEqual(
      newStore.getSnapshot('all', '24h', 10, until),
      oldStore.getSnapshot('all', '24h', 10, until)
    )
    for (const end of ['2026-12-04T12:01:00Z', '2026-12-05T00:00:00Z']) {
      assert.deepEqual(
        newStore.getSnapshot('all', '24h', 10, end),
        oldStore.getSnapshot('all', '24h', 10, end)
      )
      comparisons++
    }
    for (const implementation of ['before', 'after-cold', 'after-cached']) {
      const library = implementation === 'before' ? previous : current
      const store = new library.SnapshotProbe(state)
      if (implementation === 'after-cached') {
        store.getSnapshot('all', '24h', 10, until)
      }
      for (let repetition = 1; repetition <= 3; repetition++) {
        const target = implementation === 'after-cold' ? new library.SnapshotProbe(state) : store
        global.gc()
        const startHeap = process.memoryUsage().heapUsed
        const start = performance.now()
        const snapshot = target.getSnapshot('all', '24h', 10, until)
        const elapsedMs = performance.now() - start
        const heapEndDeltaMiB = (process.memoryUsage().heapUsed - startHeap) / 2 ** 20
        measurements.push({
          provider,
          count,
          implementation,
          repetition,
          elapsedMs,
          heapEndDeltaMiB,
          outputBytes: Buffer.byteLength(JSON.stringify(snapshot))
        })
      }
    }
  }
}
const result = {
  sourceHashes: hashes,
  comparisons,
  measurements,
  node: process.version,
  methodology:
    'Production store methods and fields extracted by Babel AST. Baseline dependencies frozen with pre-edit SHA256 and included in baseline-sources. Store persistence lifecycle excluded. Synthetic data with known/unknown models, long context, multiple days and attribution; same input for before/after. Cache invalidation and scan state checked. Heap=end-minus-start, not peak or App RSS. No user data read.'
}
writeFileSync(
  join(import.meta.dirname, baseline ? 'snapshot-baseline.json' : 'snapshot-comparison.json'),
  `${JSON.stringify(result, null, 2)}\n`
)
console.log(JSON.stringify({ baseline, comparisons, measurements: measurements.length }))
