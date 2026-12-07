import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { build } from 'esbuild'
import { parse } from '@babel/parser'

const root = resolve(import.meta.dirname, '../../../..')
const outputPath = resolve(process.argv[2] ?? join(import.meta.dirname, 'snapshot-profile.json'))
const sourcePath = join(root, 'src/main/codex-usage/store.ts')
const source = readFileSync(sourcePath, 'utf8')
const ast = parse(source, { sourceType: 'module', plugins: ['typescript'] }).program
const text = (node) => source.slice(node.start, node.end)
const imports = ast.body.filter((node) => node.type === 'ImportDeclaration').map(text)
const klass = ast.body
  .map((node) => (node.type === 'ExportNamedDeclaration' ? node.declaration : node))
  .find((node) => node?.type === 'ClassDeclaration' && node.id?.name === 'CodexUsageStore')
const method = klass.body.body.find(
  (node) => node.type === 'ClassMethod' && node.key.name === 'getSnapshot'
)
const constant = ast.body.find(
  (node) =>
    node.type === 'VariableDeclaration' &&
    node.declarations.some((declaration) => declaration.id.name === 'EMPTY_HOUR')
)
assert.ok(method && constant)
const hashes = {}
const hash = (value) => createHash('sha256').update(value).digest('hex')
const built = await build({
  stdin: {
    sourcefile: sourcePath,
    resolveDir: dirname(sourcePath),
    loader: 'ts',
    contents: `${imports.join('\n')}\n${text(constant)}\n
    class SnapshotProbe { ${text(method)} }
    export const snapshot = SnapshotProbe.prototype.getSnapshot
    export { codexUsageAggregation as aggregation }
  `
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  logLevel: 'silent',
  plugins: [
    {
      name: 'snapshot-source-record',
      setup(builder) {
        builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
          if (!path.startsWith(join(root, 'src/'))) {
            return undefined
          }
          const contents = readFileSync(path, 'utf8')
          hashes[relative(root, path)] = hash(contents)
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
hashes[relative(root, sourcePath)] = hash(source)
const lib = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
)
const measurements = []
const until = '2026-12-04T12:00:00Z'
for (const count of [1000, 10000, 100000]) {
  const events = Array.from({ length: count }, (_, index) => ({
    sessionId: `synthetic-${index % 20}`,
    timestamp: new Date(Date.parse('2026-12-04T00:00:00Z') + index * 100).toISOString(),
    day: '2026-12-04',
    model: 'gpt-5-codex',
    projectKey: 'synthetic',
    projectLabel: 'Synthetic',
    repoId: null,
    worktreeId: null,
    inputTokens: 100,
    cachedInputTokens: 0,
    outputTokens: 10,
    reasoningOutputTokens: 0,
    totalTokens: 110,
    hasInferredPricing: false,
    longContextInputTokens: 0,
    longContextCachedInputTokens: 0,
    longContextOutputTokens: 0,
    estimatedCostUsd: 0.001,
    cacheWriteInputTokens: 0
  }))
  const state = { ...lib.aggregation.aggregate(events), scanState: { enabled: true } }
  const host = { state, getScanState: () => state.scanState }
  lib.snapshot.call(host, 'all', '24h', 10, until)
  for (let repetition = 1; repetition <= 3; repetition++) {
    global.gc()
    const before = process.memoryUsage()
    const start = performance.now()
    let snapshot = lib.snapshot.call(host, 'all', '24h', 10, until)
    const elapsedMs = performance.now() - start
    const heapEnd = process.memoryUsage().heapUsed
    assert.equal(snapshot.summary.totalTokens, count * 110)
    assert.equal(
      snapshot.hourly.reduce((sum, point) => sum + point.totalTokens, 0),
      count * 110
    )
    measurements.push({
      kind: 'synthetic',
      count,
      repetition,
      elapsedMs,
      heapEndDeltaMiB: (heapEnd - before.heapUsed) / 2 ** 20,
      outputBytes: Buffer.byteLength(JSON.stringify(snapshot)),
      totalsMatch: true
    })
    snapshot = undefined
  }
}

const cachePath = join(homedir(), 'Library/Application Support/tavro/tavro-codex-usage.json')
const original = readFileSync(cachePath)
const state = JSON.parse(original)
const host = { state, getScanState: () => state.scanState }
const eventCount = state.sessions.reduce(
  (sum, session) => sum + (session.usageEvents?.length ?? 0),
  0
)
for (let repetition = 1; repetition <= 3; repetition++) {
  global.gc()
  const before = process.memoryUsage()
  const start = performance.now()
  const snapshot = lib.snapshot.call(host, 'all', '24h', 10, until)
  const elapsedMs = performance.now() - start
  measurements.push({
    kind: 'real-cache-readonly',
    count: eventCount,
    sessions: state.sessions.length,
    repetition,
    elapsedMs,
    heapEndDeltaMiB: (process.memoryUsage().heapUsed - before.heapUsed) / 2 ** 20,
    outputBytes: Buffer.byteLength(JSON.stringify(snapshot))
  })
}
writeFileSync(
  outputPath,
  `${JSON.stringify(
    {
      node: process.version,
      sourceHashes: hashes,
      sourceExtraction:
        'Exact getSnapshot method and EMPTY_HOUR constant extracted using Babel TypeScript AST; imports unchanged and tree-shaken. No store lifecycle, worker, filesystem writes or UI instantiated.',
      scope:
        'Pure synchronous snapshot generation, not button-to-chart latency. 3 samples per size, synthetic samples have one warmup; real-cache sample 1 includes initial projection. 24h window fixed. Heap is end-minus-start, not peak or retained memory. No user data or paths exported.',
      cacheUnchanged: hash(original) === hash(readFileSync(cachePath)),
      measurements
    },
    null,
    2
  )}\n`
)
console.log(JSON.stringify({ output: outputPath, samples: measurements.length }))
