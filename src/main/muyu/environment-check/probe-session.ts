/**
 * 复刻 Muyu 的匿名探测会话（`amn / omn / fL`）：
 * 独立 partition（无缓存、每次清 cookie）+ 按当前路由显式 setProxy，
 * 不经过主窗口会话的代理守卫——环境检测的请求绝不能被主会话的策略取消掉。
 */
import { session, type Session } from 'electron'
import type { MuyuEnvironmentRoute } from '../../../shared/muyu/environment-check/environment-check-types'
import { getMainHttpClient } from '../../network/http-client'

export const ENVIRONMENT_PROBE_PARTITION = 'tavro-muyu-env-probe'
const DEFAULT_TIMEOUT_MS = 8_000

let probeSession: Session | null = null
let appliedProxyKey: string | null = null

function routeProxyKey(route: MuyuEnvironmentRoute | null): string {
  if (!route) {
    return 'system'
  }
  if (route.proxyUrl) {
    return `fixed:${route.proxyUrl}`
  }
  return route.kind === 'none' && route.takeover ? 'direct' : 'system'
}

/** 每次检测开始时调用：清 cookie、必要时重设代理，返回可用的探测会话。 */
export async function prepareEnvironmentProbeSession(
  route: MuyuEnvironmentRoute | null
): Promise<Session | null> {
  try {
    if (!probeSession) {
      probeSession = session.fromPartition(ENVIRONMENT_PROBE_PARTITION, { cache: false })
    }
    const target = probeSession
    await target.clearStorageData({ storages: ['cookies'] }).catch(() => undefined)
    const key = routeProxyKey(route)
    if (key !== appliedProxyKey) {
      if (key.startsWith('fixed:')) {
        await target.setProxy({
          mode: 'fixed_servers',
          proxyRules: route?.proxyUrl ?? '',
          proxyBypassRules: '<local>'
        })
      } else if (key === 'direct') {
        await target.setProxy({ mode: 'direct' })
      } else {
        await target.setProxy({ mode: 'system' })
      }
      appliedProxyKey = key
    }
    return target
  } catch {
    probeSession = null
    appliedProxyKey = null
    return null
  }
}

/** 探测请求：优先走匿名分区会话，取不到会话时退回主进程 HTTP 客户端。 */
export async function probeFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const request: RequestInit = {
    ...init,
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: init.signal ?? AbortSignal.timeout(timeoutMs)
  }
  if (probeSession) {
    try {
      return await probeSession.fetch(url, request)
    } catch (error) {
      // 分区会话不可用（例如策略刚变更）时退回主客户端；两者都失败才抛错。
      if (init.signal?.aborted) {
        throw error
      }
    }
  }
  return getMainHttpClient().fetch(url, request)
}

export function resetEnvironmentProbeSession(): void {
  probeSession = null
  appliedProxyKey = null
}
