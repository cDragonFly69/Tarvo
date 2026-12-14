import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { CcSwitchProtocolBridge } from '../../../../src/main/cc-switch/cc-switch-protocol-bridge.ts'
import {
  bridgeApiEndpoint,
  buildBridgeUpstreamHeaders
} from '../../../../src/main/cc-switch/cc-switch-protocol-headers.ts'

const CONCURRENCY = 48
const WARMUP_RUNS = 1
const MEASURED_RUNS = Number(process.env.BENCH_MEASURED_RUNS ?? 3)
const ASSET_DIR = import.meta.dirname
const MODE = process.argv[2]
if (MODE !== 'legacy' && MODE !== 'rust') {
  throw new Error('expected mode: legacy | rust')
}
const ROOT = resolve(ASSET_DIR, '../../../..')
const RUST_BINARY = join(
  ROOT,
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)
process.env.TAVRO_RUST_RUNTIME_PATH ??= RUST_BINARY

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

function summarizeTtfb(result) {
  return {
    wallMs: result.wallMs,
    throughputMBps: result.bytesTotal / (result.wallMs / 1000) / (1024 * 1024),
    ttfbMeanMs: mean(result.ttfbMs),
    ttfbP50Ms: percentile(result.ttfbMs, 0.5),
    ttfbP95Ms: percentile(result.ttfbMs, 0.95),
    ttfbMaxMs: Math.max(...result.ttfbMs),
    totalMeanMs: mean(result.totalMs),
    chunksPerRequestMin: Math.min(...result.chunksPerRequest),
    bytesTotal: result.bytesTotal
  }
}

function startUpstream() {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [join(ASSET_DIR, 'bench-upstream.mjs')], {
      stdio: ['ignore', 'pipe', 'inherit']
    })
    let buffer = ''
    child.on('error', reject)
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      const newline = buffer.indexOf('\n')
      if (newline === -1) {
        return
      }
      const parsed = JSON.parse(buffer.slice(0, newline))
      resolvePromise({ child, baseURL: `http://127.0.0.1:${parsed.port}` })
    })
  })
}

function runClient(url, key) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [join(ASSET_DIR, 'bench-client.mjs'), url, key, String(CONCURRENCY)],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    )
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code !== 0) {
        reject(new Error(`bench client exited ${code}`))
        return
      }
      resolvePromise(JSON.parse(output.trim()))
    })
  })
}

function legacyRoute(upstreamBase, provider) {
  const id = 'a'.repeat(64)
  const token = 'b'.repeat(64)
  const server = createServer(async (request, response) => {
    try {
      const rawUrl = request.url ?? ''
      const queryIndex = rawUrl.indexOf('?')
      const pathname = queryIndex !== -1 ? rawUrl.slice(0, queryIndex) : rawUrl
      const authorization = (request.headers.authorization ?? '').replace(/^Bearer /, '')
      const host = `127.0.0.1:${server.address().port}`
      if (
        request.method !== 'POST' ||
        !pathname.startsWith(`/bridge/${id}/v1/`) ||
        request.headers.origin ||
        request.headers.host !== host ||
        authorization !== token
      ) {
        response.writeHead(401, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            type: 'error',
            code: 'model_protocol_error',
            message: 'Model route authentication failed.',
            error: { type: 'api_error', message: 'Model route authentication failed.' }
          })
        )
        return
      }
      const chunks = []
      for await (const chunk of request) {
        chunks.push(chunk)
      }
      const rawText = Buffer.concat(chunks).toString('utf8')
      const body = JSON.parse(rawText)
      const headers = buildBridgeUpstreamHeaders(provider, 'responses', true, request.headers)
      const upstream = await fetch(bridgeApiEndpoint(provider, body.model), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10 * 60_000),
        headers: {
          ...headers,
          'content-type': request.headers['content-type'] ?? 'application/json',
          accept: request.headers.accept ?? 'text/event-stream'
        },
        body: rawText
      })
      response.writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') ?? 'application/json',
        'cache-control': 'no-store'
      })
      const reader = upstream.body.getReader()
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) {
            break
          }
          if (!response.write(value)) {
            await once(response, 'drain')
          }
        }
        response.end()
      } finally {
        await reader.cancel().catch(() => undefined)
        reader.releaseLock()
      }
    } catch (error) {
      if (response.headersSent) {
        response.end()
        return
      }
      response.writeHead(502, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          type: 'error',
          code: 'model_protocol_error',
          message: error instanceof Error ? error.message : 'bridge failure',
          error: { type: 'api_error', message: 'bridge failure' }
        })
      )
    }
  })
  server.maxConnections = 64
  server.listen(0, '127.0.0.1')
  return once(server, 'listening').then(() => ({
    server,
    url: `http://127.0.0.1:${server.address().port}/bridge/${id}/v1/responses`,
    key: token
  }))
}

async function measureSample(mode, url, key) {
  const monitor = monitorEventLoopDelay({ resolution: 1 })
  monitor.enable()
  const eluStart = performance.eventLoopUtilization()
  const cpuStart = process.cpuUsage()
  const rssStart = process.memoryUsage().rss
  let rssPeak = rssStart
  const sampler = setInterval(() => {
    const rss = process.memoryUsage().rss
    if (rss > rssPeak) {
      rssPeak = rss
    }
  }, 10)
  const result = await runClient(url, key)
  clearInterval(sampler)
  const loopMeanMs = monitor.mean / 1e6
  const loopP99Ms = monitor.percentile(99) / 1e6
  const loopMaxMs = monitor.max / 1e6
  monitor.disable()
  const elu = performance.eventLoopUtilization(eluStart)
  const cpu = process.cpuUsage(cpuStart)
  return {
    mode,
    ...summarizeTtfb(result),
    eventLoopMeanMs: loopMeanMs,
    eventLoopP99Ms: loopP99Ms,
    eventLoopMaxMs: loopMaxMs,
    eventLoopUtilization: elu.utilization,
    eventLoopActiveMs: elu.active,
    eventLoopIdleMs: elu.idle,
    cpuUserMs: cpu.user / 1000,
    cpuSystemMs: cpu.system / 1000,
    rssStartMB: rssStart / (1024 * 1024),
    rssPeakMB: rssPeak / (1024 * 1024),
    rssDeltaMB: (rssPeak - rssStart) / (1024 * 1024)
  }
}

function aggregate(samples) {
  const keys = [
    'wallMs',
    'throughputMBps',
    'ttfbMeanMs',
    'ttfbP50Ms',
    'ttfbP95Ms',
    'ttfbMaxMs',
    'totalMeanMs',
    'eventLoopMeanMs',
    'eventLoopP99Ms',
    'eventLoopMaxMs',
    'eventLoopUtilization',
    'eventLoopActiveMs',
    'eventLoopIdleMs',
    'cpuUserMs',
    'cpuSystemMs',
    'rssStartMB',
    'rssPeakMB',
    'rssDeltaMB'
  ]
  const summary = {}
  for (const key of keys) {
    const values = samples.map((sample) => sample[key])
    summary[key] = { mean: mean(values), min: Math.min(...values), max: Math.max(...values) }
  }
  return summary
}

const upstream = await startUpstream()
const provider = {
  authentication: 'api',
  app: 'codex',
  providerId: 'benchmark-fixture',
  name: 'Benchmark fixture',
  baseURL: upstream.baseURL,
  model: 'gpt-6.3-astra',
  protocol: 'responses',
  key: 'bench-secret-key',
  bearer: true,
  identity: 'a'.repeat(64),
  endpointIdentity: 'b'.repeat(64),
  reasoningLevels: []
}
let legacy
let bridge
let target
if (MODE === 'legacy') {
  legacy = await legacyRoute(upstream.baseURL, provider)
  target = { url: legacy.url, key: legacy.key }
} else {
  bridge = new CcSwitchProtocolBridge()
  await bridge.start()
  const endpoint = bridge.register(provider)
  target = { url: `${endpoint.baseURL}/responses`, key: endpoint.key }
}

for (let index = 0; index < WARMUP_RUNS; index += 1) {
  await runClient(target.url, target.key)
}
const samples = []
for (let index = 0; index < MEASURED_RUNS; index += 1) {
  samples.push(await measureSample(MODE, target.url, target.key))
}
const result = {
  config: { concurrency: CONCURRENCY, warmupRuns: WARMUP_RUNS, measuredRuns: MEASURED_RUNS },
  mode: MODE,
  samples,
  summary: aggregate(samples)
}

if (bridge) {
  await bridge.close()
}
if (legacy) {
  legacy.server.closeAllConnections()
  await new Promise((resolvePromise) => legacy.server.close(() => resolvePromise()))
}
upstream.child.kill('SIGTERM')
process.stdout.write(`${JSON.stringify(result)}\n`)
