import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  ShieldApi as SharedShieldApi,
  ShieldHealthSnapshot as SharedShieldHealthSnapshot,
  ShieldIsolationTier,
  ShieldNodeTestResult as SharedShieldNodeTestResult,
  ShieldProxyNode as SharedShieldProxyNode,
  ShieldSettings as SharedShieldSettings,
  ShieldSnapshot as SharedShieldSnapshot
} from '../../../../../../shared/security/shield-types'
import type {
  ShieldCheckItem,
  ShieldEngineId,
  ShieldExitDetails,
  ShieldNode,
  ShieldNodeInput,
  ShieldNodeTestResult,
  ShieldSettings,
  ShieldSnapshot,
  ShieldTier,
  TavroShieldApi
} from './shield-panel-types'

export type AnyWindowShieldApi = TavroShieldApi | SharedShieldApi

export function isSharedShieldApi(api: AnyWindowShieldApi): api is SharedShieldApi {
  return 'probeShieldVmRuntime' in api
}

function isPanelSnapshot(raw: ShieldSnapshot | SharedShieldSnapshot): raw is ShieldSnapshot {
  return 'account' in raw && 'checks' in raw
}

function mapIsolationTierToPanelTier(
  enabled: boolean,
  isolationTier: ShieldIsolationTier
): ShieldTier {
  if (!enabled || isolationTier === 'off') {
    return 'off'
  }
  return isolationTier === 'vm-isolation' ? 'container' : 'standard'
}

function mapPanelTierToIsolationTier(tier: ShieldTier): {
  enabled: boolean
  isolationTier: ShieldIsolationTier
} {
  if (tier === 'off') {
    return { enabled: false, isolationTier: 'off' }
  }
  if (tier === 'container') {
    return { enabled: true, isolationTier: 'vm-isolation' }
  }
  return { enabled: true, isolationTier: 'seatbelt-standard' }
}

function buildExitFromHealth(health: SharedShieldHealthSnapshot | null): ShieldExitDetails | null {
  if (!health?.exitIp) {
    return null
  }
  return {
    ip: health.exitIp,
    country: health.country ?? 'Unknown',
    region: health.city,
    asn: 'AS0',
    org: health.isp ?? 'Unknown',
    ispKind: health.hosting ? 'datacenter' : health.proxy ? 'unknown' : 'residential'
  }
}

function buildChecksFromShared(
  tier: ShieldTier,
  settings: SharedShieldSettings,
  health: SharedShieldHealthSnapshot | null
): ShieldCheckItem[] {
  if (tier === 'off' || !health?.probedAt) {
    return [
      { id: 'seatbelt', status: 'off' },
      { id: 'killSwitch', status: 'off' },
      { id: 'dns', status: 'off' },
      { id: 'ipv6', status: 'off' }
    ]
  }
  const seatbeltOk =
    tier === 'container'
      ? Boolean(health?.vmRuntime?.available)
      : (health?.seatbeltAvailable ?? true)
  const killSwitchStatus = !settings.killSwitchEnabled
    ? 'warn'
    : (health?.killSwitchReady ?? true)
      ? 'ok'
      : 'error'
  return [
    { id: 'seatbelt', status: seatbeltOk ? 'ok' : 'error' },
    { id: 'killSwitch', status: killSwitchStatus },
    { id: 'dns', status: health?.dnsLeak ? 'error' : 'ok' },
    { id: 'ipv6', status: health?.ipv6Leak ? 'error' : 'ok' }
  ]
}

function mapSharedNodeToPanel(node: SharedShieldProxyNode): ShieldNode {
  return {
    id: node.id,
    label: node.name,
    protocol: node.protocol,
    host: node.host,
    port: node.port,
    username: node.username,
    password: node.password,
    regionNote: node.regionLabel,
    timezone: node.timezone
  }
}

export function adaptShieldSnapshot(
  engine: ShieldEngineId,
  raw: ShieldSnapshot | SharedShieldSnapshot
): ShieldSnapshot {
  if (isPanelSnapshot(raw)) {
    return raw
  }
  const { settings, health } = raw
  const tier = mapIsolationTierToPanelTier(settings.enabled, settings.isolationTier)
  const binding = settings.bindings.find((item) => item.agent === engine)
  const trustedExit: ShieldExitDetails | null = binding?.trustedExitIp
    ? {
        ip: binding.trustedExitIp,
        country: binding.trustedCountry ?? 'Unknown',
        asn: 'AS0',
        org: 'Trusted exit',
        ispKind: 'unknown'
      }
    : null

  return {
    engine,
    account: {
      id: binding?.accountKey ?? 'default',
      label: binding?.accountKey ?? 'Default',
      boundNodeId: binding?.nodeId ?? null,
      trustedExit
    },
    settings: {
      tier,
      killSwitchEnabled: settings.killSwitchEnabled,
      driftGuardEnabled: settings.blockOnExitDrift,
      privacySanitizeEnabled: settings.scrubEnvironment || settings.blockPersonalPrivacyPaths
    },
    exit: buildExitFromHealth(health),
    trustedExit,
    driftDetected: health?.driftDetected ?? false,
    proxyConnected:
      tier === 'container' && health?.vmRuntime?.available
        ? true
        : tier === 'off'
          ? false
          : (health?.killSwitchReady ?? settings.nodes.length > 0),
    lastProbedAt: health?.probedAt ?? null,
    checks: buildChecksFromShared(tier, settings, health),
    nodes: settings.nodes.map(mapSharedNodeToPanel),
    vmRuntime: health?.vmRuntime ?? null,
    vmIsolationNotice: raw.vmIsolationNotice
  }
}

export function toSharedSettingsPatch(
  patch: Partial<ShieldSettings>
): Partial<SharedShieldSettings> {
  const next: Partial<SharedShieldSettings> = {}
  if (patch.tier !== undefined) {
    const mapped = mapPanelTierToIsolationTier(patch.tier)
    next.enabled = mapped.enabled
    next.isolationTier = mapped.isolationTier
  }
  if (patch.killSwitchEnabled !== undefined) {
    next.killSwitchEnabled = patch.killSwitchEnabled
  }
  if (patch.driftGuardEnabled !== undefined) {
    next.blockOnExitDrift = patch.driftGuardEnabled
  }
  if (patch.privacySanitizeEnabled !== undefined) {
    next.scrubEnvironment = patch.privacySanitizeEnabled
    next.blockPersonalPrivacyPaths = patch.privacySanitizeEnabled
  }
  return next
}

export function toSharedProxyNode(node: ShieldNodeInput): SharedShieldProxyNode {
  return {
    id: node.id ?? createBrowserUuid(),
    name: node.label,
    protocol: node.protocol,
    host: node.host,
    port: node.port,
    username: node.username,
    password: node.password,
    regionLabel: node.regionNote,
    timezone: node.timezone
  }
}

export function adaptShieldHealthIntoSnapshot(
  prev: ShieldSnapshot,
  health: SharedShieldHealthSnapshot
): ShieldSnapshot {
  // A ready isolation environment runs in its own network namespace, so the host-side
  // kill-switch flag is not the health signal there; the sandbox being ready is.
  const isolated = prev.settings.tier === 'container' && Boolean(health.vmRuntime?.available)
  const killSwitchOk = prev.settings.killSwitchEnabled && (isolated || health.killSwitchReady)
  const checks =
    prev.settings.tier === 'off'
      ? prev.checks
      : [
          {
            id: 'seatbelt' as const,
            status: (
              prev.settings.tier === 'container'
                ? Boolean(health.vmRuntime?.available)
                : health.seatbeltAvailable
            )
              ? ('ok' as const)
              : ('error' as const)
          },
          {
            id: 'killSwitch' as const,
            status: !prev.settings.killSwitchEnabled
              ? ('warn' as const)
              : killSwitchOk
                ? ('ok' as const)
                : ('error' as const)
          },
          { id: 'dns' as const, status: health.dnsLeak ? ('error' as const) : ('ok' as const) },
          { id: 'ipv6' as const, status: health.ipv6Leak ? ('error' as const) : ('ok' as const) }
        ]
  return {
    ...prev,
    exit: buildExitFromHealth(health),
    driftDetected: health.driftDetected,
    proxyConnected: prev.settings.tier === 'off' ? false : isolated ? true : health.killSwitchReady,
    lastProbedAt: health.probedAt,
    checks,
    vmRuntime: health.vmRuntime ?? prev.vmRuntime ?? null
  }
}

export function adaptSharedNodeTestResult(
  result: ShieldNodeTestResult | SharedShieldNodeTestResult
): ShieldNodeTestResult {
  if ('exitIp' in result) {
    return {
      nodeId: result.nodeId,
      ok: result.ok,
      latencyMs: result.latencyMs ?? null,
      error: result.error,
      exit: result.exitIp
        ? {
            ip: result.exitIp,
            country: result.country ?? 'Unknown',
            asn: 'AS0',
            org: 'Proxy node',
            ispKind: 'unknown'
          }
        : undefined
    }
  }
  return {
    nodeId: result.nodeId,
    ok: result.ok,
    latencyMs: result.latencyMs ?? null,
    error: result.error,
    exit: 'exit' in result ? result.exit : undefined
  }
}
