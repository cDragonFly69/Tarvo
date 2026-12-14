import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { GitWorktreeInfo } from '../../shared/worktree/types'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import {
  normalizeRustStamp,
  type RustGitEnvelopeResponse,
  type RustGitStampPayload,
  type RustIndexLockWaitResult,
  type RustPorcelainV1Record,
  type RustPorcelainV2Result,
  type RustWorktreeDiffStamp
} from './rust-git-protocol'

export type {
  RustIndexLockWaitResult,
  RustPorcelainV1Record,
  RustPorcelainV2Parsed,
  RustPorcelainV2Result,
  RustWorktreeDiffStamp
} from './rust-git-protocol'

const MAX_RESPONSE_LINE_BYTES = 16 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024

type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  cleanupAbort?: () => void
}

function createAbortError(): Error {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

class RustGitWorker {
  private child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  private nextId = 1
  private pending = new Map<number, PendingRequest>()
  private stdoutBuffer = ''
  private stderrChunks: Buffer[] = []
  private stderrBytes = 0

  private ensureChild(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.child
    }

    const child = spawnProcess({
      program: resolveRustRuntimePath(),
      args: ['workspace-git'],
      stdio: ['pipe', 'pipe', 'pipe']
    })
    child.unref()
    this.child = child
    this.stdoutBuffer = ''
    this.stderrChunks = []
    this.stderrBytes = 0

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (this.child === child) {
        this.handleStdout(chunk)
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (this.child === child) {
        this.handleStderr(chunk)
      }
    })
    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (this.child === child && error.code !== 'EPIPE') {
        this.failAll(new Error(`Rust workspace-git stdin failed: ${error.message}`))
      }
    })
    child.on('error', (error: Error) => {
      if (this.child === child) {
        this.failAll(new Error(`Rust workspace-git failed to start: ${error.message}`))
      }
    })
    child.on('close', (code, signal) => {
      if (this.child !== child) {
        return
      }
      this.child = null
      const detail = Buffer.concat(this.stderrChunks).toString('utf8').trim()
      const reason = signal
        ? `Rust workspace-git killed by ${signal}`
        : `Rust workspace-git exited with code ${code}`
      this.failAll(new Error(detail ? `${reason}: ${detail}` : reason))
    })

    return child
  }

  private handleStdout(chunk: string): void {
    this.stdoutBuffer += chunk
    if (Buffer.byteLength(this.stdoutBuffer, 'utf8') > MAX_RESPONSE_LINE_BYTES) {
      this.failAll(new Error('Rust workspace-git response exceeded 16 MiB limit'))
      this.dispose()
      return
    }

    let newlineIndex = this.stdoutBuffer.indexOf('\n')
    while (newlineIndex !== -1) {
      const line = this.stdoutBuffer.slice(0, newlineIndex).trim()
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1)
      if (line.length > 0) {
        this.dispatchResponseLine(line)
      }
      newlineIndex = this.stdoutBuffer.indexOf('\n')
    }
  }

  private handleStderr(chunk: Buffer): void {
    if (this.stderrBytes >= MAX_STDERR_BYTES) {
      return
    }
    const remaining = MAX_STDERR_BYTES - this.stderrBytes
    this.stderrChunks.push(chunk.subarray(0, remaining))
    this.stderrBytes += Math.min(chunk.length, remaining)
  }

  private dispatchResponseLine(line: string): void {
    let parsed: RustGitEnvelopeResponse
    try {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust workspace-git serde envelope matches RustGitEnvelopeResponse and id is checked below.
      parsed = JSON.parse(line) as RustGitEnvelopeResponse
    } catch (error) {
      this.failAll(
        new Error(
          `Rust workspace-git returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`
        )
      )
      return
    }

    if (typeof parsed.id !== 'number') {
      return
    }
    const pending = this.pending.get(parsed.id)
    if (!pending) {
      return
    }
    this.pending.delete(parsed.id)
    pending.cleanupAbort?.()

    if (parsed.ok) {
      pending.resolve(parsed.result)
    } else {
      pending.reject(new Error(parsed.error || 'Rust workspace-git request failed'))
    }
  }

  private failAll(error: Error): void {
    const entries = [...this.pending.values()]
    this.pending.clear()
    for (const entry of entries) {
      entry.cleanupAbort?.()
      entry.reject(error)
    }
  }

  request<T>(payload: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(createAbortError())
    }

    return new Promise<T>((resolve, reject) => {
      let child: ChildProcessByStdio<Writable, Readable, Readable>
      try {
        child = this.ensureChild()
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
        return
      }

      const id = this.nextId++
      const onAbort = (): void => {
        const entry = this.pending.get(id)
        if (!entry) {
          return
        }
        this.pending.delete(id)
        entry.cleanupAbort?.()
        reject(createAbortError())
      }

      const cleanupAbort = signal
        ? () => {
            signal.removeEventListener('abort', onAbort)
          }
        : undefined

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true })
      }

      this.pending.set(id, {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Request-scoped response type T is matched by request id from Rust workspace-git.
        resolve: (value) => resolve(value as T),
        reject,
        cleanupAbort
      })

      child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`, (error) => {
        if (error) {
          const entry = this.pending.get(id)
          if (entry) {
            this.pending.delete(id)
            entry.cleanupAbort?.()
            entry.reject(error)
          }
        }
      })
    })
  }

  dispose(): void {
    const child = this.child
    this.child = null
    if (child && !child.killed) {
      try {
        child.stdin.end()
      } catch {
        /* ignore */
      }
      child.kill()
    }
  }
}

const worker = new RustGitWorker()

export function disposeRustGitRuntime(): void {
  worker.dispose()
}

export function parsePorcelainV2ViaRust(
  output: string,
  limit: number,
  expandDirs?: Record<string, string[]>,
  signal?: AbortSignal
): Promise<RustPorcelainV2Result> {
  return worker.request<RustPorcelainV2Result>(
    { op: 'parse_porcelain_v2', output, limit, ...(expandDirs ? { expandDirs } : {}) },
    signal
  )
}

export function parsePorcelainV1ViaRust(
  output: string,
  signal?: AbortSignal
): Promise<RustPorcelainV1Record[]> {
  return worker.request<RustPorcelainV1Record[]>({ op: 'parse_porcelain_v1', output }, signal)
}

export function parseWorktreeListViaRust(
  output: string,
  nulDelimited: boolean,
  signal?: AbortSignal
): Promise<GitWorktreeInfo[]> {
  return worker.request<GitWorktreeInfo[]>(
    { op: 'parse_worktree_list', output, nulDelimited },
    signal
  )
}

export async function readWorktreeDiffStampViaRust(
  params: {
    worktreePath: string
    hostWorktreePath: string
    readIdentity: unknown
    workingTreePaths: readonly string[]
    hostFilePaths: readonly string[]
  },
  signal?: AbortSignal
): Promise<RustWorktreeDiffStamp | null> {
  const capturedAtMs = Date.now()
  const response = await worker.request<RustGitStampPayload>(
    {
      op: 'read_worktree_diff_stamp',
      worktreePath: params.worktreePath,
      hostWorktreePath: params.hostWorktreePath,
      readIdentity: params.readIdentity,
      workingTreePaths: [...params.workingTreePaths],
      hostFilePaths: [...params.hostFilePaths]
    },
    signal
  )
  const stamp = normalizeRustStamp(response)
  return stamp ? { ...stamp, capturedAtMs } : null
}

export async function readHostFilesStampViaRust(
  filePaths: readonly string[],
  signal?: AbortSignal
): Promise<RustWorktreeDiffStamp | null> {
  const capturedAtMs = Date.now()
  const response = await worker.request<RustGitStampPayload>(
    { op: 'read_host_files_stamp', filePaths: [...filePaths] },
    signal
  )
  const stamp = normalizeRustStamp(response)
  return stamp ? { ...stamp, capturedAtMs } : null
}

export function waitForIndexLockReleaseViaRust(
  hostWorktreePath: string,
  options: { pollMs?: number; maxWaitMs?: number; signal?: AbortSignal } = {}
): Promise<RustIndexLockWaitResult> {
  return worker.request<RustIndexLockWaitResult>(
    {
      op: 'wait_index_lock',
      hostWorktreePath,
      ...(options.pollMs !== undefined ? { pollMs: options.pollMs } : {}),
      ...(options.maxWaitMs !== undefined ? { maxWaitMs: options.maxWaitMs } : {})
    },
    options.signal
  )
}
