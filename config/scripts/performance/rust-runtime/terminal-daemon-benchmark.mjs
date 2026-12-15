#!/usr/bin/env node
// Real-binary benchmark: pure Rust persistent terminal daemon vs Node daemon-entry.js baseline.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { arch, cpus, loadavg, platform, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

const REPO_ROOT = resolve(import.meta.dirname, '../../../..')
const RUST_BINARY = join(REPO_ROOT, 'native/tavro-rust/.build/darwin-arm64/tavro-rust')
const NODE_ENTRY = join(REPO_ROOT, 'out/main/daemon-entry.js')
const PROTOCOL_VERSION = 63
const FLOOD_BYTES = 64 * 1024 * 1024
const ACTIVE_SESSIONS = 8

function readArg(name, fallback) {
  const index = process.argv.indexOf(name)
  return index !== -1 ? process.argv[index + 1] : fallback
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function median(values) {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((left, right) => left - right)
  const midpoint = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[midpoint - 1] + sorted[midpoint]) / 2 : sorted[midpoint]
}

function percentile(values, p) {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

function rssKb(pid) {
  try {
    const raw = execFileSync('/bin/ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })
    const parsed = Number(raw.trim())
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

class DaemonHarness {
  constructor(kind, dir) {
    this.kind = kind
    this.dir = dir
    this.socketPath = join(dir, `daemon-v${PROTOCOL_VERSION}.sock`)
    this.tokenPath = join(dir, `daemon-v${PROTOCOL_VERSION}.token`)
    this.pidPath = join(dir, `daemon-v${PROTOCOL_VERSION}.pid`)
    this.child = null
    this.pid = null
    this.control = null
    this.stream = null
    this.controlBuffer = ''
    this.streamBuffer = Buffer.alloc(0)
    this.pending = new Map()
    this.requestCounter = 0
    this.listeners = new Set()
    this.dataListeners = new Set()
    this.closeListeners = new Set()
  }

  async start() {
    if (this.kind === 'rust') {
      this.child = spawn(
        RUST_BINARY,
        [
          'terminal-daemon',
          '--socket',
          this.socketPath,
          '--token',
          this.tokenPath,
          '--pid-record',
          this.pidPath,
          '--launch-nonce',
          'bench-nonce',
          '--entry-path',
          RUST_BINARY,
          '--app-version',
          '0.0.0-bench',
          '--ready-stdout'
        ],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, TAVRO_DIAGNOSTICS_DISABLED: '1' }
        }
      )
      this.pid = this.child.pid
      await new Promise((resolveReady, rejectReady) => {
        let buffer = ''
        let stderr = ''
        const timer = setTimeout(
          () => rejectReady(new Error(`Rust daemon startup timed out: ${stderr}`)),
          10_000
        )
        this.child.stderr.on('data', (chunk) => {
          stderr += chunk.toString('utf8')
        })
        this.child.stdout.on('data', (chunk) => {
          buffer += chunk.toString('utf8')
          let index = buffer.indexOf('\n')
          while (index !== -1) {
            const line = buffer.slice(0, index).trim()
            buffer = buffer.slice(index + 1)
            if (line) {
              try {
                const message = JSON.parse(line)
                if (message.type === 'ready') {
                  clearTimeout(timer)
                  resolveReady()
                }
              } catch {
                // Ignore non-protocol lines.
              }
            }
            index = buffer.indexOf('\n')
          }
        })
        this.child.once('exit', (code) => {
          clearTimeout(timer)
          rejectReady(new Error(`Rust daemon exited during startup with code ${code}: ${stderr}`))
        })
      })
    } else {
      this.child = spawn(
        process.execPath,
        [
          '--max-semi-space-size=4',
          NODE_ENTRY,
          '--socket',
          this.socketPath,
          '--token',
          this.tokenPath,
          '--pid-record',
          this.pidPath,
          '--launch-nonce',
          'bench-nonce',
          '--entry-path',
          NODE_ENTRY,
          '--app-version',
          '0.0.0-bench'
        ],
        {
          stdio: ['ignore', 'ignore', 'pipe'],
          env: { ...process.env, TAVRO_DIAGNOSTICS_DISABLED: '1' }
        }
      )
      this.pid = this.child.pid
      const deadline = Date.now() + 12_000
      while (Date.now() < deadline) {
        if (existsSync(this.tokenPath)) {
          try {
            if (
              readFileSync(this.tokenPath, 'utf8').trim().length > 0 &&
              existsSync(this.socketPath)
            ) {
              break
            }
          } catch {
            // Still publishing.
          }
        }
        await sleep(50)
      }
    }
    await this.connect()
  }

  async connect() {
    const token = readFileSync(this.tokenPath, 'utf8').trim()
    const connectSocket = () =>
      new Promise((resolveConnect, rejectConnect) => {
        const socket = connect(this.socketPath)
        socket.once('connect', () => resolveConnect(socket))
        socket.once('error', rejectConnect)
      })
    this.control = await connectSocket()
    this.stream = await connectSocket()
    await this.sendHello(this.control, 'control', token)
    await this.sendHello(this.stream, 'stream', token, { streamFraming: 'binary-v1' })
    this.control.on('data', (chunk) => this.onControlData(chunk))
    this.stream.on('data', (chunk) => this.onStreamData(chunk))
    this.control.on('close', () => this.notifyClose())
    this.stream.on('close', () => this.notifyClose())
  }

  sendHello(socket, role, token, extra = {}) {
    return new Promise((resolveHello, rejectHello) => {
      let buffer = ''
      const onData = (chunk) => {
        buffer += chunk.toString('utf8')
        const index = buffer.indexOf('\n')
        if (index === -1) {
          return
        }
        socket.off('data', onData)
        const line = buffer.slice(0, index)
        const remainder = buffer.slice(index + 1)
        try {
          const message = JSON.parse(line)
          if (message.type !== 'hello' || message.ok !== true) {
            rejectHello(new Error(`hello rejected: ${line}`))
            return
          }
          if (role === 'stream' && message.streamFraming === 'binary-v1') {
            this.binaryStream = true
          }
          if (remainder.length > 0) {
            process.nextTick(() => socket.emit('data', Buffer.from(remainder, 'utf8')))
          }
          resolveHello(message)
        } catch (error) {
          rejectHello(error instanceof Error ? error : new Error(String(error)))
        }
      }
      socket.on('data', onData)
      socket.write(
        `${JSON.stringify({ type: 'hello', version: PROTOCOL_VERSION, token, clientId: 'bench', role, ...extra })}\n`
      )
    })
  }

  onControlData(chunk) {
    this.controlBuffer += chunk.toString('utf8')
    let index = this.controlBuffer.indexOf('\n')
    while (index !== -1) {
      const line = this.controlBuffer.slice(0, index)
      this.controlBuffer = this.controlBuffer.slice(index + 1)
      if (line.trim()) {
        try {
          const message = JSON.parse(line)
          if (message.id && this.pending.has(message.id)) {
            const waiter = this.pending.get(message.id)
            this.pending.delete(message.id)
            if (message.ok) {
              waiter.resolve(message.payload)
            } else {
              waiter.reject(new Error(message.error ?? 'RPC failed'))
            }
          }
        } catch {
          // Ignore malformed lines.
        }
      }
      index = this.controlBuffer.indexOf('\n')
    }
  }

  onStreamData(chunk) {
    this.streamBuffer = Buffer.concat([this.streamBuffer, chunk])
    while (this.streamBuffer.length >= 5) {
      const kind = this.streamBuffer[0]
      const bodyBytes = this.streamBuffer.readUInt32BE(1)
      if (this.streamBuffer.length < 5 + bodyBytes) {
        break
      }
      const body = this.streamBuffer.subarray(5, 5 + bodyBytes)
      this.streamBuffer = this.streamBuffer.subarray(5 + bodyBytes)
      if (kind === 2) {
        const metaLength = body.readUInt16BE(0)
        const metadata = JSON.parse(body.subarray(2, 2 + metaLength).toString('utf8'))
        if (metadata.event === 'data') {
          const data = body.subarray(2 + metaLength).toString('utf8')
          const event = { sessionId: metadata.sessionId, data }
          for (const listener of this.dataListeners) {
            listener(event)
          }
        }
      } else if (kind === 1) {
        const event = JSON.parse(body.toString('utf8'))
        for (const listener of this.listeners) {
          listener(event)
        }
      }
    }
  }

  notifyClose() {
    for (const listener of this.closeListeners) {
      listener()
    }
  }

  rpc(type, payload, timeoutMs = 30_000) {
    const id = `bench-${++this.requestCounter}`
    return new Promise((resolveRpc, rejectRpc) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        rejectRpc(new Error(`RPC ${type} timed out after ${timeoutMs}ms`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolveRpc(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          rejectRpc(error)
        }
      })
      this.control.write(
        `${JSON.stringify({ id, type, ...(payload === undefined ? {} : { payload }) })}\n`
      )
    })
  }

  notify(type, payload) {
    const id = `notify_bench-${++this.requestCounter}`
    this.control.write(
      `${JSON.stringify({ id, type, ...(payload === undefined ? {} : { payload }) })}\n`
    )
  }

  onData(listener) {
    this.dataListeners.add(listener)
  }

  async sampleRss() {
    const samples = []
    for (let index = 0; index < 7; index += 1) {
      const value = rssKb(this.pid)
      if (value !== null) {
        samples.push(value)
      }
      await sleep(80)
    }
    return samples
  }

  async stop() {
    try {
      if (this.control && !this.control.destroyed) {
        await this.rpc('shutdown', { killSessions: true }, 3_000).catch(() => {})
      }
    } catch {
      // Best effort.
    }
    this.control?.destroy()
    this.stream?.destroy()
    const deadline = Date.now() + 3_000
    while (this.pid && isAlive(this.pid) && Date.now() < deadline) {
      await sleep(50)
    }
    if (this.pid && isAlive(this.pid)) {
      try {
        process.kill(this.pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
    }
  }
}

async function runHarness(kind, dir) {
  const harness = new DaemonHarness(kind, dir)
  await harness.start()
  await sleep(600)
  const identity = { pid: harness.pid }
  const emptySamples = await harness.sampleRss()

  const sessionIds = []
  for (let index = 0; index < ACTIVE_SESSIONS; index += 1) {
    const sessionId = `active-${index}`
    await harness.rpc('createOrAttach', {
      sessionId,
      cols: 90,
      rows: 30,
      cwd: dir,
      shellOverride: '/bin/sh'
    })
    sessionIds.push(sessionId)
  }
  await sleep(500)
  const multiSamples = await harness.sampleRss()

  for (const sessionId of sessionIds) {
    await harness.rpc('kill', { sessionId, immediate: true }).catch(() => {})
  }

  const floodSession = 'flood-session'
  await harness.rpc('createOrAttach', {
    sessionId: floodSession,
    cols: 120,
    rows: 40,
    cwd: dir,
    shellOverride: '/bin/sh'
  })
  const probeSession = 'probe-session'
  await harness.rpc('createOrAttach', {
    sessionId: probeSession,
    cols: 80,
    rows: 24,
    cwd: dir,
    shellOverride: '/bin/sh'
  })
  await sleep(250)

  let floodBytes = 0
  let floodFrameCount = 0
  let floodCompleted = false
  let floodDoneAt = 0
  let probeText = ''
  const probeWaiters = []
  const frameTimes = []
  let probeSeq = 0
  harness.onData(({ sessionId, data }) => {
    if (sessionId === floodSession) {
      floodBytes += Buffer.byteLength(data, 'utf8')
      floodFrameCount += 1
      frameTimes.push(performance.now())
      if (data.includes('FLOOD_DONE_Z')) {
        floodCompleted = true
        floodDoneAt = performance.now()
      }
    } else if (sessionId === probeSession) {
      probeText = (probeText + data).slice(-16_384)
      for (let index = probeWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = probeWaiters[index]
        if (probeText.includes(waiter.marker)) {
          waiter.resolve(performance.now())
          probeWaiters.splice(index, 1)
        }
      }
    }
  })

  let peakRss = 0
  let sampling = true
  const sampler = (async () => {
    while (sampling) {
      const value = rssKb(harness.pid)
      if (value !== null && value > peakRss) {
        peakRss = value
      }
      await sleep(30)
    }
  })()

  const floodStartedAt = performance.now()
  harness.notify('write', {
    sessionId: floodSession,
    data: `head -c ${FLOOD_BYTES} /dev/zero | tr "\\0" x; M=Z; echo FLOOD_DONE_$M\n`
  })

  const echoLatenciesMs = []
  while (!floodCompleted && performance.now() - floodStartedAt < 60_000) {
    const marker = `PROBE_${probeSeq}_Q`
    probeSeq += 1
    const sentAt = performance.now()
    harness.notify('write', {
      sessionId: probeSession,
      data: `X=Q; echo PROBE_${probeSeq - 1}_$X\n`
    })
    const echoed = await Promise.race([
      new Promise((resolveProbe) => {
        probeWaiters.push({ marker, resolve: resolveProbe })
      }),
      new Promise((resolveTimeout) => {
        setTimeout(() => resolveTimeout(null), 700)
      }),
      new Promise((resolveFloodDone) => {
        const check = setInterval(() => {
          if (floodCompleted) {
            clearInterval(check)
            resolveFloodDone(null)
          }
        }, 10)
        setTimeout(() => clearInterval(check), 900)
      })
    ])
    if (echoed !== null) {
      echoLatenciesMs.push(echoed - sentAt)
    }
    await sleep(5)
  }
  const floodElapsedMs = (floodDoneAt || performance.now()) - floodStartedAt
  await sleep(200)
  sampling = false
  await sampler

  const interFrameGaps = []
  for (let index = 1; index < frameTimes.length; index += 1) {
    interFrameGaps.push(frameTimes[index] - frameTimes[index - 1])
  }

  await harness.rpc('kill', { sessionId: floodSession, immediate: true }).catch(() => {})
  await harness.rpc('kill', { sessionId: probeSession, immediate: true }).catch(() => {})
  await harness.stop()
  return {
    kind,
    pid: identity.pid,
    idleRssKb: { samples: emptySamples, median: median(emptySamples) },
    multiSessionRssKb: {
      sessions: ACTIVE_SESSIONS,
      samples: multiSamples,
      median: median(multiSamples)
    },
    flood: {
      bytes: floodBytes,
      frames: floodFrameCount,
      elapsedMs: floodElapsedMs,
      throughputMiBPerSec: floodBytes / (1024 * 1024) / (floodElapsedMs / 1000),
      peakRssKb: peakRss,
      p95InterFrameGapMs: percentile(interFrameGaps, 95),
      probeCount: echoLatenciesMs.length,
      p50EchoLatencyMs: median(echoLatenciesMs),
      p95EchoLatencyMs: percentile(echoLatenciesMs, 95)
    },
    completed: floodCompleted
  }
}

async function main() {
  const outPath = readArg(
    '--out',
    join(REPO_ROOT, 'docs/reports/assets/2026-12-15-rust-perf-terminal-daemon/benchmark.json')
  )
  if (!existsSync(RUST_BINARY)) {
    throw new Error(`Missing Rust release binary: ${RUST_BINARY}`)
  }
  if (!existsSync(NODE_ENTRY)) {
    throw new Error(`Missing Node daemon entry: ${NODE_ENTRY}`)
  }
  const rootDir = mkdtempSync(join(tmpdir(), 'tavro-terminal-daemon-bench-'))
  const results = {}
  try {
    for (const kind of ['node', 'rust']) {
      const dir = join(rootDir, kind)
      execFileSync('/bin/mkdir', ['-m', '700', dir])
      console.error(`[bench] running ${kind} scenario...`)
      results[kind] = await runHarness(kind, dir)
    }
  } finally {
    rmSync(rootDir, { recursive: true, force: true })
  }
  const report = {
    generatedAt: new Date().toISOString(),
    host: {
      platform: platform(),
      release: execFileSync('/usr/bin/uname', ['-r'], { encoding: 'utf8' }).trim(),
      arch: arch(),
      cpuModel: cpus()[0]?.model ?? 'unknown',
      node: process.version,
      loadavg: loadavg()
    },
    binaries: {
      rust: {
        path: RUST_BINARY,
        sha256: sha256File(RUST_BINARY),
        bytes: readFileSync(RUST_BINARY).length
      },
      node: {
        path: NODE_ENTRY,
        sha256: sha256File(NODE_ENTRY),
        bytes: readFileSync(NODE_ENTRY).length
      }
    },
    protocolVersion: PROTOCOL_VERSION,
    floodBytes: FLOOD_BYTES,
    results
  }
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify(report, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
