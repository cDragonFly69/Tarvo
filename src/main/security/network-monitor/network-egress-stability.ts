import type {
  NetworkEgress,
  NetworkEgressStatus
} from '../../../shared/security/network-monitor-types'

export type EgressObserveOptions = {
  now?: number
  direct?: boolean
  probeLatencyMs?: number
}

/** Remembers the exit IP and the last stable region across refreshes in this process. */
export class EgressStabilityTracker {
  private ip = ''
  private since = 0
  private stableCountry = ''

  observe(profile: NetworkEgress | null, options: EgressObserveOptions = {}): NetworkEgress | null {
    if (!profile?.ip) {
      return null
    }
    const now = options.now ?? Date.now()
    const country = profile.countryCode.trim().toUpperCase()
    const ip = profile.ip.trim()
    if (ip !== this.ip) {
      this.ip = ip
      this.since = now
    } else if (this.since <= 0) {
      this.since = now
    }
    if (!this.stableCountry && country) {
      this.stableCountry = country
    }
    const jumped = Boolean(this.stableCountry && country && this.stableCountry !== country)
    const status: NetworkEgressStatus = jumped
      ? 'region-changed'
      : options.direct
        ? 'direct'
        : 'normal'
    return {
      ...profile,
      countryCode: country,
      status,
      ipStableSince: this.since
    }
  }
}
