import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from './rust-runtime-path'

const HANDSHAKE_TIMEOUT_MS = 5_000
const HANDSHAKE_MAX_OUTPUT_BYTES = 2 * 1024 * 1024
export const DESKTOP_STARTUP_HANDSHAKE_MAX_OPS = 16

export type DesktopStartupHandshakeCommand = 'window-bounds' | 'menu-tray' | 'notification-policy'

export type DesktopStartupHandshakeRequest = {
  id: string
  command: DesktopStartupHandshakeCommand
  payload: Record<string, unknown>
}

type DesktopStartupHandshakeResult = {
  id: string
  command: string
  ok: boolean
  response?: Record<string, unknown>
  error?: string
}

type DesktopStartupHandshakeResponse = {
  ok: boolean
  error?: string
  results?: DesktopStartupHandshakeResult[]
}

export class DesktopStartupHandshakeRustUnavailableError extends Error {
  readonly code = 'DESKTOP_STARTUP_HANDSHAKE_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-startup-handshake is unavailable: ${detail}`)
    this.name = 'DesktopStartupHandshakeRustUnavailableError'
  }
}

export function resolveDesktopStartupHandshakeRustExecutable(executable?: string): string {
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

export function stableStartupHandshakeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStartupHandshakeJson(entry)).join(',')}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStartupHandshakeJson(entry)}`)
    .join(',')}}`
}

function handshakeCacheKey(command: string, payload: Record<string, unknown>): string {
  return `${command}:${stableStartupHandshakeJson(payload)}`
}

let generation = 0
const primedResults = new Map<string, Record<string, unknown>>()

export function clearPrimedDesktopStartupHandshakeForTests(): void {
  generation++
  primedResults.clear()
}

export function readPrimedDesktopStartupHandshake(
  command: DesktopStartupHandshakeCommand,
  payload: Record<string, unknown>
): Record<string, unknown> | undefined {
  return primedResults.get(handshakeCacheKey(command, payload))
}

export async function runDesktopStartupHandshake(
  requests: readonly DesktopStartupHandshakeRequest[],
  executable?: string
): Promise<Map<string, Record<string, unknown>>> {
  if (requests.length === 0) {
    throw new DesktopStartupHandshakeRustUnavailableError('requires at least one request')
  }
  if (requests.length > DESKTOP_STARTUP_HANDSHAKE_MAX_OPS) {
    throw new DesktopStartupHandshakeRustUnavailableError(
      `accepts at most ${DESKTOP_STARTUP_HANDSHAKE_MAX_OPS} requests`
    )
  }
  const binaryPath = resolveDesktopStartupHandshakeRustExecutable(executable)
  let result
  try {
    result = await runProcess({
      program: binaryPath,
      args: ['desktop-startup-handshake'],
      input: `${JSON.stringify({ requests })}\n`,
      timeoutMs: HANDSHAKE_TIMEOUT_MS,
      maxOutputBytes: HANDSHAKE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new DesktopStartupHandshakeRustUnavailableError(
      `failed to launch (${binaryPath}): ${detail}`
    )
  }
  if (result.timedOut) {
    throw new DesktopStartupHandshakeRustUnavailableError('process timed out')
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new DesktopStartupHandshakeRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout.split('\n')[0] ?? '')
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new DesktopStartupHandshakeRustUnavailableError(`invalid JSON response: ${detail}`)
  }
  if (!isRecord(parsed) || parsed.ok !== true) {
    const detail =
      isRecord(parsed) && typeof parsed.error === 'string' ? parsed.error : 'malformed response'
    throw new DesktopStartupHandshakeRustUnavailableError(detail)
  }
  const response = parsed as DesktopStartupHandshakeResponse
  if (!Array.isArray(response.results) || response.results.length !== requests.length) {
    throw new DesktopStartupHandshakeRustUnavailableError('results do not match request count')
  }
  const requestIds = new Set(requests.map((request) => request.id))
  const results = new Map<string, Record<string, unknown>>()
  for (const entry of response.results) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      !requestIds.has(entry.id) ||
      typeof entry.command !== 'string' ||
      entry.ok !== true ||
      !isRecord(entry.response)
    ) {
      const detail =
        isRecord(entry) && typeof entry.error === 'string'
          ? entry.error
          : `request ${typeof entry === 'object' && entry !== null && 'id' in entry ? String(entry.id) : 'unknown'} failed`
      throw new DesktopStartupHandshakeRustUnavailableError(detail)
    }
    const nestedOk = entry.response.ok
    if (nestedOk === false) {
      const detail =
        typeof entry.response.error === 'string'
          ? entry.response.error
          : 'command returned ok=false'
      throw new DesktopStartupHandshakeRustUnavailableError(detail)
    }
    results.set(entry.id, entry.response)
  }
  if (results.size !== requests.length) {
    throw new DesktopStartupHandshakeRustUnavailableError('duplicate or missing result ids')
  }
  return results
}

/** Runs one batch and keeps its responses for the matching startup queries only. */
export async function primeDesktopStartupHandshake(
  requests: readonly DesktopStartupHandshakeRequest[],
  executable?: string
): Promise<Map<string, Record<string, unknown>>> {
  primedResults.clear()
  const requestGeneration = ++generation
  const results = await runDesktopStartupHandshake(requests, executable)
  if (requestGeneration !== generation) {
    return results
  }
  for (const request of requests) {
    const response = results.get(request.id)
    if (response) {
      primedResults.set(handshakeCacheKey(request.command, request.payload), response)
    }
  }
  return results
}
