import { stat } from 'node:fs/promises'
import { app } from 'electron'
import { runProcess } from '@tavro/process-host'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import {
  EMPTY_SESSION_INSPECTOR,
  isSessionInspectorReport,
  type SessionInspectorQuery,
  type SessionInspectorReport
} from '../../shared/session-inspector/session-inspector-types'

const CACHE_TTL_MS = 2_000
const CACHE_LIMIT = 8

type CacheEntry = { at: number; report: SessionInspectorReport }
const cache = new Map<string, CacheEntry>()

export async function readSessionInspector(
  query: SessionInspectorQuery,
  executable = resolveRustRuntimePath()
): Promise<SessionInspectorReport> {
  const key = await cacheKey(query)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.report
  }
  try {
    const result = await runProcess({
      program: executable,
      args: ['usage-session-inspector'],
      input: JSON.stringify(query),
      env: inspectorEnv(),
      timeoutMs: 8_000,
      maxOutputBytes: 4 * 1024 * 1024
    })
    if (result.code !== 0) {
      return { ...EMPTY_SESSION_INSPECTOR, notice: 'unavailable' }
    }
    const parsed: unknown = JSON.parse(result.stdout)
    const report = isSessionInspectorReport(parsed)
      ? parsed
      : { ...EMPTY_SESSION_INSPECTOR, notice: 'unavailable' }
    remember(key, report)
    return report
  } catch {
    return { ...EMPTY_SESSION_INSPECTOR, notice: 'unavailable' }
  }
}

function remember(key: string, report: SessionInspectorReport): void {
  cache.set(key, { at: Date.now(), report })
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (!oldest) {
      break
    }
    cache.delete(oldest)
  }
}

async function cacheKey(query: SessionInspectorQuery): Promise<string> {
  const path = query.transcriptPath?.trim()
  const liveKey = [
    query.modelLabel,
    query.contextWindowTokens,
    query.liveUsedTokens,
    query.liveCacheReadTokens,
    query.liveCacheHitPercent,
    query.liveOutputTokens
  ]
  if (!path) {
    return JSON.stringify([query.provider, query.sessionId, query.workspacePath, ...liveKey])
  }
  try {
    const file = await stat(path)
    return JSON.stringify([path, file.mtimeMs, file.size, ...liveKey])
  } catch {
    return JSON.stringify([path, 'missing', ...liveKey])
  }
}

function inspectorEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  try {
    const userData = app?.getPath?.('userData')
    if (userData) {
      env.TAVRO_USER_DATA_DIR = userData
    }
    const logs = app?.getPath?.('logs')
    if (logs) {
      env.TAVRO_LOGS_DIR = logs
    }
  } catch {
    // Non-Electron test runtimes do not expose app.getPath.
  }
  return env
}
