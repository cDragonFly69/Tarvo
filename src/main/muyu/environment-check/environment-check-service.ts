/**
 * 复刻 Muyu `xhn / Shn / Chn / whn / Ehn / nmn / Qpn / Xpn`：
 * 一次完整检测的编排、并发去重、一键修复、确认门禁、IP 稳定性后台观察与主动测试。
 */
import { BrowserWindow } from 'electron'
import { evaluateMuyuEnvironmentCheck } from '../../../shared/muyu/environment-check/evaluate-environment-check'
import type {
  MuyuAiConnectivity,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentFixResult,
  MuyuIpStability
} from '../../../shared/muyu/environment-check/environment-check-types'
import { probeAiConnectivity, MUYU_AI_ENDPOINTS } from './ai-connectivity'
import { pickDnsCountryCode, resolveDnsLeak } from './dns-leak'
import { listBackupSummaries } from './environment-check-backup'
import { applyEnvironmentFixes } from './environment-check-fix'
import { publicRoute, resolveEnvironmentRoute } from './environment-route'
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

const SAMPLE_BUDGET_MS = 22_000
async function runEnvironmentCheck(
  item?: MuyuEnvironmentCheckItemId
): Promise<MuyuEnvironmentCheckReport> {
  const resolved = await resolveEnvironmentRoute()
  const route = publicRoute(resolved)
  const previous =
    item && latestReport && JSON.stringify(route) === JSON.stringify(latestReport.route)
      ? latestReport
      : null
  const noProxy = route.kind === 'none' && route.takeover
  const refreshIp = !previous || item === 'proxy-ip'
  const refreshDns = refreshIp || item === 'dns-leak'
  const refreshAi = !previous || item === 'ai-connectivity' || item === 'timezone'
  const refreshSamples = !previous || item === 'ip-stability'
  const refreshLocal =
    !previous ||
    item === 'location-services' ||
    item === 'location-match' ||
    item === 'system-language' ||
    refreshAi
  if (!noProxy && (refreshDns || refreshSamples || refreshAi)) {
    if (!(await prepareEnvironmentProbeSession(resolved))) {
      throw new Error('Anonymous probe session unavailable')
    }
  }
  const trace = !noProxy && refreshDns ? readCloudflareTrace(DOH_TRACE_URLS) : Promise.resolve(null)
  const ip = noProxy
    ? null
    : refreshIp
      ? resolveProxyIp({ dohTrace: trace })
      : (previous?.proxyIp ?? null)
  const dns = trace.then((dohTrace) =>
    noProxy ? null : refreshDns ? resolveDnsLeak({ route, dohTrace }) : (previous?.dnsLeak ?? null)
  )
  const [local, rawIp, dnsLeak, aiProbes, samples] = await Promise.all([
    refreshLocal ? collectLocalEnvironment(route) : previous.local,
    ip,
    dns,
    refreshAi ? probeAiConnectivity({ takeoverWithoutProxy: noProxy }) : previous.aiConnectivity,
    !noProxy && refreshSamples
      ? collectExitIpSamples({
          quick: true,
          signal: AbortSignal.timeout(SAMPLE_BUDGET_MS),
          onProgress: broadcastProgress
        })
      : null
  ])
  const aiConnectivity: MuyuAiConnectivity | null = aiProbes ? { ...aiProbes, dnsLeak } : null
  let ipStability = previous?.ipStability ?? null
  if (samples) {
    ipStability = samples.samples.length
      ? await recordIpSamples({ samples: samples.samples, source: 'env-check', scope: 'default' })
      : rawIp?.ip && !previous
        ? await recordIpObservation({
            ip: rawIp.ip,
            countryCode: rawIp.countryCode,
            source: 'env-check',
            scope: 'default'
          })
        : null
  }
  const dnsCountryCode = dnsLeak ? pickDnsCountryCode(rawIp?.countryCode ?? null, dnsLeak) : null
  const proxyIp = rawIp ? { ...rawIp, dnsCountryCode } : null
  if (refreshDns && dnsLeak) {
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

let pendingItem: MuyuEnvironmentCheckItemId | undefined
export function runEnvironmentCheckOnce(
  item?: MuyuEnvironmentCheckItemId
): Promise<MuyuEnvironmentCheckReport> {
  if (pendingRun) {
    if (!pendingItem || pendingItem === item) {
      return pendingRun
    }
    return pendingRun.then(() => runEnvironmentCheckOnce(item))
  }
  pendingItem = item
  pendingRun = runEnvironmentCheck(item).finally(() => {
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
    const report = await runEnvironmentCheckOnce()
    return {
      report,
      fixedItems: unfixed.filter(
        (id) => report.items.find((item) => item.id === id)?.status === 'pass'
      ),
      manualItems: report.items.filter((item) => item.status !== 'pass').map((item) => item.id),
      backups: await listBackupSummaries(),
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
  const route = await resolveEnvironmentRoute()
  if (route.takeover && route.kind === 'none') {
    return
  }
  if (pendingRun || activeTestController || !(await prepareEnvironmentProbeSession(route))) {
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
  monitorTimer = setTimeout(() => {
    monitorTimer = null
    void monitorTick()
  }, MONITOR_DEBOUNCE_MS)
  monitorTimer.unref?.()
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
    const route = await resolveEnvironmentRoute()
    if (route.takeover && route.kind === 'none') {
      return null
    }
    if (!(await prepareEnvironmentProbeSession(route))) {
      throw new Error('Anonymous probe session unavailable')
    }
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
