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
  return 'onShieldSnapshotChange' in api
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
  return 'standard'
}

function mapPanelTierToIsolationTier(tier: ShieldTier): {
  enabled: boolean
  isolationTier: ShieldIsolationTier
} {
  if (tier === 'off') {
    return { enabled: false, isolationTier: 'off' }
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

type ShieldChecksInput = {
  tier: ShieldTier
  hasNodes: boolean
  killSwitchEnabled: boolean
  seatbeltAvailable?: boolean
  killSwitchReady?: boolean
  dnsLeak?: boolean
  ipv6Leak?: boolean
  probed: boolean
}

function buildShieldChecks(input: ShieldChecksInput): ShieldCheckItem[] {
  if (input.tier === 'off') {
    return [
      { id: 'seatbelt', status: 'off' },
      { id: 'killSwitch', status: 'off' },
      { id: 'dns', status: 'off' },
      { id: 'ipv6', status: 'off' }
    ]
  }
  if (!input.probed) {
    return [
      { id: 'seatbelt', status: 'ok' },
      { id: 'killSwitch', status: input.hasNodes ? 'off' : 'ok' },
      { id: 'dns', status: 'off' },
      { id: 'ipv6', status: 'off' }
    ]
  }
  const seatbeltOk = input.seatbeltAvailable ?? true
  const killSwitchStatus = !input.hasNodes
    ? 'ok'
    : !input.killSwitchEnabled
      ? 'warn'
      : input.killSwitchReady
        ? 'ok'
        : 'error'
  return [
    { id: 'seatbelt', status: seatbeltOk ? 'ok' : 'warn' },
    { id: 'killSwitch', status: killSwitchStatus },
    { id: 'dns', status: !input.hasNodes ? 'ok' : input.dnsLeak ? 'error' : 'ok' },
    { id: 'ipv6', status: !input.hasNodes ? 'ok' : input.ipv6Leak ? 'error' : 'ok' }
  ]
}

function isShieldProxyConnected(
  tier: ShieldTier,
  settings: SharedShieldSettings,
  health: SharedShieldHealthSnapshot | null
): boolean {
  if (tier === 'off') {
    return false
  }
  if (settings.nodes.length === 0) {
    return true
  }
  return health?.killSwitchReady ?? true
}

function buildChecksFromShared(
  tier: ShieldTier,
  settings: SharedShieldSettings,
  health: SharedShieldHealthSnapshot | null
): ShieldCheckItem[] {
  return buildShieldChecks({
    tier,
    hasNodes: settings.nodes.length > 0,
    killSwitchEnabled: settings.killSwitchEnabled,
    seatbeltAvailable: health?.seatbeltAvailable,
    killSwitchReady: health?.killSwitchReady,
    dnsLeak: health?.dnsLeak,
    ipv6Leak: health?.ipv6Leak,
    probed: Boolean(health?.probedAt)
  })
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
    proxyConnected: isShieldProxyConnected(tier, settings, health),
    lastProbedAt: health?.probedAt ?? null,
    checks: buildChecksFromShared(tier, settings, health),
    nodes: settings.nodes.map(mapSharedNodeToPanel)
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
  const hasNodes = prev.nodes.length > 0
  const checks =
    prev.settings.tier === 'off'
      ? prev.checks
      : buildShieldChecks({
          tier: prev.settings.tier,
          hasNodes,
          killSwitchEnabled: prev.settings.killSwitchEnabled,
          seatbeltAvailable: health.seatbeltAvailable,
          killSwitchReady: health.killSwitchReady,
          dnsLeak: health.dnsLeak,
          ipv6Leak: health.ipv6Leak,
          probed: true
        })
  return {
    ...prev,
    exit: buildExitFromHealth(health),
    driftDetected: health.driftDetected,
    proxyConnected:
      prev.settings.tier === 'off' ? false : !hasNodes ? true : health.killSwitchReady,
    lastProbedAt: health.probedAt,
    checks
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
