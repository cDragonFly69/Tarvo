import {
  getProxyBypassRulesFromEnvironment,
  getProxyUrlFromEnvironment,
  normalizeProxyBypassRules,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import { resolveConfiguredSettingsProxy } from './configured-settings-proxy'
import { separateElectronProxyCredentials } from './electron-proxy-credentials'

export type ProxyApplyResult =
  | { source: 'settings'; proxyRules: string; proxyBypassRules?: string }
  | { source: 'env'; proxyRules: string; proxyBypassRules?: string }
  | { source: 'system' | 'none' | 'invalid-settings' | 'invalid-env' }

export function resolveProxyPolicyWithoutSession(
  settings: NetworkProxySettings,
  env: Record<string, string | undefined>
): ProxyApplyResult {
  const configured = resolveConfiguredSettingsProxy(settings)
  if (configured.status === 'configured') {
    return {
      source: 'settings',
      proxyRules: configured.proxyRules,
      ...(configured.bypassRules ? { proxyBypassRules: configured.bypassRules } : {})
    }
  }

  const envProxy = getProxyUrlFromEnvironment(env)
  if (envProxy.ok && envProxy.value) {
    const { proxyRules } = separateElectronProxyCredentials(envProxy.value)
    const bypassRules = normalizeProxyBypassRules(getProxyBypassRulesFromEnvironment(env))
    return {
      source: 'env',
      proxyRules,
      ...(bypassRules ? { proxyBypassRules: bypassRules } : {})
    }
  }
  if (configured.status === 'invalid') {
    return { source: 'invalid-settings' }
  }
  return { source: envProxy.ok ? 'none' : 'invalid-env' }
}
