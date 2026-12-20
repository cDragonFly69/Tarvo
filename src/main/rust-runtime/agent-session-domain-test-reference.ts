import { existsSync } from 'node:fs'
import { runProcessSync } from '@tavro/process-host'
import {
  validateDomainListSuccess,
  AgentSessionDomainRustUnavailableError,
  resolveAgentSessionDomainRustExecutable,
  SESSION_DOMAIN_ALL_MAX_PAGES
} from './rust-agent-session-domain-client'
import type {
  AgentSessionDomainListRequest,
  AgentSessionDomainListSuccess,
  AgentSessionDomainListRow
} from '../runtime/agent-session/records/agent-session-domain-list-types'
const SESSION_DOMAIN_CLIENT_TIMEOUT_MS = 5_000
const SESSION_DOMAIN_CLIENT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024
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
  return validateDomainListSuccess(parsed)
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
