import type { ShieldAccountRoute, ShieldLaunch, ShieldPolicy } from './shield-types'
import { TavroShieldBlockedError } from './shield-types'
import { validShieldBinding } from './shield-policy'
import { shieldContext } from './shield-context'
import { ensureShieldVmReady, withShieldVm, unavailable } from './vm/shield-vm-orchestrator'
import { noteShieldVmSetupProgress, settleShieldVmAutoUpdate } from './vm/shield-vm-app-launch'
import { assertProxyReadyForLaunch } from './shield-kill-switch'
import { probeShieldExit } from './shield-exit-probe'
import { prepareSeatbeltPolicy } from './shield-seatbelt-profile'
import { buildStructuredProxyServerUrl } from '../../../shared/network/structured-proxy-routing'
import { parseStructuredProxyConfig } from '../../../shared/network/structured-proxy-storage'

export function resolveShieldRoute({ accountId, accounts, config }: ShieldAccountRoute) {
  const matches = accounts.filter((a) => a.id === accountId)
  const parsed = parseStructuredProxyConfig(config)
  const binding = matches[0]?.shieldBinding
  const node =
    binding?.proxyNodeId === undefined
      ? parsed?.defaultServer
      : parsed?.nodes?.find((n) => n.id === binding.proxyNodeId)
  if (
    !accountId ||
    matches.length !== 1 ||
    !validShieldBinding(binding) ||
    !node ||
    node.protocol === 'socks4'
  ) {
    throw new TavroShieldBlockedError('SHIELD_NO_PROXY_CONFIGURED')
  }
  return { upstream: buildStructuredProxyServerUrl(node, parsed?.proxyDnsViaSocks), binding }
}

export type ShieldRequest = {
  policy: ShieldPolicy
  provider: ShieldLaunch['provider']
  route?: ShieldAccountRoute
  timezone?: string
  extraAllowedEnvKeys?: readonly string[]
  credentialHome?: string
  forceRefresh?: boolean
}

export async function withShieldLaunch<T>(
  {
    policy: input,
    provider,
    route,
    timezone,
    extraAllowedEnvKeys,
    credentialHome,
    forceRefresh
  }: ShieldRequest,
  listen: (upstream: string, run: (endpoint: string) => Promise<T>) => Promise<T>,
  run: () => Promise<T>
): Promise<T> {
  const vm = input.isolationTier === 'vm-isolation'
  const host = vm
    ? await ensureShieldVmReady({
        onProgress: noteShieldVmSetupProgress,
        onSettled: settleShieldVmAutoUpdate
      })
    : undefined
  const policy = vm
    ? { ...structuredClone(input), killSwitchEnabled: true, driftGuardEnabled: true }
    : await prepareSeatbeltPolicy(structuredClone(input))
  const hostLeakBlocked = !vm && !policy.killSwitchEnabled
  if (!policy.killSwitchEnabled && !policy.driftGuardEnabled && !route) {
    return policy.tier === 'standard'
      ? run()
      : shieldContext.run({ policy, provider, timezone, extraAllowedEnvKeys }, run)
  }
  if (!route) {
    throw new TavroShieldBlockedError('SHIELD_NO_PROXY_CONFIGURED')
  }
  const { upstream, binding } = resolveShieldRoute(route)
  await assertProxyReadyForLaunch(upstream)
  let resolvedTimezone = timezone
  if (policy.driftGuardEnabled) {
    const result = await probeShieldExit(upstream, binding?.lastExit, {
      accountId: route.accountId,
      nodeId: binding?.proxyNodeId,
      provider,
      forceRefresh: vm || forceRefresh
    })
    // A host resolver or public IPv6 interface is advisory once the kill switch pins egress.
    if (
      !vm &&
      (result.dns.status === 'error' || (hostLeakBlocked && result.dns.status === 'warn'))
    ) {
      throw new TavroShieldBlockedError(
        'SHIELD_DNS_LEAK',
        `DNS 防泄漏检查未通过。${result.dns.summary}`
      )
    }
    if (
      !vm &&
      (result.ipv6.status === 'error' || (hostLeakBlocked && result.ipv6.status === 'warn'))
    ) {
      throw new TavroShieldBlockedError(
        'SHIELD_IPV6_LEAK',
        `IPv6 防泄漏检查未通过。${result.ipv6.summary}`
      )
    }
    if (!result.ok) {
      throw new TavroShieldBlockedError(result.code)
    }
    resolvedTimezone = result.current.timezone ?? resolvedTimezone
  }
  return listen(upstream, async (endpoint) => {
    const url = new URL(endpoint)
    if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:' || !url.port) {
      throw new TavroShieldBlockedError('SHIELD_NO_PROXY_CONFIGURED')
    }
    await assertProxyReadyForLaunch(endpoint)
    const scoped = { ...policy, allowedLoopbackPorts: [Number(url.port)] }
    const launch = {
      policy: scoped,
      endpoint,
      provider,
      timezone: resolvedTimezone,
      extraAllowedEnvKeys,
      ...(credentialHome ? { credentialHome } : {})
    }
    if (vm) {
      if (!host || !policy.vmProfile) {
        return unavailable('缺少隔离账号目录')
      }
      return withShieldVm(host, policy.vmProfile, launch, (context) =>
        shieldContext.run(context, run)
      )
    }
    return shieldContext.run(launch, run)
  })
}
