import {
  resolveConfiguredProxySnapshot,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import {
  separateElectronProxyCredentials,
  type ElectronProxyCredentials
} from './electron-proxy-credentials'

export type ConfiguredSettingsProxy =
  | { status: 'disabled' | 'invalid' }
  | {
      status: 'configured'
      proxyRules: string
      credentials: ElectronProxyCredentials | null
      bypassRules: string
    }

/** Electron proxy rules and credentials resolved from structured settings (or legacy URL). */
export function resolveConfiguredSettingsProxy(
  settings: NetworkProxySettings | null | undefined
): ConfiguredSettingsProxy {
  const snapshot = resolveConfiguredProxySnapshot(settings)
  if (snapshot.status !== 'configured') {
    return { status: snapshot.status }
  }
  if (snapshot.hasOverrides) {
    const { credentials } = separateElectronProxyCredentials(snapshot.defaultUrl)
    return {
      status: 'configured',
      proxyRules: snapshot.proxyRules,
      credentials,
      bypassRules: snapshot.bypassRules
    }
  }
  const separated = separateElectronProxyCredentials(snapshot.proxyRules)
  if (!separated.proxyRules) {
    return { status: 'invalid' }
  }
  return {
    status: 'configured',
    proxyRules: separated.proxyRules,
    credentials: separated.credentials,
    bypassRules: snapshot.bypassRules
  }
}
