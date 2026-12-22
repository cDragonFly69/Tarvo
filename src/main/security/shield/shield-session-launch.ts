import {
  SHIELD_VM_ISOLATION_NOTICE,
  type ShieldAccountBinding,
  type ShieldProxyNode
} from '../../../shared/security/shield-types'
import type { StructuredProxyNode } from '../../../shared/network/structured-proxy-types'
import { getManagedNetworkIfConfigured } from '../../network/managed/network-desktop'
import { ensureShieldAccountProfileDir, shieldAccountHomeEnv } from './shield-account-isolation'
import { shieldContext } from './shield-context'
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
  accountKey?: string
  workspacePaths?: readonly string[]
  extraAllowedEnvKeys?: readonly string[]
  forceRefresh?: boolean
}

export type PreparedShieldLaunch = {
  enabled: boolean
  envOverlay: Record<string, string>
  run: <T>(fn: () => T) => T
  dispose: () => Promise<void>
}

function toShieldProvider(agent: string): ShieldProvider {
  if (agent === 'claude' || agent === 'codex' || agent === 'antigravity' || agent === 'dsh') {
    return agent
  }
  return 'acp'
}

function toStructuredProxyNode(node: ShieldProxyNode): StructuredProxyNode {
  return {
    id: node.id,
    protocol: node.protocol,
    host: node.host,
    port: node.port,
    username: node.username ?? '',
    password: node.password ?? ''
  }
}

function buildRouteFromStore(
  binding: ShieldAccountBinding | undefined,
  node: ShieldProxyNode | undefined,
  accountKey: string
): ShieldAccountRoute | undefined {
  if (!node) {
    return undefined
  }
  const structuredNode = toStructuredProxyNode(node)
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
  if (settings.isolationTier === 'vm-isolation') {
    const err = new TavroShieldBlockedError(
      'SHIELD_PLATFORM_UNSUPPORTED',
      SHIELD_VM_ISOLATION_NOTICE
    )
    store.recordBlockedReason(err.message)
    throw err
  }

  const network = getManagedNetworkIfConfigured()
  const accountKey = input.accountKey?.trim() || 'default'
  const binding = settings.bindings.find(
    (b) => b.agent === input.agent && b.accountKey === accountKey
  )
  const node = binding ? settings.nodes.find((n) => n.id === binding.nodeId) : settings.nodes[0]

  const accountProfileDir = input.accountKey?.trim()
    ? await ensureShieldAccountProfileDir(store.getUserDataDir(), input.agent, accountKey)
    : undefined
  const envOverlay = accountProfileDir ? shieldAccountHomeEnv(input.agent, accountProfileDir) : {}

  const route = buildRouteFromStore(binding, node, accountKey)
  const requiresNetworkGuard = settings.killSwitchEnabled || settings.blockOnExitDrift
  if (requiresNetworkGuard && !route) {
    const err = new TavroShieldBlockedError(
      'SHIELD_PROXY_NOT_CONFIGURED',
      '已开启断网熔断/防泄漏保护，但尚未配置或绑定代理节点'
    )
    store.recordBlockedReason(err.message)
    throw err
  }
  if (requiresNetworkGuard && !network) {
    const err = new TavroShieldBlockedError(
      'SHIELD_PROXY_UNREACHABLE',
      '已开启断网熔断/防泄漏保护，但受管代理服务未就绪'
    )
    store.recordBlockedReason(err.message)
    throw err
  }

  const allowedWorkspacePaths = [
    ...(input.workspacePaths ?? []),
    ...(accountProfileDir ? [accountProfileDir] : [])
  ].filter(Boolean)

  const policy: ShieldPolicy = {
    tier: 'privacy-shield',
    killSwitchEnabled: settings.killSwitchEnabled,
    driftGuardEnabled: settings.blockOnExitDrift,
    scrubEnvironment: settings.scrubEnvironment,
    blockPersonalPrivacyPaths: settings.blockPersonalPrivacyPaths,
    allowedWorkspacePaths,
    allowedLoopbackPorts: []
  }

  if (!network) {
    // Only reachable when both killSwitchEnabled and blockOnExitDrift are false.
    const { prepareSeatbeltPolicy } = await import('./shield-seatbelt-profile.js')
    const preparedPolicy = await prepareSeatbeltPolicy(policy)
    const launch: ShieldLaunch = {
      policy: preparedPolicy,
      provider: toShieldProvider(input.agent),
      timezone: binding?.trustedTimezone ?? node?.timezone,
      extraAllowedEnvKeys: input.extraAllowedEnvKeys
    }
    return {
      enabled: true,
      envOverlay,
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
        route: policy.killSwitchEnabled || policy.driftGuardEnabled ? route : undefined,
        timezone: binding?.trustedTimezone ?? node?.timezone,
        extraAllowedEnvKeys: input.extraAllowedEnvKeys,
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
