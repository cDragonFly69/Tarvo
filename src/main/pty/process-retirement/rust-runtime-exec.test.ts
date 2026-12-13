import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runControlledProcessViaRust } from '../../rust-runtime/rust-controlled-process'
import { rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'
import {
  captureDescendantSnapshotViaRust,
  captureProcessTableViaRust,
  reapProcessTreeViaRust
} from './rust-process-tree-probe'

const ORIGINAL_RUST_PATH = process.env.TAVRO_RUST_RUNTIME_PATH

beforeAll(() => {
  if (!process.env.TAVRO_RUST_RUNTIME_PATH) {
    process.env.TAVRO_RUST_RUNTIME_PATH = resolve(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
})

afterAll(() => {
  if (ORIGINAL_RUST_PATH === undefined) {
    delete process.env.TAVRO_RUST_RUNTIME_PATH
  } else {
    process.env.TAVRO_RUST_RUNTIME_PATH = ORIGINAL_RUST_PATH
  }
})

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
  }
}

describe.skipIf(process.platform === 'win32')('tavro-runtime real binary E2E', () => {
  it('captures live OS process table rows including the current process', async () => {
    const capture = await captureProcessTableViaRust(2_000)
    expect(capture.capturedAtMs).toBeGreaterThan(0)
    const selfRow = capture.rows.find((row) => row.pid === process.pid)
    expect(selfRow).toBeDefined()
    expect(selfRow?.startedAt).toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s/)
  })

  it('captures real descendants and reaps the entire process tree', async () => {
    const parent = spawn('sh', ['-c', 'sleep 30 & wait'], {
      detached: true,
      stdio: 'ignore'
    })
    const rootPid = parent.pid!
    try {
      // ast-grep-ignore: test-no-real-time-wait -- real OS shell needs a brief slice to fork its sleep descendant before probing ps
      await new Promise((resolve) => setTimeout(resolve, 120))
      const snapshot = await captureDescendantSnapshotViaRust(rootPid, 2_000)
      expect(snapshot).not.toBeNull()
      expect(snapshot?.root?.pid).toBe(rootPid)
      expect(snapshot?.descendants.length).toBeGreaterThanOrEqual(1)
      const descendantPids = snapshot!.descendants.map((d) => d.pid)

      const reap = await reapProcessTreeViaRust(rootPid, 150, 2_000)
      expect(reap.signaledTerm).toBeGreaterThanOrEqual(1)
      expect(reap.groupQuiet).toBe(true)

      // ast-grep-ignore: test-no-real-time-wait -- allow OS kernel to finish reaping signaled descendant PIDs
      await new Promise((resolve) => setTimeout(resolve, 50))
      for (const pid of descendantPids) {
        expect(isPidAlive(pid)).toBe(false)
      }
    } finally {
      try {
        process.kill(-rootPid, 'SIGKILL')
      } catch {
        /* already reaped */
      }
    }
  })

  it('captures bounded tail output for completed controlled processes', async () => {
    const res = await runControlledProcessViaRust({
      program: 'sh',
      args: ['-c', "printf 'prefix-0123456789'"],
      maxOutputBytes: 10,
      outputCapture: 'tail',
      timeoutMs: 5_000
    })
    expect(res.state).toBe('completed')
    expect(res.code).toBe(0)
    expect(res.outputTruncated).toBe(true)
    expect(res.stdout).toBe('0123456789')
  })

  it('cancels via AbortSignal and reaps the child process group', async () => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 120)
    const res = await runControlledProcessViaRust(
      {
        program: 'sh',
        args: ['-c', 'sleep 30 & wait'],
        timeoutMs: 10_000,
        cancelGraceMs: 150
      },
      { signal: controller.signal }
    )
    expect(res.state).toBe('cancelled')
    expect(res.cancelled).toBe(true)
    expect(res.groupQuiet).toBe(true)
  })

  it('terminates noisy process on output limit', async () => {
    const res = await runControlledProcessViaRust({
      program: 'sh',
      args: ['-c', 'yes tavro_runtime_limit_test | head -n 500'],
      maxOutputBytes: 64,
      outputCapture: 'head',
      killOnOutputLimit: true,
      timeoutMs: 5_000,
      cancelGraceMs: 150
    })
    expect(res.state).toBe('output_limit_killed')
    expect(res.outputTruncated).toBe(true)
    expect(res.groupQuiet).toBe(true)
  })

  it('terminates slow process on timeout', async () => {
    const res = await runControlledProcessViaRust({
      program: 'sh',
      args: ['-c', 'sleep 30'],
      timeoutMs: 120,
      cancelGraceMs: 100
    })
    expect(res.state).toBe('timed_out')
    expect(res.timedOut).toBe(true)
    expect(res.groupQuiet).toBe(true)
  })

  it('falls back to tavro-rust runtime-probe-tree in readFreshProcessTable when in-process ps is unavailable', async () => {
    vi.resetModules()
    vi.doMock('../../../shared/process-observation/darwin/libproc-process-table', () => ({
      inProcessDeadlineAllowanceMs: () => 0,
      inProcessSliceMs: (ms: number) => ms,
      runPsInProcess: async () => null
    }))
    const { readFreshProcessTable } = await import('./pty-descendant-fresh-table')
    const capture = await readFreshProcessTable(2_000)
    expect(capture.rows.some((row) => row.pid === process.pid)).toBe(true)
    vi.doUnmock('../../../shared/process-observation/darwin/libproc-process-table')
  })
})
