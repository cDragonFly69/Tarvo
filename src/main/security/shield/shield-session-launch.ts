import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import type { ShieldAccountBinding, ShieldProxyNode } from '../../../shared/security/shield-types'
import type { StructuredProxyNode } from '../../../shared/network/structured-proxy-types'
import { getManagedNetworkIfConfigured } from '../../network/managed/network-desktop'
import { syncShieldAccountCredentials } from './shield-account-credentials'
import { ensureShieldAccountProfileDir, shieldAccountHomeEnv } from './shield-account-isolation'
import { shieldContext } from './shield-context'
import { resolveCachedShieldTimezone } from './shield-environment-scrubber'
import { resolveOrHealLoopbackNode } from './shield-loopback-sync'
import { getShieldSettingsStore } from './shield-settings-store'
import {
  TavroShieldBlockedError,
  type ShieldAccountRoute,
  type ShieldLaunch,
  type ShieldPolicy,
  type ShieldProvider
} from './shield-types'

export type ShieldSessionLaunchInput = {
  agent: string
  remote?: boolean
  accountKey?: string
  workspacePaths?: readonly string[]
  extraAllowedEnvKeys?: readonly string[]
  forceRefresh?: boolean
}

export type PreparedShieldLaunch = {
  enabled: boolean
  envOverlay: Record<string, string>
  mapPath: (hostPath: string) => string
  run: <T>(fn: () => T) => T
  dispose: () => Promise<void>
}

function toShieldProvider(agent: string): ShieldProvider {
  if (
    agent === 'claude' ||
    agent === 'codex' ||
    agent === 'antigravity' ||
    agent === 'dsh' ||
    agent === 'grok'
  ) {
    return agent
  }
  return 'acp'
}

export function buildRouteFromStore(
  binding: ShieldAccountBinding | undefined,
  node: ShieldProxyNode | undefined,
  accountKey: string
): ShieldAccountRoute | undefined {
  if (!node) {
    return undefined
  }
  const structuredNode: StructuredProxyNode = {
    id: node.id,
    protocol: node.protocol,
    host: node.host,
    port: node.port,
    username: node.username ?? '',
    password: node.password ?? ''
  }
  return {
    accountId: accountKey,
    accounts: [
      {
        id: accountKey,
        shieldBinding: {
          proxyNodeId: node.id,
          ...(binding?.trustedExitIp && binding.trustedCountry
            ? {
                lastExit: {
                  ip: binding.trustedExitIp,
                  country: binding.trustedCountry,
                  asn: 'AS0',
                  org: ''
                }
              }
            : {})
        }
      }
    ],
    config: {
      version: 1,
      defaultServer: structuredNode,
      nodes: [structuredNode],
      overrides: {},
      proxyDnsViaSocks: node.protocol === 'socks5'
    }
  }
}

const NOOP_PREPARED_LAUNCH: PreparedShieldLaunch = {
  enabled: false,
  envOverlay: {},
  mapPath: (hostPath) => hostPath,
  run: (fn) => fn(),
  dispose: async () => {}
}

export async function prepareShieldLaunch(
  input: ShieldSessionLaunchInput
): Promise<PreparedShieldLaunch> {
  const store = getShieldSettingsStore()
  if (!store) {
    return NOOP_PREPARED_LAUNCH
  }
  const settings = await store.load()
  if (!settings.enabled || settings.isolationTier === 'off') {
    return NOOP_PREPARED_LAUNCH
  }

  const network = getManagedNetworkIfConfigured()
  const accountKey = input.accountKey?.trim() || 'default'
  const binding = settings.bindings.find(
    (b) => b.agent === input.agent && b.accountKey === accountKey
  )
  let node = binding ? settings.nodes.find((n) => n.id === binding.nodeId) : settings.nodes[0]

  const rawAccountKey = input.accountKey?.trim()
  const credentialHome = rawAccountKey && isAbsolute(rawAccountKey) ? rawAccountKey : undefined
  const profile =
    input.agent === 'grok' || Boolean(rawAccountKey)
      ? await ensureShieldAccountProfileDir(store.getUserDataDir(), input.agent, accountKey)
      : undefined
  const envOverlay = profile ? shieldAccountHomeEnv(input.agent, profile) : {}
  // In Seatbelt mode, Grok writes state/cache under GROK_HOME/XDG_*; copy its auth into the
  // writable profile dir so it never fails with FS_PERMISSION_DENIED (os error 1).
  if (profile && input.agent === 'grok') {
    await syncShieldAccountCredentials(
      'grok',
      profile,
      credentialHome ? { sourceHome: credentialHome } : undefined
    ).catch(() => undefined)
  }

  // Only enforce proxy kill-switch & exit-drift guard when a proxy node is configured/bound.
  // Without any configured proxy node, host privacy/env/account protection stays active without blocking launch.
  const hasNode = Boolean(node)
  const requiresNetworkGuard = hasNode && (settings.killSwitchEnabled || settings.blockOnExitDrift)
  if (requiresNetworkGuard && !network) {
    const err = new TavroShieldBlockedError(
      'SHIELD_PROXY_UNREACHABLE',
      '已开启断网熔断/防泄漏保护，但受管代理服务未就绪'
    )
    store.recordBlockedReason(err.message)
    throw err
  }

  if (requiresNetworkGuard && network && node) {
    const managedSettings =
      (network as { getSettings?: () => ManagedNetworkSettings }).getSettings?.() ??
      network.settingsSnapshot().settings
    node = await resolveOrHealLoopbackNode({ node, managedSettings, store })
  }

  const route = buildRouteFromStore(binding, node, accountKey)
  const grokHostHome =
    input.agent === 'grok' ? (credentialHome ?? join(homedir(), '.grok')) : undefined
  const allowedWorkspacePaths = [
    ...(input.workspacePaths ?? []),
    ...(profile ? [profile] : []),
    ...(grokHostHome ? [grokHostHome] : [])
  ].filter(Boolean)

  const policy: ShieldPolicy = {
    tier: 'privacy-shield',
    killSwitchEnabled: hasNode && settings.killSwitchEnabled,
    driftGuardEnabled: hasNode && settings.blockOnExitDrift,
    scrubEnvironment: settings.scrubEnvironment,
    blockPersonalPrivacyPaths: settings.blockPersonalPrivacyPaths,
    allowedWorkspacePaths,
    allowedLoopbackPorts: []
  }

  const launchTimezone = resolveCachedShieldTimezone({
    agent: input.agent,
    trustedTimezone: binding?.trustedTimezone,
    nodeTimezone: node?.timezone,
    healthTimezone: store.getCachedTimezone(input.agent, accountKey)
  })

  if (!network) {
    const { prepareSeatbeltPolicy } = await import('./shield-seatbelt-profile.js')
    const preparedPolicy = await prepareSeatbeltPolicy({
      ...policy,
      killSwitchEnabled: false,
      driftGuardEnabled: false
    })
    const launch: ShieldLaunch = {
      policy: preparedPolicy,
      provider: toShieldProvider(input.agent),
      timezone: launchTimezone,
      extraAllowedEnvKeys: input.extraAllowedEnvKeys,
      ...(credentialHome ? { credentialHome } : {})
    }
    return {
      enabled: true,
      envOverlay,
      mapPath: (hostPath) => hostPath,
      run: (fn) => shieldContext.run(launch, fn),
      dispose: async () => {}
    }
  }

  let capturedLaunch: ShieldLaunch | undefined
  let resolveReady!: () => void
  let rejectReady!: (err: unknown) => void
  const readyPromise = new Promise<void>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  let releaseSession!: () => void
  const sessionLifetime = new Promise<void>((resolve) => {
    releaseSession = resolve
  })

  const sessionPromise = network
    .withShieldSession(
      {
        policy,
        provider: toShieldProvider(input.agent),
        route: requiresNetworkGuard ? route : undefined,
        timezone: launchTimezone,
        extraAllowedEnvKeys: input.extraAllowedEnvKeys,
        ...(credentialHome ? { credentialHome } : {}),
        forceRefresh: input.forceRefresh
      },
      async () => {
        capturedLaunch = shieldContext.getStore()
        resolveReady()
        await sessionLifetime
      }
    )
    .catch((err) => {
      if (err instanceof TavroShieldBlockedError) {
        store.recordBlockedReason(err.message)
      }
      rejectReady(err)
      throw err
    })

  try {
    await readyPromise
  } catch (err) {
    releaseSession()
    await sessionPromise.catch(() => {})
    throw err
  }

  let disposed = false
  return {
    enabled: true,
    envOverlay,
    mapPath: (hostPath) => hostPath,
    run: (fn) => (capturedLaunch ? shieldContext.run(capturedLaunch, fn) : fn()),
    dispose: async () => {
      if (disposed) {
        return
      }
      disposed = true
      releaseSession()
      await sessionPromise.catch(() => {})
    }
  }
}

export async function withShieldSession<T>(
  input: ShieldSessionLaunchInput,
  run: (envOverlay: Record<string, string>) => Promise<T>
): Promise<T> {
  const prepared = await prepareShieldLaunch(input)
  try {
    return await prepared.run(() => run(prepared.envOverlay))
  } finally {
    await prepared.dispose()
  }
}
