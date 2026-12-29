import { isDeepStrictEqual } from 'node:util'
import {
  managedNetworkStateSchema,
  type ManagedNetworkSettings,
  type ManagedNetworkStatus
} from '../../../shared/network/managed-network'
import { syncLocalProxyFromManagedNetwork } from '../../security/shield/shield-loopback-sync'
import { getShieldSettingsStore } from '../../security/shield/shield-settings-store'
import { invalidateSystemDnsCache } from './claude-leak-health'
import { CLAUDE_TELEMETRY_BLOCKED_HOSTS } from './claude-telemetry-blocklist'
import type { ManagedConnection } from './network-forwarding'
import { ownsManagedEndpoint } from './network-listeners'
import { hostMatches, loopbackHost, validateNetworkSettings } from './network-policy'
import type { NetworkSettingsStore } from './network-settings-store'

export async function saveManagedNetworkSettings(input: {
  raw: unknown
  store: NetworkSettingsStore
  previous: ManagedNetworkSettings
  protectionActive: boolean
  endpoints: Iterable<string>
  start: () => Promise<void>
  activeConnections: () => Iterable<ManagedConnection>
  finish: (connection: ManagedConnection, error?: unknown) => void
  applyActiveSettings: (settings: ManagedNetworkSettings) => void
  snapshot: () => ManagedNetworkStatus
}): Promise<ManagedNetworkStatus> {
  const raw = managedNetworkStateSchema.parse(input.raw)
  const candidate = validateNetworkSettings(raw.settings)
  if (
    candidate.strictProxy ||
    candidate.claudeProxy.mode !== 'inherit' ||
    Object.keys(candidate.claudeAccountProxies).length > 0
  ) {
    await input.start()
  }
  const endpoints = [...input.endpoints]
  if (
    [
      candidate.proxyUrl,
      candidate.claudeProxy.url,
      ...Object.values(candidate.claudeAccountProxies).flatMap((entry) => [
        entry.proxyUrl,
        entry.upstreamProxyUrl
      ])
    ].some((url) => url && ownsManagedEndpoint(endpoints, url))
  ) {
    throw new Error('The upstream proxy cannot be a Tavro monitoring port.')
  }
  const { settings } = await input.store.save({ revision: raw.revision, settings: candidate })
  // Apply runtime routing immediately so fail-closed protection starts without waiting for restart;
  // protectionActive still tracks Chromium's startup-immutable DNS/QUIC switches.
  input.applyActiveSettings(settings)
  invalidateSystemDnsCache()
  const shieldStore = getShieldSettingsStore()
  if (shieldStore) {
    await syncLocalProxyFromManagedNetwork(shieldStore, settings, input.previous)
  }
  const accountRoutesChanged = !isDeepStrictEqual(
    settings.claudeAccountProxies,
    input.previous.claudeAccountProxies
  )
  for (const connection of input.activeConnections()) {
    const { source, host } = connection.entry
    const blocked =
      hostMatches(host, settings.blockedHosts) ||
      (source === 'claude' &&
        settings.claudeTelemetryBlock &&
        hostMatches(host, CLAUDE_TELEMETRY_BLOCKED_HOSTS))
    const strictChanged = input.previous.strictProxy !== settings.strictProxy
    const routeChanged =
      strictChanged ||
      (source === 'claude'
        ? accountRoutesChanged ||
          input.previous.claudeProxy.mode !== settings.claudeProxy.mode ||
          input.previous.claudeProxy.url !== settings.claudeProxy.url
        : input.previous.proxyUrl !== settings.proxyUrl)
    if (!blocked && (!routeChanged || loopbackHost(host))) {
      continue
    }
    if (blocked) {
      connection.entry.route = 'blocked'
    }
    connection.abort.abort()
    input.finish(connection, blocked ? undefined : { code: 'NETWORK_POLICY_CHANGED' })
    connection.client.destroy()
    connection.upstream?.destroy()
  }
  return input.snapshot()
}
