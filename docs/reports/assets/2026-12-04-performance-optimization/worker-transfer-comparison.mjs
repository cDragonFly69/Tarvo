import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '../../../..')
const scratch = join(root, '.dravion/performance-optimization')
const bundle = join(scratch, 'scan-projection.mjs')

if (!isMainThread) {
  const { encodeUsageScanProjection } = await import(pathToFileURL(bundle).href)
  const sessions = Array.from({ length: 100 }, (_, index) => ({
    sessionId: `session-${index}`,
    usageEvents: []
  }))
  for (let index = 0; index < workerData.count; index++) {
    sessions[index % 100].usageEvents.push({
      timestamp: new Date(1796342400000 + index * 1000).toISOString(),
      day: '2026-12-04',
      model: 'gpt-5.4',
      projectKey: 'synthetic-project',
      projectLabel: 'Synthetic project',
      worktreeId: null,
      repoId: null,
      inputTokens: 100,
      outputTokens: 20,
      cachedInputTokens: 50,
      reasoningOutputTokens: 10,
      totalTokens: 120,
      longContextInputTokens: 0,
      longContextCachedInputTokens: 0,
      longContextOutputTokens: 0,
      hasInferredPricing: false
    })
  }
  const report = {
    sessions,
    dailyAggregates: [{ day: '2026-12-04', inputTokens: workerData.count * 100 }]
  }
  parentPort.on('message', ({ mode, basis }) => {
    const changed = mode === 'after-change'
    if (changed) {
      sessions[0].usageEvents[0].inputTokens++
      report.dailyAggregates[0].inputTokens++
    }
    const start = performance.now()
    const value = mode === 'before' ? report : encodeUsageScanProjection(report, basis)
    const encodeMs = performance.now() - start
    parentPort.postMessage({ value, encodeMs })
    if (changed) {
      sessions[0].usageEvents[0].inputTokens--
      report.dailyAggregates[0].inputTokens--
    }
  })
  parentPort.postMessage('ready')
} else {
  mkdirSync(scratch, { recursive: true })
  await build({
    stdin: {
      contents:
        "export * from './src/main/usage/scan-worker/usage-scan-projection'; export * from './src/main/usage/scan-worker/usage-scan-projection-encode'",
      loader: 'ts',
      resolveDir: root
    },
    bundle: true,
    outfile: bundle,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent'
  })
  const { reconcileUsageScanProjection } = await import(pathToFileURL(bundle).href)
  const measurements = []
  for (const count of [1000, 10000, 100000]) {
    const worker = new Worker(new URL(import.meta.url), { workerData: { count } })
    const receive = () =>
      new Promise((resolveMessage, reject) => {
        const failed = (error) => {
          worker.off('message', received)
          reject(error)
        }
        const received = (value) => {
          worker.off('error', failed)
          resolveMessage(value)
        }
        worker.once('error', failed)
        worker.once('message', received)
      })
    try {
      assert.equal(await receive(), 'ready')
      let previous
      for (const mode of ['before', 'after-cold', 'after-unchanged', 'after-change']) {
        for (let repetition = 0; repetition < 5; repetition++) {
          global.gc()
          const startHeap = process.memoryUsage().heapUsed
          const response = receive()
          const start = performance.now()
          worker.postMessage({
            mode,
            basis:
              mode === 'after-unchanged' || mode === 'after-change' ? previous.basis : undefined
          })
          const { value, encodeMs } = await response
          const transferMs = performance.now() - start
          const reconcileStart = performance.now()
          const report = reconcileUsageScanProjection(
            value,
            mode === 'after-cold' ? undefined : previous
          )
          const reconcileMs = performance.now() - reconcileStart
          const heapEndDeltaMiB = (process.memoryUsage().heapUsed - startHeap) / 2 ** 20
          assert.equal(report.sessions.length, 100)
          assert.equal(
            report.sessions[0].usageEvents[0].inputTokens,
            mode === 'after-change' ? 101 : 100
          )
          assert.equal(
            report.dailyAggregates[0].inputTokens,
            count * 100 + (mode === 'after-change' ? 1 : 0)
          )
          if (mode === 'after-unchanged') {
            assert.equal(report.sessions, previous.sessions)
            assert.equal(report.dailyAggregates, previous.dailyAggregates)
          }
          if (mode === 'after-cold') {
            previous = report
          }
          measurements.push({
            count,
            mode,
            repetition,
            transferMs,
            encodeMs,
            reconcileMs,
            heapEndDeltaMiB,
            payloadBytes: Buffer.byteLength(JSON.stringify(value))
          })
        }
      }
    } finally {
      await worker.terminate()
    }
  }
  writeFileSync(
    join(import.meta.dirname, 'worker-transfer-comparison.json'),
    `${JSON.stringify(
      {
        node: process.version,
        methodology:
          'Real worker_threads postMessage; synthetic reports created inside the worker. Transfer time includes encode and clone plus scheduling, excludes disk scan, persistence and worker startup. 100 sessions; unchanged and one-session correction. Heap is main end-minus-start, not peak or App RSS.',
        measurements
      },
      null,
      2
    )}\n`
  )
  console.log(JSON.stringify({ samples: measurements.length }))
}
