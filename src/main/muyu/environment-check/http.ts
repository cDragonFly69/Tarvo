/** 环境检测的匿名 HTTP 层：所有请求都走匿名探测会话（见 probe-session.ts）。 */
import type { MainHttpRoute } from '../../network/http-client'
import { getMainHttpClient } from '../../network/http-client'
import { probeFetch } from './probe-session'

const DEFAULT_TIMEOUT_MS = 8_000

export async function resolveRouteForEnvironmentCheck(url: string): Promise<MainHttpRoute> {
  const client = getMainHttpClient()
  if (!client.resolveRoute) {
    return { kind: 'unresolved' }
  }
  return client.resolveRoute(url, 'app')
}

export function anonymousFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  return probeFetch(url, init, timeoutMs)
}

export async function fetchText(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const response = await anonymousFetch(
      url,
      { signal, headers: { accept: 'text/plain' } },
      timeoutMs
    )
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return null
    }
    return await response.text()
  } catch {
    return null
  }
}

export async function fetchJson(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  const parsed = await fetchJsonPayload(url, timeoutMs, signal)
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null
}
export async function fetchJsonPayload(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<unknown> {
  try {
    const response = await anonymousFetch(
      url,
      { signal, headers: { accept: 'application/json' } },
      timeoutMs
    )
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return null
    }
    return await response.json()
  } catch {
    return null
  }
}

/** Muyu 的 ehn()：并发竞速，优先等"更可信"的结果，超时退回已有结果。 */
export async function preferFirstResult<T>(
  tasks: ((signal: AbortSignal) => Promise<T | null>)[],
  options: { timeoutMs: number; preferWaitMs: number; isPreferred?: (value: T) => boolean }
): Promise<T | null> {
  if (tasks.length === 0) {
    return null
  }
  const controller = new AbortController()
  const timeout = AbortSignal.timeout(options.timeoutMs)
  const signal = AbortSignal.any([controller.signal, timeout])
  const results: (T | null | undefined)[] = Array.from({ length: tasks.length })
  let remaining = tasks.length
  let settled = false
  let preferTimer: ReturnType<typeof setTimeout> | null = null
  const accepts = (value: T): boolean => !options.isPreferred || options.isPreferred(value)
  const pick = (): T | null => {
    if (options.isPreferred) {
      for (const result of results) {
        if (result != null && options.isPreferred(result)) {
          return result
        }
      }
    }
    for (const result of results) {
      if (result != null) {
        return result
      }
    }
    return null
  }
  const decisive = (): boolean => {
    for (const result of results) {
      if (result === undefined) {
        return false
      }
      if (result !== null && accepts(result)) {
        return true
      }
    }
    return true
  }
  return new Promise<T | null>((resolve) => {
    const finish = (value: T | null): void => {
      if (settled) {
        return
      }
      settled = true
      if (preferTimer) {
        clearTimeout(preferTimer)
        preferTimer = null
      }
      signal.removeEventListener('abort', onAbort)
      controller.abort()
      resolve(value)
    }
    const onAbort = (): void => finish(pick())
    signal.addEventListener('abort', onAbort, { once: true })
    tasks.forEach((task, index) => {
      task(signal)
        .catch(() => null)
        .then((value) => {
          if (settled) {
            return
          }
          results[index] = value
          remaining -= 1
          if (remaining === 0 || decisive()) {
            finish(pick())
          } else if (value !== null && preferTimer === null) {
            preferTimer = setTimeout(() => finish(pick()), options.preferWaitMs)
            preferTimer.unref?.()
          }
        })
    })
  })
}
