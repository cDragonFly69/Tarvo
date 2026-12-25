import { IDLE_ACTIVITY_BUCKETS, NETWORK_ACTIVITY_BUCKET_COUNT } from './network-activity-buckets'
import { isNaturallyDirectHost } from './network-direct-hosts'
import type { NetworkRecentConnection } from './network-monitor-types'

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.cn',
  'net.cn',
  'org.cn',
  'gov.cn',
  'edu.cn',
  'co.jp',
  'ne.jp',
  'or.jp',
  'go.jp',
  'ac.jp',
  'com.hk',
  'org.hk',
  'edu.hk',
  'com.tw',
  'org.tw',
  'edu.tw',
  'com.au',
  'net.au',
  'org.au',
  'co.kr',
  'or.kr',
  'com.sg',
  'com.br',
  'com.mx',
  'co.in',
  'co.nz',
  'co.za'
])

function isIpLiteral(host: string): boolean {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return true
  }
  return host.includes(':')
}

export function normalizeHostForGrouping(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]+:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
}

/** Extracts eTLD+1 root domain so noisy subdomains collapse into one readable row. */
export function extractRootDomain(domain: string): string {
  const host = normalizeHostForGrouping(domain)
  if (!host || isIpLiteral(host)) {
    return host
  }
  const labels = host.split('.').filter(Boolean)
  if (labels.length <= 2) {
    return host
  }
  const lastTwo = `${labels.at(-2)}.${labels.at(-1)}`
  if (MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return `${labels.at(-3)}.${lastTwo}`
  }
  return lastTwo
}

function mergeActivityBuckets(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined
): readonly number[] {
  const hasA = Array.isArray(a) && a.length === NETWORK_ACTIVITY_BUCKET_COUNT
  const hasB = Array.isArray(b) && b.length === NETWORK_ACTIVITY_BUCKET_COUNT
  if (!hasA && !hasB) {
    return IDLE_ACTIVITY_BUCKETS
  }
  if (!hasA) {
    return b!
  }
  if (!hasB) {
    return a!
  }
  return Array.from({ length: NETWORK_ACTIVITY_BUCKET_COUNT }, (_, index) =>
    Math.min(1, Math.max(0, (a![index] ?? 0) + (b![index] ?? 0)))
  )
}

function pickLatestLatency(
  current: { lastSeenAt: number; latencyMs?: number | null },
  incoming: { lastSeenAt: number; latencyMs?: number | null }
): number | null {
  const currentValid = typeof current.latencyMs === 'number' && Number.isFinite(current.latencyMs)
  const incomingValid =
    typeof incoming.latencyMs === 'number' && Number.isFinite(incoming.latencyMs)
  if (currentValid && incomingValid) {
    return incoming.lastSeenAt >= current.lastSeenAt ? incoming.latencyMs! : current.latencyMs!
  }
  if (incomingValid) {
    return incoming.latencyMs!
  }
  if (currentValid) {
    return current.latencyMs!
  }
  return null
}

/** Merges connections that belong to the same eTLD+1 root domain and route type. */
export function groupConnectionsByRootDomain(
  connections: readonly NetworkRecentConnection[]
): NetworkRecentConnection[] {
  const groups = new Map<
    string,
    {
      row: NetworkRecentConnection
      subdomains: Set<string>
    }
  >()

  for (const item of connections) {
    const rawHost = normalizeHostForGrouping(item.domain)
    const rootDomain = extractRootDomain(rawHost) || item.domain
    const key = `${rootDomain}|${item.routeType}`
    const existing = groups.get(key)
    const incomingSubdomains =
      item.subdomains && item.subdomains.length > 0 ? item.subdomains : [rawHost || item.domain]

    if (!existing) {
      const subdomains = new Set(incomingSubdomains.filter(Boolean))
      groups.set(key, {
        row: {
          ...item,
          domain: rootDomain,
          isNaturallyDirect:
            item.isNaturallyDirect === true ||
            isNaturallyDirectHost(rootDomain) ||
            isNaturallyDirectHost(rawHost)
        },
        subdomains
      })
      continue
    }

    for (const sub of incomingSubdomains) {
      if (sub) {
        existing.subdomains.add(sub)
      }
    }
    const prev = existing.row
    const incomingNewer = item.lastSeenAt >= prev.lastSeenAt
    const preferredAgent =
      prev.agent !== 'other'
        ? incomingNewer && item.agent !== 'other'
          ? item.agent
          : prev.agent
        : item.agent
    const preferredSource =
      incomingNewer && item.sourceLabel?.trim()
        ? item.sourceLabel
        : prev.sourceLabel?.trim() || item.sourceLabel

    existing.row = {
      ...prev,
      agent: preferredAgent,
      countryCode:
        (incomingNewer ? item.countryCode : prev.countryCode) ||
        prev.countryCode ||
        item.countryCode,
      count: prev.count + item.count,
      lastSeenAt: Math.max(prev.lastSeenAt, item.lastSeenAt),
      bytesTotal: (prev.bytesTotal ?? 0) + (item.bytesTotal ?? 0),
      ...(preferredSource ? { sourceLabel: preferredSource } : {}),
      latencyMs: pickLatestLatency(prev, item),
      activityBuckets: mergeActivityBuckets(prev.activityBuckets, item.activityBuckets),
      isNaturallyDirect:
        prev.isNaturallyDirect === true ||
        item.isNaturallyDirect === true ||
        isNaturallyDirectHost(rootDomain) ||
        isNaturallyDirectHost(rawHost)
    }
  }

  return Array.from(groups.values())
    .map(({ row, subdomains }) => {
      const list = Array.from(subdomains).sort()
      return list.length > 1 || (list.length === 1 && list[0] !== row.domain)
        ? { ...row, subdomains: list }
        : row
    })
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
}
