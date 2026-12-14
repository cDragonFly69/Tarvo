import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { createRustDaemonLifecycleClient } from '../rust-runtime/rust-daemon-lifecycle-client'
import {
  bindPathViaRust,
  parseDaemonPidFileViaRust,
  probeSocketConnectViaRust,
  publishDaemonEndpointViaRust,
  readDaemonEndpointOwnershipStateViaRust,
  salvagePidViaRust
} from './endpoint/publication/rust-daemon-endpoint-lifecycle'
import {
  checkDaemonHealthViaRust,
  inspectDaemonRecordProcessViaRust,
  readTerminalDaemonLivenessViaRust
} from './health/rust-daemon-health'
import {
  cgroupIsInsideUserManagerViaRust,
  checkScopeUnitOwnershipViaRust,
  daemonScopeUnitNameViaRust,
  parsePtyProcessCeilingViaRust,
  RustMacosLoginSessionDeathWatch,
  terminalSliceNameViaRust
} from './process-scopes/rust-daemon-process-scopes'
import { DaemonSessionRustRecovery } from './sessions/daemon-session-rust-recovery'
import type { TerminalCheckpointFile } from './protocol/daemon-checkpoint-file'
import type { DaemonFileLog } from './observability/daemon-file-log'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const noopLog = {
  log: () => {}
} as unknown as DaemonFileLog

beforeAll(() => {
  setAppEnvironment({
    getPath: () => tmpdir(),
    getAppPath: () => process.cwd(),
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
})

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe.skipIf(process.platform === 'win32')('Rust 6.3 daemon lifecycle E2E', () => {
  it('declares runtime.daemon-lifecycle in tavro-rust capabilities', () => {
    const binary = resolveRustRuntimePath()
    expect(existsSync(binary)).toBe(true)
    const raw = execFileSync(binary, ['capabilities'], { encoding: 'utf8' })
    const parsed = JSON.parse(raw) as { implemented: string[] }
    expect(parsed.implemented).toContain('runtime.daemon-lifecycle')
    expect(parsed.implemented).toContain('runtime.pty-scrollback')
    expect(parsed.implemented).toContain('runtime.producer-pause')
  })

  it('publishes .p<hex> endpoint atomically, declines live, replaces dead, and detects ownership loss', async () => {
    const dir = makeTempDir('tavro-rust-ep-')
    const canonical = join(dir, 'daemon.sock')
    const client = createRustDaemonLifecycleClient()
    try {
      const bind1 = await bindPathViaRust(client, canonical)
      expect(bind1.startsWith(join(dir, '.p'))).toBe(true)

      const server1 = createServer()
      await new Promise<void>((resolve, reject) => {
        server1.once('error', reject)
        server1.listen(bind1, resolve)
      })

      const pub1 = await publishDaemonEndpointViaRust(client, bind1, canonical)
      expect(pub1.status).toBe('published')
      if (pub1.status !== 'published') {
        throw new Error('unreachable')
      }
      expect(pub1.identity).not.toBeNull()
      expect(await readDaemonEndpointOwnershipStateViaRust(client, canonical, pub1.identity)).toBe(
        'owned'
      )

      // Live canonical endpoint must decline a second publisher with occupied.
      const bind2 = await bindPathViaRust(client, canonical)
      const server2 = createServer()
      await new Promise<void>((resolve, reject) => {
        server2.once('error', reject)
        server2.listen(bind2, resolve)
      })
      const pub2 = await publishDaemonEndpointViaRust(client, bind2, canonical)
      expect(pub2.status).toBe('occupied')
      await new Promise<void>((resolve) => server2.close(() => resolve()))

      // Close server1 so canonical becomes a dead socket, then verify rename takeover + ownership loss.
      await new Promise<void>((resolve) => server1.close(() => resolve()))
      expect(await probeSocketConnectViaRust(client, canonical)).toBe('refused')

      const bind3 = await bindPathViaRust(client, canonical)
      const server3 = createServer()
      await new Promise<void>((resolve, reject) => {
        server3.once('error', reject)
        server3.listen(bind3, resolve)
      })
      const pub3 = await publishDaemonEndpointViaRust(client, bind3, canonical)
      expect(pub3.status).toBe('published')
      expect(await readDaemonEndpointOwnershipStateViaRust(client, canonical, pub1.identity)).toBe(
        'lost'
      )
      await new Promise<void>((resolve) => server3.close(() => resolve()))
      if (existsSync(canonical)) {
        unlinkSync(canonical)
      }
    } finally {
      client.dispose()
    }
  })

  it('verifies daemon health handshake, pid record liveness, and corrupt pid salvage', async () => {
    const dir = makeTempDir('tavro-rust-health-')
    const sockPath = join(dir, 'daemon.sock')
    const tokenPath = join(dir, 'daemon.token')
    writeFileSync(tokenPath, 'tok-secret-63', { mode: 0o600 })

    const server = createServer((socket) => {
      let buf = ''
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        let idx = buf.indexOf('\n')
        while (idx !== -1) {
          const line = buf.slice(0, idx).trim()
          buf = buf.slice(idx + 1)
          if (line) {
            const msg = JSON.parse(line) as { type?: string; id?: string; token?: string }
            if (msg.type === 'hello') {
              socket.write(
                `${JSON.stringify({ type: 'hello', ok: msg.token === 'tok-secret-63' })}\n`
              )
            } else if (msg.type === 'ptySpawnHealth') {
              socket.write(
                `${JSON.stringify({ id: msg.id, ok: true, payload: { coverage: 'pty-spawn' } })}\n`
              )
            }
          }
          idx = buf.indexOf('\n')
        }
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(sockPath, resolve)
    })

    const client = createRustDaemonLifecycleClient()
    try {
      const health = await checkDaemonHealthViaRust(client, sockPath, tokenPath)
      expect(health).toEqual({ verdict: 'healthy', coverage: 'pty-spawn' })

      const parsed = await parseDaemonPidFileViaRust(
        client,
        JSON.stringify({ pid: process.pid, launchNonce: 'n-63' })
      )
      expect(parsed?.pid).toBe(process.pid)
      expect(await inspectDaemonRecordProcessViaRust(client, parsed!)).toEqual({ status: 'live' })
      expect(await salvagePidViaRust(client, '{"pid": 4321,"corrupt')).toBe(4321)

      const report = await readTerminalDaemonLivenessViaRust(client, {
        endpoint: () => ({ socketPath: sockPath, tokenPath }),
        readRecord: () => parsed
      })
      expect(report.verdict).toBe('live')
      expect(report.pid).toBe(process.pid)
    } finally {
      client.dispose()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('evaluates cgroup scope helpers and Rust-driven macOS login watch state machine', async () => {
    const client = createRustDaemonLifecycleClient()
    try {
      expect(await daemonScopeUnitNameViaRust(client, 'nonce/1')).toBe('tavro-daemon-nonce-1.scope')
      expect(await terminalSliceNameViaRust(client, 'a-b')).toBe('tavro_ptys_a_b.slice')
      expect(
        await cgroupIsInsideUserManagerViaRust(
          client,
          '0::/user.slice/user-501.slice/user@501.service/app.slice',
          501
        )
      ).toBe(true)
      expect(
        await checkScopeUnitOwnershipViaRust(
          client,
          '0::/user.slice/tavro-daemon-n1.scope',
          'tavro-daemon-n1.scope'
        )
      ).toBe(true)
      expect(await parsePtyProcessCeilingViaRust(client, '128')).toEqual({
        kind: 'limit',
        limit: 128
      })

      let now = 0
      const timers = new Map<number, () => void>()
      let nextTimerId = 1
      let probeCount = 0
      const retired: { cause: string; rejections: number; resolverHealth: string }[] = []

      const watch = new RustMacosLoginSessionDeathWatch({
        client,
        log: noopLog,
        timing: {
          periodicProbeMs: 1000,
          rejectionRecheckMs: 200,
          minimumRejectionSpanMs: 500,
          ptyExitDebounceMs: 100,
          clientActivityMinGapMs: 300,
          minProbeGapMs: 50
        },
        clock: {
          now: () => now,
          setTimeout: (fn) => {
            const id = nextTimerId++
            timers.set(id, fn)
            return id
          },
          clearTimeout: (handle) => {
            timers.delete(handle as number)
          }
        },
        probeLoginSession: async () => {
          probeCount += 1
          const ok = probeCount === 1
          return { conclusive: true, ok, reason: ok ? 'accepted' : 'rejected' }
        },
        readResolverHealth: async () => 'unhealthy',
        onRetire: (details) => retired.push(details)
      })

      await watch.start()
      // Fire scheduled timers across the rejection window (1000 -> +200 -> +200 -> +100).
      for (const advance of [1000, 200, 200, 100]) {
        now += advance
        const pending = [...timers.entries()]
        timers.clear()
        for (const [, fn] of pending) {
          fn()
          await new Promise((r) => setTimeout(r, 20))
        }
      }

      expect(retired).toEqual([
        { cause: 'pam-rejections', rejections: 3, resolverHealth: 'unhealthy' }
      ])
      await watch.stop()
    } finally {
      client.dispose()
    }
  })

  it('persists DaemonSession checkpoints atomically, reconnects via RustPtyFlowController, and fails explicitly if binary missing', async () => {
    const dir = makeTempDir('tavro-rust-recovery-')
    const cpPath = join(dir, 'checkpoint.json')
    const logPath = join(dir, 'output.log')

    const recovery = new DaemonSessionRustRecovery({
      sessionId: 'sess-63',
      subprocess: { pause: () => {}, resume: () => {} }
    })
    try {
      await recovery.init()
      const checkpoint: TerminalCheckpointFile = {
        snapshotAnsi: '\x1b[2Jready',
        scrollbackAnsi: 'hello-世界\r\nline-two\r\n',
        rehydrateSequences: '\x1b[?2004h',
        cwd: dir,
        cols: 100,
        rows: 30,
        modes: {
          bracketedPaste: true,
          mouseTracking: false,
          applicationCursor: false,
          alternateScreen: false
        },
        scrollbackLines: 2,
        generation: 7,
        pendingOutputSeq: 12,
        checkpointedAt: new Date().toISOString()
      }

      const written = await recovery.persistSnapshot(cpPath, checkpoint, { logPath })
      expect(written.generation).toBe(7)
      expect(readFileSync(logPath).subarray(0, 4).toString('ascii')).toBe('OCKL')

      const reconnected = await recovery.reconnectRead(cpPath, { tailMaxBytes: 64 })
      expect(reconnected.checkpointRead.status).toBe('readable')
      expect(reconnected.tail.data).toContain('hello-世界')
      expect(reconnected.stats.retainedBytes).toBeGreaterThan(0)
    } finally {
      await recovery.dispose()
    }

    const missingRecovery = new DaemonSessionRustRecovery({
      sessionId: 'sess-missing',
      subprocess: { pause: () => {}, resume: () => {} },
      executable: join(dir, 'nonexistent-tavro-rust')
    })
    await expect(missingRecovery.init()).rejects.toThrow()
    await missingRecovery.dispose()
  })
})
