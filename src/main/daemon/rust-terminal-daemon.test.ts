import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { DaemonClient } from './transport/client/daemon-client'
import { createOutOfProcessLauncher } from './launch/daemon-out-of-process-launcher'
import { resolveRustTerminalDaemonExecutable } from './launch/rust-daemon-host'
import { getDaemonPidPath, getDaemonSocketPath, getDaemonTokenPath } from './launch/daemon-spawner'
import type { DaemonProcessHandle } from './launch/daemon-spawner'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')
const ORIGINAL_RUNTIME_PATH = process.env.TAVRO_RUST_RUNTIME_PATH
const ORIGINAL_DIAGNOSTICS = process.env.TAVRO_DIAGNOSTICS_DISABLED
const tempDirs: string[] = []
const cleanups: (() => Promise<void>)[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function waitFor<T>(
  probe: () => T | null | undefined | false,
  timeoutMs = 15_000,
  label = 'condition'
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = probe()
    if (value) {
      return value
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${label}`)
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 25))
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function daemonRssKb(pid: number): number {
  return Number(
    execFileSync('/bin/ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()
  )
}

type Launched = {
  dir: string
  socketPath: string
  tokenPath: string
  pidPath: string
  launchNonce: string
  handle: DaemonProcessHandle
  daemonPid: number
}

async function launchDaemon(): Promise<Launched> {
  const dir = makeTempDir('tavro-rust-daemon-')
  const runtimeDir = join(dir, 'runtime')
  const socketPath = getDaemonSocketPath(dir)
  const tokenPath = getDaemonTokenPath(dir)
  const pidPath = getDaemonPidPath(dir)
  const launchNonce = randomUUID()
  const launcher = createOutOfProcessLauncher(runtimeDir)
  const handle = await launcher(socketPath, tokenPath, pidPath, launchNonce)
  let releaseLease = handle.releaseAdoptionLease
  const release = () => {
    releaseLease?.()
    releaseLease = undefined
  }
  const cleanup = async () => {
    release()
    await handle.shutdown().catch(() => {})
    try {
      const pid = JSON.parse(readFileSync(pidPath, 'utf8')) as { pid?: number }
      if (typeof pid.pid === 'number' && isPidAlive(pid.pid)) {
        process.kill(pid.pid, 'SIGKILL')
      }
    } catch {
      // Already cleaned up.
    }
  }
  cleanups.push(cleanup)
  const record = JSON.parse(readFileSync(pidPath, 'utf8')) as { pid: number }
  release()
  return { dir, socketPath, tokenPath, pidPath, launchNonce, handle, daemonPid: record.pid }
}

function createClient(endpoint: { socketPath: string; tokenPath: string }): DaemonClient {
  const client = new DaemonClient({
    socketPath: endpoint.socketPath,
    tokenPath: endpoint.tokenPath
  })
  cleanups.push(async () => client.disconnect())
  return client
}

type RawRpc = {
  control: Socket
  stream: Socket
  rpc: (type: string, payload?: unknown) => Promise<unknown>
  close: () => void
}

async function openRawRpcClient(
  endpoint: { socketPath: string; tokenPath: string },
  clientId: string,
  options: { pauseStream: boolean }
): Promise<RawRpc> {
  const token = readFileSync(endpoint.tokenPath, 'utf8').trim()
  const connectSocket = () =>
    new Promise<Socket>((resolveConnect, reject) => {
      const socket = connect(endpoint.socketPath)
      socket.once('connect', () => resolveConnect(socket))
      socket.once('error', reject)
    })
  const readHello = (socket: Socket, role: 'control' | 'stream', framing?: string) =>
    new Promise<void>((resolveHello, reject) => {
      let buffer = ''
      const onData = (chunk: Buffer): void => {
        buffer += chunk.toString('utf8')
        const index = buffer.indexOf('\n')
        if (index === -1) {
          return
        }
        socket.off('data', onData)
        try {
          const message = JSON.parse(buffer.slice(0, index)) as { type?: string; ok?: boolean }
          if (message.type !== 'hello' || message.ok !== true) {
            reject(new Error(`hello rejected: ${buffer.slice(0, index)}`))
            return
          }
          resolveHello()
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      }
      socket.on('data', onData)
      socket.write(
        `${JSON.stringify({ type: 'hello', version: 63, token, clientId, role, ...(framing ? { streamFraming: framing } : {}) })}\n`
      )
    })
  const control = await connectSocket()
  const stream = await connectSocket()
  await readHello(control, 'control')
  await readHello(stream, 'stream')
  if (options.pauseStream) {
    stream.pause()
  }
  let requestCounter = 0
  const pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >()
  let controlBuffer = ''
  control.on('data', (chunk: Buffer) => {
    controlBuffer += chunk.toString('utf8')
    let index = controlBuffer.indexOf('\n')
    while (index !== -1) {
      const line = controlBuffer.slice(0, index)
      controlBuffer = controlBuffer.slice(index + 1)
      try {
        const message = JSON.parse(line) as {
          id?: string
          ok?: boolean
          payload?: unknown
          error?: string
        }
        if (message.id && pending.has(message.id)) {
          const waiter = pending.get(message.id)!
          pending.delete(message.id)
          if (message.ok) {
            waiter.resolve(message.payload)
          } else {
            waiter.reject(new Error(message.error ?? 'RPC failed'))
          }
        }
      } catch {
        // Ignore malformed lines.
      }
      index = controlBuffer.indexOf('\n')
    }
  })
  const rpc = (type: string, payload?: unknown): Promise<unknown> =>
    new Promise((resolveRpc, rejectRpc) => {
      const id = `raw-${++requestCounter}`
      pending.set(id, { resolve: resolveRpc, reject: rejectRpc })
      control.write(
        `${JSON.stringify({ id, type, ...(payload === undefined ? {} : { payload }) })}\n`
      )
    })
  return {
    control,
    stream,
    rpc,
    close: () => {
      control.destroy()
      stream.destroy()
    }
  }
}

function createDataCollector(client: DaemonClient): {
  events: unknown[]
  text: () => string
  bytes: () => number
  exits: () => { code: number; incarnationId?: string; cause?: unknown }[]
} {
  const events: unknown[] = []
  client.onEvent((event) => events.push(event))
  const dataEvents = () =>
    events.filter(
      (event): event is { type: 'event'; event: 'data'; payload: { data: string } } =>
        typeof event === 'object' &&
        event !== null &&
        'event' in event &&
        (event as { event?: unknown }).event === 'data'
    )
  return {
    events,
    text: () =>
      dataEvents()
        .map((event) => event.payload.data)
        .join(''),
    bytes: () => dataEvents().reduce((total, event) => total + event.payload.data.length, 0),
    exits: () =>
      events
        .filter(
          (event): event is { event: 'exit'; payload: { code: number } } =>
            typeof event === 'object' &&
            event !== null &&
            'event' in event &&
            (event as { event?: unknown }).event === 'exit'
        )
        .map((event) => event.payload as { code: number })
  }
}

beforeAll(() => {
  process.env.TAVRO_DIAGNOSTICS_DISABLED = '1'
  delete process.env.TAVRO_RUST_RUNTIME_PATH
  setAppEnvironment({
    getPath: () => makeTempDir('tavro-rust-daemon-app-'),
    getAppPath: () => REPO_ROOT,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
})

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop()
    try {
      await cleanup?.()
    } catch {
      // Best-effort test cleanup.
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

afterAll(() => {
  if (ORIGINAL_RUNTIME_PATH === undefined) {
    delete process.env.TAVRO_RUST_RUNTIME_PATH
  } else {
    process.env.TAVRO_RUST_RUNTIME_PATH = ORIGINAL_RUNTIME_PATH
  }
  if (ORIGINAL_DIAGNOSTICS === undefined) {
    delete process.env.TAVRO_DIAGNOSTICS_DISABLED
  } else {
    process.env.TAVRO_DIAGNOSTICS_DISABLED = ORIGINAL_DIAGNOSTICS
  }
})

describe.skipIf(process.platform === 'win32')(
  'Rust persistent terminal daemon (real binary)',
  () => {
    it('advertises runtime.terminal-daemon while preserving all existing capabilities', () => {
      const binary = resolveRustRuntimePath()
      expect(existsSync(binary)).toBe(true)
      const raw = execFileSync(binary, ['capabilities'], { encoding: 'utf8' })
      const parsed = JSON.parse(raw) as { implemented: string[] }
      expect(parsed.implemented).toContain('runtime.terminal-daemon')
      expect(parsed.implemented).toContain('runtime.daemon-lifecycle')
      expect(parsed.implemented).toContain('runtime.pty-scrollback')
      expect(parsed.implemented).toContain('desktop.updater-verify')
      expect(parsed.implemented).toContain('desktop.startup-handshake')
      expect(parsed.implemented).toContain('session.domain-list')
      expect(new Set(parsed.implemented).size).toBe(parsed.implemented.length)
      expect(parsed.implemented.length).toBe(109)
    })

    it('creates, writes, resizes, reattaches with scrollback replay, and kills without orphans', async () => {
      const launched = await launchDaemon()
      expect(existsSync(launched.socketPath)).toBe(true)
      expect(existsSync(launched.tokenPath)).toBe(true)
      expect(readFileSync(launched.pidPath, 'utf8')).toContain(launched.launchNonce)
      expect(statSync(launched.socketPath).mode & 0o777).toBe(0o600)

      const client = createClient(launched)
      await client.ensureConnected()
      const identity = client.getDaemonIdentity()
      expect(identity?.pid).toBe(launched.daemonPid)
      expect(identity?.launchNonce).toBe(launched.launchNonce)
      const collector = createDataCollector(client)
      const created = await client.request<{
        isNew: boolean
        pid: number
        incarnationId: string
        shellState: string
      }>('createOrAttach', {
        sessionId: 'session-1',
        cols: 80,
        rows: 24,
        cwd: launched.dir,
        shellOverride: '/bin/sh'
      })
      expect(created.isNew).toBe(true)
      expect(created.pid).toBeGreaterThan(1)
      expect(created.shellState).toBe('ready')
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
      expect(
        client.notify('write', {
          sessionId: 'session-1',
          data: 'printf LIFECYCLE_MARKER; echo; stty size; echo SHELL_READY\n'
        })
      ).toBe(true)
      await waitFor(() => collector.text().includes('LIFECYCLE_MARKER'), 10_000, 'initial output')
      await waitFor(() => collector.text().includes('24 80'), 10_000, 'initial pty size')
      await waitFor(() => collector.text().includes('SHELL_READY'), 10_000, 'shell ready')
      expect((await client.request<{ pong: boolean }>('ping', undefined)).pong).toBe(true)
      const sessions = await client.request<{
        sessions: { sessionId: string; pid: number; isAlive: boolean }[]
      }>('listSessions', undefined)
      expect(sessions.sessions).toEqual([
        expect.objectContaining({ sessionId: 'session-1', pid: created.pid, isAlive: true })
      ])
      expect(
        (
          await client.request<{ size: { cols: number; rows: number } | null }>('getSize', {
            sessionId: 'session-1'
          })
        ).size
      ).toEqual({ cols: 80, rows: 24 })

      await client.request('resize', { sessionId: 'session-1', cols: 120, rows: 40 })
      expect(
        (
          await client.request<{ size: { cols: number; rows: number } | null }>('getSize', {
            sessionId: 'session-1'
          })
        ).size
      ).toEqual({ cols: 120, rows: 40 })
      expect(client.notify('write', { sessionId: 'session-1', data: 'stty size\n' })).toBe(true)
      await waitFor(() => collector.text().includes('40 120'), 10_000, 'resized pty size')
      expect(
        client.notify('write', { sessionId: 'session-1', data: 'echo BEFORE_DISCONNECT\n' })
      ).toBe(true)
      await waitFor(() => collector.text().includes('BEFORE_DISCONNECT'), 10_000, 'write delivery')

      client.disconnect()
      const reconnected = createClient(launched)
      await reconnected.ensureConnected()
      const reattach = await reconnected.request<{
        isNew: boolean
        pid: number
        incarnationId: string
        snapshot: { scrollbackAnsi: string; outputSequence: number } | null
      }>('createOrAttach', {
        sessionId: 'session-1',
        cols: 120,
        rows: 40,
        attachOnly: true
      })
      expect(reattach.isNew).toBe(false)
      expect(reattach.pid).toBe(created.pid)
      expect(reattach.incarnationId).toBe(created.incarnationId)
      expect(reattach.snapshot?.scrollbackAnsi).toContain('LIFECYCLE_MARKER')
      expect(reattach.snapshot?.scrollbackAnsi).toContain('40 120')
      expect(reattach.snapshot?.outputSequence).toBeGreaterThan(0)

      const reconnectedCollector = createDataCollector(reconnected)
      expect(
        reconnected.notify('write', { sessionId: 'session-1', data: 'echo RECONNECTED_ALIVE\n' })
      ).toBe(true)
      await waitFor(
        () => reconnectedCollector.text().includes('RECONNECTED_ALIVE'),
        10_000,
        'post-reattach output'
      )
      await reconnected.request('detach', { sessionId: 'session-1' })
      await reconnected.request('kill', { sessionId: 'session-1', immediate: true })
      await waitFor(() => !isPidAlive(created.pid), 5_000, 'shell exit after kill')
      expect(
        (await reconnected.request<{ sessions: unknown[] }>('listSessions', undefined)).sessions
      ).toEqual([])

      await launched.handle.shutdown()
      await waitFor(() => !isPidAlive(launched.daemonPid), 5_000, 'daemon exit')
      expect(existsSync(launched.socketPath)).toBe(false)
      expect(existsSync(launched.tokenPath)).toBe(false)
      expect(existsSync(launched.pidPath)).toBe(false)
    })

    it(
      'sustains high-throughput output with bounded memory and evicts a stalled stream client',
      { timeout: 90_000 },
      async () => {
        const launched = await launchDaemon()
        const client = createClient(launched)
        await client.ensureConnected()
        let receivedBytes = 0
        let tailText = ''
        client.onEvent((event) => {
          if (
            typeof event === 'object' &&
            event !== null &&
            'event' in event &&
            (event as { event?: unknown }).event === 'data'
          ) {
            const data = (event as unknown as { payload: { data: string } }).payload.data
            receivedBytes += data.length
            tailText = (tailText + data).slice(-4096)
          }
        })
        const started = await client.request<{
          isNew: boolean
          pid: number
          incarnationId: string
        }>('createOrAttach', {
          sessionId: 'flood',
          cols: 100,
          rows: 30,
          cwd: launched.dir,
          shellOverride: '/bin/sh'
        })
        expect(started.isNew).toBe(true)
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 200))

        // Flood 8 MB through a fast reader; queue and scrollback must stay bounded.
        const floodStartedAt = Date.now()
        client.notify('write', {
          sessionId: 'flood',
          data: 'head -c 8000000 /dev/zero | tr "\\0" x; M1=Z; echo COMPLETE_$M1\n'
        })
        await waitFor(
          () => receivedBytes >= 8_000_000 && tailText.includes('COMPLETE_Z'),
          25_000,
          '16 MiB flood completion'
        )
        const elapsedMs = Date.now() - floodStartedAt
        expect(receivedBytes).toBeGreaterThanOrEqual(8_000_000)
        expect(elapsedMs).toBeLessThan(25_000)
        expect((await client.request<{ pong: boolean }>('ping', undefined)).pong).toBe(true)
        const snapshot = await client.request<{ snapshot: { scrollbackAnsi: string } }>(
          'getSnapshot',
          {
            sessionId: 'flood'
          }
        )
        expect(Buffer.byteLength(snapshot.snapshot.scrollbackAnsi, 'utf8')).toBeLessThanOrEqual(
          512 * 1024 + 16
        )
        expect(daemonRssKb(launched.daemonPid)).toBeLessThan(200 * 1024)
        await waitFor(() => tailText.includes('COMPLETE_Z'), 1_000, 'quiet session')

        // Attach a stalled stream client, then flood again: the producer pauses and the client is evicted.
        const slow = await openRawRpcClient(launched, 'slow-client', { pauseStream: true })
        cleanups.push(async () => slow.close())
        const slowControlClosed = new Promise<boolean>((resolveClosed) => {
          slow.control.once('close', () => resolveClosed(true))
          setTimeout(() => resolveClosed(false), 20_000)
        })
        await slow.rpc('createOrAttach', {
          sessionId: 'flood',
          cols: 100,
          rows: 30,
          attachOnly: true
        })
        const beforeSlowFlood = receivedBytes
        client.notify('write', {
          sessionId: 'flood',
          data: 'head -c 4000000 /dev/zero | tr "\\0" y; M2=Y; echo COMPLETE_$M2\n'
        })
        await waitFor(
          () => receivedBytes - beforeSlowFlood >= 4_000_000 && tailText.includes('COMPLETE_Y'),
          25_000,
          'second flood with slow client'
        )
        expect(await slowControlClosed).toBe(true)
        expect((await client.request<{ pong: boolean }>('ping', undefined)).pong).toBe(true)
        expect(daemonRssKb(launched.daemonPid)).toBeLessThan(200 * 1024)
        await client.request('kill', { sessionId: 'flood', immediate: true })
        await waitFor(() => !isPidAlive(started.pid), 5_000, 'flood shell exit')
      }
    )

    it('cleans up sessions, socket, token, and pid files on daemon shutdown', async () => {
      const launched = await launchDaemon()
      const client = createClient(launched)
      await client.ensureConnected()
      const first = await client.request<{ pid: number }>('createOrAttach', {
        sessionId: 'orphan-1',
        cols: 80,
        rows: 24,
        cwd: launched.dir,
        shellOverride: '/bin/sh',
        command: 'sleep 60'
      })
      const second = await client.request<{ pid: number }>('createOrAttach', {
        sessionId: 'orphan-2',
        cols: 80,
        rows: 24,
        cwd: launched.dir,
        shellOverride: '/bin/sh',
        command: 'sleep 60'
      })
      expect(isPidAlive(first.pid)).toBe(true)
      expect(isPidAlive(second.pid)).toBe(true)
      await launched.handle.shutdown()
      await waitFor(() => !isPidAlive(launched.daemonPid), 5_000, 'daemon exit')
      await waitFor(() => !isPidAlive(first.pid) && !isPidAlive(second.pid), 5_000, 'session reap')
      expect(existsSync(launched.socketPath)).toBe(false)
      expect(existsSync(launched.tokenPath)).toBe(false)
      expect(existsSync(launched.pidPath)).toBe(false)
    })

    it('starts and atomically overwrites residual PID and token files', async () => {
      const dir = makeTempDir('tavro-rust-residual-')
      const socketPath = getDaemonSocketPath(dir)
      const tokenPath = getDaemonTokenPath(dir)
      const pidPath = getDaemonPidPath(dir)
      writeFileSync(pidPath, JSON.stringify({ pid: 999999, launchNonce: 'stale-nonce' }), {
        mode: 0o644
      })
      writeFileSync(tokenPath, 'stale-token', { mode: 0o644 })
      const launchNonce = randomUUID()
      const child = spawn(
        resolveRustRuntimePath(),
        [
          'terminal-daemon',
          '--socket',
          socketPath,
          '--token',
          tokenPath,
          '--pid-record',
          pidPath,
          '--launch-nonce',
          launchNonce,
          '--ready-stdout'
        ],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, TAVRO_DIAGNOSTICS_DISABLED: '1' }
        }
      )
      cleanups.push(async () => {
        if (child.exitCode === null) {
          child.kill('SIGTERM')
          await new Promise((resolveDelay) => setTimeout(resolveDelay, 200))
        }
        if (child.exitCode === null) {
          child.kill('SIGKILL')
        }
      })
      const ready = await new Promise<{ pid: number; launchNonce: string }>(
        (resolveReady, rejectReady) => {
          let buffer = ''
          let stderr = ''
          const timer = setTimeout(
            () => rejectReady(new Error(`daemon ready timeout: ${stderr}`)),
            10_000
          )
          child.stderr?.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8')
          })
          child.stdout?.on('data', (chunk: Buffer) => {
            buffer += chunk.toString('utf8')
            let index = buffer.indexOf('\n')
            while (index !== -1) {
              const line = buffer.slice(0, index).trim()
              buffer = buffer.slice(index + 1)
              if (line) {
                try {
                  const message = JSON.parse(line) as {
                    type?: string
                    pid?: number
                    launchNonce?: string
                  }
                  if (message.type === 'ready' && message.pid && message.launchNonce) {
                    clearTimeout(timer)
                    resolveReady({ pid: message.pid, launchNonce: message.launchNonce })
                  }
                } catch {
                  // Ignore non-protocol lines.
                }
              }
              index = buffer.indexOf('\n')
            }
          })
          child.once('exit', (code) => {
            clearTimeout(timer)
            rejectReady(new Error(`daemon exited during startup: ${code} ${stderr}`))
          })
        }
      )
      expect(ready.launchNonce).toBe(launchNonce)
      const token = readFileSync(tokenPath, 'utf8').trim()
      expect(token).not.toBe('stale-token')
      expect(token).toHaveLength(36)
      const pidRecord = JSON.parse(readFileSync(pidPath, 'utf8')) as {
        pid: number
        launchNonce: string
      }
      expect(pidRecord.pid).toBe(ready.pid)
      expect(pidRecord.launchNonce).toBe(launchNonce)
      expect(statSync(tokenPath).mode & 0o777).toBe(0o600)
      expect(statSync(pidPath).mode & 0o777).toBe(0o600)
      const client = new DaemonClient({ socketPath, tokenPath })
      cleanups.push(async () => client.disconnect())
      await client.ensureConnected()
      expect((await client.request<{ pong: boolean }>('ping', undefined)).pong).toBe(true)
      await client.request('shutdown', { killSessions: true })
      client.disconnect()
      await waitFor(() => !isPidAlive(ready.pid), 5_000, 'direct daemon exit')
    })

    it('never advertises providerSpawn even when TAVRO_PROVIDER_HOST=1', async () => {
      const previous = process.env.TAVRO_PROVIDER_HOST
      process.env.TAVRO_PROVIDER_HOST = '1'
      try {
        const launched = await launchDaemon()
        const token = readFileSync(launched.tokenPath, 'utf8').trim()
        const socket = connect(launched.socketPath)
        cleanups.push(async () => {
          socket.destroy()
        })
        await new Promise<void>((resolveConnect, rejectConnect) => {
          socket.once('connect', () => resolveConnect())
          socket.once('error', rejectConnect)
        })
        const hello = await new Promise<{
          type: string
          ok: boolean
          daemonIdentity?: { providerSpawn?: unknown }
        }>((resolveHello, rejectHello) => {
          let buffer = ''
          const onData = (chunk: Buffer): void => {
            buffer += chunk.toString('utf8')
            const index = buffer.indexOf('\n')
            if (index === -1) {
              return
            }
            socket.off('data', onData)
            try {
              resolveHello(JSON.parse(buffer.slice(0, index)))
            } catch (error) {
              rejectHello(error instanceof Error ? error : new Error(String(error)))
            }
          }
          socket.on('data', onData)
          socket.write(
            `${JSON.stringify({ type: 'hello', version: 63, token, clientId: 'provider-check', role: 'control' })}\n`
          )
        })
        expect(hello.ok).toBe(true)
        expect(hello.type).toBe('hello')
        expect(hello.daemonIdentity?.providerSpawn).toBe(false)
      } finally {
        if (previous === undefined) {
          delete process.env.TAVRO_PROVIDER_HOST
        } else {
          process.env.TAVRO_PROVIDER_HOST = previous
        }
      }
    })

    it('cleans unfinished history seed transfers when a client disconnects', async () => {
      const launched = await launchDaemon()
      const client = createClient(launched)
      await client.ensureConnected()
      const manifest = { codeUnits: 1, chunkCount: 1, sha256: '0'.repeat(64) }
      for (let index = 0; index < 64; index += 1) {
        await client.request('startHistorySeedTransfer', manifest)
      }
      await expect(client.request('startHistorySeedTransfer', manifest)).rejects.toThrow(
        /Too many terminal history seed transfers/
      )
      client.disconnect()
      const next = createClient(launched)
      await next.ensureConnected()
      const deadline = Date.now() + 2_000
      let transferId: string | undefined
      while (Date.now() < deadline) {
        try {
          const started = await next.request<{ transferId: string }>(
            'startHistorySeedTransfer',
            manifest
          )
          transferId = started.transferId
          break
        } catch (error) {
          if (!String(error).includes('Too many terminal history seed transfers')) {
            throw error
          }
          await new Promise((resolveDelay) => setTimeout(resolveDelay, 25))
        }
      }
      expect(transferId).toHaveLength(36)
    })

    it('delivers the first PTY packet of a newly created session', async () => {
      const launched = await launchDaemon()
      const client = createClient(launched)
      await client.ensureConnected()
      const collector = createDataCollector(client)
      const created = await client.request<{ isNew: boolean; pid: number }>('createOrAttach', {
        sessionId: 'first-packet',
        cols: 80,
        rows: 24,
        cwd: launched.dir,
        shellOverride: '/bin/sh',
        command: 'printf IMMEDIATE_FIRST_PACKET'
      })
      expect(created.isNew).toBe(true)
      await waitFor(
        () => collector.text().includes('IMMEDIATE_FIRST_PACKET'),
        5_000,
        'first PTY packet'
      )
      await client.request('kill', { sessionId: 'first-packet', immediate: true })
      await waitFor(() => !isPidAlive(created.pid), 5_000, 'first packet session exit')
    })

    it('fails closed when the Rust daemon binary is missing or not executable', async () => {
      const dir = makeTempDir('tavro-rust-missing-')
      const missing = join(dir, 'missing-tavro-rust')
      process.env.TAVRO_RUST_RUNTIME_PATH = missing
      expect(() => resolveRustTerminalDaemonExecutable()).toThrow(/missing or not executable/)
      const launcher = createOutOfProcessLauncher(join(dir, 'runtime'))
      const socketPath = join(dir, 'daemon.sock')
      const tokenPath = join(dir, 'daemon.token')
      const pidPath = join(dir, 'daemon.pid')
      await expect(launcher(socketPath, tokenPath, pidPath, randomUUID())).rejects.toThrow(
        /missing or not executable/
      )
      expect(existsSync(socketPath)).toBe(false)
      expect(existsSync(tokenPath)).toBe(false)

      const nonExecutable = join(dir, 'tavro-rust-noexec')
      writeFileSync(nonExecutable, 'not executable\n')
      chmodSync(nonExecutable, 0o644)
      process.env.TAVRO_RUST_RUNTIME_PATH = nonExecutable
      expect(() => resolveRustTerminalDaemonExecutable()).toThrow(/missing or not executable/)
      await expect(
        launcher(
          join(dir, 'daemon2.sock'),
          join(dir, 'daemon2.token'),
          join(dir, 'daemon2.pid'),
          randomUUID()
        )
      ).rejects.toThrow(/missing or not executable/)
    })
  }
)
