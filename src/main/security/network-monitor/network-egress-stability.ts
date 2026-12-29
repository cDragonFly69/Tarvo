import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  NetworkEgress,
  NetworkEgressStatus
} from '../../../shared/security/network-monitor-types'

export type EgressObserveOptions = {
  now?: number
  direct?: boolean
  probeLatencyMs?: number
}

type PersistedEgressStability = {
  ip: string
  countryCode: string
  stableSince: number
}

function loadPersistedStability(storagePath: string): PersistedEgressStability | null {
  try {
    const raw = readFileSync(storagePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<PersistedEgressStability>
    if (
      typeof parsed.ip === 'string' &&
      parsed.ip.trim() &&
      typeof parsed.stableSince === 'number' &&
      Number.isFinite(parsed.stableSince) &&
      parsed.stableSince > 0
    ) {
      return {
        ip: parsed.ip.trim(),
        countryCode:
          typeof parsed.countryCode === 'string' ? parsed.countryCode.trim().toUpperCase() : '',
        stableSince: Math.floor(parsed.stableSince)
      }
    }
  } catch {
    // Missing or unreadable file starts fresh without throwing.
  }
  return null
}

function savePersistedStability(storagePath: string, data: PersistedEgressStability): void {
  try {
    mkdirSync(dirname(storagePath), { recursive: true })
    writeFileSync(storagePath, JSON.stringify(data), 'utf8')
  } catch {
    // Best-effort persistence; never break live telemetry on FS errors.
  }
}

/** Remembers the exit IP and the last stable region across refreshes and app restarts. */
export class EgressStabilityTracker {
  private ip = ''
  private since = 0
  private stableCountry = ''
  private regionChanged = false
  private storagePath?: string

  constructor(storagePath?: string) {
    if (storagePath) {
      this.attachStoragePath(storagePath)
    }
  }

  attachStoragePath(
    storagePath: string,
    currentEgress: NetworkEgress | null = null
  ): NetworkEgress | null {
    if (!storagePath || this.storagePath === storagePath) {
      return currentEgress
    }
    this.storagePath = storagePath
    const saved = loadPersistedStability(storagePath)
    if (!this.ip) {
      if (saved) {
        this.ip = saved.ip
        this.since = saved.stableSince
        this.stableCountry = saved.countryCode
      }
      return currentEgress
    }
    if (saved && saved.ip === this.ip) {
      this.since = this.since > 0 ? Math.min(this.since, saved.stableSince) : saved.stableSince
      if (!this.stableCountry && saved.countryCode) {
        this.stableCountry = saved.countryCode
      }
      return currentEgress
        ? this.observe(currentEgress, {
            direct: currentEgress.status === 'direct',
            probeLatencyMs: currentEgress.probeLatencyMs
          })
        : null
    }
    if (saved?.countryCode && !this.stableCountry) {
      this.stableCountry = saved.countryCode
    }
    if (this.since > 0) {
      savePersistedStability(storagePath, {
        ip: this.ip,
        countryCode: this.stableCountry,
        stableSince: this.since
      })
    }
    return currentEgress
  }

  observe(profile: NetworkEgress | null, options: EgressObserveOptions = {}): NetworkEgress | null {
    if (!profile?.ip) {
      return null
    }
    const now = options.now ?? Date.now()
    const country = profile.countryCode.trim().toUpperCase()
    const ip = profile.ip.trim()
    let changed = false
    const ipChanged = ip !== this.ip
    if (ipChanged) {
      this.ip = ip
      this.since = now
      changed = true
    } else if (this.since <= 0) {
      this.since = now
      changed = true
    }
    if (!this.stableCountry && country) {
      this.stableCountry = country
      changed = true
    }
    if (changed && this.storagePath) {
      savePersistedStability(this.storagePath, {
        ip: this.ip,
        countryCode: this.stableCountry || country,
        stableSince: this.since
      })
    }
    if (ipChanged) {
      this.regionChanged =
        profile.status === 'region-changed' ||
        Boolean(this.stableCountry && country && this.stableCountry !== country)
    }
    const status: NetworkEgressStatus = this.regionChanged
      ? 'region-changed'
      : options.direct
        ? 'direct'
        : 'normal'
    const probeLatencyMs =
      typeof options.probeLatencyMs === 'number' && Number.isFinite(options.probeLatencyMs)
        ? Math.max(0, Math.round(options.probeLatencyMs))
        : profile.probeLatencyMs
    return {
      ...profile,
      countryCode: country,
      status,
      ipStableSince: this.since,
      ...(typeof probeLatencyMs === 'number' ? { probeLatencyMs } : {})
    }
  }
}
