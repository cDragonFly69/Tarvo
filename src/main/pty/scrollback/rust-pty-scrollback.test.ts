import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'
import { RustPtyFlowController } from './rust-pty-flow-controller'
import { createRustPtyScrollbackClient } from './rust-pty-scrollback-client'

const execFileAsync = promisify(execFile)
const ORIGINAL_RUST_PATH = process.env.TAVRO_RUST_RUNTIME_PATH

function resolveBuiltRustBinary(): string {
  return (
    process.env.TAVRO_RUST_RUNTIME_PATH ??
    resolve(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  )
}

beforeAll(() => {
  if (!process.env.TAVRO_RUST_RUNTIME_PATH) {
    process.env.TAVRO_RUST_RUNTIME_PATH = resolveBuiltRustBinary()
  }
})

afterAll(() => {
  if (ORIGINAL_RUST_PATH === undefined) {
    delete process.env.TAVRO_RUST_RUNTIME_PATH
  } else {
    process.env.TAVRO_RUST_RUNTIME_PATH = ORIGINAL_RUST_PATH
  }
})

describe('tavro-runtime PTY scrollback & producer-pause real binary E2E', () => {
  it('advertises runtime.pty-scrollback and runtime.producer-pause capabilities', async () => {
    const { stdout } = await execFileAsync(resolveBuiltRustBinary(), ['capabilities'])
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: capabilities prints JSON with implemented string array.
    const parsed = JSON.parse(stdout) as { implemented: string[] }
    expect(parsed.implemented).toContain('runtime.pty-scrollback')
    expect(parsed.implemented).toContain('runtime.producer-pause')
  })

  it('bounds scrollback with UTF-8 alignment and paginates slices without splitting multi-byte chars', async () => {
    const client = createRustPtyScrollbackClient(resolveBuiltRustBinary())
    try {
      await client.createSession({ sessionId: 'utf8-ring', maxBytes: 10 })
      // "01234中文" = 5 + 3 + 3 = 11 bytes -> evicts '0' (1 byte), retains "1234中文" (10 bytes)
      const appended = await client.append({ sessionId: 'utf8-ring', data: '01234中文' })
      expect(appended.stats.truncated).toBe(true)
      expect(appended.stats.retainedBytes).toBe(10)
      expect(appended.stats.droppedBytes).toBe(1)

      const s1 = await client.readSlice('utf8-ring', 0, 5)
      expect(s1.gapBytes).toBe(1)
      expect(s1.data).toBe('1234')
      expect(s1.startOffset).toBe(1)
      expect(s1.endOffset).toBe(5)
      expect(s1.hasMore).toBe(true)

      const s2 = await client.readSlice('utf8-ring', s1.endOffset, 4)
      expect(s2.data).toBe('中')
      expect(s2.hasMore).toBe(true)

      const s3 = await client.readSlice('utf8-ring', s2.endOffset, 16)
      expect(s3.data).toBe('文')
      expect(s3.hasMore).toBe(false)

      const trimmed = await client.trimUtf8Tail('abc中文def', 7)
      expect(trimmed.data).toBe('文def')
      expect(trimmed.truncated).toBe(true)
    } finally {
      await client.destroySession('utf8-ring').catch(() => {})
      client.dispose()
    }
  })

  it('enforces high/low watermark pause-resume hysteresis and stall watchdog ordering', async () => {
    let clockMs = 1_000
    const events: string[] = []
    const controller = new RustPtyFlowController({
      sessionId: 'flow-session',
      executable: resolveBuiltRustBinary(),
      maxBytes: 4096,
      highWaterBytes: 64,
      lowWaterBytes: 16,
      failsafeMs: 5_000,
      stallWatchdogMs: 60_000,
      now: () => clockMs,
      subprocess: {
        pause: () => events.push('pause'),
        resume: () => events.push('resume')
      }
    })

    try {
      await controller.init()
      // 40 bytes < 64 high watermark -> stays running
      const r1 = await controller.appendOutput('a'.repeat(40), {
        onStreamStall: () => events.push('shed')
      })
      expect(r1.flow.action).toBe('none')
      expect(events).toEqual([])

      // +30 bytes -> 70 >= 64 high watermark -> pauses producer
      const r2 = await controller.appendOutput('b'.repeat(30))
      expect(r2.flow.action).toBe('pause')
      expect(r2.flow.effectivePaused).toBe(true)
      expect(events).toEqual(['pause'])

      // Ack 40 bytes -> pending 30 (> 16 low watermark) -> stays paused
      const a1 = await controller.ackConsumed(40)
      expect(a1.action).toBe('none')
      expect(a1.effectivePaused).toBe(true)

      // Ack 20 bytes -> pending 10 (<= 16 low watermark) -> resumes producer
      const a2 = await controller.ackConsumed(20)
      expect(a2.action).toBe('resume')
      expect(a2.effectivePaused).toBe(false)
      expect(events).toEqual(['pause', 'resume'])

      // Trigger stream stall watchdog -> must shed backlog BEFORE resuming producer
      clockMs = 10_000
      await controller.pause('stream', true, () => events.push('shed'))
      expect(events).toEqual(['pause', 'resume', 'pause'])

      clockMs = 70_000
      const stalled = await controller.tick(clockMs)
      expect(stalled.shedBacklog).toBe(true)
      expect(stalled.action).toBe('resume')
      expect(events).toEqual(['pause', 'resume', 'pause', 'shed', 'resume'])

      // Release with resume: false must not call subprocess.resume
      await controller.pause(undefined, true)
      const released = await controller.release({ resume: false })
      expect(released.action).toBe('none')
      expect(released.effectivePaused).toBe(false)
      expect(events).toEqual(['pause', 'resume', 'pause', 'shed', 'resume', 'pause'])
    } finally {
      await controller.dispose()
    }
  })

  it('evaluates global and per-session stream backpressure watermarks via Rust', async () => {
    const client = createRustPtyScrollbackClient(resolveBuiltRustBinary())
    try {
      const d1 = await client.evaluateBackpressure({
        globalHighWaterBytes: 1000,
        globalLowWaterBytes: 300,
        sessionHighWaterBytes: 200,
        sessionLowWaterBytes: 100,
        sessionOwners: { s1: 'c1', s2: 'c1' },
        clients: [{ clientId: 'c1', queuedChars: { s1: 500, s2: 50 } }]
      })
      expect(d1.pressured).toBe(true)
      expect(d1.pauseSessions).toEqual(['s1'])

      const d2 = await client.evaluateBackpressure({
        sessionOwners: { s1: 'c1', s2: 'c1' },
        clients: [{ clientId: 'c1', queuedChars: { s1: 40, s2: 50 } }]
      })
      expect(d2.pressured).toBe(false)
      expect(d2.resumeSessions).toEqual(['s1'])
    } finally {
      client.dispose()
    }
  })

  it('propagates explicit errors without silent degradation on unknown session', async () => {
    const client = createRustPtyScrollbackClient(resolveBuiltRustBinary())
    try {
      await expect(client.readTail('nonexistent-session')).rejects.toThrow(/unknown sessionId/i)
    } finally {
      client.dispose()
    }
  })
})
