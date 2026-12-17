/**
 * 复刻 Muyu `Lpn / rL / Ipn`：对同一批 AI 边缘主机连续采样出口 IP，
 * 用于识别轮换 IP、IPv4/IPv6 抖动与跨地区跳变。
 */
import type { MuyuIpSample } from '../../../shared/muyu/environment-check/environment-check-types'
import {
  classifyIpStabilityVerdict,
  ipFamilyOf,
  summarizeBurstSamples
} from '../../../shared/muyu/environment-check/evaluate-ip-stability-item'
import { readCloudflareTrace } from './ip-geo'

const CHECK_HOSTS = ['cloudflare.com', 'api.anthropic.com', 'cloudflare.com']
const STABILITY_HOSTS = [...CHECK_HOSTS, 'claude.ai', 'cloudflare.com', 'cloudflare.com']
const SAMPLE_GAP_MS = 2_500
const BLOCKED_GAP_MS = 450

export type IpStabilityProgress = {
  running: boolean
  completed: number
  total: number
  samples: MuyuIpSample[]
  cancelled: boolean
  verdict: ReturnType<typeof classifyIpStabilityVerdict> | null
}

export function buildProgress(
  samples: MuyuIpSample[],
  running: boolean,
  completed: number,
  cancelled: boolean,
  total = STABILITY_HOSTS.length
): IpStabilityProgress {
  const summary = summarizeBurstSamples(samples)
  const latest = samples.at(-1) ?? null
  const verdict = cancelled
    ? null
    : classifyIpStabilityVerdict({
        currentIp: latest?.ip ?? null,
        currentIpSince: samples[0]?.at ?? null,
        updatedAt: Date.now(),
        burstSampleCount: samples.length,
        burstDistinctIps: summary.distinctIps,
        burstDistinctCountries: summary.distinctCountries,
        transitions24h: 0,
        distinctIps30d: summary.distinctIps,
        countryJumps24h: summary.distinctCountries >= 2 ? 1 : 0,
        countryJumps7d: summary.distinctCountries >= 2 ? 1 : 0,
        dualStackFlap: summary.dualStackFlap
      })
  return {
    running,
    completed,
    total,
    samples: [...samples],
    cancelled,
    verdict
  }
}

function waitUnlessAborted(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false)
  }
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    timer.unref?.()
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve(false)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function sampleHost(host: string, signal?: AbortSignal): Promise<MuyuIpSample | null> {
  const startedAt = Date.now()
  const trace = await readCloudflareTrace([`https://${host}/cdn-cgi/trace`], 8_000, 450, signal)
  if (!trace) {
    return null
  }
  return {
    ip: trace.ip,
    countryCode: trace.countryCode,
    family: ipFamilyOf(trace.ip),
    host,
    latencyMs: Math.max(0, Date.now() - startedAt),
    at: Date.now()
  }
}

export async function collectExitIpSamples(input: {
  signal?: AbortSignal
  quick?: boolean
  onProgress?: (progress: IpStabilityProgress) => void
}): Promise<{ samples: MuyuIpSample[]; cancelled: boolean }> {
  const hosts = input.quick ? [...CHECK_HOSTS] : [...STABILITY_HOSTS]
  const samples: MuyuIpSample[] = []
  const report = (running: boolean, completed: number, cancelled: boolean): void => {
    input.onProgress?.(buildProgress(samples, running, completed, cancelled, hosts.length))
  }
  report(true, 0, false)
  for (let index = 0; index < hosts.length; index += 1) {
    if (
      index > 0 &&
      !(await waitUnlessAborted(input.quick ? BLOCKED_GAP_MS : SAMPLE_GAP_MS, input.signal))
    ) {
      report(false, index, true)
      return { samples, cancelled: true }
    }
    const sample = await sampleHost(hosts[index]!, input.signal)
    if (input.signal?.aborted) {
      report(false, index, true)
      return { samples, cancelled: true }
    }
    if (sample) {
      samples.push(sample)
    }
    if (input.quick && index + 1 === CHECK_HOSTS.length && !samples.length) {
      hosts.push(...CHECK_HOSTS.map(() => 'cloudflare.com'))
    }
    report(index + 1 < hosts.length, index + 1, false)
  }
  return { samples, cancelled: false }
}

/** 单点采样的冷却判定：离上次观察不到 3 分钟就跳过（Muyu 的 Bpn）。 */
export const MONITOR_MIN_INTERVAL_MS = 3 * 60_000

export async function sampleOnceForMonitor(host: string): Promise<MuyuIpSample | null> {
  await waitUnlessAborted(BLOCKED_GAP_MS)
  return sampleHost(host)
}
