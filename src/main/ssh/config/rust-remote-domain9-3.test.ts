import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'
import { RECONNECT_BACKOFF_MS } from '../connection/ssh-connection-timing'
import {
  FLAP_DELAY_CAP_MS,
  STABLE_CONNECTION_MS,
  SshReconnectLadder
} from '../connection/reconnect/ssh-reconnect-ladder'
import {
  isAgentFallbackError,
  isAuthError,
  isDefiniteSystemSshHostFailure,
  isGssapiSystemSshFallbackCandidate,
  isPassphraseError,
  isSsh2AlgorithmNegotiationError,
  isSystemSshFallbackError,
  isTransientError,
  isTransientReconnectError
} from '../connection/reconnect/ssh-reconnect-error-classification'
import {
  SSH_HOST_ASLEEP_ERROR_CODE,
  createSshHostAsleepError,
  evaluateSshHostSleepHold,
  isSshHostHeldAsleep,
  recordSshHostSleep,
  recordSshHostWake,
  resetSshHostSleepHoldState,
  setSshHostAsleepCheck
} from '../connection/ssh-host-sleep-hold'
import { SshMultiplexerWriterLaneScheduler } from '../protocol/ssh-multiplexer-writer-lane-scheduler'
import {
  SshMultiplexerTransportWriter,
  type MultiplexerWriteSettlement
} from '../protocol/ssh-multiplexer-transport-writer'
import { HostKeyVerificationError } from '../host-keys/ssh-host-key-decision'
import { RustRemoteBridgeError } from './rust-remote-ssh-bridge'
import {
  classifySshErrorViaRust,
  createInitialLadderState,
  createInitialMuxSchedulerState,
  evaluateSshHostSleepHoldViaRust,
  ladderNextViaRust,
  muxEnqueueViaRust,
  shouldRetryAfterNetworkReturnViaRust
} from './rust-remote-ssh-scheduler-bridge'

function resolveBuiltRustBinary(): string {
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

afterEach(() => {
  setSshHostAsleepCheck(null)
  resetSshHostSleepHoldState()
})

describe('9.3 tavro-remote reconnect, sleep-hold, and mux scheduler real-binary E2E', () => {
  it('advances backoff ladder, caps flap delays, resets after stable connect, and gives up on failure streak', () => {
    const ladder = new SshReconnectLadder()
    expect(FLAP_DELAY_CAP_MS).toBe(5000)

    // Flapping successful connects stay capped at FLAP_DELAY_CAP_MS without giving up.
    let now = 10_000
    for (let step = 0; step < RECONNECT_BACKOFF_MS.length + 2; step += 1) {
      ladder.markConnected(now)
      now += 1_000
      const decision = ladder.next(now)
      expect(decision.kind).toBe('retry')
      if (decision.kind === 'retry') {
        const expectedIndex = Math.min(step, RECONNECT_BACKOFF_MS.length - 1)
        expect(decision.attemptIndex).toBe(expectedIndex)
        expect(decision.delayMs).toBe(
          Math.min(RECONNECT_BACKOFF_MS[expectedIndex], FLAP_DELAY_CAP_MS)
        )
      }
    }
    expect(ladder.failedAttemptStreak).toBe(0)

    // Stable connection resets delay ladder once.
    ladder.markConnected(50_000)
    const afterStable = ladder.next(50_000 + STABLE_CONNECTION_MS)
    expect(afterStable).toEqual({ kind: 'retry', delayMs: 1000, attemptIndex: 0 })

    // Consecutive failed handshakes use full backoff and give up at table length.
    ladder.reset()
    for (let i = 0; i < RECONNECT_BACKOFF_MS.length; i += 1) {
      if (i > 0) {
        ladder.markAttemptFailed()
      }
      const decision = ladder.next(100_000 + i * 1000)
      expect(decision).toEqual({
        kind: 'retry',
        delayMs:
          i === 0 ? Math.min(RECONNECT_BACKOFF_MS[0], FLAP_DELAY_CAP_MS) : RECONNECT_BACKOFF_MS[i],
        attemptIndex: i
      })
    }
    ladder.markAttemptFailed()
    expect(ladder.failedAttemptStreak).toBe(RECONNECT_BACKOFF_MS.length)
    expect(ladder.next(200_000)).toEqual({ kind: 'give-up' })
  })

  it('classifies auth, passphrase, transient, host-key, GSSAPI, and OpenSSH prose errors identically to JS', () => {
    const authErr = new Error('Permission denied (publickey,keyboard-interactive).')
    expect(isAuthError(authErr)).toBe(true)
    expect(isAgentFallbackError(authErr)).toBe(true)
    expect(isTransientReconnectError(authErr)).toBe(false)
    expect(
      isGssapiSystemSshFallbackCandidate(
        authErr,
        { gssapiAuthentication: false },
        { gssapiAuthentication: true }
      )
    ).toBe(true)
    expect(
      isGssapiSystemSshFallbackCandidate(
        authErr,
        { gssapiAuthentication: true },
        { gssapiAuthentication: true }
      )
    ).toBe(false)

    const passErr = new Error('Cannot parse privateKey: bad decrypt')
    expect(isPassphraseError(passErr)).toBe(true)
    expect(isTransientReconnectError(passErr)).toBe(false)

    const hostKeyErr = new HostKeyVerificationError(
      'Connection reset by peer during verify',
      'mismatch'
    )
    expect(isTransientReconnectError(hostKeyErr)).toBe(false)

    const algoErr = new Error('Handshake failed: no matching host key format')
    expect(isSsh2AlgorithmNegotiationError(algoErr)).toBe(true)

    const errnoErr = Object.assign(new Error('socket failed'), { code: 'EHOSTUNREACH' })
    expect(isTransientError(errnoErr)).toBe(true)
    expect(isSystemSshFallbackError(errnoErr)).toBe(true)
    expect(isDefiniteSystemSshHostFailure(errnoErr)).toBe(true)

    const proseErr = new Error('ssh: connect to host box.internal port 22: Connection timed out')
    expect(isTransientReconnectError(proseErr)).toBe(true)
    expect(isDefiniteSystemSshHostFailure(proseErr)).toBe(true)
    expect(isDefiniteSystemSshHostFailure('not-an-error')).toBe(false)

    const bareClosed = new Error('Connection closed by 10.0.0.5 port 22')
    expect(isTransientReconnectError(bareClosed)).toBe(false)
  })

  it('evaluates runtime-owned VM sleep hold, host sleep/wake suppression window, and network-return retry', () => {
    setSshHostAsleepCheck((targetId) => targetId === 'runtime-ssh-vm1')
    expect(isSshHostHeldAsleep('runtime-ssh-vm1')).toBe(true)
    expect(isSshHostHeldAsleep('plain-host')).toBe(false)

    const err = createSshHostAsleepError('dev-vm')
    expect(err.message).toBe('dev-vm is asleep. Open its workspace to wake it before connecting.')
    expect(Reflect.get(err, 'code')).toBe(SSH_HOST_ASLEEP_ERROR_CODE)

    // Host sleep and post-wake suppression window transitions.
    recordSshHostSleep(10_000)
    expect(evaluateSshHostSleepHold('plain-host', 11_000).heldByHostSleep).toBe(true)

    recordSshHostWake(20_000, 5_000)
    const duringWindow = evaluateSshHostSleepHold('plain-host', 22_000)
    expect(duringWindow.held).toBe(true)
    expect(duringWindow.remainingSuppressionMs).toBe(3_000)

    const afterWindow = evaluateSshHostSleepHold('plain-host', 25_000)
    expect(afterWindow.held).toBe(false)
    expect(afterWindow.remainingSuppressionMs).toBe(0)

    expect(
      shouldRetryAfterNetworkReturnViaRust({
        status: 'connecting',
        hasReconnectTimer: false,
        backgroundAttemptStartedAtMs: 10_000,
        nowMs: 14_999,
        mayRedial: true,
        awaitingCredential: false
      })
    ).toBe(false)
    expect(
      shouldRetryAfterNetworkReturnViaRust({
        status: 'connecting',
        hasReconnectTimer: false,
        backgroundAttemptStartedAtMs: 10_000,
        nowMs: 15_000,
        mayRedial: true,
        awaitingCredential: false
      })
    ).toBe(true)
  })

  it('schedules multiplexer lanes fairly with bounded backpressure in both scheduler and transport writer', () => {
    const scheduler = new SshMultiplexerWriterLaneScheduler<{ tag: string }>({
      ordinaryMaxBytes: 100,
      ordinaryMaxFrames: 2,
      controlMaxBytes: 200,
      controlMaxFrames: 6,
      controlWritesBeforeOrdinary: 4
    })

    for (let i = 1; i <= 5; i += 1) {
      scheduler.enqueue({ tag: `c${i}` }, 'control', 10)
    }
    scheduler.enqueue({ tag: 'o1' }, 'ordinary', 50)
    scheduler.enqueue({ tag: 'o2' }, 'ordinary', 50)
    // Ordinary queue is now at both 2 frames and 100 bytes; next enqueue must fail bounded check.
    expect(() => scheduler.enqueue({ tag: 'o3' }, 'ordinary', 1)).toThrow(/bounded capacity/)

    scheduler.enqueue({ tag: 'live' }, 'liveness', 8)

    const order: string[] = []
    while (true) {
      const next = scheduler.select()
      if (!next) {
        break
      }
      order.push(next.tag)
    }
    expect(order).toEqual(['live', 'c1', 'c2', 'c3', 'c4', 'o1', 'c5', 'o2'])

    // Transport writer rejects oversized ordinary writes with transport_queue_full.
    const failures: Error[] = []
    const settlements: MultiplexerWriteSettlement[] = []
    let drainCb: (() => void) | null = null
    const writer = new SshMultiplexerTransportWriter(
      {
        write: () => false,
        onData: () => {},
        onClose: () => {},
        onDrain: (cb) => {
          drainCb = cb
        }
      },
      (error) => failures.push(error)
    )
    expect(writer.enqueue(Buffer.alloc(1024 * 1024), 'ordinary', (s) => settlements.push(s))).toBe(
      true
    )
    expect(
      writer.enqueue(Buffer.alloc(2 * 1024 * 1024), 'ordinary', (s) => settlements.push(s))
    ).toBe(false)
    expect(failures.length).toBe(1)
    expect(
      settlements.some((s) => s.outcome === 'refused' && s.reason === 'transport_queue_full')
    ).toBe(true)
    expect(drainCb).not.toBeNull()
  })

  it('handles persistent multi-line NDJSON mux sessions directly via tavro-rust remote-ssh-scheduler', () => {
    const executable = resolveBuiltRustBinary()
    const input = `${[
      JSON.stringify({ op: 'mux_session_create', sessionId: 'ndjson-e2e' }),
      JSON.stringify({
        op: 'mux_session_enqueue',
        sessionId: 'ndjson-e2e',
        id: 10,
        lane: 'ordinary',
        bytes: 12
      }),
      JSON.stringify({
        op: 'mux_session_enqueue',
        sessionId: 'ndjson-e2e',
        id: 20,
        lane: 'liveness',
        bytes: 4
      }),
      JSON.stringify({ op: 'mux_session_select', sessionId: 'ndjson-e2e' }),
      JSON.stringify({ op: 'mux_session_clear', sessionId: 'ndjson-e2e' }),
      JSON.stringify({ op: 'mux_session_close', sessionId: 'ndjson-e2e' })
    ].join('\n')}\n`

    const result = runProcessSync({
      program: executable,
      args: ['remote-ssh-scheduler'],
      input,
      timeoutMs: 10_000,
      maxOutputBytes: 1024 * 1024
    })
    expect(result.code).toBe(0)
    const lines = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(lines).toHaveLength(6)
    expect(lines[3]).toEqual({ selectedId: 20, lane: 'liveness' })
    expect(lines[4]).toEqual({ clearedIds: [10] })
    expect(lines[5]).toEqual({ closed: true })
  })

  it('throws explicit RustRemoteBridgeError when tavro-rust binary is missing (no silent fallback)', () => {
    const missingBinary = '/nonexistent/path/to/tavro-rust-missing'
    expect(() => ladderNextViaRust(createInitialLadderState(), 1000, missingBinary)).toThrow(
      RustRemoteBridgeError
    )
    expect(() => classifySshErrorViaRust({ message: 'ETIMEDOUT' }, missingBinary)).toThrow(
      RustRemoteBridgeError
    )
    expect(() =>
      evaluateSshHostSleepHoldViaRust('runtime-ssh-1', true, undefined, 1000, missingBinary)
    ).toThrow(RustRemoteBridgeError)
    expect(() =>
      muxEnqueueViaRust(
        createInitialMuxSchedulerState(),
        1,
        'ordinary',
        16,
        undefined,
        missingBinary
      )
    ).toThrow(RustRemoteBridgeError)
  })
})
