import { spawnProcess } from '@tavro/process-host'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import type { ProcessTableRow } from './pty-process-table-parser'

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024
const HOST_SAFETY_ALLOWANCE_MS = 1_500

export type RustDescendantSnapshot = {
  root?: { pid: number; startedAt: string }
  rootPgid: number | null
  descendants: ProcessTableRow[]
  capturedAtMs: number
}

export type RustReapTreeOutcome = {
  rootPid: number
  snapshot: RustDescendantSnapshot | null
  signaledTerm: number
  signaledKill: number
  groupQuiet: boolean
}

type ProbeTreeResponse =
  | { kind: 'table'; rows: ProcessTableRow[]; captured_at_ms: number }
  | { kind: 'descendants'; snapshot: RustDescendantSnapshot | null }
  | { kind: 'group_quiet'; pgid: number; quiet: boolean }
  | { kind: 'reaped'; outcome: RustReapTreeOutcome }
  | { kind: 'error'; message: string }

function invokeRustProbeTree(
  payload: Record<string, unknown>,
  timeoutMs: number,
  executable = resolveRustRuntimePath()
): Promise<ProbeTreeResponse> {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawnProcess({
        program: executable,
        args: ['runtime-probe-tree'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let settled = false

    const finish = (outcome: { ok: ProbeTreeResponse } | { err: Error }): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      if ('err' in outcome) {
        try {
          child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
        reject(outcome.err)
      } else {
        resolve(outcome.ok)
      }
    }

    const timer = setTimeout(() => {
      finish({ err: new Error('tavro-rust runtime-probe-tree timed out') })
    }, timeoutMs + HOST_SAFETY_ALLOWANCE_MS)
    timer.unref?.()

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_RESPONSE_BYTES) {
        finish({ err: new Error('tavro-rust runtime-probe-tree output exceeded limit') })
        return
      }
      stdoutChunks.push(chunk)
    })

    child.stderr.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length
      if (stderrBytes <= 64 * 1024) {
        stderrChunks.push(chunk)
      }
    })

    child.on('error', (error) => {
      finish({ err: error })
    })

    child.on('close', (code) => {
      const stdoutText = Buffer.concat(stdoutChunks).toString('utf8').trim()
      if (code !== 0 || !stdoutText) {
        const stderrText = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(stderrText || `tavro-rust runtime-probe-tree exited with ${String(code)}`)
        })
        return
      }
      try {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust runtime-probe-tree JSON schema matches ProbeTreeResponse.
        const parsed = JSON.parse(stdoutText) as ProbeTreeResponse
        if (parsed.kind === 'error') {
          finish({ err: new Error(parsed.message) })
          return
        }
        finish({ ok: parsed })
      } catch (error) {
        finish({
          err: error instanceof Error ? error : new Error('Invalid JSON from runtime-probe-tree')
        })
      }
    })

    child.stdin.on('error', () => {
      /* handled by close */
    })
    child.stdin.end(`${JSON.stringify(payload)}\n`)
  })
}

export async function captureProcessTableViaRust(
  timeoutMs = 1_000,
  executable?: string
): Promise<{ rows: ProcessTableRow[]; capturedAtMs: number }> {
  const resp = await invokeRustProbeTree(
    { op: 'capture_table', timeout_ms: timeoutMs },
    timeoutMs,
    executable
  )
  if (resp.kind !== 'table') {
    throw new Error(`Unexpected runtime-probe-tree response kind: ${resp.kind}`)
  }
  return { rows: resp.rows, capturedAtMs: resp.captured_at_ms }
}

export async function captureDescendantSnapshotViaRust(
  rootPid: number,
  timeoutMs = 1_000,
  executable?: string
): Promise<RustDescendantSnapshot | null> {
  const resp = await invokeRustProbeTree(
    { op: 'capture_descendants', root_pid: rootPid, timeout_ms: timeoutMs },
    timeoutMs,
    executable
  )
  if (resp.kind !== 'descendants') {
    throw new Error(`Unexpected runtime-probe-tree response kind: ${resp.kind}`)
  }
  return resp.snapshot
}

export async function isPosixProcessGroupQuietViaRust(
  pgid: number,
  timeoutMs = 1_000,
  executable?: string
): Promise<boolean> {
  const resp = await invokeRustProbeTree(
    { op: 'group_quiet', pgid, timeout_ms: timeoutMs },
    timeoutMs,
    executable
  )
  if (resp.kind !== 'group_quiet') {
    throw new Error(`Unexpected runtime-probe-tree response kind: ${resp.kind}`)
  }
  return resp.quiet
}

export async function reapProcessTreeViaRust(
  rootPid: number,
  graceMs = 2_000,
  timeoutMs = 1_000,
  executable?: string
): Promise<RustReapTreeOutcome> {
  const resp = await invokeRustProbeTree(
    { op: 'reap_tree', root_pid: rootPid, grace_ms: graceMs, timeout_ms: timeoutMs },
    timeoutMs + graceMs + 2_000,
    executable
  )
  if (resp.kind !== 'reaped') {
    throw new Error(`Unexpected runtime-probe-tree response kind: ${resp.kind}`)
  }
  return resp.outcome
}
