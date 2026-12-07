/**
 * 复刻 Muyu `xhn / Shn / Chn / whn / Ehn / nmn / Qpn / Xpn`：
 * 一次完整检测的编排、并发去重、一键修复、确认门禁、IP 稳定性后台观察与主动测试。
 */
import { BrowserWindow } from 'electron'
import { evaluateMuyuEnvironmentCheck } from '../../../shared/muyu/environment-check/evaluate-environment-check'
import type {
  MuyuAiConnectivity,
  MuyuDnsLeak,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentFixResult,
  MuyuIpStability
} from '../../../shared/muyu/environment-check/environment-check-types'
import { probeAiConnectivity, MUYU_AI_ENDPOINTS } from './ai-connectivity'
import { resolveDnsLeak } from './dns-leak'
import { applyEnvironmentFixes } from './environment-check-fix'
import { resolveEnvironmentRoute } from './environment-route'
import { resolveProxyIp, readCloudflareTrace } from './ip-geo'
import {
  readIpStability,
  readLastObservedAt,
  recordDnsLeak,
  recordIpObservation,
  recordIpSamples
} from './ip-stability'
import { collectLocalEnvironment } from './local-environment'
import { prepareEnvironmentProbeSession } from './probe-session'
import {
  collectExitIpSamples,
  MONITOR_MIN_INTERVAL_MS,
  sampleOnceForMonitor,
  type IpStabilityProgress
} from './sampling'

export const ENVIRONMENT_CHECK_CHANGED_CHANNEL = 'muyu:environmentCheckChanged'
export const ENVIRONMENT_IP_STABILITY_CHANNEL = 'muyu:environmentIpStabilityChanged'

const DOH_TRACE_URLS = ['https://cloudflare-dns.com/cdn-cgi/trace']
const MONITOR_BASE_INTERVAL_MS = 5 * 60_000
const MONITOR_MAX_INTERVAL_MS = 20 * 60_000
const MONITOR_DEBOUNCE_MS = 2_500
let latestReport: MuyuEnvironmentCheckReport | null = null
let pendingRun: Promise<MuyuEnvironmentCheckReport> | null = null
let pendingFix: Promise<MuyuEnvironmentFixResult> | null = null
let monitorTimer: ReturnType<typeof setTimeout> | null = null
let monitorFailureCount = 0
let monitorRunning = false
let activeTestController: AbortController | null = null
const progressListeners = new Set<(progress: IpStabilityProgress) => void>()

export function broadcastReport(report: MuyuEnvironmentCheckReport | null): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(ENVIRONMENT_CHECK_CHANGED_CHANNEL, report)
    }
  }
}

function broadcastProgress(progress: IpStabilityProgress): void {
  for (const listener of progressListeners) {
    listener(progress)
  }
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(ENVIRONMENT_IP_STABILITY_CHANNEL, progress)
    }
  }
}

export function onIpStabilityProgress(
  listener: (progress: IpStabilityProgress) => void
): () => void {
  progressListeners.add(listener)
  return () => progressListeners.delete(listener)
}

async function runEnvironmentCheck(): Promise<MuyuEnvironmentCheckReport> {
  const route = await resolveEnvironmentRoute()
  // 探测请求走独立匿名会话：清 cookie、按本次路由显式设代理（Muyu 的 omn）。
  await prepareEnvironmentProbeSession(route)
  const [local, dohTrace] = await Promise.all([
    collectLocalEnvironment(),
    readCloudflareTrace(DOH_TRACE_URLS)
  ])
  const noProxy = route.kind === 'none' && route.takeover
  const [proxyIp, aiProbes, samples] = await Promise.all([
    noProxy ? Promise.resolve(null) : resolveProxyIp({ dohTrace }),
    probeAiConnectivity({ takeoverWithoutProxy: noProxy }),
    noProxy
      ? Promise.resolve({ samples: [], cancelled: false })
      : collectExitIpSamples({ onProgress: broadcastProgress })
  ])
  const primaryExitIp = proxyIp?.ip ?? samples.samples[0]?.ip ?? null
  const dnsLeak: MuyuDnsLeak | null = noProxy
    ? null
    : await resolveDnsLeak({ route, primaryExitIp, dohTrace })
  const aiConnectivity: MuyuAiConnectivity = dnsLeak ? { ...aiProbes, dnsLeak } : aiProbes
  let ipStability: MuyuIpStability | null = null
  if (!noProxy) {
    if (samples.samples.length > 0 && !samples.cancelled) {
      ipStability = await recordIpSamples({
        samples: samples.samples,
        source: 'env-check',
        scope: 'default'
      })
    } else if (proxyIp?.ip) {
      ipStability = await recordIpObservation({
        ip: proxyIp.ip,
        countryCode: proxyIp.countryCode,
        source: 'env-check',
        scope: 'default'
      })
    } else {
      ipStability = await readIpStability('default')
    }
  }
  const dnsCountryCode = dnsLeak ? pickDnsCountryCode(proxyIp?.countryCode ?? null, dnsLeak) : null
  if (proxyIp && dnsCountryCode) {
    proxyIp.dnsCountryCode = dnsCountryCode
  }
  if (dnsLeak) {
    await recordDnsLeak(dnsLeak, dnsCountryCode)
  }
  const report = evaluateMuyuEnvironmentCheck({
    checkedAt: Date.now(),
    route,
    proxyIp,
    ipStability,
    dnsLeak,
    local,
    aiConnectivity
  })
  latestReport = report
  broadcastReport(report)
  return report
}

/** Muyu bhn()：DNS 出口国家与连接出口国家不一致时，挑一个最可信的地区码。 */
function pickDnsCountryCode(proxyCountry: string | null, dnsLeak: MuyuDnsLeak): string | null {
  const signals = [
    ...(dnsLeak.resolvers ?? []).map((resolver) => ({
      code: resolver.countryCode,
      name: resolver.countryName
    })),
    ...(dnsLeak.dohCountryCode ? [{ code: dnsLeak.dohCountryCode, name: null }] : [])
  ]
  for (const signal of signals) {
    if (signal.code === 'CN') {
      return 'CN'
    }
  }
  for (const signal of signals) {
    if (signal.code && signal.code !== proxyCountry) {
      return signal.code
    }
  }
  return dnsLeak.dohCountryCode ?? null
}

export function runEnvironmentCheckOnce(): Promise<MuyuEnvironmentCheckReport> {
  pendingRun ??= runEnvironmentCheck().finally(() => {
    pendingRun = null
  })
  return pendingRun
}

export function latestEnvironmentCheck(): MuyuEnvironmentCheckReport | null {
  return latestReport
}

export async function fixEnvironmentOnce(): Promise<MuyuEnvironmentFixResult> {
  pendingFix ??= (async () => {
    const before = await runEnvironmentCheckOnce()
    const unfixed: MuyuEnvironmentCheckItemId[] = before.items
      .filter((item) => item.status !== 'pass')
      .map((item) => item.id)
    const outcome = await applyEnvironmentFixes(before)
    const report = await runEnvironmentCheck()
    return {
      report,
      fixedItems: unfixed.filter(
        (id) => report.items.find((item) => item.id === id)?.status === 'pass'
      ),
      manualItems: report.items.filter((item) => item.status !== 'pass').map((item) => item.id),
      cancelledByUser: outcome.cancelledByUser,
      requiresLogoutOrRestart: outcome.requiresLogoutOrRestart
    }
  })().finally(() => {
    pendingFix = null
  })
  return pendingFix
}

/** 后台单点观察：5 分钟起，失败退避到 20 分钟；离上次观察不足 3 分钟则跳过。 */
async function observeForMonitor(scope: 'default' | 'claude-dedicated'): Promise<void> {
  const lastObservedAt = await readLastObservedAt(scope)
  if (lastObservedAt !== null && Date.now() - lastObservedAt < MONITOR_MIN_INTERVAL_MS) {
    return
  }
  const host = scope === 'claude-dedicated' ? 'claude.ai' : 'cloudflare.com'
  const sample = await sampleOnceForMonitor(host)
  if (!sample) {
    return
  }
  const stability = await recordIpObservation({
    ip: sample.ip,
    countryCode: sample.countryCode,
    source: 'monitor',
    scope
  })
  if (stability.verdict !== 'stable' && stability.verdict !== 'monitoring') {
    broadcastReport(latestReport)
  }
}

async function monitorTick(): Promise<void> {
  if (monitorRunning) {
    return
  }
  monitorRunning = true
  try {
    await observeForMonitor('default')
    monitorFailureCount = 0
  } catch {
    monitorFailureCount = Math.min(monitorFailureCount + 1, 2)
  } finally {
    monitorRunning = false
    scheduleMonitor()
  }
}

function scheduleMonitor(): void {
  if (monitorTimer) {
    clearTimeout(monitorTimer)
  }
  const delay = Math.min(
    MONITOR_BASE_INTERVAL_MS * 2 ** monitorFailureCount,
    MONITOR_MAX_INTERVAL_MS
  )
  monitorTimer = setTimeout(() => {
    monitorTimer = null
    void monitorTick()
  }, delay)
  monitorTimer.unref?.()
}

export function startIpStabilityMonitor(): void {
  if (monitorTimer) {
    return
  }
  const debounce = setTimeout(() => {
    void monitorTick()
  }, MONITOR_DEBOUNCE_MS)
  debounce.unref?.()
}

export function stopIpStabilityMonitor(): void {
  if (monitorTimer) {
    clearTimeout(monitorTimer)
    monitorTimer = null
  }
}

/** 主动测试（Muyu nmn）：连续采样 6 次并把结果落成 IP 稳定性记录。 */
export async function runActiveIpStabilityTest(
  scope: string = 'default'
): Promise<MuyuIpStability | null> {
  activeTestController?.abort()
  const controller = new AbortController()
  activeTestController = controller
  try {
    const { samples, cancelled } = await collectExitIpSamples({
      signal: controller.signal,
      onProgress: broadcastProgress
    })
    if (samples.length === 0 || cancelled) {
      return await readIpStability(scope)
    }
    return await recordIpSamples({ samples, source: 'active-test', scope })
  } finally {
    if (activeTestController === controller) {
      activeTestController = null
    }
  }
}

export function cancelActiveIpStabilityTest(): void {
  activeTestController?.abort()
  activeTestController = null
}

export function aiEndpointCatalog(): typeof MUYU_AI_ENDPOINTS {
  return MUYU_AI_ENDPOINTS
}
