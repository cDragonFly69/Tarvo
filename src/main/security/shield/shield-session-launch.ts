import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import type { ShieldAccountBinding, ShieldProxyNode } from '../../../shared/security/shield-types'
import type { StructuredProxyNode } from '../../../shared/network/structured-proxy-types'
import { getManagedNetworkIfConfigured } from '../../network/managed/network-desktop'
import { ensureShieldAccountProfileDir, shieldAccountHomeEnv } from './shield-account-isolation'
import { shieldContext } from './shield-context'
import { resolveCachedShieldTimezone } from './shield-environment-scrubber'
import { resolveOrHealLoopbackNode } from './shield-loopback-sync'
import { getShieldSettingsStore } from './shield-settings-store'
import { syncShieldVmCredentials } from './vm/shield-vm-credential-sync'
import { mapHostPathToShieldContainer } from './vm/shield-vm-orchestrator'
import { isBotCoordinatorWorkspace } from './shield-bot-host'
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
  /** True only while this launch is inside the full-isolation container. */
  container: boolean
  envOverlay: Record<string, string>
  /** Maps a host workspace/profile path into the active runtime path (e.g. `/workspace` in VM mode). */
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
  container: false,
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
  const vm = settings.isolationTier === 'vm-isolation'
  // The coordinator stays on this computer so it can call Tavro, see other repos, and run
  // packaging. Project workspaces still enter the container below.
  if (vm && isBotCoordinatorWorkspace(input.workspacePaths)) {
    return NOOP_PREPARED_LAUNCH
  }

  if (vm && input.remote) {
    throw new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE', '极限隔离仅支持本机工作区')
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
    vm || input.agent === 'grok' || Boolean(rawAccountKey)
      ? await ensureShieldAccountProfileDir(store.getUserDataDir(), input.agent, accountKey)
      : undefined
  const envOverlay = profile ? shieldAccountHomeEnv(input.agent, profile) : {}
  // In non-VM Seatbelt mode, Grok writes state/cache under GROK_HOME/XDG_*; copy its auth into the
  // writable profile dir so it never fails with FS_PERMISSION_DENIED (os error 1).
  if (!vm && profile && input.agent === 'grok') {
    await syncShieldVmCredentials(
      'grok',
      profile,
      credentialHome ? { sourceHome: credentialHome } : undefined
    ).catch(() => undefined)
  }

  const requiresNetworkGuard = vm || settings.killSwitchEnabled || settings.blockOnExitDrift
  if (requiresNetworkGuard && !node) {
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

  if (requiresNetworkGuard && network && node) {
    const managedSettings =
      (network as { getSettings?: () => ManagedNetworkSettings }).getSettings?.() ??
      network.settingsSnapshot().settings
    node = await resolveOrHealLoopbackNode({ node, managedSettings, store })
  }

  const route = buildRouteFromStore(binding, node, accountKey)
  if (requiresNetworkGuard && !route) {
    const err = new TavroShieldBlockedError(
      'SHIELD_PROXY_NOT_CONFIGURED',
      '已开启断网熔断/防泄漏保护，但尚未配置或绑定代理节点'
    )
    store.recordBlockedReason(err.message)
    throw err
  }

  const grokHostHome =
    !vm && input.agent === 'grok' ? (credentialHome ?? join(homedir(), '.grok')) : undefined
  const allowedWorkspacePaths = [
    ...(input.workspacePaths ?? []),
    ...(profile && !vm ? [profile] : []),
    ...(grokHostHome ? [grokHostHome] : [])
  ].filter(Boolean)

  const policy: ShieldPolicy = {
    ...(vm ? ({ isolationTier: 'vm-isolation', vmProfile: profile } as const) : {}),
    tier: 'privacy-shield',
    killSwitchEnabled: settings.killSwitchEnabled,
    driftGuardEnabled: settings.blockOnExitDrift,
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
    if (vm) {
      throw new TavroShieldBlockedError(
        'SHIELD_VM_UNAVAILABLE',
        '无法建立受管代理，极限隔离已阻止启动'
      )
    }
    // Without NetworkService (e.g. headless/unit tests), still enforce filesystem & env isolation.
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
      container: false,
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
        route: vm || policy.killSwitchEnabled || policy.driftGuardEnabled ? route : undefined,
        timezone: launchTimezone,
        extraAllowedEnvKeys: input.extraAllowedEnvKeys,
        ...(credentialHome ? { credentialHome } : {}),
        forceRefresh: input.forceRefresh
      },
      async () => {
        capturedLaunch = shieldContext.getStore()
        if (vm && !capturedLaunch?.vm) {
          throw new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE')
        }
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
  const vmTarget = capturedLaunch?.vm
  return {
    enabled: true,
    container: Boolean(vmTarget),
    envOverlay,
    mapPath: vmTarget
      ? (hostPath) => mapHostPathToShieldContainer(hostPath, vmTarget)
      : (hostPath) => hostPath,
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
