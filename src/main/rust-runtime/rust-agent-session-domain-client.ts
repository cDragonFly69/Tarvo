import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { RustNdjsonStdioProcess } from '../ai-vault-search/storage/rust-ndjson-stdio-process'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from './rust-runtime-path'
import type {
  AgentSessionDomainListAggregate,
  AgentSessionDomainListRequest,
  AgentSessionDomainListRow,
  AgentSessionDomainListSuccess
} from '../runtime/agent-session/records/agent-session-domain-list-projection'

const SESSION_DOMAIN_CLIENT_TIMEOUT_MS = 5_000
const SESSION_DOMAIN_CLIENT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024
const SESSION_DOMAIN_ALL_MAX_PAGES = 20
const SESSION_DOMAIN_REQUEST_TIMEOUT_MS = 5_000
const SESSION_DOMAIN_CLOSE_TIMEOUT_MS = 2_000

export class AgentSessionDomainRustUnavailableError extends Error {
  readonly code = 'AGENT_SESSION_DOMAIN_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust agent-session-list is unavailable: ${detail}`)
    this.name = 'AgentSessionDomainRustUnavailableError'
  }
}

export function resolveAgentSessionDomainRustExecutable(executable?: string): string {
  if (executable) {
    return executable
  }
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateSuccess(parsed: unknown): AgentSessionDomainListSuccess {
  if (!isRecord(parsed) || parsed.ok !== true) {
    const message =
      isRecord(parsed) && typeof parsed.error === 'string' ? parsed.error : 'malformed response'
    throw new AgentSessionDomainRustUnavailableError(message)
  }
  if (!Array.isArray(parsed.sessions) || !isRecord(parsed.aggregate)) {
    throw new AgentSessionDomainRustUnavailableError('missing sessions or aggregate')
  }
  const aggregate = parsed.aggregate
  if (
    typeof aggregate.total !== 'number' ||
    typeof aggregate.readable !== 'number' ||
    typeof aggregate.unreadable !== 'number' ||
    typeof aggregate.unread !== 'number' ||
    !isRecord(aggregate.statusCounts)
  ) {
    throw new AgentSessionDomainRustUnavailableError('invalid aggregate in response')
  }
  if (
    typeof parsed.hasMore !== 'boolean' ||
    typeof parsed.limit !== 'number' ||
    typeof parsed.scannedRows !== 'number'
  ) {
    throw new AgentSessionDomainRustUnavailableError('invalid pagination fields in response')
  }
  if (parsed.nextCursor !== null && typeof parsed.nextCursor !== 'string') {
    throw new AgentSessionDomainRustUnavailableError('invalid nextCursor in response')
  }
  if (
    parsed.removedSessionIds !== undefined &&
    (!Array.isArray(parsed.removedSessionIds) ||
      !parsed.removedSessionIds.every((id) => typeof id === 'string'))
  ) {
    throw new AgentSessionDomainRustUnavailableError('invalid removedSessionIds in response')
  }
  if (parsed.resyncRequired !== undefined && typeof parsed.resyncRequired !== 'boolean') {
    throw new AgentSessionDomainRustUnavailableError('invalid resyncRequired in response')
  }
  if (parsed.changesCursor !== undefined && typeof parsed.changesCursor !== 'string') {
    throw new AgentSessionDomainRustUnavailableError('invalid changesCursor in response')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol emits rows validated by the binary and shape-checked header.
  return parsed as unknown as AgentSessionDomainListSuccess
}

export function invokeAgentSessionDomainList(
  databasePath: string,
  request: AgentSessionDomainListRequest,
  executable?: string
): AgentSessionDomainListSuccess {
  const binaryPath = resolveAgentSessionDomainRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new AgentSessionDomainRustUnavailableError(`binary not found at ${binaryPath}`)
  }
  if (!existsSync(databasePath)) {
    throw new AgentSessionDomainRustUnavailableError(`database not found at ${databasePath}`)
  }
  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['agent-session-list', '--database', databasePath],
      input: `${JSON.stringify(request)}\n`,
      timeoutMs: SESSION_DOMAIN_CLIENT_TIMEOUT_MS,
      maxOutputBytes: SESSION_DOMAIN_CLIENT_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new AgentSessionDomainRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }
  if (result.timedOut) {
    throw new AgentSessionDomainRustUnavailableError('process timed out')
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new AgentSessionDomainRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout.split('\n')[0] ?? '')
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new AgentSessionDomainRustUnavailableError(`invalid JSON response: ${detail}`)
  }
  return validateSuccess(parsed)
}

/** Collects bounded pages through the Rust projection; the cursor never reads past the page cap. */
export function queryAllAgentSessionDomainList(args: {
  databasePath: string
  limit?: number
  maxPages?: number
  executable?: string
}): AgentSessionDomainListRow[] {
  const maxPages = Math.max(1, Math.min(SESSION_DOMAIN_ALL_MAX_PAGES, args.maxPages ?? 20))
  const rows: AgentSessionDomainListRow[] = []
  let cursor: string | undefined
  for (let page = 0; page < maxPages; page += 1) {
    const result = invokeAgentSessionDomainList(
      args.databasePath,
      {
        id: page + 1,
        op: 'list',
        ...(args.limit !== undefined ? { limit: args.limit } : {}),
        ...(cursor !== undefined ? { cursor } : {})
      },
      args.executable
    )
    rows.push(...result.sessions)
    if (!result.hasMore || result.nextCursor === null) {
      return rows
    }
    cursor = result.nextCursor
  }
  throw new AgentSessionDomainRustUnavailableError(
    `session projection exceeded ${maxPages} pages (${rows.length} rows retained)`
  )
}

/** Resident NDJSON process for refresh-time paging and incremental change reads without per-call spawn cost. */
export class AgentSessionDomainRustSession {
  private readonly process: RustNdjsonStdioProcess

  constructor(options: {
    databasePath: string
    executable?: string
    spawnProcess?: PipedProcessSpawner
    requestTimeoutMs?: number
    closeTimeoutMs?: number
  }) {
    const binaryPath = resolveAgentSessionDomainRustExecutable(options.executable)
    if (!existsSync(binaryPath)) {
      throw new AgentSessionDomainRustUnavailableError(`binary not found at ${binaryPath}`)
    }
    if (!existsSync(options.databasePath)) {
      throw new AgentSessionDomainRustUnavailableError(
        `database not found at ${options.databasePath}`
      )
    }
    this.process = new RustNdjsonStdioProcess({
      label: 'tavro-rust agent-session-list',
      args: ['agent-session-list', '--database', options.databasePath],
      executable: binaryPath,
      requestTimeoutMs: options.requestTimeoutMs ?? SESSION_DOMAIN_REQUEST_TIMEOUT_MS,
      closeTimeoutMs: options.closeTimeoutMs ?? SESSION_DOMAIN_CLOSE_TIMEOUT_MS,
      ...(options.spawnProcess ? { spawnProcess: options.spawnProcess } : {})
    })
  }

  async request(request: AgentSessionDomainListRequest): Promise<AgentSessionDomainListSuccess> {
    let raw: Record<string, unknown>
    try {
      raw = await this.process.send({ ...request })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new AgentSessionDomainRustUnavailableError(detail)
    }
    return validateSuccess(raw)
  }

  async listPages(
    options: { limit?: number; maxPages?: number } = {}
  ): Promise<AgentSessionDomainListRow[]> {
    const maxPages = Math.max(1, Math.min(SESSION_DOMAIN_ALL_MAX_PAGES, options.maxPages ?? 20))
    const rows: AgentSessionDomainListRow[] = []
    let cursor: string | undefined
    for (let page = 0; page < maxPages; page += 1) {
      const result = await this.request({
        op: 'list',
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
        ...(cursor !== undefined ? { cursor } : {})
      })
      rows.push(...result.sessions)
      if (!result.hasMore || result.nextCursor === null) {
        return rows
      }
      cursor = result.nextCursor
    }
    throw new AgentSessionDomainRustUnavailableError(
      `session projection exceeded ${maxPages} pages (${rows.length} rows retained)`
    )
  }

  async nextChanges(limit?: number, cursor?: string): Promise<AgentSessionDomainListSuccess> {
    return this.request({
      op: 'changes',
      ...(limit !== undefined ? { limit } : {}),
      ...(cursor !== undefined ? { cursor } : {})
    })
  }

  close(options?: { timeoutMs?: number }): Promise<void> {
    return this.process.close(options)
  }

  dispose(): Promise<void> {
    return this.process.dispose()
  }
}

export class AgentSessionDomainCursorReader {
  private cursor: string | undefined

  constructor(
    private readonly databasePath: string,
    private readonly executable?: string
  ) {}

  nextChanges(limit?: number): AgentSessionDomainListSuccess {
    const result = invokeAgentSessionDomainList(
      this.databasePath,
      {
        id: 1,
        op: 'changes',
        ...(limit !== undefined ? { limit } : {}),
        ...(this.cursor !== undefined ? { cursor: this.cursor } : {})
      },
      this.executable
    )
    if (result.nextCursor !== null) {
      this.cursor = result.nextCursor
    }
    return result
  }

  currentCursor(): string | null {
    return this.cursor ?? null
  }
}

export type { AgentSessionDomainListAggregate, AgentSessionDomainListRequest }
