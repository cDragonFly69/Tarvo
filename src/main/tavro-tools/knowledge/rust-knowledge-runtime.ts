import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcessByStdio } from 'node:child_process'
import { isAbsolute } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type {
  KnowledgeCardDetails,
  KnowledgeCardSummary,
  KnowledgeImportResult,
  KnowledgeRevisionText,
  KnowledgeSaveInput,
  KnowledgeSearchInput,
  KnowledgeSearchResult
} from '../../../shared/tavro-tools/knowledge-contract'

const MAX_PENDING = 32
const MAX_REQUEST_BYTES = 16 * 1024 * 1024
const MAX_FRAME_BYTES = 193 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 60_000
const INVALID_PARAMS_CODE = -32602

function createValidationError(message: string): RustKnowledgeRuntimeError {
  return Object.assign(new Error(message), { code: INVALID_PARAMS_CODE })
}

function assertWellFormedUnicode(value: unknown): void {
  if (typeof value === 'string') {
    if (!value.isWellFormed()) {
      throw createValidationError('知识输入包含无效的孤立 UTF-16 代理项。')
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertWellFormedUnicode(item)
    }
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (!key.isWellFormed()) {
        throw createValidationError('知识输入包含无效的孤立 UTF-16 代理项。')
      }
      assertWellFormedUnicode(entry)
    }
  }
}

type PendingRequest = {
  method: KnowledgeRpcMethod
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export type KnowledgeRpcMethod =
  | 'knowledge.search'
  | 'knowledge.read'
  | 'knowledge.save'
  | 'knowledge.source'
  | 'knowledge.revision'
  | 'knowledge.import'

export type RustKnowledgeRuntimeError = Error & { code?: number }

// Electron structured clone preserves this optional own property; JSON does not.
function normalizeSummary<T extends KnowledgeCardSummary>(value: T): T {
  return { ...value, project: value.project }
}

function decodeKnowledgeResult(method: KnowledgeRpcMethod, value: unknown): unknown {
  if (method === 'knowledge.search') {
    const result = value as KnowledgeSearchResult
    return { ...result, cards: result.cards.map(normalizeSummary) }
  }
  if (method === 'knowledge.read' || method === 'knowledge.save') {
    return normalizeSummary(value as KnowledgeCardDetails)
  }
  return value
}

/** Private JSON-RPC pipe client to `tavro-rust serve`. Mutation timeouts are unknown outcomes; never auto-retry. */
export class RustKnowledgeRuntime {
  private readonly child: ChildProcessByStdio<Writable, Readable, Readable>
  private readonly pending = new Map<string, PendingRequest>()
  private sequence = 0
  private fragments: Buffer[] = []
  private frameBytes = 0
  private stopped: Error | null = null
  private readonly exited: Promise<void>
  private stderr: Buffer = Buffer.alloc(0)

  constructor(options: {
    executable: string
    database: string
    spawnProcess?: PipedProcessSpawner
  }) {
    if (
      !options.executable.isWellFormed() ||
      !options.database.isWellFormed() ||
      !isAbsolute(options.executable) ||
      !isAbsolute(options.database)
    ) {
      throw new Error('Rust executable and knowledge database must have absolute paths.')
    }
    this.child = (options.spawnProcess ?? spawnProcess)({
      program: options.executable,
      args: ['serve', '--database', options.database],
      stdio: ['pipe', 'pipe', 'pipe']
    })

    this.exited = new Promise((resolve) => {
      this.child.once('close', () => resolve())
    })
    this.child.once('error', (error) => this.fail(error))
    this.child.once('close', (code, signal) => {
      this.fail(
        new Error(
          `Rust knowledge runtime exited (${code ?? signal}); in-flight mutation outcomes are unknown. ${this.stderr.toString('utf8')}`.trim()
        )
      )
    })
    this.child.stdin.on('error', (error) => this.fail(error))
    this.child.stdout.on('data', (chunk: Buffer) => this.receive(chunk))
    this.child.stderr.on('data', (chunk: Buffer) => {
      this.stderr = Buffer.concat([this.stderr, chunk]).subarray(-4096)
    })
  }

  isAlive(): boolean {
    return this.stopped === null
  }

  request<T>(method: KnowledgeRpcMethod, params: unknown): Promise<T> {
    if (this.stopped) {
      return Promise.reject(this.stopped)
    }
    if (this.pending.size >= MAX_PENDING) {
      return Promise.reject(new Error('Rust knowledge request queue is full.'))
    }
    try {
      assertWellFormedUnicode(params)
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
    const id = String(++this.sequence)
    const frame = `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`
    if (Buffer.byteLength(frame) > MAX_REQUEST_BYTES) {
      return Promise.reject(new Error('Rust knowledge request exceeds 16 MiB.'))
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.fail(
          new Error(`Rust knowledge request ${method} timed out; mutation outcome is unknown.`)
        )
      }, REQUEST_TIMEOUT_MS)
      this.pending.set(id, {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer
      })
      this.child.stdin.write(frame, (error) => {
        if (error) {
          this.fail(error)
        }
      })
    })
  }

  search(input: KnowledgeSearchInput): Promise<KnowledgeSearchResult> {
    return this.request<KnowledgeSearchResult>('knowledge.search', input)
  }

  read(id: string): Promise<KnowledgeCardDetails> {
    return this.request<KnowledgeCardDetails>('knowledge.read', { id })
  }

  save(input: KnowledgeSaveInput): Promise<KnowledgeCardDetails> {
    return this.request<KnowledgeCardDetails>('knowledge.save', input)
  }

  source(cardId: string, entryId: string): Promise<string> {
    return this.request<string>('knowledge.source', { cardId, entryId })
  }

  revision(cardId: string, entryId: string): Promise<KnowledgeRevisionText> {
    return this.request<KnowledgeRevisionText>('knowledge.revision', { cardId, entryId })
  }

  importLegacy(path: string): Promise<KnowledgeImportResult> {
    return this.request<KnowledgeImportResult>('knowledge.import', { path })
  }

  async close(): Promise<void> {
    if (!this.stopped) {
      this.stopped = new Error('Rust knowledge runtime closed.')
      this.child.stdin.end()
    }
    const timer = setTimeout(() => {
      this.child.kill('SIGKILL')
    }, 2000)
    try {
      await this.exited
    } finally {
      clearTimeout(timer)
    }
  }

  private fail(error: Error): void {
    if (!this.stopped) {
      this.stopped = error
    }
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
    this.fragments = []
    this.frameBytes = 0
    this.child.kill('SIGKILL')
  }

  private receive(chunk: Buffer): void {
    try {
      let offset = 0
      while (offset < chunk.length) {
        const end = chunk.indexOf(10, offset)
        const fragment = chunk.subarray(offset, end === -1 ? chunk.length : end)
        this.frameBytes += fragment.length
        if (this.frameBytes > MAX_FRAME_BYTES) {
          throw new Error('Rust knowledge response exceeds 193 MiB.')
        }
        if (fragment.length > 0) {
          this.fragments.push(fragment)
        }
        if (end === -1) {
          break
        }
        const raw = Buffer.concat(this.fragments, this.frameBytes).toString('utf8')
        this.fragments = []
        this.frameBytes = 0
        offset = end + 1
        const response = JSON.parse(raw) as {
          jsonrpc?: unknown
          id?: unknown
          result?: unknown
          error?: { code?: unknown; message?: unknown }
        }
        const responseId = typeof response.id === 'string' ? response.id : String(response.id ?? '')
        const pending = this.pending.get(responseId)
        if (
          !pending ||
          response.jsonrpc !== '2.0' ||
          'result' in response === 'error' in response
        ) {
          throw new Error('Invalid or unsolicited Rust knowledge RPC response.')
        }
        if ('error' in response) {
          if (
            !response.error ||
            !Number.isInteger(response.error.code) ||
            typeof response.error.message !== 'string'
          ) {
            throw new Error('Invalid Rust knowledge RPC error payload.')
          }
          this.pending.delete(responseId)
          clearTimeout(pending.timer)
          const rpcError: RustKnowledgeRuntimeError = Object.assign(
            new Error(response.error.message),
            { code: response.error.code as number }
          )
          pending.reject(rpcError)
        } else {
          const decoded = decodeKnowledgeResult(pending.method, response.result)
          this.pending.delete(responseId)
          clearTimeout(pending.timer)
          pending.resolve(decoded)
        }
      }
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)))
    }
  }
}
