import type { ShieldAccountRoute, ShieldLaunch, ShieldPolicy } from './shield-types'
import { TavroShieldBlockedError } from './shield-types'
import { prepareShieldPolicy, validShieldBinding } from './shield-policy'
import { shieldContext } from './shield-context'
import { assertProxyReadyForLaunch } from './shield-kill-switch'
import { probeShieldExit } from './shield-exit-probe'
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
}
export async function withShieldLaunch<T>(
  { policy: input, provider, route }: ShieldRequest,
  listen: (upstream: string, run: (endpoint: string) => Promise<T>) => Promise<T>,
  run: () => Promise<T>
): Promise<T> {
  const policy = await prepareShieldPolicy(input)
  if (!policy.killSwitchEnabled && !policy.driftGuardEnabled && !route) {
    return policy.tier === 'standard' ? run() : shieldContext.run({ policy, provider }, run)
  }
  if (!route) {
    throw new TavroShieldBlockedError('SHIELD_NO_PROXY_CONFIGURED')
  }
  const { upstream, binding } = resolveShieldRoute(route)
  await assertProxyReadyForLaunch(upstream)
  if (policy.driftGuardEnabled) {
    const result = await probeShieldExit(upstream, binding?.lastExit)
    if (!result.ok) {
      throw new TavroShieldBlockedError(result.code)
    }
  }
  return listen(upstream, async (endpoint) => {
    const url = new URL(endpoint)
    if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:' || !url.port) {
      throw new TavroShieldBlockedError('SHIELD_NO_PROXY_CONFIGURED')
    }
    await assertProxyReadyForLaunch(endpoint)
    const scoped = { ...policy, allowedLoopbackPorts: [Number(url.port)] }
    return shieldContext.run({ policy: scoped, endpoint, provider }, run)
  })
}
